import { clearAccessNotice, startLapseNotice } from "./freePlanNotice.ts";
import { hasActivePartnerSeat } from "./partnerPlan.ts";
import { lockReferralOnPayment } from "../partners/referrals.ts";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isUatEnvironment } from "../environment/appEnvironment.ts";

/**
 * Stripe subscriptions (owner decision 3 Nov 2026). Server only: the secret key and webhook secret come from the
 * server's settings and never reach a browser. Card details go straight to Stripe's own Checkout page.
 * Plans change only from verified Stripe events (see applySubscription), never from the browser.
 */
export const PREMIUM_PRICES = {
  // £4.95 / £49.50 from 8 Dec 2026 (owner). New lookup keys: Stripe prices can't change, and anyone already on
  // the earlier £3.99 / £39 prices keeps them.
  month: { lookupKey: "lf_premium_monthly_495", amount: 495, label: "£4.95 a month" },
  year: { lookupKey: "lf_premium_yearly_4950", amount: 4950, label: "£49.50 a year" },
} as const;
export type BillingInterval = keyof typeof PREMIUM_PRICES;
/** +100 documents for Premium members (owner decision 3 Nov 2026). Same interval as their plan. */
export const DOCUMENT_PACK_PRICES = {
  month: { lookupKey: "lf_document_pack_monthly", amount: 100, label: "£1 a month" },
  year: { lookupKey: "lf_document_pack_yearly", amount: 1200, label: "£12 a year" },
} as const;
export const DOCUMENTS_PER_PACK = 100;
export const TRIAL_DAYS = 14;

export function stripeSecretKey() { return String(process.env.STRIPE_SECRET_KEY ?? "").trim(); }
export function stripeMode(): "not_configured" | "test" | "live" {
  const key = stripeSecretKey();
  if (!key) return "not_configured";
  return key.startsWith("sk_test_") || key.startsWith("rk_test_") ? "test" : "live";
}

/**
 * TEST must never take real money (owner rule: synthetic data only, no real payment events). If a TEST/UAT server
 * holds a live Stripe key, every payment action stops with a plain reason instead of reaching Stripe.
 */
export function paymentsBlockedOnTest() {
  return stripeMode() === "live" && isUatEnvironment();
}
export const LIVE_KEY_ON_TEST_MESSAGE = "Payments on TEST only work with a Stripe test key (starting sk_test_). Nothing was charged.";

/** Why a Stripe call failed, as a code and a plain sentence. Never includes a key. */
export function describeStripeFailure(error: unknown, action: "payment" | "settings" | "documents") {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const safe = raw.replace(/\b(sk|rk|pk|whsec)_[A-Za-z0-9_*]+/g, "[key]").slice(0, 300);
  const reason = /stripe_price_missing/.test(raw) ? "price_missing"
    : /api key|api_key|authentication|401/i.test(raw) ? "invalid_key"
    : /fetch failed|ENOTFOUND|ECONNRESET|network/i.test(raw) ? "unreachable"
    : "stripe_error";
  console.error(`[billing] ${action} failed (${reason}): ${safe}`);
  const what = action === "payment" ? "Secure payment couldn't be opened" : action === "settings" ? "Subscription settings couldn't be opened" : "Extra documents couldn't be added";
  const why = reason === "price_missing" ? "Premium isn't set up in Stripe on this server yet."
    : reason === "invalid_key" ? "Stripe didn't accept this server's key."
    : reason === "unreachable" ? "Stripe couldn't be reached."
    : "Stripe refused the request.";
  return { reason, message: `${what}: ${why} Nothing was charged. Try again later.` };
}

type StripeParams = Record<string, string | number | boolean | undefined | null>;

