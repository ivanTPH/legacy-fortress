import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildRevenueMonth, payoutDate, parseMonth, rebateFor } from "../lib/admin/revenueReport.ts";
import { invoiceInterval, invoiceTaxPence, netPence } from "../lib/billing/ledger.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const COOP = "11111111-1111-1111-1111-111111111111";

test("owner's example: 10,000 accounts, 8,000 collected, 1,000 refused, 1,000 paused – rebate on what was collected", () => {
  const snapshot = [
    { organisation_id: COOP, plan_state: "paying", accounts: 8000 },
    { organisation_id: COOP, plan_state: "locked", accounts: 1000 },
    { organisation_id: COOP, plan_state: "paused", accounts: 1000 },
  ];
  const money = [{ organisation_id: COOP, payments: 8000, paying_customers: 8000, gross_pence: 8000 * 495, net_pence: 8000 * 413, refused: 1000, refunds: 0, refunded_gross_pence: 0, refunded_net_pence: 0 }];
  const report = buildRevenueMonth("2026-12", snapshot, money, new Map([[COOP, "Co-op"]]));
  const coop = report.channels.find((row) => row.key === COOP);
  assert.equal(coop.accounts, 10000);
  assert.equal(coop.netAfterRefundsPence, 8000 * 413);
  assert.equal(coop.rebatePence, Math.round(8000 * 413 * 0.2), "20% band below 20,000 paying customers");
  assert.match(coop.explanation, /^10,000 accounts: 8,000 payments collected \(£39,600\.00 including VAT\), 1,000 refused, 1,000 locked after payment stopped, 1,000 paused\./);
  assert.match(coop.explanation, /Rebate is on £33,040\.00 collected after VAT and refunds, from 8,000 paying customers: £6,608\.00\./);
  assert.equal(report.payoutDate, "2027-01-30", "30 days after the month ends");
});

test("refunds reduce the rebate; direct customers earn no rebate; bands apply only within each band", () => {
  const money = [
    { organisation_id: COOP, payments: 10, paying_customers: 10, gross_pence: 4950, net_pence: 4130, refused: 0, refunds: 2, refunded_gross_pence: 990, refunded_net_pence: 826 },
    { organisation_id: null, payments: 5, paying_customers: 5, gross_pence: 2475, net_pence: 2065, refused: 0, refunds: 0, refunded_gross_pence: 0, refunded_net_pence: 0 },
  ];
  const report = buildRevenueMonth("2026-11", [], money, new Map([[COOP, "Co-op"]]));
  assert.equal(report.channels[0].key, "direct");
  assert.equal(report.channels[0].rebatePence, 0);
  assert.equal(report.channels[1].netAfterRefundsPence, 3304);
  assert.equal(report.channels[1].rebatePence, Math.round(3304 * 0.2));
  assert.equal(report.totals.rebatePence, Math.round(3304 * 0.2));
  // 30,000 paying customers at 400p each: 20,000 × 20% + 10,000 × 25%.
  assert.equal(rebateFor(30000, 30000 * 400), Math.round(20000 * 400 * 0.2 + 10000 * 400 * 0.25));
  assert.equal(rebateFor(0, 1000), 0);
});

test("months and payout dates", () => {
  assert.equal(parseMonth("2026-12"), "2026-12");
  assert.equal(parseMonth("2026-13"), null);
  assert.equal(parseMonth(null, new Date("2027-02-03T00:00:00Z")), "2027-02");
  assert.equal(payoutDate("2027-02"), "2027-03-30");
});

test("ledger: VAT taken from Stripe where shown, otherwise prices include 20%; trial invoices skipped", () => {
  assert.equal(invoiceTaxPence({ tax: 83 }), 83);
  assert.equal(invoiceTaxPence({ total_taxes: [{ amount: 50 }, { amount: 33 }] }), 83);
  assert.equal(netPence(495, 83), 412);
  assert.equal(netPence(495, 0), 413);
  assert.equal(netPence(0, 0), 0);
  assert.equal(invoiceInterval({ lines: { data: [{ price: { recurring: { interval: "year" } } }] } }), "year");
  assert.equal(invoiceInterval({ lines: { data: [{ period: { start: 0, end: 31 * 86400 } }] } }), "month");
  const ledger = read("lib/billing/ledger.ts");
  assert.match(ledger, /if \(gross <= 0\) return \{ recorded: false \};/);
  assert.match(ledger, /onConflict: "id", ignoreDuplicates: true/, "a repeated Stripe event never counts twice");
});

test("webhook records after the plan is applied; the report is owner-level, audited and server-only", () => {
  const webhook = read("app/api/billing/webhook/route.ts");
  assert.ok(webhook.indexOf("applySubscription(admin, subscription)") < webhook.indexOf("recordInvoice(admin, \"paid\""));
  assert.match(webhook, /event\.type === "charge\.refunded"/);
  const route = read("app/api/internal/admin/revenue/route.ts");
  assert.match(route, /requireAdminCapability\(admin\.access, "admin_users:manage"\)/);
  assert.match(route, /action: "revenue_accounts_downloaded"/);
  const sql = read("supabase/migrations/20261218130000_billing_ledger_and_revenue_report.sql");
  assert.match(sql, /ALTER TABLE public\.billing_payments ENABLE ROW LEVEL SECURITY;\nREVOKE ALL ON public\.billing_payments FROM PUBLIC, anon, authenticated;/);
  for (const fn of ["lf_admin_account_partner(uuid)", "lf_admin_plan_snapshot(boolean)", "lf_admin_revenue_month(date, boolean)", "lf_admin_revenue_accounts(date, boolean)"]) {
    assert.ok(sql.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`), fn);
  }
  assert.doesNotMatch(sql, /CREATE POLICY|DROP |DELETE FROM|public\.(assets|records|documents)\b/);
});
