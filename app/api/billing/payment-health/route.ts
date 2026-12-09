import { NextResponse } from "next/server";
import { requireIdentityApiAccess } from "@/lib/identity-verification/api";
import { stripeMode, stripeRequest } from "@/lib/billing/stripe";

const NO_STORE = { "Cache-Control": "private, no-store" };
type Card = { exp_month?: number; exp_year?: number; last4?: string };
type PaymentMethod = { type?: string; card?: Card } | string | null;

/**
 * GET — the signed-in owner's payment health (owner, 9 Dec 2026), for the warning banner:
 *  failed   — the last payment didn't go through (Stripe is retrying; Premium continues for now)
 *  expiring — the card on the subscription expires before the next payment, or within 30 days
 *  ok       — nothing to do (also for partner, manual, trial-without-card and free plans)
 * Only the card's expiry month/year and payment type are used; nothing is stored.
 */
export async function GET(request: Request) {
  const access = await requireIdentityApiAccess(request);
  if (!access.ok) return access.response;
  const profile = await access.admin.from("billing_profiles").select("plan_status,plan_source,stripe_subscription_id,current_period_end").eq("user_id", access.user.id).maybeSingle();
  const row = profile.data as { plan_status?: string; plan_source?: string; stripe_subscription_id?: string | null; current_period_end?: string | null } | null;
  if (!row || row.plan_source !== "stripe" || !row.stripe_subscription_id) return NextResponse.json({ ok: true, state: "ok" }, { headers: NO_STORE });
  if (row.plan_status === "past_due") return NextResponse.json({ ok: true, state: "failed" }, { headers: NO_STORE });
  if (stripeMode() === "not_configured") return NextResponse.json({ ok: true, state: "ok" }, { headers: NO_STORE });
  try {
    const subscription = await stripeRequest<{ default_payment_method?: PaymentMethod; customer?: { invoice_settings?: { default_payment_method?: PaymentMethod } } | string }>(
      "GET", `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`, { "expand[]": "default_payment_method" },
    );
    let method = subscription.default_payment_method;
    if (!method || typeof method === "string") {
      const customer = await stripeRequest<{ invoice_settings?: { default_payment_method?: PaymentMethod } }>(
        "GET", `customers/${encodeURIComponent(String(typeof subscription.customer === "string" ? subscription.customer : ""))}`, { "expand[]": "invoice_settings.default_payment_method" },
      ).catch(() => null);
      method = customer?.invoice_settings?.default_payment_method ?? null;
    }
    if (!method || typeof method === "string" || method.type !== "card" || !method.card?.exp_month || !method.card.exp_year) {
      return NextResponse.json({ ok: true, state: "ok", method: method && typeof method !== "string" && method.type === "bacs_debit" ? "direct_debit" : undefined }, { headers: NO_STORE });
    }
    // A card is valid to the end of its expiry month.
    const expiresAt = Date.UTC(method.card.exp_year, method.card.exp_month, 1);
    const nextPayment = row.current_period_end ? Date.parse(row.current_period_end) : Number.POSITIVE_INFINITY;
    const soon = Date.now() + 30 * 24 * 60 * 60 * 1000;
    const expiring = expiresAt <= soon || (Number.isFinite(nextPayment) && expiresAt <= nextPayment);
    return NextResponse.json({ ok: true, state: expiring ? "expiring" : "ok", method: "card", expires: `${String(method.card.exp_month).padStart(2, "0")}/${method.card.exp_year}` }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: true, state: "ok" }, { headers: NO_STORE });
  }
}
