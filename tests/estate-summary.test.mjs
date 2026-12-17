import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildEstateSummary, estateSheetRows } from "../lib/vault/estateSummary.ts";
import { buildCsv, buildXlsx, columnName, safeSheetName, sheetXml } from "../lib/vault/spreadsheet.ts";
import { planNextSteps, cardsExpiring } from "../lib/readiness/nextSteps.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-17T12:00:00Z");
const row = (id, section_key, category_key, metadata_json = {}, extra = {}) => ({ id, kind: "asset", section_key, category_key, title: id, status: "active", metadata_json, updated_at: "2026-06-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z", ...extra });

test("estate summary: full values in the headline, your share for inheritance tax beside, mortgages and debts off", () => {
  const summary = buildEstateSummary([
    row("Home", "property", "property", { estimated_value: 400000, ownership_type: "joint", mortgage_balance: 100000, mortgage_lender: "Northbank", valuation_date: "2026-03-01" }),
    row("Savings", "finances", "bank", { current_balance: 20000, account_type: "savings" }),
    row("Joint account", "finances", "bank", { current_balance: 6000, account_type: "joint_account" }),
    row("Work pension", "finances", "pensions", { estimated_value: 150000 }),
    row("Car loan", "finances", "debts", { outstanding_balance: 8000 }),
    row("Life policy", "finances", "insurance", { cover_amount: 250000 }),
    row("Old shares", "finances", "investments", { estimated_value: 10000, valuation_date: "2023-05-01" }),
    row("Netflix", "digital", "digital-assets", {}),
    row("Shop", "business", "business-interests", {}),
    row("Gas", "finances", "direct-debits", { payment_amount: 80 }),
  ], { now: NOW });
  // Headline, full values (owner, 17 Dec 2026): 400,000 + 20,000 + 6,000 + 150,000 + 10,000 = 586,000 owned;
  // 100,000 mortgage + 8,000 loan owed.
  assert.equal(summary.totals.assets, 586000);
  assert.equal(summary.totals.owed, 108000);
  assert.equal(summary.totals.net, 478000);
  // Your share, for inheritance tax: half the house, half the joint account, half the mortgage.
  assert.equal(summary.share.assets, 383000);
  assert.equal(summary.share.owed, 58000);
  assert.equal(summary.share.net, 325000);
  assert.equal(summary.totals.pensions, 150000);
  assert.equal(summary.totals.lifeCover, 250000);
  assert.equal(summary.hasJoint, true);
  assert.equal(summary.staleCount, 1, "the shares were valued over two years ago");
  assert.ok(summary.lines.some((line) => line.title === "Mortgage on Home" && line.area === "owed"));
  assert.deepEqual(summary.notValued.map((item) => item.title), ["Shop"], "a business with no value is mentioned; a digital account isn't");
  assert.ok(!summary.lines.some((line) => line.title === "Gas"), "direct debits aren't assets");
});

test("estate summary: a mortgage recorded as a debt isn't counted twice; a recorded share is used", () => {
  const summary = buildEstateSummary([
    row("Flat", "property", "property", { estimated_value: 300000, ownership_type: "tenants_in_common", ownership_share_percentage: 25, mortgage_balance: 120000, mortgage_lender: "Northbank" }),
    row("Mortgage", "finances", "debts", { outstanding_balance: 120000, debt_type: "mortgage" }, { provider_name: "Northbank" }),
  ], { now: NOW });
  assert.equal(summary.totals.assets, 300000);
  assert.equal(summary.share.assets, 75000, "a recorded 25% share is used");
  assert.equal(summary.totals.owed, 120000, "the debt record wins over the property's own mortgage field");
  assert.equal(summary.lines.filter((line) => /mortgage/i.test(line.title)).length, 1);
});

test("estate summary: things in another currency are listed but not added in", () => {
  const summary = buildEstateSummary([
    row("UK account", "finances", "bank", { current_balance: 1000 }),
    row("Cyprus flat", "property", "property", { estimated_value: 200000, currency_code: "EUR" }, { currency_code: "EUR" }),
  ], { now: NOW, currency: "GBP" });
  assert.equal(summary.totals.assets, 1000);
  assert.equal(summary.otherCurrencyCount, 1);
});

test("spreadsheets: a valid Excel file and a safe CSV, with no account numbers", () => {
  assert.equal(columnName(0), "A");
  assert.equal(columnName(27), "AB");
  assert.equal(safeSheetName("Records: 2026/27 [draft]", 0), "Records  2026 27  draft");
  const xml = sheetXml({ name: "Records", rows: [["Record", "Value"], ["Home & garden <1>", 200000]], money: [1] });
  assert.match(xml, /<c r="B2" s="2"><v>200000<\/v><\/c>/);
  assert.match(xml, /Home &amp; garden &lt;1&gt;/);
  const bytes = buildXlsx([{ name: "Summary", rows: [["a"]] }, { name: "Records", rows: [["b"]] }]);
  assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x04034b50);
  const asText = new TextDecoder().decode(bytes);
  for (const part of ["xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/styles.xml"]) assert.ok(asText.includes(part), part);
  const csv = buildCsv([["Record", "Value"], ["=HYPERLINK(\"x\")", 1.005], ["Smith, J", -50]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/, "a title can never run as a formula");
  assert.match(csv, /"Smith, J",-50/);
  const summary = buildEstateSummary([row("Current", "finances", "bank", { current_balance: 500, account_number: "12345678", sort_code: "10-20-30" })], { now: NOW });
  assert.doesNotMatch(JSON.stringify(estateSheetRows(summary)), /12345678|10-20-30/);
});

test("Inbox suggestions: old values and expiring cards are asked about gently", () => {
  const facts = (rows) => ({ rows, willDocumentCount: 0, contacts: [], invitations: [], links: [], suggestions: [], nominations: [] });
  const stale = planNextSteps(facts([row("Old shares", "finances", "investments", { estimated_value: 10000, valuation_date: "2023-05-01" })]), undefined, NOW).all;
  const values = stale.find((step) => step.key === "values_out_of_date");
  assert.ok(values);
  assert.match(values.title, /over two years ago\. Is it still about right\?$/);
  assert.equal(values.href, "/estate-summary");
  const cards = [row("Amex", "finances", "cards", { card_type: "credit_card", card_expiry: "01/27" }), row("Old", "finances", "cards", { card_expiry: "05/27" })];
  assert.deepEqual(cardsExpiring(cards, NOW).map((card) => card.id), ["Amex"]);
  const card = planNextSteps(facts(cards), undefined, NOW).all.find((step) => step.key === "card_expiry");
  assert.match(card.title, /expires at the end of January 2027\. When the new one arrives, update the last four digits\?$/);
  assert.match(read("lib/readiness/vaultFacts.ts"), /value_minor,currency_code/);
});

test("estate summary page: owner only, linked from Home, Finances and Settings", () => {
  const page = read("app/(app)/estate-summary/page.tsx");
  assert.match(page, /viewer\.mode !== "owner"/);
  assert.match(page, /isn&apos;t a valuation, or financial or tax advice/);
  assert.match(page, /Your share, for inheritance tax/);
  assert.doesNotMatch(page, /\.(insert|update|upsert|delete)\(/, "the page only reads");
  assert.match(read("app/(app)/components/dashboard/V3DashboardOverview.tsx"), /See the breakdown/);
  assert.match(read("app/(app)/finances/page.tsx"), /href="\/estate-summary"/);
  assert.match(read("lib/vault/familyPack.ts"), /href: "\/estate-summary"/);
});
