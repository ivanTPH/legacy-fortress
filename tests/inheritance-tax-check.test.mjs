import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allowanceFor, buildIhtCheck, ihtSuggestion, residenceBandFor } from "../lib/vault/ihtCheck.ts";
import { buildNextSteps } from "../lib/readiness/nextSteps.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const gbp = (value) => `£${Math.round(value).toLocaleString("en-GB")}`;
const summary = ({ net, pensions = 0, home = true, joint = false, shareNet = net }) => ({
  currency: "GBP", notValued: [], staleCount: 0, otherCurrencyCount: 0, hasJoint: joint,
  totals: { assets: net, owed: 0, net, pensions, lifeCover: 0 },
  share: { assets: shareNet, owed: 0, net: shareNet, pensions },
  lines: home ? [{ id: "h", area: "property", ownership: "sole", counted: 300000 }] : [],
});
const BEFORE = new Date("2026-12-18T12:00:00Z");
const AFTER = new Date("2027-05-01T12:00:00Z");

test("allowances: £325,000, plus up to £175,000 for a home to children, tapered over £2 million", () => {
  assert.equal(allowanceFor(400000, { hasHome: true, homeToChildren: true }).allowance, 500000);
  assert.equal(allowanceFor(400000, { hasHome: true, homeToChildren: false }).allowance, 325000);
  assert.equal(allowanceFor(400000, { hasHome: false, homeToChildren: true }).allowance, 325000);
  assert.equal(residenceBandFor(2100000), 125000);
  assert.equal(residenceBandFor(2400000), 0);
});

test("over the threshold: a question, never a statement; rough tax at 40% on the part above", () => {
  const check = buildIhtCheck(summary({ net: 650000 }), { now: BEFORE });
  assert.equal(check.level, "over");
  assert.equal(check.over, 150000);
  assert.equal(check.roughTax, 60000);
  const text = ihtSuggestion(check, gbp);
  assert.equal(text, "Your estate looks to be about £650,000, which may be over the inheritance tax threshold. Have you thought about this?");
  assert.doesNotMatch(text, /will pay|you owe|is due/i);
});

test("under or close: no suggestion; pensions only count from 6 April 2027", () => {
  assert.equal(ihtSuggestion(buildIhtCheck(summary({ net: 300000 }), { now: BEFORE }), gbp), null);
  assert.equal(buildIhtCheck(summary({ net: 470000 }), { now: BEFORE }).level, "close");
  const before = buildIhtCheck(summary({ net: 700000, pensions: 300000 }), { now: BEFORE });
  assert.equal(before.estimate, 400000, "pensions left out before April 2027");
  assert.equal(before.level, "below");
  assert.equal(before.overOncePensionsCount, true);
  assert.match(ihtSuggestion(before, gbp), /^From April 2027 most pensions count towards inheritance tax\. With yours included, your estate looks to be about £700,000/);
  const after = buildIhtCheck(summary({ net: 700000, pensions: 300000 }), { now: AFTER });
  assert.equal(after.estimate, 700000);
  assert.equal(after.level, "over");
});

test("joint things count at your share", () => {
  const check = buildIhtCheck(summary({ net: 900000, joint: true, shareNet: 450000 }), { now: BEFORE });
  assert.equal(check.estimate, 450000);
  assert.equal(check.level, "close");
});

test("the Inbox suggestion: housekeeping, content-free email, opens the rough check", () => {
  const rows = [
    { id: "p", kind: "asset", section_key: "property", category_key: "property", title: "Home", value_minor: 60000000, currency_code: "GBP", status: "active", metadata_json: { valuation_date: "2026-11-01" } },
    { id: "b", kind: "asset", section_key: "finances", category_key: "bank", title: "Savings", value_minor: 20000000, currency_code: "GBP", status: "active", metadata_json: { valuation_date: "2026-11-01" } },
  ];
  const steps = buildNextSteps({ rows, willDocumentCount: 0, contacts: [], invitations: [], links: [], suggestions: [], nominations: [] }, {}, BEFORE);
  const step = steps.find((item) => item.key === "inheritance_tax_check");
  assert.ok(step, "estate of £800,000 with a home triggers the question");
  assert.equal(step.priority, "low");
  assert.equal(step.emailTitle, "A question about planning for your family");
  assert.doesNotMatch(step.emailTitle, /£|tax|estate/i);
  assert.equal(step.href, "/estate-summary#inheritance-tax");
  assert.match(read("lib/readiness/guidance.ts"), /inheritance_tax_check: \{ tier: "housekeeping"/);
});

test("the estate summary shows the rough check with GOV.UK links and a not-advice note", () => {
  const page = read("app/(app)/estate-summary/page.tsx");
  assert.match(page, /id="inheritance-tax"/);
  assert.match(page, /https:\/\/www\.gov\.uk\/inheritance-tax/);
  assert.match(page, /not tax advice/);
  assert.match(page, /never saved/);
});
