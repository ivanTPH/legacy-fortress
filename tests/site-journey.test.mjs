import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("journey page: stepping stones with both sides, what we do and don't, and stopped payment in simple terms", () => {
  const page = read("public/site/journey.html");
  assert.equal((page.match(/class="j-stone"/g) ?? []).length, 7);
  assert.equal((page.match(/In Legacy Fortress/g) ?? []).length, 7);
  assert.equal((page.match(/Outside, exactly as now/g) ?? []).length, 7);
  assert.match(page, /Hold, move or touch your money/);
  assert.match(page, /Give legal, financial or tax advice/);
  assert.match(page, /id="if-you-stop-paying"/);
  assert.match(page, /closed 15 months after Premium ended/);
  assert.match(read("next.config.ts"), /"how-it-works", "journey",/);
  for (const file of readdirSync(new URL("../public/site/", import.meta.url)).filter((name) => name.endsWith(".html"))) {
    assert.match(read(`public/site/${file}`), /<a href="\/journey"[^>]*>From today to when it matters<\/a>/, `${file} footer links the journey`);
  }
});

test("partner guide: after registering interest, not in search, linked and emailed", async () => {
  const guide = read("public/site/partner-guide.html");
  assert.match(guide, /<meta name="robots" content="noindex">/);
  assert.match(guide, /You never see/);
  assert.match(guide, /confirmed in your proposal/);
  assert.doesNotMatch(guide, /\d+% (on|commission|of|above)/i, "commission rates are not published");
  assert.match(read("next.config.ts"), /source: "\/partners\/guide", destination: "\/site\/partner-guide\.html"/);
  assert.match(read("public/site/partners.html"), /href="\/partners\/guide"/);
  const { renderEnquiryThanks } = await import("../lib/partners/enquiries.ts");
  const email = renderEnquiryThanks("https://test.mylegacyfortress.com/");
  assert.match(email.text, /https:\/\/test\.mylegacyfortress\.com\/partners\/guide/);
  assert.match(read("app/api/partners/enquiry/route.ts"), /isDeliverableAddress\(checked\.value\.contactEmail\)/);
});
