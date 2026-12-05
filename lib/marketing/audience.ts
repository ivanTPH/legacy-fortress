import type { SupabaseClient } from "@supabase/supabase-js";
import { isTestAccountEmail } from "../admin/operations.ts";
import { organisationMembers, ownersWithType, recordedTotalsByOwner, MIN_GROUP } from "../admin/analytics.ts";
import { ownerIds, ownersWithExecutor, ownersWithWill } from "../admin/userSegments.ts";
import { PERSONALISE_PURPOSE } from "./consent.ts";

/**
 * Offer audiences (owner, 5 Dec 2026). Fixed filters only; Admin sees counts, never who. Anyone in an audience
 * receives an offer only if they said "Send me offers"; filters that use Vault details also need "Use my Vault
 * details to personalise offers". Test accounts and active marketing objections are always left out.
 */
export const AUDIENCE_FILTERS = [
  { key: "new_12w", label: "Signed up in the last 12 weeks", vault: false },
  { key: "free_plan", label: "On the free plan", vault: false },
  { key: "premium", label: "On Premium", vault: false },
  { key: "set_up", label: "Finished set-up", vault: false },
  { key: "not_set_up", label: "Haven't finished set-up", vault: false },
  { key: "no_will", label: "No Will recorded", vault: true },
  { key: "has_will", label: "Has a Will recorded", vault: true },
  { key: "no_executor", label: "No executor named", vault: true },
  { key: "has:bank", label: "Has a bank account recorded", vault: true },
  { key: "has:pensions", label: "Has a pension recorded", vault: true },
  { key: "has:investments", label: "Has an investment recorded", vault: true },
  { key: "has:insurance", label: "Has a policy recorded", vault: true },
  { key: "has:property", label: "Has property recorded", vault: true },
  { key: "value_under_250k", label: "Estate under £250k", vault: true },
  { key: "value_over_250k", label: "Estate over £250k", vault: true },
  { key: "value_over_500k", label: "Estate over £500k", vault: true },
  { key: "value_over_1m", label: "Estate over £1m", vault: true },
] as const;
export type AudienceFilterKey = (typeof AUDIENCE_FILTERS)[number]["key"];
export type AudienceDefinition = { organisationId: string | null; filters: AudienceFilterKey[] };

export function parseAudience(input: unknown): AudienceDefinition | null {
  const value = (input ?? {}) as { organisationId?: unknown; filters?: unknown };
  const organisationId = typeof value.organisationId === "string" && /^[0-9a-f-]{36}$/i.test(value.organisationId) ? value.organisationId : null;
  if (!Array.isArray(value.filters) || value.filters.length > 8) return null;
  const known = new Set<string>(AUDIENCE_FILTERS.map((filter) => filter.key));
  if (!value.filters.every((key) => typeof key === "string" && known.has(key))) return null;
  return { organisationId, filters: [...new Set(value.filters as AudienceFilterKey[])] };
}

export function usesVaultDetails(definition: AudienceDefinition) {
  return definition.filters.some((key) => AUDIENCE_FILTERS.find((filter) => filter.key === key)?.vault);
}

/** Counts shown to Admin: below the minimum group size only "fewer than 10", and no sending. */
export function displayCount(count: number) {
  return count < MIN_GROUP ? { value: null, label: `Fewer than ${MIN_GROUP}` } : { value: count, label: count.toLocaleString("en-GB") };
}

type Account = { id: string; email?: string | null; created_at?: string | null };
const WEEK = 7 * 24 * 60 * 60 * 1000;

/** Who is in the audience and who may receive offers. Server only. */
export async function resolveAudience(client: SupabaseClient, accounts: Account[], definition: AudienceDefinition, now = Date.now()) {
  const members = definition.organisationId ? await organisationMembers(client, definition.organisationId) : null;
  let pool = accounts.filter((account) => !isTestAccountEmail(account.email) && (!members || members.has(account.id)));
  const keep = (set: Set<string>, wanted = true) => { pool = pool.filter((account) => set.has(account.id) === wanted); };
  let totals: Map<string, number> | null = null;
  for (const key of definition.filters) {
    if (key === "new_12w") pool = pool.filter((account) => (Date.parse(String(account.created_at ?? "")) || 0) >= now - 12 * WEEK);
    else if (key === "free_plan" || key === "premium") keep(await ownerIds(client, "billing_profiles", "user_id", (query) => query.eq("account_plan", "premium")), key === "premium");
    else if (key === "set_up" || key === "not_set_up") keep(await ownerIds(client, "user_onboarding_state", "user_id", (query) => query.eq("is_completed", true)), key === "set_up");
    else if (key === "no_will" || key === "has_will") keep(await ownersWithWill(client), key === "has_will");
    else if (key === "no_executor") keep(await ownersWithExecutor(client), false);
    else if (key.startsWith("has:")) keep(await ownersWithType(client, key.slice(4) as never));
    else if (key.startsWith("value_")) {
      totals ??= await recordedTotalsByOwner(client, new Set(pool.map((account) => account.id)));
      const limit = key === "value_over_1m" ? 1_000_000_00 : key === "value_over_500k" ? 500_000_00 : 250_000_00;
      const map = totals;
      pool = pool.filter((account) => (key === "value_under_250k" ? (map.get(account.id) ?? 0) < limit : (map.get(account.id) ?? 0) >= limit));
    }
  }
  const ids = new Set(pool.map((account) => account.id));
  const [optedIn, suppressed, consents] = await Promise.all([
    ownerIds(client, "marketing_preferences", "user_id", (query) => query.eq("marketing_opt_in", true)),
    ownerIds(client, "marketing_suppressions", "user_id", (query) => query.eq("status", "active").in("channel", ["all", "email"])),
    usesVaultDetails(definition) ? latestConsentGiven(client) : Promise.resolve(null),
  ]);
  const eligible = pool.filter((account) => optedIn.has(account.id) && !suppressed.has(account.id) && (!consents || consents.has(account.id)));
  return { audienceIds: [...ids], eligible };
}

/** People whose latest "personalise offers" choice is "given". */
async function latestConsentGiven(client: SupabaseClient) {
  const latest = new Map<string, string>();
  for (let from = 0; from < 200_000; from += 1000) {
    const res = await client.from("privacy_consents").select("user_id,status,captured_at").eq("purpose", PERSONALISE_PURPOSE).order("captured_at", { ascending: true }).range(from, from + 999);
    if (res.error) throw new Error("consents could not be read");
    const rows = (res.data ?? []) as Array<{ user_id: string; status: string }>;
    for (const row of rows) latest.set(row.user_id, row.status);
    if (rows.length < 1000) break;
  }
  return new Set([...latest.entries()].filter(([, status]) => status === "given").map(([id]) => id));
}
