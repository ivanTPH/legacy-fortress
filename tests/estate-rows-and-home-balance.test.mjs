import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { personalPossessionCategories } from "../lib/categoryConfig.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("estate summary reads finance from both tables, as Home does (owner report 18 Dec 2026)", () => {
  const rows = read("lib/vault/estateRows.ts");
  assert.match(rows, /loadFinanceDashboardRows\(client, \{ userId: ownerUserId \}\)/);
  assert.match(rows, /filter\(\(row\) => String\(row\.section_key \?\? ""\) !== "finances"\)/, "finance isn't counted twice");
  assert.match(read("app/(app)/estate-summary/page.tsx"), /loadEstateRows\(supabase, owner\)/);
  assert.match(read("lib/readiness/vaultFacts.ts"), /normalizeLegacyFinanceCategory\(row\.category_key\)/);
});

test("pets live under Funeral & wishes, not Possessions", () => {
  assert.doesNotMatch(read("app/(app)/vault/personal/page.tsx"), /key: "pets"/);
  assert.ok(personalPossessionCategories.some((item) => item.value === "pets"), "kept only to name older records");
  assert.match(read("components/records/UniversalRecordWorkspace.tsx"), /personalPossessionCategories\.filter\(\(item\) => item\.value !== "pets"\)\.map/);
  const add = (read("app/(app)/components/dashboard/AddToFortressPanel.tsx") + read("lib/vault/addAreas.ts"));
  assert.match(add, /key: "funeral-wishes", title: "Wishes & care"/);
  assert.doesNotMatch(add.slice(add.indexOf('key: "possessions"')), /personal\/pets/);
});

test("Home areas fill whole rows; family pack and emergency boxes are the same height", () => {
  const grid = read("components/vault/VaultSectionGrid.tsx");
  assert.match(grid, /const withAdd = Boolean\(addTile\) && sections\.length % 2 === 1;/, "an Add tile completes an odd row");
  assert.match(grid, /data-count=\{sections\.length \+ \(withAdd \? 1 : 0\)\}/);
  assert.match(grid, /<strong>\{section\.value\.replace\(\/\\s\+held\$\/, ""\)\}<\/strong> held/, "the figure first, on its own line, said once");
  assert.match(grid, /\[hasMoney \? countLabel\(section\) : null, updated\]\.filter\(Boolean\)\.join\(" · "\)/, "then one quiet line");
  assert.match(read("app/(app)/components/dashboard/V3DashboardOverview.tsx"), /addTile=\{canAddRecords && canChoose \? \{ href: "\/add", label: "Add to my Vault" \} : null\}/);
  const css = read("app/v3-screens.css");
  assert.match(css, /\.lf-v52-section-grid\[data-count="8"\] \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); \}/);
  assert.doesNotMatch(css, /data-count="7"\] > :last-child \{ grid-column: 1 \/ -1; \}/, "no stretched lone tile");
  assert.match(css, /\.lf-family-pack-card li a > span\.lf-icon, \.lf-emergency li a > span\.lf-icon \{ display: inline-block; flex: none; \}/, "icons don't squeeze the text");
  assert.match(css, /\.lf-family-pack-card li:nth-child\(n \+ 4\):nth-last-child\(-n \+ 2\) \{ grid-column: span 3; \}/, "5 items: 3 + 2, rows filled");
});

test("Admin ID checks: a waiting check always shows, however old (owner report 18 Dec 2026)", () => {
  const ops = read("lib/admin/operations.ts");
  assert.match(ops, /\.in\("status", \["review_required", "failed", "expired"\]\)\n\s+\.order\("created_at", \{ ascending: false \}\)\n\s+\.limit\(1000\)/);
  assert.match(ops, /new Map\(\[\.\.\.\(\(identityWaitingRes\.data/);
});
