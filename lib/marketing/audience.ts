import type { SupabaseClient } from "@supabase/supabase-js";
import { isTestAccountEmail } from "../admin/operations.ts";
import { organisationMembers, ownersWithType, recordedTotalsByOwner, MIN_GROUP } from "../admin/analytics.ts";
import { ownerIds, ownersWithExecutor, ownersWithWill } from "../admin/userSegments.ts";
import { PERSONALISE_PURPOSE } from "./consent.ts";
import { isUatEnvironment } from "../environment/appEnvironment.ts";

/**
 * Offer audiences (owner, 5–6 Dec 2026). One answer per question, all answers must match ("no Will AND estate
 * over £1m"). Admin sees counts, never who. Anyone in an audience receives an offer only if they chose "Send me
 * offers"; answers that use Vault details also need "Use my Vault details to personalise offers". Test accounts,
 * and anyone sent an offer in the last 30 days, are left out.
 */
export const SEGMENT_QUESTIONS = {
  will: { label: "Will", vault: true, options: { any: "Any", has: "Has a Will", has_old: "Has a Will over 5 years old", none: "No Will" } },
  executor: { label: "Executor", vault: true, options: { any: "Any", named: "Executor named", none: "No executor named" } },
  // Funeral plan (owner, 8 Dec 2026): for funeral-plan partners such as Co-op.
  funeralPlan: { label: "Funeral plan", vault: true, options: { any: "Any", has: "Has a funeral plan", none: "No funeral plan" } },
  estate: { label: "Estate", vault: true, options: { any: "Any", under_250k: "Under £250k", over_250k: "Over £250k", over_500k: "Over £500k", over_1m: "Over £1m" } },
  plan: { label: "Plan", vault: false, options: { any: "Any", free: "Not subscribed", premium: "Premium" } },
  signedUp: { label: "Signed up", vault: false, options: { any: "Any time", "30d": "In the last 30 days", "12w": "In the last 12 weeks", over_1y: "Over a year ago" } },
  setUp: { label: "Set-up", vault: false, options: { any: "Any", done: "Finished", not_done: "Not finished" } },
} as const;
export const HAS_RECORDED = { bank: "a bank account", pensions: "a pension", investments: "an investment", insurance: "a policy", property: "property", funeral_wishes: "funeral wishes", pets: "a pet", charity_gifts: "a gift to charity" } as const;

type Questions = typeof SEGMENT_QUESTIONS;
export type SegmentDefinition = { organisationId: string | null; has: Array<keyof typeof HAS_RECORDED> } & { [K in keyof Questions]: keyof Questions[K]["options"] };

export const EMPTY_SEGMENT: SegmentDefinition = { organisationId: null, will: "any", executor: "any", funeralPlan: "any", estate: "any", plan: "any", signedUp: "any", setUp: "any", has: [] };

export function parseSegment(input: unknown): SegmentDefinition | null {
  const value = (input ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY_SEGMENT };
  out.organisationId = typeof value.organisationId === "string" && /^[0-9a-f-]{36}$/i.test(value.organisationId) ? value.organisationId : null;
  for (const [key, question] of Object.entries(SEGMENT_QUESTIONS)) {
    const answer = value[key] ?? "any";
    if (typeof answer !== "string" || !(answer in question.options)) return null;
    out[key] = answer;
  }
  const has = value.has ?? [];
  if (!Array.isArray(has) || has.length > 5 || !has.every((item) => typeof item === "string" && item in HAS_RECORDED)) return null;
  out.has = [...new Set(has)];
  return out as SegmentDefinition;
}

export function usesVaultDetails(segment: SegmentDefinition) {
  return segment.has.length > 0 || (Object.keys(SEGMENT_QUESTIONS) as Array<keyof Questions>).some((key) => SEGMENT_QUESTIONS[key].vault && segment[key] !== "any");
}

