import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bandValues } from "../lib/admin/analytics.ts";
import { displayCount } from "../lib/marketing/audience.ts";
import { renderDesignedEmail, validateBlocks } from "../lib/marketing/emailBlocks.ts";
import { publicImageUrl } from "../lib/marketing/campaigns.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("a hidden band can't be worked out from the others", () => {
  const result = bandValues([...new Array(9).fill(50_000_00), 2_000_000_00]);
  assert.equal(result.bands.at(-1).count, null);
  assert.equal(result.customers % 10, 0, "group size is rounded");
  assert.ok(result.bands.every((band) => band.count === null || band.count % 5 === 0), "band counts are rounded to 5");
});

test("audience counts are rounded to the nearest 10", () => {
  assert.equal(displayCount(23).label, "about 20");
  assert.equal(displayCount(9).label, "Fewer than 10");
});

test("a first name can't add a link or formatting", () => {
  const blocks = validateBlocks([{ type: "text", text: "Hi {{first_name}}, see [our site](https://wills.example.com/a)" }, { type: "button", label: "Go", url: "https://wills.example.com/b" }], "wills.example.com");
  const email = renderDesignedEmail({ blocks, preheader: "", unsubscribeUrl: "u", settingsUrl: "s", context: { firstName: "[Win](https://x.y) **x**", fallback: "there", logoUrl: null, providerName: "P", imageUrl: () => null, linkHref: (i) => `https://lf.test/o/${i}`, offerPageUrl: "o" } });
  assert.match(email.html, /\[Win\]\(https:\/\/x\.y\) \*\*x\*\*/);
  assert.doesNotMatch(email.html, /href="https:\/\/x\.y"/);
  assert.match(email.html, /href="https:\/\/lf\.test\/o\/0"[^>]*>our site</);
  assert.match(email.html, /href="https:\/\/lf\.test\/o\/1"/);
});

test("image paths are server-made names only", () => {
  assert.equal(publicImageUrl("campaigns/../../vault-docs/x"), null);
  assert.equal(validateBlocks([{ type: "image", path: "campaigns/../x.png", alt: "a" }], null)[0].path, "");
});

test("onboarding remembers saved consent; claims only from the offer page; TEST switch never on in production", () => {
  assert.match(read("app/onboarding/OnboardingPageClient.tsx"), /personaliseBefore\.current = offerChoices\.personalise;/);
  assert.match(read("app/api/offers/claim/route.ts"), /site !== "same-origin"/);
  const audience = read("lib/marketing/audience.ts");
  assert.match(audience, /if \(markers\.includes\("production"\)\) return false;/);
  assert.match(audience, /\.order\("captured_at", \{ ascending: false \}\)/);
  assert.match(audience, /query\.in\("status", \["sent", "unsubscribed"\]\)/);
  assert.match(read("lib/marketing/campaigns.ts"), /provider\.status !== "active"/);
  assert.match(read("app/api/internal/admin/offers/route.ts"), /SHARED_HOSTS/);
});
