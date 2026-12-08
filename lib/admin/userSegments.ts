import type { SupabaseClient } from "@supabase/supabase-js";
import { weekStart } from "./activationFunnel.ts";

/**
 * Customer lists behind each Overview chart and tile (owner, 5 Dec 2026: "the sections should be clickable and take
 * you to the detail that can be actioned"). A segment only picks WHICH customers to list; the list shows the same
 * account facts as the normal customer list. Never record names, values or documents.
 */
export const SEGMENT_KEYS = [
  "today", "new7", "no_record", "not_invited", "not_set_up", "not_premium",
  "no_will", "no_executor", "incomplete", "active", "stale_will", "old_documents",
  "all", "has_executor", "set_up", "invited", "premium", "nominating", "joint_offering", "suggestions_waiting",
] as const;
const HAS_TYPES = ["wills", "bank", "pensions", "investments", "insurance", "property", "debts", "funeral_plan", "funeral_wishes", "personal_wishes", "charity_gifts", "pets"] as const;
export type SegmentKey = (typeof SEGMENT_KEYS)[number] | `week:${string}` | `has:${(typeof HAS_TYPES)[number]}`;

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const FIVE_YEARS = 5 * 365 * DAY;

export function parseSegment(value: string | null | undefined): SegmentKey | null {
  const text = String(value ?? "").trim();
  if ((SEGMENT_KEYS as readonly string[]).includes(text)) return text as SegmentKey;
  if (/^week:\d{4}-\d{2}-\d{2}$/.test(text)) return text as SegmentKey;
  if (text.startsWith("has:") && (HAS_TYPES as readonly string[]).includes(text.slice(4))) return text as SegmentKey;
  return null;
}

