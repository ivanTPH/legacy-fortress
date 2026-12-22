import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { companionOf, PARTNER_SCENES, PREVIEW_CODE, sceneOf, validateBrand } from "../lib/partners/branding.ts";

const read = (path) => fs.readFileSync(path, "utf8");

test("partner imagery (owner, 22 Dec 2026): Legacy Fortress's own pictures, chosen per partner", () => {
  for (const name of ["family", "walk", "robin", "hedgehog"]) assert.ok(fs.existsSync(`public/partner-art/${name}.svg`), name);
  assert.deepEqual(PARTNER_SCENES.map((item) => item.value), ["family", "walk"]);
  assert.equal(sceneOf("family"), "family");
  assert.equal(sceneOf("javascript:alert(1)"), null, "only known pictures");
  assert.equal(companionOf("robin"), "robin");
  assert.equal(companionOf("../etc"), null);
  const migration = read("supabase/migrations/20261222170000_partner_imagery_and_preview_code.sql");
  assert.match(migration, /scene IN \('family', 'walk'\)/);
  assert.match(migration, /preview_code_hash ~ '\^\[0-9a-f\]\{64\}\$'/, "only a hash is stored");
});

test("a preview code keeps the partner's welcome page hidden until launch", () => {
  assert.ok(PREVIEW_CODE.test("pc5454"));
  assert.ok(!PREVIEW_CODE.test("a b"));
  assert.equal(validateBrand({ displayName: "Test", primaryColor: "#2F5D50", accentColor: "#7A3E5D", previewCode: "x" }).ok, false);
  const referrals = read("lib/partners/referrals.ts");
  assert.match(referrals, /if \(hash && \(!preview \|\| await previewCodeHash\(preview\) !== hash\)\) return \{ brand: null, locked: true \};/);
  const join = read("app/join/[code]/page.tsx");
  assert.match(join, /This page isn’t live yet/);
  assert.match(read("app/api/partners/brand/route.ts"), /locked: true \}, \{ status: 403/);
});

test("partner customers see the picture and welcome on Home", () => {
  assert.match(read("app/(app)/dashboard/page.tsx"), /<PartnerWelcomeCard \/>/);
  assert.match(read("components/partners/PartnerWelcomeCard.tsx"), /sceneImage\(brand\.scene\)/);
});
