import type { SupabaseClient } from "@supabase/supabase-js";
import { organisationDisplayName } from "./accountOrigins.ts";
import { ownerIds, ownersWithExecutor, ownersWithWill } from "./userSegments.ts";

/**
 * Admin analytics across all customers or one partner's members (owner, 5 Dec 2026). Counts only, and estate
 * values only as bands for a group of at least MIN_GROUP customers, never per customer. Every count except the
 * value bands opens a customer list (account facts only).
 */
export const MIN_GROUP = 10;
/** A value band with 1–4 people shows "fewer than 5", so no single customer's wealth band can be picked out. */
export const MIN_CELL = 5;

export const RECORD_TYPES = [
  { key: "wills", label: "Wills", section: "legal", category: "wills" },
  { key: "bank", label: "Bank accounts", section: "finances", category: "bank" },
  { key: "pensions", label: "Pensions", section: "finances", category: "pensions" },
  { key: "investments", label: "Investments", section: "finances", category: "investments" },
  { key: "insurance", label: "Policies", section: "finances", category: "insurance" },
  { key: "property", label: "Property", section: "property", category: null },
  { key: "debts", label: "Loans and debts", section: "finances", category: "debts" },
  // Funeral & wishes (owner, 8 Dec 2026). A funeral plan is an Insurance policy of type funeral_plan.
  { key: "funeral_plan", label: "Funeral plans", section: "finances", category: "insurance", policyType: "funeral_plan" },
  { key: "funeral_wishes", label: "Funeral wishes", section: "legal", category: "funeral-wishes" },
  { key: "personal_wishes", label: "Personal wishes", section: "personal", category: "wishes" },
  { key: "charity_gifts", label: "Gifts to charity", section: "personal", category: "charity-gifts" },
  { key: "pets", label: "Pets", section: "personal", category: "pets" },
] as const;
export type RecordTypeKey = (typeof RECORD_TYPES)[number]["key"];

export const VALUE_BANDS = [
  { key: "under_100k", label: "Under £100k", max: 100_000_00 },
  { key: "100k_250k", label: "£100k–£250k", max: 250_000_00 },
  { key: "250k_500k", label: "£250k–£500k", max: 500_000_00 },
  { key: "500k_1m", label: "£500k–£1m", max: 1_000_000_00 },
  { key: "over_1m", label: "Over £1m", max: Number.POSITIVE_INFINITY },
] as const;

type Narrow = (query: any) => any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function ownersWithType(client: SupabaseClient, type: RecordTypeKey): Promise<Set<string>> {
  if (type === "wills") return ownersWithWill(client);
  const spec: { section: string; category: string | null; policyType?: string } = RECORD_TYPES.find((item) => item.key === type)!;
  const narrow: Narrow = (query) => {
    const base = query.eq("section_key", spec.section).neq("status", "archived");
    return spec.category ? base.eq("category_key", spec.category) : base;
  };
  // Policy type is only filtered on in the database; only owner ids are read (counts, never details).
  const byType = (query: any, column: string) => (spec.policyType ? query.eq(`${column}->>policy_type`, spec.policyType) : query); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [records, assets] = await Promise.all([
    ownerIds(client, "records", "owner_user_id", (query) => byType(narrow(query), "metadata")),
    ownerIds(client, "assets", "owner_user_id", (query) => byType(narrow(query), "metadata_json").is("deleted_at", null)),
  ]);
  return new Set([...records, ...assets]);
}

export async function organisationMembers(client: SupabaseClient, organisationId: string): Promise<Set<string>> {
  return ownerIds(client, "enterprise_memberships", "user_id", (query) => query.eq("organisation_id", organisationId).eq("membership_status", "active"));
}

export async function listPartners(client: SupabaseClient) {
  const res = await client.from("enterprise_organisations").select("id,legal_name,trading_name,status").order("legal_name").limit(500);
  if (res.error) return [];
  return ((res.data ?? []) as Array<{ id: string; legal_name?: string | null; trading_name?: string | null; status?: string | null }>)
    .map((row) => ({ id: row.id, name: organisationDisplayName(row), status: row.status ?? null }));
}

/**
 * Banded estate values: per customer, the total of recorded values (debts subtracted); only band counts leave.
 * Security review (6 Dec 2026): counts are rounded to the nearest 5 (1–4 shown as "Fewer than 5") and the group
 * size to the nearest 10, so a hidden band can't be worked out by subtraction; the typical band is left out
 * when its own band is hidden.
 */
export const roundTo = (value: number, step: number) => Math.round(value / step) * step;
export function bandValues(totalsMinor: number[]) {
  if (totalsMinor.length < MIN_GROUP) return null;
  const counts = VALUE_BANDS.map((band) => ({ key: band.key, label: band.label, count: 0 }));
  for (const total of totalsMinor) {
    const index = VALUE_BANDS.findIndex((band) => total < band.max);
    counts[index === -1 ? counts.length - 1 : index].count += 1;
  }
  const shown = counts.map((band) => ({ ...band, count: band.count > 0 && band.count < MIN_CELL ? null : roundTo(band.count, 5) }));
  const sorted = [...totalsMinor].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const medianIndex = Math.max(0, VALUE_BANDS.findIndex((band) => median < band.max));
  const typicalBand = shown[medianIndex]?.count === null ? null : VALUE_BANDS[medianIndex].label;
  return { customers: roundTo(totalsMinor.length, 10), bands: shown, typicalBand, rounded: true as const };
}

