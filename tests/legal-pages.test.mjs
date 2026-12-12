import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const terms = readFileSync(new URL("../public/site/terms.html", import.meta.url), "utf8");
const privacy = readFileSync(new URL("../public/site/privacy.html", import.meta.url), "utf8");
const config = readFileSync(new URL("../next.config.ts", import.meta.url), "utf8");
const prices = readFileSync(new URL("../lib/billing/prices.ts", import.meta.url), "utf8");

test("legal pages: /terms and /privacy exist, are public and clearly marked as drafts (12 Dec 2026)", () => {
  assert.match(config, /"privacy", "terms"/, "served as public website pages");
  for (const page of [terms, privacy]) {
    assert.match(page, /Draft for legal review/);
    assert.match(page, /class="lf-legal-fill"/, "details still to confirm are highlighted");
  }
});

test("privacy policy covers what UK GDPR, DUAA 2025 and the ICO require", () => {
  for (const must of [/controller/, /lawful basis/i, /special category/i, /explicit consent/, /How long we keep it/, /Your rights/, /Withdraw consent/, /ico\.org\.uk\/make-a-complaint/, /tell us first/, /strictly necessary/, /18 or over/, /never the contents of your records/, /Resend/, /Stripe/]) {
    assert.match(privacy, must, String(must));
  }
  assert.match(privacy, /never leaves your device/, "Face ID stays on the device");
});

test("terms cover consumer cancellation, renewals, lapse, access rules and not-advice", () => {
  for (const key of ["month", "year"]) {
    const label = prices.match(new RegExp(`${key}: "([^"]+)"`))[1];
    assert.ok(terms.includes(label), `terms show the current price: ${label}`);
  }
  for (const must of [/14 days/, /renews automatically/, /reminder before each renewal/, /Consumer Rights Act 2015/, /is paused/, /doesn’t, by itself, give anyone access/, /not legal, financial or tax advice/i, /is not a Will/, /registered lasting power of attorney/, /England and Wales/]) {
    assert.match(terms, must, String(must));
  }
});
