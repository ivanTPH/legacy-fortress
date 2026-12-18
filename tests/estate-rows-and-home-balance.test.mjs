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
  const add = read("app/(app)/components/dashboard/AddToFortressPanel.tsx");
  assert.match(add, /key: "funeral-wishes", title: "Funeral & wishes"/);
  assert.doesNotMatch(add.slice(add.indexOf('key: "possessions"')), /personal\/pets/);
});

test("Home areas fill whole rows; family pack and emergency boxes are the same height", () => {
  assert.match(read("components/vault/VaultSectionGrid.tsx"), /data-count=\{sections\.length\}/);
  const css = read("app/v3-screens.css");
  assert.match(css, /\.lf-v52-section-grid\[data-count="7"\] > :nth-child\(-n \+ 4\) \{ grid-column: span 3; \}/);
  assert.match(css, /\.lf-family-pack-card li > a, \.lf-emergency li > a \{ flex: 1 1 auto;/);
});