export async function stripeRequest<T = Record<string, unknown>>(method: "GET" | "POST", path: string, params: StripeParams = {}): Promise<T> {
  const key = stripeSecretKey();
  if (!key) throw new Error("stripe_not_configured");
  const body = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value !== undefined && value !== null) body.append(name, String(value));
  const url = `https://api.stripe.com/v1/${path}${method === "GET" && body.toString() ? `?${body.toString()}` : ""}`;
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded", "Stripe-Version": "2024-06-20" },
    body: method === "POST" ? body.toString() : undefined,
  });
  const json = await response.json().catch(() => ({})) as T & { error?: { message?: string } };
  if (!response.ok) throw new Error(`stripe_error: ${json.error?.message ?? response.status}`);
  return json;
}

/**
 * The two Premium prices, found by lookup key. In the sandbox they're created on first use so testing needs no
 * set-up in Stripe; in live mode they must already exist (created once by the owner), so nothing is invented.
 */
export async function premiumPriceId(interval: BillingInterval): Promise<string> {
  return priceIdFor(PREMIUM_PRICES[interval], interval, "premium", "Legacy Fortress Premium");
}

/** The storage-pack price for a plan's interval (Stripe needs every item on a subscription to share it). */
export async function documentPackPriceId(interval: BillingInterval): Promise<string> {
  return priceIdFor(DOCUMENT_PACK_PRICES[interval], interval, "document_pack", "Legacy Fortress extra documents (+100)");
}

async function priceIdFor(wanted: { lookupKey: string; amount: number; label: string }, interval: BillingInterval, productKey: string, productName: string): Promise<string> {
  const found = await stripeRequest<{ data: Array<{ id: string }> }>("GET", "prices", { "lookup_keys[]": wanted.lookupKey, active: true, limit: 1 });
  if (found.data[0]?.id) return found.data[0].id;
  if (stripeMode() !== "test") throw new Error("stripe_price_missing");
  const products = await stripeRequest<{ data: Array<{ id: string }> }>("GET", "products/search", { query: `metadata['lf_product']:'${productKey}'` }).catch(() => ({ data: [] }));
  const productId = products.data[0]?.id ?? (await stripeRequest<{ id: string }>("POST", "products", { name: productName, "metadata[lf_product]": productKey })).id;
  const price = await stripeRequest<{ id: string }>("POST", "prices", {
    product: productId, currency: "gbp", unit_amount: wanted.amount, "recurring[interval]": interval, lookup_key: wanted.lookupKey, tax_behavior: "inclusive", nickname: `${productName} ${wanted.label}`,
  });
  return price.id;
}