/** Per-customer totals of recorded values (debts taken off). Server only: never returned to a screen. */
export async function recordedTotalsByOwner(client: SupabaseClient, customers: Set<string>) {
  const totals = new Map<string, number>();
  for (const table of ["records", "assets"] as const) {
    for (let from = 0; from < 200_000; from += 1000) {
      let query = client.from(table).select("owner_user_id,category_key,value_minor").not("value_minor", "is", null).neq("status", "archived");
      if (table === "assets") query = query.is("deleted_at", null);
      const res = await query.range(from, from + 999);
      if (res.error) throw new Error(`${table} values could not be read`);
      const rows = (res.data ?? []) as Array<{ owner_user_id: string; category_key: string | null; value_minor: number | string | null }>;
      for (const row of rows) {
        if (!customers.has(row.owner_user_id)) continue;
        const value = Number(row.value_minor) || 0;
        totals.set(row.owner_user_id, (totals.get(row.owner_user_id) ?? 0) + (row.category_key === "debts" ? -value : value));
      }
      if (rows.length < 1000) break;
    }
  }
  return totals;
}

export type AdminAnalytics = {
  scope: { organisationId: string | null; customers: number };
  partners: Array<{ id: string; name: string; status: string | null }>;
  activity: { setUp: number; withExecutor: number; invited: number; premium: number };
  types: Array<{ key: RecordTypeKey; label: string; customers: number }>;
  sharing: { nominating: number; jointOffered: number; jointAccepted: number; suggestionsWaiting: number; attorneyWaiting: number; attorneyObjected: number; authoritiesInEffect: number };
  values: ReturnType<typeof bandValues>;
  minGroup: number;
  campaignsAwaitingApproval: number;
};

export async function loadAdminAnalytics(client: SupabaseClient, accounts: Array<{ id: string }>, organisationId: string | null): Promise<AdminAnalytics> {
  const members = organisationId ? await organisationMembers(client, organisationId) : null;
  const customers = new Set(accounts.map((account) => account.id).filter((id) => !members || members.has(id)));
  const within = (set: Set<string>) => [...set].filter((id) => customers.has(id)).length;
  const countRows = async (table: string, narrow: Narrow) => {
    let found = 0;
    for (let from = 0; from < 200_000; from += 1000) {
      const res = await narrow(client.from(table).select("owner_user_id")).range(from, from + 999);
      if (res.error) return 0;
      const rows = (res.data ?? []) as Array<{ owner_user_id: string }>;
      found += rows.filter((row) => customers.has(row.owner_user_id)).length;
      if (rows.length < 1000) break;
    }
    return found;
  };
  const [partners, setUp, executor, invited, premium, typeSets, nominating, jointOffered, jointAccepted, suggestionsWaiting, attorneyWaiting, attorneyObjected, authoritiesInEffect, totals] = await Promise.all([
    listPartners(client),
    ownerIds(client, "user_onboarding_state", "user_id", (query) => query.eq("is_completed", true)),
    ownersWithExecutor(client),
    ownerIds(client, "contact_invitations", "owner_user_id"),
    ownerIds(client, "billing_profiles", "user_id", (query) => query.eq("account_plan", "premium")),
    Promise.all(RECORD_TYPES.map((type) => ownersWithType(client, type.key))),
    ownerIds(client, "vault_nominations", "owner_user_id", (query) => query.eq("status", "active")),
    countRows("joint_record_copies", (query) => query.eq("status", "offered")),
    countRows("joint_record_copies", (query) => query.eq("status", "accepted")),
    countRows("record_suggestions", (query) => query.eq("status", "pending")),
    countRows("legal_authority_use_requests", (query) => query.eq("status", "submitted")),
    countRows("legal_authority_use_requests", (query) => query.eq("status", "objected")),
    countRows("legal_authorities", (query) => query.eq("status", "confirmed").not("activated_at", "is", null)),
    recordedTotalsByOwner(client, customers).then((totals) => [...totals.values()]).catch(() => [] as number[]),
  ]);
  const awaiting = await client.from("admin_offer_campaigns").select("id", { count: "exact", head: true }).eq("status", "awaiting_approval");
  return {
    scope: { organisationId, customers: customers.size },
    partners,
    activity: { setUp: within(setUp), withExecutor: within(executor), invited: within(invited), premium: within(premium) },
    types: RECORD_TYPES.map((type, index) => ({ key: type.key, label: type.label, customers: within(typeSets[index]) })),
    sharing: { nominating: within(nominating), jointOffered, jointAccepted, suggestionsWaiting, attorneyWaiting, attorneyObjected, authoritiesInEffect },
    values: bandValues(totals),
    minGroup: MIN_GROUP,
    campaignsAwaitingApproval: awaiting.error ? 0 : Number(awaiting.count ?? 0),
  };
}
