import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Property opens the list; rows show address and use with a light tint; social link fields are main (28 Nov 2026)", () => {
  const page = read("app/(app)/property/page.tsx");
  assert.match(page, /<UniversalRecordWorkspace/);
  assert.doesNotMatch(page, /CanonicalAssetOverviewGrid/);
  const workspace = read("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /propertyListLine\(canonicalPropertyAsset, row\.title\)/);
  assert.match(workspace, /data-occupancy=\{isCanonicalProperty \? occupancyTone/);
  assert.match(workspace, /optionLabelFrom\(PROPERTY_TYPE_OPTIONS/);
  const css = read("app/v3-screens.css");
  for (const tone of ["main", "rental", "second", "vacant"]) assert.match(css, new RegExp(`data-occupancy="${tone}"\\] \\{ background: #[0-9A-F]{6} !important; box-shadow: inset 4px`));
  assert.match(read("components/forms/asset/ConfigDrivenAssetFields.tsx"), /field\.required \|\| field\.primary/);
  assert.match(read("lib/assets/fieldDictionary.ts"), /primary: true, showWhen: \{ fieldKey: "digital_asset_type", equals: "social_media" \}/);
});

test("a failed delete is shown, not hidden behind the edit form (28 Nov 2026)", () => {
  const workspace = read("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /stopSaveForValidation\(`It wasn't deleted: \$\{result\.error\.message\}/);
});