/** The audience read back in plain words: "People who have no Will AND have an estate over £1m". */
export function describeSegment(segment: SegmentDefinition, partnerName?: string | null) {
  const parts: string[] = [];
  const words: Record<string, Record<string, string>> = {
    will: { has: "have a Will", has_old: "have a Will over 5 years old", none: "have no Will" },
    executor: { named: "have an executor named", none: "have no executor named" },
    funeralPlan: { has: "have a funeral plan", none: "have no funeral plan" },
    estate: { under_250k: "have an estate under £250k", over_250k: "have an estate over £250k", over_500k: "have an estate over £500k", over_1m: "have an estate over £1m" },
    plan: { free: "aren't subscribed", premium: "are on Premium" },
    signedUp: { "30d": "signed up in the last 30 days", "12w": "signed up in the last 12 weeks", over_1y: "signed up over a year ago" },
    setUp: { done: "finished set-up", not_done: "haven't finished set-up" },
  };
  for (const key of Object.keys(words)) {
    const answer = String(segment[key as keyof Questions]);
    if (answer !== "any") parts.push(words[key][answer]);
  }
  for (const item of segment.has) parts.push(`have ${HAS_RECORDED[item]} recorded`);
  const who = partnerName ? `${partnerName} customers` : segment.organisationId ? "Partner customers" : "Direct customers";
  return parts.length ? `${who} who ${parts.join(" AND ")}` : partnerName ? `All ${partnerName} customers` : "All direct customers";
}

/**
 * Counts shown to Admin: below the minimum group size only "Fewer than 10"; otherwise rounded to the nearest 10
 * (security review, 6 Dec 2026: exact counts let two overlapping audiences be subtracted to reveal one person).
 */
export function displayCount(count: number) {
  if (count < MIN_GROUP) return { value: null, label: `Fewer than ${MIN_GROUP}` };
  const rounded = Math.round(count / 10) * 10;
  return { value: rounded, label: `about ${rounded.toLocaleString("en-GB")}` };
}

type Account = { id: string; email?: string | null; created_at?: string | null };
const DAY = 24 * 60 * 60 * 1000;
export const FREQUENCY_DAYS = 30;

/** Who is in the audience and who may receive an offer now. Server only. */
/**
 * On the TEST site only, test accounts are included so the whole flow can be tried (owner, 6 Dec 2026: every
 * TEST account is a test account). They are still never emailed: their addresses are not deliverable, so each
 * shows as "not sent". Everywhere else test accounts are left out.
 */
export function includeTestAccountsInOffers() {
  // Off whenever anything says production; on only when the app itself reports the TEST (UAT) environment.
  const markers = [process.env.APP_ENV, process.env.LEGACY_FORTRESS_ENV, process.env.VERCEL_ENV, process.env.NEXT_PUBLIC_APP_ENV].map((value) => String(value ?? "").trim().toLowerCase());
  if (markers.includes("production")) return false;
  return isUatEnvironment();
}

/** A partner's customers (members or people who joined through its link); or, with no partner, every partner's. */
async function customersOfPartners(client: SupabaseClient, organisationId: string | null) {
  const ids = new Set<string>();
  if (organisationId) for (const id of await organisationMembers(client, organisationId)) ids.add(id);
  else {
    const members = await client.from("enterprise_memberships").select("user_id").eq("membership_status", "active").limit(20000);
    for (const row of (members.data ?? []) as Array<{ user_id: string | null }>) if (row.user_id) ids.add(row.user_id);
  }
  let referrals = client.from("partner_referrals").select("user_id").limit(20000);
  if (organisationId) referrals = referrals.eq("organisation_id", organisationId);
  const referred = await referrals;
  for (const row of (referred.data ?? []) as Array<{ user_id: string }>) ids.add(row.user_id);
  return ids;
}

