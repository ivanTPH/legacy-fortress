import type { SupabaseClient } from "@supabase/supabase-js";
import { bandedCommission, companionOf, normaliseCode, sceneOf, type PartnerBrand } from "./branding.ts";

/**
 * Partner links (owner, 8 Dec 2026). Server only (service role).
 * - A visit to /p/<code> leaves a first-party cookie; the next time that person is signed in, they are recorded as
 *   the partner's customer ("pending").
 * - The link in place when they first pay wins: their first paid subscription locks the record ("attributed").
 * - After that only an admin can move them, with a reason, and the database refuses anything else.
 * - Partner customers are paid: arriving by a link removes the free allowance (owner, 18 Dec 2026).
 */
export const PARTNER_COOKIE = "lf_partner";
export const PARTNER_IMAGE_BUCKET = "offer-images";

type Row = { organisation_id: string; display_name: string; logo_path: string | null; primary_color: string; accent_color: string; icon_style: string; support_email: string | null; support_phone: string | null; welcome_text: string | null; scene?: string | null; companion?: string | null; };

export function partnerLogoUrl(path: string | null) {
  if (!path || !/^partners\/[0-9a-f-]{36}\.(png|jpg)$/.test(path)) return null;
  const base = String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  return base ? `${base}/storage/v1/object/public/${PARTNER_IMAGE_BUCKET}/${path}` : null;
}

export function toBrand(row: Row): PartnerBrand {
  return {
    organisationId: row.organisation_id, displayName: row.display_name, logoUrl: partnerLogoUrl(row.logo_path),
    primaryColor: row.primary_color, accentColor: row.accent_color, iconStyle: row.icon_style === "outlined" ? "outlined" : "rounded",
    supportEmail: row.support_email, supportPhone: row.support_phone, welcomeText: row.welcome_text,
    scene: sceneOf(row.scene), companion: companionOf(row.companion),
  };
}

const BRAND_COLUMNS = "organisation_id,display_name,logo_path,primary_color,accent_color,icon_style,support_email,support_phone,welcome_text,scene,companion";

export async function activeCode(admin: SupabaseClient, value: unknown) {
  const code = normaliseCode(value);
  if (!code) return null;
  const found = await admin.from("partner_referral_codes").select("id,organisation_id,code,status").eq("code", code).maybeSingle();
  if (found.error || !found.data || found.data.status !== "active") return null;
  return found.data as { id: string; organisation_id: string; code: string; status: string };
}

export async function publishedBrand(admin: SupabaseClient, organisationId: string) {
  const brand = await admin.from("partner_brands").select(BRAND_COLUMNS).eq("organisation_id", organisationId).eq("status", "published").maybeSingle();
  return brand.error || !brand.data ? null : toBrand(brand.data as Row);
}

export async function brandForCode(admin: SupabaseClient, value: unknown) {
  const code = await activeCode(admin, value);
  return code ? publishedBrand(admin, code.organisation_id) : null;
}

const NEW_SIGN_UP_DAYS = 30;

/** Someone still setting up a new account: created in the last 30 days and set-up not finished. Fails closed. */
export async function isNewSignUp(admin: SupabaseClient, userId: string) {
  const [user, onboarding] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.from("user_onboarding_state").select("is_completed").eq("user_id", userId).maybeSingle(),
  ]);
  if (user.error || !user.data?.user || onboarding.error) return false;
  return isNewSignUpFacts(user.data.user.created_at, Boolean(onboarding.data?.is_completed));
}

export function isNewSignUpFacts(createdAt: string | null | undefined, setUpFinished: boolean, now = Date.now()) {
  const created = Date.parse(String(createdAt ?? ""));
  if (!Number.isFinite(created) || setUpFinished) return false;
  return now - created <= NEW_SIGN_UP_DAYS * 24 * 60 * 60 * 1000;
}

