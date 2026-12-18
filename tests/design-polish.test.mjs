import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUIDES } from "../lib/guides/guides.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = read("app/v3-screens.css");

test("icons never stretch, so text beside them isn't squeezed (owner report 18 Dec 2026)", () => {
  assert.match(css, /span\.lf-icon\.lf-icon \{ flex: 0 0 auto; \}/);
});

test("executor letters form: heading inside the box, fields line up, dropdown looks like the boxes", () => {
  assert.match(css, /\.lf-letters-details > legend \{ float: left; grid-column: 1 \/ -1;/);
  assert.match(css, /\.lf-letters-field \{ align-content: start; \}/);
  const page = read("app/(app)/executor-letters/page.tsx");
  assert.match(page, /<span className="lf-v4-select-wrap">\s*<select value=\{details\.capacity\}/);
  assert.doesNotMatch(page, /"Your address", "Where replies should go", true/);
});

test("unstyled boxes and dropdowns get the standard look without overriding styled ones", () => {
  assert.match(css, /:where\(select:not\(\[class\]\):not\(\[multiple\]\):not\(\[size\]\)\) \{/);
  assert.match(css, /\.lf-v4-select-wrap select \{ background-image: none; \}/);
});

test("guides: aligned rows, print or save as PDF, and each link goes to the right place", () => {
  assert.match(css, /\.lf-guides-head \{ display: grid; grid-template-columns: 40px minmax\(0, 1fr\) 24px;/);
  assert.match(css, /\.lf-guides-body \{ padding: 0 20px 20px 74px; \}/, "text lines up under the title");
  const page = read("app/(app)/guides/page.tsx");
  assert.match(page, /Print or save all as PDF/);
  assert.match(page, /setPrinting\(guide\.slug\)/);
  const links = Object.fromEntries(GUIDES.map((guide) => [guide.slug, guide.inApp?.href]));
  assert.equal(links["digital-life"], "/vault/digital");
  assert.equal(links["your-will"], "/legal/wills");
  assert.equal(links["power-of-attorney"], "/legal/power-of-attorney");
  assert.equal(links["lost-cards-and-id"], "/finances/bank");
});

test("family pack and emergency titles stay on one line", () => {
  assert.match(css, /\.lf-family-pack-card li a strong, \.lf-emergency li a strong \{ white-space: nowrap;/);
  assert.doesNotMatch(read("components/vault/WhoToContact.tsx"), /possessions and pets/);
});