export async function resolveSegment(client: SupabaseClient, accounts: Account[], segment: SegmentDefinition, now = Date.now(), includeTests = includeTestAccountsInOffers()) {
  // Whose customers (owner, 11 Dec 2026): a partner's own customers, or direct customers only. A partner's
  // customers never get Legacy Fortress mail sent to everyone; they get campaigns in their partner's name.
  const partnerCustomers = await customersOfPartners(client, segment.organisationId);
  let pool = accounts.filter((account) => (includeTests || !isTestAccountEmail(account.email))
    && (segment.organisationId ? partnerCustomers.has(account.id) : !partnerCustomers.has(account.id)));
  const keep = (set: Set<string>, wanted = true) => { pool = pool.filter((account) => set.has(account.id) === wanted); };
  const created = (account: Account) => Date.parse(String(account.created_at ?? "")) || 0;

  if (segment.signedUp === "30d") pool = pool.filter((account) => created(account) >= now - 30 * DAY);
  if (segment.signedUp === "12w") pool = pool.filter((account) => created(account) >= now - 84 * DAY);
  if (segment.signedUp === "over_1y") pool = pool.filter((account) => created(account) > 0 && created(account) < now - 365 * DAY);
  if (segment.plan !== "any") keep(await ownerIds(client, "billing_profiles", "user_id", (query) => query.eq("account_plan", "premium")), segment.plan === "premium");
  if (segment.setUp !== "any") keep(await ownerIds(client, "user_onboarding_state", "user_id", (query) => query.eq("is_completed", true)), segment.setUp === "done");
  if (segment.will === "has" || segment.will === "none") keep(await ownersWithWill(client), segment.will === "has");
  if (segment.will === "has_old") {
    // Has a Will, and none of their Wills has been updated in the last five years.
    const threshold = new Date(now - 5 * 365 * DAY).toISOString();
    const [old, recent] = await Promise.all([ownersWithWill(client, threshold), ownersWithWill(client, undefined, threshold)]);
    pool = pool.filter((account) => old.has(account.id) && !recent.has(account.id));
  }
  if (segment.executor !== "any") keep(await ownersWithExecutor(client), segment.executor === "named");
  if (segment.funeralPlan !== "any") keep(await ownersWithType(client, "funeral_plan"), segment.funeralPlan === "has");
  for (const item of segment.has) keep(await ownersWithType(client, item));
  if (segment.estate !== "any") {
    const totals = await recordedTotalsByOwner(client, new Set(pool.map((account) => account.id)));
    const limit = segment.estate === "over_1m" ? 1_000_000_00 : segment.estate === "over_500k" ? 500_000_00 : 250_000_00;
    pool = pool.filter((account) => (segment.estate === "under_250k" ? (totals.get(account.id) ?? 0) < limit : (totals.get(account.id) ?? 0) >= limit));
  }

  const since = new Date(now - FREQUENCY_DAYS * DAY).toISOString();
  const [optedIn, suppressed, consents, recentlySent] = await Promise.all([
    ownerIds(client, "marketing_preferences", "user_id", (query) => query.eq("marketing_opt_in", true)),
    ownerIds(client, "marketing_suppressions", "user_id", (query) => query.eq("status", "active").in("channel", ["all", "email"])),
    usesVaultDetails(segment) ? latestConsentGiven(client) : Promise.resolve(null),
    ownerIds(client, "admin_offer_campaign_sends", "user_id", (query) => query.in("status", ["sent", "unsubscribed"]).gte("created_at", since)).catch(() => new Set<string>()),
  ]);
  const consenting = pool.filter((account) => optedIn.has(account.id) && !suppressed.has(account.id) && (!consents || consents.has(account.id)));
  const eligible = consenting.filter((account) => !recentlySent.has(account.id));
  return { audienceIds: pool.map((account) => account.id), consenting: consenting.length, eligible };
}

/** People whose latest "personalise offers" choice is "given" (read newest first, so a withdrawal always wins). */
async function latestConsentGiven(client: SupabaseClient) {
  const latest = new Map<string, string>();
  for (let from = 0; from < 2_000_000; from += 1000) {
    const res = await client.from("privacy_consents").select("user_id,status,captured_at,id").eq("purpose", PERSONALISE_PURPOSE)
      .order("captured_at", { ascending: false }).order("id", { ascending: false }).range(from, from + 999);
    if (res.error) throw new Error("consents could not be read");
    const rows = (res.data ?? []) as Array<{ user_id: string; status: string }>;
    for (const row of rows) if (!latest.has(row.user_id)) latest.set(row.user_id, row.status);
    if (rows.length < 1000) break;
  }
  return new Set([...latest.entries()].filter(([, status]) => status === "given").map(([id]) => id));
}
