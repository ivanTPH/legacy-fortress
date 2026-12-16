import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("journey page: the process doesn't change, the searching does; stepping stones with both sides", () => {
  const page = read("public/site/journey.html");
  assert.equal((page.match(/class="j-stone"/g) ?? []).length, 7);
  assert.equal((page.match(/With Legacy Fortress/g) ?? []).length, 8);
  assert.equal((page.match(/The usual process, unchanged/g) ?? []).length, 7);
  assert.match(page, /The process doesn't change\. The searching does\./);
  assert.match(page, /which banks, how many accounts and the account details/);
  assert.match(page, /still contact each bank and provider and send the death certificate/);
  assert.match(page, /Hold or move your money, or close accounts/);
  assert.match(page, /Give legal, financial or tax advice/);
  assert.doesNotMatch(page, /if-you-stop-paying|15 months/, "payment detail lives in the Terms");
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

test("website: emergency use, executor starting with everything, and ready-to-send letters", () => {
  const home = readFileSync(new URL("../public/site/index.html", import.meta.url), "utf8");
  assert.match(home, /Useful now\. Invaluable when it matters\./);
  assert.match(home, /In an emergency/);
  assert.match(home, /Your executor starts with everything/);
  assert.match(home, /Letters ready to send/);
  assert.match(home, /What can my executor see\?/);
  const how = readFileSync(new URL("../public/site/how-it-works.html", import.meta.url), "utf8");
  assert.match(how, /Letters already written/);
  assert.match(how, /Handy in an emergency/);
  for (const page of ["index", "pricing", "how-it-works", "journey"]) {
    assert.doesNotMatch(readFileSync(new URL(`../public/site/${page}.html`, import.meta.url), "utf8"), /href=\\"/, `${page}: no broken escaped links`);
  }
});
