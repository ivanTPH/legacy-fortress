import { screenSource } from "./helpers/screenSource.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("social media profiles ask for the profile link and username, not a value or jurisdiction (28 Nov 2026)", () => {
  const fields = read("lib/assets/fieldDictionary.ts");
  assert.match(fields, /key: "social_profile_url", label: "Profile link"[^\n]*showWhen: \{ fieldKey: "digital_asset_type", equals: "social_media" \}/);
  assert.match(fields, /key: "social_username", label: "Username or handle"[^\n]*equals: "social_media"/);
  for (const key of ["jurisdiction", "estimated_value", "valuation_date", "wallet_reference"]) {
    assert.match(fields, new RegExp(`key: "${key}"[^\\n]*notEquals: "social_media"`), key);
  }
  assert.match(fields, /if \(field\.showWhen\.notEquals !== undefined\) return current !== field\.showWhen\.notEquals;/);
  assert.match(read("lib/assets/createAsset.ts"), /if \(!jurisdiction && assetType !== "social_media"\)/);
  const workspace = screenSource("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /social_profile_url: isSocialProfile \? form\.social_profile_url\.trim\(\) \|\| null : null/);
  assert.match(workspace, /const hasRecordedValue = !isSocialProfileRow/);
  assert.match(workspace, /digitalTypeLabel\(canonicalDigitalAsset\?\.digital_asset_type\) \|\| "Digital record"/);
  assert.match(workspace, /url\.protocol === "https:" \|\| url\.protocol === "http:"/);
  assert.match(read("lib/assets/digitalAsset.ts"), /DIGITAL_ASSET_TYPE_OPTIONS\.map\(\(option\) => option\.value\)/);
});