/** Plain words for the list heading. Counts and account facts only. */
export function segmentTitle(segment: SegmentKey, windowWeeks = 12): string {
  const period = windowWeeks === 52 ? "12 months" : windowWeeks === 26 ? "6 months" : `${windowWeeks} weeks`;
  if (segment.startsWith("week:")) {
    const date = new Date(`${segment.slice(5)}T00:00:00Z`);
    return `Signed up in the week of ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
  }
  const titles: Record<string, string> = {
    today: "Signed up today",
    new7: "Signed up in the last 7 days",
    no_record: `Signed up in the last ${period}, no record added yet`,
    not_invited: `Signed up in the last ${period}, nobody invited yet`,
    not_set_up: `Signed up in the last ${period}, set-up not finished`,
    not_premium: `Signed up in the last ${period}, not subscribed yet`,
    no_will: "Customers with no Will recorded",
    no_executor: "Customers with no executor named",
    incomplete: "Customers who haven't finished set-up",
    active: "Active customers",
    stale_will: "Customers whose Will record is over five years old",
    old_documents: "Customers with documents over five years old",
    all: "All customers",
    has_executor: "Customers with an executor named",
    set_up: "Customers who finished set-up",
    invited: "Customers who invited someone",
    premium: "Customers on Premium",
    nominating: "Customers sharing records after their death",
    joint_offering: "Customers who offered a joint copy",
    suggestions_waiting: "Customers with a suggested change to review",
  };
  if (segment.startsWith("has:")) {
    const names: Record<string, string> = { wills: "a Will", bank: "a bank account", pensions: "a pension", investments: "an investment", insurance: "a policy", property: "property", debts: "a loan or debt", funeral_plan: "a funeral plan", funeral_wishes: "funeral wishes", personal_wishes: "personal wishes", charity_gifts: "a gift to charity", pets: "a pet" };
    return `Customers with ${names[segment.slice(4)] ?? "this record type"} recorded`;
  }
  return titles[segment] ?? "Customers";
}

type Account = { id: string; created_at?: string | null };

/** Every owner id in a table that matches, paged so large projects are counted in full (not just 1,000 rows). */
export async function ownerIds(
  client: SupabaseClient,
  table: string,
  column: string,
  apply: (query: any) => any = (query) => query, // eslint-disable-line @typescript-eslint/no-explicit-any
): Promise<Set<string>> {
  const found = new Set<string>();
  for (let from = 0; from < 200_000; from += 1000) {
    const res = await apply(client.from(table).select(column)).range(from, from + 999);
    if (res.error) throw new Error(`${table} could not be read`);
    const rows = (res.data ?? []) as Array<Record<string, unknown>>;
    for (const row of rows) if (row[column]) found.add(String(row[column]));
    if (rows.length < 1000) break;
  }
  return found;
}

export async function ownersWithWill(client: SupabaseClient, olderThanIso?: string, newerThanIso?: string) {
  const narrow = (query: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    let base = query.eq("section_key", "legal").eq("category_key", "wills").neq("status", "archived");
    if (olderThanIso) base = base.lt("updated_at", olderThanIso);
    if (newerThanIso) base = base.gte("updated_at", newerThanIso);
    return base;
  };
  // Wills live in records since the Vault records move; older ones may still be assets.
  const [records, assets] = await Promise.all([ownerIds(client, "records", "owner_user_id", narrow), ownerIds(client, "assets", "owner_user_id", narrow)]);
  return new Set([...records, ...assets]);
}

export async function ownersWithExecutor(client: SupabaseClient) {
  const [contacts, links] = await Promise.all([
    ownerIds(client, "contacts", "owner_user_id", (query) => query.in("relationship", ["executor", "Executor"])),
    ownerIds(client, "record_links", "owner_user_id", (query) => query.ilike("role", "executor%")),
  ]);
  return new Set([...contacts, ...links]);
}

/** The customers in a segment, newest first. `accounts` is already filtered for test accounts. */
export async function segmentUserIds(client: SupabaseClient, segment: SegmentKey, accounts: Account[], now = Date.now(), windowWeeks = 12): Promise<string[]> {
  const created = (account: Account) => Date.parse(String(account.created_at ?? "")) || 0;
  const newest = [...accounts].sort((a, b) => created(b) - created(a));
  const pick = (test: (account: Account) => boolean) => newest.filter(test).map((account) => account.id);
  const recent = (account: Account) => created(account) >= now - windowWeeks * WEEK;
  const without = (set: Set<string>, scope: (account: Account) => boolean = () => true) => pick((account) => scope(account) && !set.has(account.id));

  const having = async (set: Promise<Set<string>>) => { const found = await set; return pick((account) => found.has(account.id)); };
  if (segment.startsWith("has:")) {
    const { ownersWithType } = await import("./analytics.ts");
    return having(ownersWithType(client, segment.slice(4) as never));
  }
  switch (segment) {
    case "all": return newest.map((account) => account.id);
    case "has_executor": return having(ownersWithExecutor(client));
    case "set_up": return having(ownerIds(client, "user_onboarding_state", "user_id", (query) => query.eq("is_completed", true)));
    case "invited": return having(ownerIds(client, "contact_invitations", "owner_user_id"));
    case "premium": return having(ownerIds(client, "billing_profiles", "user_id", (query) => query.eq("account_plan", "premium")));
    case "nominating": return having(ownerIds(client, "vault_nominations", "owner_user_id", (query) => query.eq("status", "active")));
    case "joint_offering": return having(ownerIds(client, "joint_record_copies", "owner_user_id", (query) => query.in("status", ["offered", "accepted"])));
    case "suggestions_waiting": return having(ownerIds(client, "record_suggestions", "owner_user_id", (query) => query.eq("status", "pending")));
    default: break;
  }
  if (segment.startsWith("week:")) return pick((account) => Boolean(account.created_at) && weekStart(String(account.created_at)) === segment.slice(5));
  switch (segment) {
    case "today": {
      const midnight = new Date(now); midnight.setUTCHours(0, 0, 0, 0);
      return pick((account) => created(account) >= midnight.getTime());
    }
    case "new7": return pick((account) => created(account) >= now - 7 * DAY);
    case "no_record": {
      const [records, assets] = await Promise.all([ownerIds(client, "records", "owner_user_id"), ownerIds(client, "assets", "owner_user_id", (query) => query.is("deleted_at", null))]);
      return without(new Set([...records, ...assets]), recent);
    }
    case "not_invited": return without(await ownerIds(client, "contact_invitations", "owner_user_id"), recent);
    case "not_set_up": return without(await ownerIds(client, "user_onboarding_state", "user_id", (query) => query.eq("is_completed", true)), recent);
    case "not_premium": return without(await ownerIds(client, "billing_profiles", "user_id", (query) => query.eq("account_plan", "premium")), recent);
    case "no_will": return without(await ownersWithWill(client));
    case "no_executor": return without(await ownersWithExecutor(client));
    case "incomplete": {
      // Same rule as the "Incomplete vaults" count: a profile not marked complete.
      const incomplete = await ownerIds(client, "user_profiles", "user_id", (query) => query.neq("onboarding_complete", true));
      return pick((account) => incomplete.has(account.id));
    }
    default: break;
  }
  if (segment === "active") {
    const active = await ownerIds(client, "user_profiles", "user_id", (query) => query.eq("account_status", "active"));
    return pick((account) => active.has(account.id));
  }
  if (segment === "stale_will") {
    const stale = await ownersWithWill(client, new Date(now - FIVE_YEARS).toISOString());
    return pick((account) => stale.has(account.id));
  }
  if (segment === "old_documents") {
    const old = await ownerIds(client, "documents", "owner_user_id", (query) => query.lt("updated_at", new Date(now - FIVE_YEARS).toISOString()));
    return pick((account) => old.has(account.id));
  }
  return [];
}
