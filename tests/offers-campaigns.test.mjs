import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseAudience, usesVaultDetails, displayCount, AUDIENCE_FILTERS } from "../lib/marketing/audience.ts";
import { renderOfferEmail } from "../lib/marketing/campaigns.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("audiences: fixed filters only, Vault filters flagged, small counts hidden", () => {
  assert.equal(parseAudience({ filters: ["no_will", "premium"] }).filters.length, 2);
  assert.equal(parseAudience({ filters: ["owner_user_id = x"] }), null);
  assert.equal(parseAudience({ filters: new Array(9).fill("premium") }), null);
  assert.equal(parseAudience({ organisationId: "not-a-uuid", filters: [] }).organisationId, null);
  assert.equal(usesVaultDetails({ organisationId: null, filters: ["premium", "set_up"] }), false);
  assert.equal(usesVaultDetails({ organisationId: null, filters: ["value_over_250k"] }), true);
  assert.ok(AUDIENCE_FILTERS.filter((filter) => filter.key.startsWith("value_") || filter.key.includes("will") || filter.key.startsWith("has:")).every((filter) => filter.vault));
  assert.deepEqual(displayCount(9), { value: null, label: "Fewer than 10" });
  assert.equal(displayCount(10).value, 10);
});

test("offer emails: escaped plain words, unsubscribe link and one-click header", () => {
  const email = renderOfferEmail({ subject: "Hello", body: "Line <b>one</b>\n\nTwo", unsubscribeUrl: "https://x.test/u?token=abc", settingsUrl: "https://x.test/s" });
  assert.match(email.html, /Line &lt;b&gt;one&lt;\/b&gt;/);
  assert.match(email.text, /Unsubscribe: https:\/\/x\.test\/u\?token=abc/);
  assert.equal(email.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
});

test("consent: two separate choices, off by default; Vault filters need both", () => {
  const page = read("app/(app)/account/marketing-preference/page.tsx");
  const audience = read("lib/marketing/audience.ts");
  assert.match(page, /Send me offers/);
  assert.match(page, /Use my Vault details to personalise offers/);
  assert.match(page, /disabled=\{!marketingAllowed\}/);
  assert.match(audience, /optedIn\.has\(account\.id\) && !suppressed\.has\(account\.id\) && \(!consents \|\| consents\.has\(account\.id\)\)/);
  assert.match(audience, /!isTestAccountEmail\(account\.email\)/);
});

test("campaigns: service-role tables, send once, never below 10, unsubscribe needs a press", () => {
  const sql = read("supabase/migrations/20261205200000_admin_offer_campaigns.sql");
  const campaigns = read("lib/marketing/campaigns.ts");
  const unsubscribe = read("app/api/offers/unsubscribe/route.ts");
  assert.match(sql, /REVOKE ALL ON public\.admin_offer_campaign_sends FROM PUBLIC, anon, authenticated;/);
  assert.match(sql, /A campaign cannot be changed once sending has started/);
  assert.match(campaigns, /\.eq\("id", row\.id\)\.eq\("status", "draft"\)/);
  assert.match(campaigns, /eligible\.length < MIN_GROUP/);
  assert.match(unsubscribe, /export async function GET[\s\S]*<form method="post"/);
  assert.doesNotMatch(unsubscribe.split("export async function POST")[0], /unsubscribeByToken\(/);
});