/** SHA-256 of a preview code, lower-cased (owner, 22 Dec 2026). */
export async function previewCodeHash(value: string) {
  const bytes = new TextEncoder().encode(value.trim().toLowerCase());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The partner's welcome page, unless it's kept behind a preview code that wasn't given (or was wrong). */
export async function brandForWelcomePage(admin: SupabaseClient, value: unknown, preview: string | null) {
  const code = await activeCode(admin, value);
  if (!code) return { brand: null, locked: false };
  const gate = await admin.from("partner_brands").select("preview_code_hash").eq("organisation_id", code.organisation_id).eq("status", "published").maybeSingle();
  const hash = (gate.data as { preview_code_hash?: string | null } | null)?.preview_code_hash ?? null;
  if (hash && (!preview || await previewCodeHash(preview) !== hash)) return { brand: null, locked: true };
  return { brand: await publishedBrand(admin, code.organisation_id), locked: false };
}

/** Records the partner for someone not yet attributed. Never changes an attributed customer. */
export async function recordReferral(admin: SupabaseClient, userId: string, value: unknown) {
  const code = await activeCode(admin, value);
  if (!code) return { recorded: false as const, reason: "unknown_code" };
  // A partner's link is for new sign-ups only (owner report 22 Dec 2026: opening a partner link and then signing in
  // tied an existing account to that partner). An account that has finished set-up, or is more than 30 days old, is
  // never joined to a partner by a link; an admin can still move a customer, with a reason.
  if (!(await isNewSignUp(admin, userId))) return { recorded: false as const, reason: "existing_account" };
  const existing = await admin.from("partner_referrals").select("status,organisation_id,code_id").eq("user_id", userId).maybeSingle();
  if (existing.error) return { recorded: false as const, reason: "unavailable" };
  if (existing.data?.status === "attributed") return { recorded: false as const, reason: "already_attributed" };
  if (existing.data && existing.data.organisation_id === code.organisation_id && existing.data.code_id === code.id) return { recorded: true as const };
  const now = new Date().toISOString();
  const write = existing.data
    ? await admin.from("partner_referrals").update({ organisation_id: code.organisation_id, code_id: code.id, referred_at: now }).eq("user_id", userId).eq("status", "pending")
    : await admin.from("partner_referrals").insert({ user_id: userId, organisation_id: code.organisation_id, code_id: code.id, status: "pending", referred_at: now });
  if (write.error) return { recorded: false as const, reason: "unavailable" };
  await startOnPremiumOnly(admin, userId);
  return { recorded: true as const };
}

/**
 * Partner customers are paid (owner, 18 Dec 2026): someone who came by a partner's link has no free allowance.
 * Only the free plan's allowance changes; Premium, partner seats and stopped payments are left alone. Nothing saved
 * is hidden or removed. If there's no plan row yet, the database gives the same answer when it's created.
 */
export async function startOnPremiumOnly(admin: SupabaseClient, userId: string) {
  await admin.from("billing_profiles").update({ record_limit: 0, invitation_limit: 0, updated_at: new Date().toISOString() })
    .eq("user_id", userId).neq("account_plan", "premium").eq("plan_source", "manual");
}

/** The first paid subscription makes the partner link final. */
export async function lockReferralOnPayment(admin: SupabaseClient, userId: string) {
  await admin.from("partner_referrals").update({ status: "attributed", attributed_at: new Date().toISOString() }).eq("user_id", userId).eq("status", "pending");
}

export async function brandForUser(admin: SupabaseClient, userId: string) {
  const referral = await admin.from("partner_referrals").select("organisation_id").eq("user_id", userId).maybeSingle();
  if (referral.error || !referral.data) return null;
  return publishedBrand(admin, referral.data.organisation_id);
}

/** Admin only: move an attributed customer to another partner, with a reason (audited by the caller). */
export async function reassignCustomer(admin: SupabaseClient, userId: string, organisationId: string, adminUserId: string, reason: string) {
  const text = reason.trim();
  if (text.length < 5) throw new Error("Give a reason of at least 5 characters.");
  const update = await admin.from("partner_referrals").update({ organisation_id: organisationId, code_id: null, reassigned_at: new Date().toISOString(), reassigned_by: adminUserId, reassigned_reason: text.slice(0, 500) }).eq("user_id", userId);
  if (update.error) throw new Error("The customer couldn’t be moved.");
}

export type PartnerReportRow = { organisationId: string; name: string; pending: number; customers: number; paying: number; monthlyRevenue: number; monthlyCommission: number };

/** Per partner: customers, paying customers, monthly revenue after VAT and banded commission. Counts only. */
export async function partnerReport(admin: SupabaseClient): Promise<PartnerReportRow[]> {
  const [orgs, referrals] = await Promise.all([
    admin.from("enterprise_organisations").select("id,legal_name,trading_name").limit(500),
    admin.from("partner_referrals").select("user_id,organisation_id,status").limit(100000),
  ]);
  if (orgs.error || referrals.error) throw new Error("report_unavailable");
  const attributed = (referrals.data ?? []).filter((row) => row.status === "attributed");
  const ids = attributed.map((row) => row.user_id);
  const plans = new Map<string, number>();
  for (let index = 0; index < ids.length; index += 500) {
    const batch = await admin.from("billing_profiles").select("user_id,account_plan,plan_source,plan_status,monthly_charge").in("user_id", ids.slice(index, index + 500));
    if (batch.error) throw new Error("report_unavailable");
    for (const row of batch.data ?? []) {
      if (row.account_plan === "premium" && row.plan_source === "stripe" && ["active", "past_due"].includes(String(row.plan_status))) plans.set(row.user_id, Number(row.monthly_charge ?? 0));
    }
  }
  return (orgs.data ?? []).map((org) => {
    const mine = (referrals.data ?? []).filter((row) => row.organisation_id === org.id);
    const payingIds = mine.filter((row) => row.status === "attributed" && plans.has(row.user_id)).map((row) => row.user_id);
    // monthly_charge includes VAT; commission is on revenue after VAT.
    const revenue = payingIds.reduce((total, id) => total + (plans.get(id) ?? 0) / 1.2, 0);
    const perCustomer = payingIds.length ? revenue / payingIds.length : 0;
    return {
      organisationId: org.id, name: String(org.trading_name || org.legal_name),
      pending: mine.filter((row) => row.status === "pending").length,
      customers: mine.filter((row) => row.status === "attributed").length,
      paying: payingIds.length,
      monthlyRevenue: Math.round(revenue * 100) / 100,
      monthlyCommission: bandedCommission(payingIds.length, perCustomer),
    };
  }).filter((row) => row.pending || row.customers);
}