/** Verifies Stripe's signature header (t=…,v1=…) over the raw body, within 5 minutes. */
export function verifyStripeSignature(rawBody: string, header: string | null, secret = String(process.env.STRIPE_WEBHOOK_SECRET ?? ""), now = Date.now()) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((part) => { const [k, ...v] = part.split("="); return [k.trim(), v.join("=")]; }));
  const timestamp = Number(parts.t);
  const signatures = header.split(",").filter((part) => part.trim().startsWith("v1=")).map((part) => part.trim().slice(3));
  if (!Number.isFinite(timestamp) || !signatures.length || Math.abs(now / 1000 - timestamp) > 300) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex"), "hex");
  return signatures.some((signature) => {
    const given = Buffer.from(signature, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

type StripeSubscription = {
  id: string; status: string; customer: string; cancel_at_period_end?: boolean; current_period_end?: number; trial_end?: number | null;
  metadata?: Record<string, string>;
  items?: { data?: Array<{ id?: string; quantity?: number; price?: { lookup_key?: string | null; recurring?: { interval?: string } } }> };
};

/** Keeps a customer's plan in step with their Stripe subscription. Runs as the server (service role). */
export async function applySubscription(admin: SupabaseClient, subscription: StripeSubscription) {
  const premium = ["active", "trialing", "past_due"].includes(subscription.status);
  const items = subscription.items?.data ?? [];
  const isPack = (item: (typeof items)[number]) => String(item.price?.lookup_key ?? "").startsWith("lf_document_pack");
  const interval = (items.find((item) => !isPack(item)) ?? items[0])?.price?.recurring?.interval;
  const documentPacks = premium ? items.filter(isPack).reduce((total, item) => total + Math.max(0, Number(item.quantity ?? 1)), 0) : 0;
  const userIdFromMetadata = subscription.metadata?.user_id;
  const profile = userIdFromMetadata
    ? await admin.from("billing_profiles").select("user_id").eq("user_id", userIdFromMetadata).maybeSingle()
    : await admin.from("billing_profiles").select("user_id").eq("stripe_customer_id", subscription.customer).maybeSingle();
  const userId = profile.data?.user_id as string | undefined;
  if (!userId) return { applied: false, reason: "no_matching_account" };
  // A member whose own subscription ends while a partner seat covers them keeps partner Premium (18 Nov 2026).
  if (!premium && await hasActivePartnerSeat(admin, userId)) {
    const kept = await admin.from("billing_profiles").update({ account_plan: "premium", plan_status: "active", plan_source: "partner", stripe_subscription_id: null, monthly_charge: 0, cancel_at_period_end: false, updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (kept.error) throw new Error(kept.error.message);
    return { applied: true, userId, premium: true };
  }
  const update = await admin.from("billing_profiles").update({
    account_plan: premium ? "premium" : "starter",
    plan_status: subscription.status === "trialing" ? "trialing" : subscription.status === "past_due" ? "past_due" : premium ? "active" : "canceled",
    plan_source: "stripe",
    stripe_customer_id: subscription.customer,
    stripe_subscription_id: premium ? subscription.id : null,
    billing_interval: interval === "year" ? "year" : interval === "month" ? "month" : null,
    current_period_end: subscription.current_period_end ? new Date(subscription.current_period_end * 1000).toISOString() : null,
    trial_ends_at: subscription.trial_end ? new Date(subscription.trial_end * 1000).toISOString() : null,
    cancel_at_period_end: Boolean(subscription.cancel_at_period_end),
    document_packs: documentPacks,
    monthly_charge: premium ? (interval === "year" ? 4.13 : 4.95) : 0,
    ...(subscription.trial_end ? { trial_used_at: new Date().toISOString() } : {}),
    updated_at: new Date().toISOString(),
  }).eq("user_id", userId);
  if (update.error) throw new Error(update.error.message);
  // Rolling payments (owner, 9 Dec 2026): when Premium ends because payment stopped or it was cancelled, the vault
  // keeps working for 30 days and then is paused (12 Dec 2026); nothing is deleted. Back on Premium clears the notice.
  // Best effort: never blocks applying Stripe's decision (and works before the notice column exists).
  if (premium) await clearAccessNotice(admin, userId).catch(() => null);
  else if (["canceled", "unpaid", "incomplete_expired"].includes(subscription.status)) await startLapseNotice(admin, userId, siteUrl()).catch(() => null);
  // A partner link becomes final with the first paid subscription (trials don't count) – owner, 8 Dec 2026.
  if (subscription.status === "active") await lockReferralOnPayment(admin, userId).catch(() => null);
  return { applied: true, userId, premium };
}

export function siteUrl() {
  return String(process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://test.mylegacyfortress.com").replace(/\/$/, "");
}

/**
 * Which subscription an invoice belongs to. Older Stripe API versions put it at `subscription`; from 2025 onwards
 * (the owner's TEST webhook uses 2026-10-28) it is at `parent.subscription_details.subscription`. Read both.
 */
export function invoiceSubscriptionId(invoice: Record<string, unknown>): string | null {
  const parent = invoice.parent as { subscription_details?: { subscription?: unknown } } | null | undefined;
  const value = invoice.subscription ?? parent?.subscription_details?.subscription;
  const id = typeof value === "string" ? value : typeof value === "object" && value ? String((value as { id?: unknown }).id ?? "") : "";
  return id || null;
}
