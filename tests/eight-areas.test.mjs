import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { screenSource } from "./helpers/screenSource.mjs";
import { GIFT_CATEGORIES, NOT_POSSESSIONS_CATEGORIES, WISHES_CARE_CATEGORIES } from "../lib/vault/areas.ts";
import { mapPathnameToSectionKey } from "../lib/access-control/viewerAccess.ts";

const read = (path) => fs.readFileSync(path, "utf8");

test("8 areas (owner, 18 Dec 2026): Home shows Wishes & care and Gifts & legacies after Possessions", () => {
  const home = screenSource("app/(app)/dashboard/page.tsx");
  const titles = [...home.matchAll(/\{ title: "([^"]+)", icon: "[a-z0-9_]+", href: "[^"]+", count: /g)].map((match) => match[1]);
  assert.deepEqual(titles, ["Finances", "Legal", "Property", "Business", "Digital", "Possessions", "Wishes & care", "Gifts & legacies"]);
});

test("gifts and wishes are not counted as possessions too", () => {
  for (const key of ["pets", "wishes", "gifts", "charity-gifts", "executors", "beneficiaries", "tasks"]) assert.ok(NOT_POSSESSIONS_CATEGORIES.has(key), key);
  assert.ok(GIFT_CATEGORIES.has("gifts") && GIFT_CATEGORIES.has("charity-gifts"));
  assert.ok(WISHES_CARE_CATEGORIES.has("pets") && !WISHES_CARE_CATEGORIES.has("charity-gifts"));
  assert.match(read("app/(app)/dashboard/page.tsx"), /sectionKey === "personal" && !NOT_POSSESSIONS_CATEGORIES\.has\(categoryKey\)/);
});

test("Gifts & legacies holds gifts to people and to charity; Wishes & care no longer lists charity", () => {
  const gifts = read("app/(app)/gifts/page.tsx");
  assert.match(gifts, /href: "\/personal\/gifts"/);
  assert.match(gifts, /href: "\/personal\/charity-gifts"/);
  assert.doesNotMatch(read("app/(app)/funeral-wishes/page.tsx"), /charity-gifts/);
  const people = read("app/(app)/personal/gifts/page.tsx");
  assert.match(people, /categorySlug="gifts"/);
  assert.match(people, /back=\{\{ href: "\/gifts", label: "Gifts & legacies" \}\}/);
  assert.match(read("lib/assets/createAsset.ts"), /if \(categorySlug === "gifts"\) return "gifts";/);
});

test("the Gifts area follows Personal access for linked contacts (never wider)", () => {
  assert.equal(mapPathnameToSectionKey("/gifts"), "personal");
  assert.equal(mapPathnameToSectionKey("/personal/gifts"), "personal");
  assert.equal(mapPathnameToSectionKey("/giftsx"), null);
});

test("the sidebar lists the 8 areas in the same order as Home", () => {
  const manifest = read("config/routeManifest.tsx");
  const labels = [...manifest.matchAll(/^    label: "([^"]+)",$/gm)].map((match) => match[1]);
  const order = ["Finances", "Legal", "Property", "Business", "Digital", "Possessions", "Wishes & care", "Gifts & legacies"];
  assert.deepEqual(labels.filter((label) => order.includes(label)), order);
  assert.doesNotMatch(manifest, /label: "Funeral & wishes"/);
});

test("design review pass 2: even grids, one heading style, no duplicate empty-state buttons", () => {
  const css = read("app/v3-screens.css");
  assert.match(css, /\.lf-v52-section-grid\[data-count="2"\] \{ grid-template-columns: repeat\(2/);
  assert.match(css, /\.lf-dashboard-shell > \.lf-family-pack-card, \.lf-dashboard-shell > \.lf-emergency \{ margin: 0; \}/);
  // No "Add to my Vault" filler inside an area (owner, 18 Dec 2026): it led back to every area and repeated the Add button.
  assert.doesNotMatch(read("app/(app)/finances/page.tsx"), /addTile=/);
  assert.doesNotMatch(read("app/(app)/components/dashboard/CanonicalAssetOverviewGrid.tsx"), /addTile=/);
  assert.doesNotMatch(read("components/wishes/WishesRecordsWorkspace.tsx"), /<p>\{props\.emptyText\}<\/p>\{readOnly/);
  assert.doesNotMatch(read("components/sections/SectionWorkspace.tsx"), /Nothing added yet\.<\/p>\{canCreateRecords/);
});

test("design review pass 3: page titles share one left edge; Settings Help reads like a row", () => {
  const css = read("app/v3-screens.css");
  assert.match(css, /\.lf-v52-settings-page, \.lf-pa-page \{ margin-inline: 0; \}/);
  assert.match(css, /\.lf-v52-settings-support > :last-child \{ margin-left: auto; \}/);
});

test("design review pass 4: area pages open the same way; Employment counts; long tile names stay on one line", () => {
  assert.doesNotMatch(read("app/(app)/finances/page.tsx"), /lf-v52-finance-breadcrumb/);
  assert.match(read("components/records/UniversalRecordWorkspace.tsx"), /categoryParentHref === "\/dashboard" \? null : <Link/);
  assert.match(read("app/(app)/cars-transport/page.tsx"), /backHref="\/vault\/personal"/);
  assert.match(read("app/(app)/business/page.tsx"), /count: employmentCount/);
  assert.match(read("components/vault/VaultSectionGrid.tsx"), /data-long=\{section\.title\.length > 16/);
  assert.match(read("lib/vault/familyPack.ts"), /title: "Memories"/);
});
