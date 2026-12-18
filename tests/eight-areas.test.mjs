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
