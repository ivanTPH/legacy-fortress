import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSegment, usesVaultDetails, describeSegment, displayCount, EMPTY_SEGMENT } from "../lib/marketing/audience.ts";
import { linkAllowed, parseCampaignInput, renderOfferEmail, reportCount } from "../lib/marketing/campaigns.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("audiences: one answer per question, all must match, read back in plain words", () => {
  const segment = parseSegment({ will: "none", estate: "over_1m" });
  assert.equal(describeSegment(segment), "Direct customers who have no Will AND have an estate over £1m");
  assert.equal(describeSegment(parseSegment({ will: "has_old" }), "Acme"), "Acme customers who have a Will over 5 years old");
  assert.equal(describeSegment(EMPTY_SEGMENT), "All direct customers");
  assert.equal(parseSegment({ will: "maybe" }), null);
  assert.equal(parseSegment({ has: ["passwords"] }), null);
  assert.equal(usesVaultDetails(parseSegment({ plan: "premium", setUp: "done" })), false);
  assert.equal(usesVaultDetails(parseSegment({ estate: "over_250k" })), true);
  assert.equal(usesVaultDetails(parseSegment({ has: ["bank"] })), true);
  assert.deepEqual(displayCount(9), { value: null, label: "Fewer than 10" });
  assert.equal(reportCount(3), "Fewer than 5");
  assert.equal(reportCount(0), "0");
  assert.equal(reportCount(12), "12");
});

test("links only to the provider's own website over https", () => {
  assert.equal(linkAllowed("https://wills.example.com/offer", "wills.example.com"), true);
  assert.equal(linkAllowed("https://www.wills.example.com/", "wills.example.com"), true);
  assert.equal(linkAllowed("https://book.wills.example.com/", "wills.example.com"), false, "exact host only");
  assert.equal(linkAllowed("http://wills.example.com/", "wills.example.com"), false);
  assert.equal(linkAllowed("https://wills.example.com.evil.test/", "wills.example.com"), false);
  assert.equal(linkAllowed("https://user:pw@wills.example.com/", "wills.example.com"), false);
  const bad = parseCampaignInput({ name: "n", subject: "s", body: "b", providerId: "00000000-0000-0000-0000-000000000001", segment: {}, offerCode: "bad code!" });
  assert.match(bad, /Offer codes/);
});

test("offer emails: escaped words, picture, See the offer button, unsubscribe and one-click header", () => {
  const email = renderOfferEmail({ subject: "Hello", heading: "Hi", body: "Line <b>one</b>\n\nTwo", imageUrl: "https://img.test/a.png", logoUrl: null, providerName: "Will Co", offerPageUrl: "https://lf.test/offers/x", links: [{ label: "Book", href: "https://lf.test/o/y" }], unsubscribeUrl: "https://lf.test/u?token=abc", settingsUrl: "https://lf.test/s" });
  assert.match(email.html, /Line &lt;b&gt;one&lt;\/b&gt;/);
  assert.match(email.html, /See the offer/);
  assert.match(email.html, /https:\/\/lf\.test\/o\/y/);
  assert.match(email.text, /Unsubscribe: https:\/\/lf\.test\/u\?token=abc/);
  assert.equal(email.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
});

test("consent: two choices off by default; Vault answers need both; test accounts and 30-day repeats left out", () => {
  const page = read("app/(app)/account/marketing-preference/page.tsx");
  const audience = read("lib/marketing/audience.ts");
  assert.match(page, /Send me offers/);
  assert.match(page, /Use my Vault details to personalise offers/);
  assert.match(audience, /optedIn\.has\(account\.id\) && !suppressed\.has\(account\.id\) && \(!consents \|\| consents\.has\(account\.id\)\)/);
  assert.match(audience, /\(includeTests \|\| !isTestAccountEmail\(account\.email\)\)/);
  assert.match(audience, /return isUatEnvironment\(\);/);
  assert.match(audience, /FREQUENCY_DAYS = 30/);
});

test("campaigns: second admin approves, links locked, counts only, unsubscribe needs a press", () => {
  const sql = read("supabase/migrations/20261206110000_offers_campaigns_tracking.sql");
  const campaigns = read("lib/marketing/campaigns.ts");
  const unsubscribe = read("app/api/offers/unsubscribe/route.ts");
  const redirect = read("app/o/[token]/route.ts");
  assert.match(sql, /CHECK \(approved_by IS NULL OR approved_by <> created_by\)/);
  assert.match(sql, /Links cannot be changed once a campaign has been submitted/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.lf_offer_count_click\(text\) FROM PUBLIC, anon, authenticated;/);
  assert.doesNotMatch(sql, /clicked_by|claimed_by|viewer_id/);
  assert.match(campaigns, /Someone else must approve a campaign you wrote\./);
  assert.match(campaigns, /eligible\.length < MIN_GROUP/);
  assert.match(redirect, /lf_offer_count_click/);
  assert.match(unsubscribe, /export async function GET[\s\S]*<form method="post"/);
  assert.doesNotMatch(unsubscribe.split("export async function POST")[0], /unsubscribeByToken\(/);
});
