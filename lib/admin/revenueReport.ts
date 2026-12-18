import type { SupabaseClient } from "@supabase/supabase-js";
import { bandedCommission } from "../partners/branding.ts";

/**
 * Monthly plans, revenue and partner rebates (owner, 18 Dec 2026). Rebates are on what was actually collected in
 * the month after refunds: refused payments and refunds reduce them, and the report says why. Partners are paid
 * 30 days after the month's collections. Counts and money only; the download adds account emails.
 */
export type PlanState = "paying" | "trial" | "partner_seat" | "complimentary" | "locked" | "paused" | "free";
export type ChannelKey = "direct" | string;  // "direct" or a partner organisation id

export type ChannelMonth = {
  key: ChannelKey; name: string;
  plans: Record<PlanState, number>; accounts: number;
  payments: number; payingCustomers: number; grossPence: number; netPence: number;
  refused: number; refunds: number; refundedGrossPence: number; refundedNetPence: number;
  netAfterRefundsPence: number; rebatePence: number; explanation: string;
};

export type RevenueMonth = {
  month: string; payoutDate: string; channels: ChannelMonth[]; totals: Omit<ChannelMonth, "key" | "name" | "explanation">;
  tiersNote: string;
};

const STATES: PlanState[] = ["paying", "trial", "partner_seat", "complimentary", "locked", "paused", "free"];
const emptyPlans = () => Object.fromEntries(STATES.map((state) => [state, 0])) as Record<PlanState, number>;

