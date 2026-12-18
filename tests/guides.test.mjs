import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUIDES, QUICK_TIPS, guideBySlug } from "../lib/guides/guides.ts";
import { renderGuidesPage } from "../scripts/build-site-guides.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("UK guides cover the essentials, each with official sources", () => {
  for (const slug of ["when-someone-dies", "being-an-executor", "probate", "inheritance-tax", "power-of-attorney", "your-will", "digital-life", "lost-cards-and-id"]) {
    const guide = guideBySlug(slug);
    assert.ok(guide, slug);
    assert.ok(guide.links.length >= 2 || slug === "probate", `${slug} links`);
    for (const link of guide.links) assert.match(link.url, /^https:\/\//, link.url);
  }
  assert.ok(QUICK_TIPS.length >= 6);
  assert.equal(new Set(GUIDES.map((guide) => guide.slug)).size, GUIDES.length);
});

test("facts match the checked sources", () => {
  const all = JSON.stringify(GUIDES);
  assert.match(all, /within 5 days of being told you can \(8 days in Scotland\)/);
  assert.match(all, /£325,000/);
  assert.match(all, /up to £175,000/);
  assert.match(all, /From 6 April 2027, most unused pensions count/);
  assert.match(all, /This doesn't apply in Scotland/, "marriage revoking a Will doesn't apply in Scotland");
  assert.match(all, /around 8 to 10 weeks/);
  assert.doesNotMatch(all, /£\d+ fee|costs £\d+/, "no fees that change: point to the official page instead");
});

test("the website page is generated from the same content and is up to date", () => {
  assert.equal(read("public/site/family-guides.html"), renderGuidesPage(), "run: node scripts/build-site-guides.mjs");
  const html = read("public/site/family-guides.html");
  assert.doesNotMatch(html, /target="_blank"|fonts\.googleapis|free plan/i);
  assert.match(html, /isn't legal, tax or financial advice/);
  assert.match(read("next.config.ts"), /"digital-legacy", "family-guides"\]/);
  for (const page of ["index", "pricing", "terms"]) assert.match(read(`public/site/${page}.html`), /href="\/family-guides"/, page);
});

test("the app has a Guides page, linked from Help, with a way back", () => {
  const page = read("app/(app)/guides/page.tsx");
  assert.match(page, /GUIDES\.map/);
  assert.match(page, /isn&apos;t legal, tax or financial advice/);
  assert.match(read("components/support/HelpWorkspace.tsx"), /href="\/guides"/);
  assert.match(read("lib/navigation/defaultBack.ts"), /"\/guides": \{ path: "\/support", label: "Help" \}/);
});