export function parseMonth(value: string | null | undefined, now = new Date()) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value ?? ""));
  const year = match ? Number(match[1]) : now.getUTCFullYear();
  const month = match ? Number(match[2]) : now.getUTCMonth() + 1;
  if (month < 1 || month > 12 || year < 2020 || year > 2100) return null;
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Partners are paid 30 days after the month's collections: the last day of the month plus 30 days. */
export function payoutDate(month: string) {
  const [year, mon] = month.split("-").map(Number);
  const end = new Date(Date.UTC(year, mon, 0));
  return new Date(end.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export const pounds = (pence: number) => `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const n = (value: number) => value.toLocaleString("en-GB");

/** Plain English, e.g. "10,000 accounts: 8,000 payments collected (£39,600.00), 1,000 refused, 1,000 paused." */
export function explain(row: Omit<ChannelMonth, "explanation">, isPartner: boolean) {
  const parts = [`${n(row.accounts)} account${row.accounts === 1 ? "" : "s"}`];
  const money = [`${n(row.payments)} payment${row.payments === 1 ? "" : "s"} collected (${pounds(row.grossPence)} including VAT)`];
  if (row.refused) money.push(`${n(row.refused)} refused`);
  if (row.refunds) money.push(`${n(row.refunds)} refunded (${pounds(row.refundedGrossPence)})`);
  const states: string[] = [];
  if (row.plans.locked) states.push(`${n(row.plans.locked)} locked after payment stopped`);
  if (row.plans.paused) states.push(`${n(row.plans.paused)} paused`);
  if (row.plans.trial) states.push(`${n(row.plans.trial)} on the free trial`);
  if (row.plans.partner_seat) states.push(`${n(row.plans.partner_seat)} on a partner licence (invoiced to the partner, no rebate)`);
  const tail = isPartner
    ? ` Rebate is on ${pounds(row.netAfterRefundsPence)} collected after VAT and refunds, from ${n(row.payingCustomers)} paying customer${row.payingCustomers === 1 ? "" : "s"}: ${pounds(row.rebatePence)}.`
    : ` Revenue after VAT and refunds: ${pounds(row.netAfterRefundsPence)}.`;
  return `${parts.join("")}: ${[...money, ...states].join(", ")}.${tail}`;
}

/** Rebate on actual collections after refunds, on the banded rates, by paying customers that month. */
export function rebateFor(payingCustomers: number, netAfterRefundsPence: number) {
  if (payingCustomers <= 0 || netAfterRefundsPence <= 0) return 0;
  return Math.round(bandedCommission(payingCustomers, netAfterRefundsPence / payingCustomers));
}

type SnapshotRow = { organisation_id: string | null; plan_state: PlanState; accounts: number };
type MonthRow = {
  organisation_id: string | null; payments: number; paying_customers: number; gross_pence: number; net_pence: number;
  refused: number; refunds: number; refunded_gross_pence: number; refunded_net_pence: number;
};

export function buildRevenueMonth(month: string, snapshot: SnapshotRow[], money: MonthRow[], names: Map<string, string>): RevenueMonth {
  const byKey = new Map<ChannelKey, Omit<ChannelMonth, "explanation">>();
  const get = (organisationId: string | null) => {
    const key = organisationId ?? "direct";
    if (!byKey.has(key)) {
      byKey.set(key, {
        key, name: organisationId ? names.get(organisationId) ?? "Partner (name not found)" : "Legacy Fortress (direct)",
        plans: emptyPlans(), accounts: 0, payments: 0, payingCustomers: 0, grossPence: 0, netPence: 0,
        refused: 0, refunds: 0, refundedGrossPence: 0, refundedNetPence: 0, netAfterRefundsPence: 0, rebatePence: 0,
      });
    }
    return byKey.get(key)!;
  };
  for (const row of snapshot) {
    const channel = get(row.organisation_id);
    const state = STATES.includes(row.plan_state) ? row.plan_state : "free";
    channel.plans[state] += Number(row.accounts);
    channel.accounts += Number(row.accounts);
  }
  for (const row of money) {
    const channel = get(row.organisation_id);
    channel.payments += Number(row.payments); channel.payingCustomers += Number(row.paying_customers);
    channel.grossPence += Number(row.gross_pence); channel.netPence += Number(row.net_pence);
    channel.refused += Number(row.refused); channel.refunds += Number(row.refunds);
    channel.refundedGrossPence += Number(row.refunded_gross_pence); channel.refundedNetPence += Number(row.refunded_net_pence);
  }
  const channels: ChannelMonth[] = [...byKey.values()].map((row) => {
    row.netAfterRefundsPence = Math.max(0, row.netPence - row.refundedNetPence);
    row.rebatePence = row.key === "direct" ? 0 : rebateFor(row.payingCustomers, row.netAfterRefundsPence);
    return { ...row, explanation: explain(row, row.key !== "direct") };
  }).sort((a, b) => (a.key === "direct" ? -1 : b.key === "direct" ? 1 : a.name.localeCompare(b.name)));
  const totals = channels.reduce((sum, row) => {
    for (const state of STATES) sum.plans[state] += row.plans[state];
    sum.accounts += row.accounts; sum.payments += row.payments; sum.payingCustomers += row.payingCustomers;
    sum.grossPence += row.grossPence; sum.netPence += row.netPence; sum.refused += row.refused; sum.refunds += row.refunds;
    sum.refundedGrossPence += row.refundedGrossPence; sum.refundedNetPence += row.refundedNetPence;
    sum.netAfterRefundsPence += row.netAfterRefundsPence; sum.rebatePence += row.rebatePence;
    return sum;
  }, { plans: emptyPlans(), accounts: 0, payments: 0, payingCustomers: 0, grossPence: 0, netPence: 0, refused: 0, refunds: 0, refundedGrossPence: 0, refundedNetPence: 0, netAfterRefundsPence: 0, rebatePence: 0 });
  return {
    month, payoutDate: payoutDate(month), channels, totals,
    tiersNote: "Rebates use the bands: 20% on the first 20,000 paying customers, then 25%, 30%, 35%, 40%, and 50% above 100,000. Each rate applies only to the customers within its band.",
  };
}

export async function loadRevenueMonth(admin: SupabaseClient, month: string, includeTests = false) {
  const [snapshot, money, orgs] = await Promise.all([
    admin.rpc("lf_admin_plan_snapshot", { p_include_tests: includeTests }),
    admin.rpc("lf_admin_revenue_month", { p_month: `${month}-01`, p_include_tests: includeTests }),
    admin.from("enterprise_organisations").select("id,legal_name,trading_name").limit(1000),
  ]);
  if (snapshot.error || money.error) throw new Error("revenue_report_unavailable");
  const names = new Map(((orgs.data ?? []) as Array<{ id: string; legal_name: string | null; trading_name: string | null }>).map((org) => [org.id, String(org.trading_name || org.legal_name || "Partner")]));
  return buildRevenueMonth(month, (snapshot.data ?? []) as SnapshotRow[], (money.data ?? []) as MonthRow[], names);
}

export type RevenueAccountRow = { email: string; belongsTo: string; plan: string; paid: string; afterVatAndRefunds: string; refunded: string; refused: number };

export async function loadRevenueAccounts(admin: SupabaseClient, month: string, includeTests = false): Promise<RevenueAccountRow[]> {
  const [rows, orgs] = await Promise.all([
    admin.rpc("lf_admin_revenue_accounts", { p_month: `${month}-01`, p_include_tests: includeTests }),
    admin.from("enterprise_organisations").select("id,legal_name,trading_name").limit(1000),
  ]);
  if (rows.error) throw new Error("revenue_report_unavailable");
  const names = new Map(((orgs.data ?? []) as Array<{ id: string; legal_name: string | null; trading_name: string | null }>).map((org) => [org.id, String(org.trading_name || org.legal_name || "Partner")]));
  const label: Record<string, string> = { paying: "Premium", trial: "Free trial", locked: "Locked (payment stopped)", paused: "Paused", free: "No subscription" };
  return ((rows.data ?? []) as Array<{ email: string; organisation_id: string | null; paid_pence: number; net_pence: number; refunded_pence: number; refused: number; plan_state: string }>).map((row) => ({
    email: row.email, belongsTo: row.organisation_id ? names.get(row.organisation_id) ?? "Partner" : "Legacy Fortress (direct)",
    plan: label[row.plan_state] ?? row.plan_state, paid: pounds(Number(row.paid_pence)), afterVatAndRefunds: pounds(Number(row.net_pence)),
    refunded: pounds(Number(row.refunded_pence)), refused: Number(row.refused),
  }));
}
