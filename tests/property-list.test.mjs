import { screenSource } from "./helpers/screenSource.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Property opens the list; rows show address and use with a light tint; social link fields are main (28 Nov 2026)", () => {
  const page = read("app/(app)/property/page.tsx");
  assert.match(page, /<UniversalRecordWorkspace/);
  assert.doesNotMatch(page, /CanonicalAssetOverviewGrid/);
  const workspace = screenSource("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /propertyListLine\(canonicalPropertyAsset, row\.title\)/);
  assert.match(workspace, /data-occupancy=\{isCanonicalProperty \? occupancyTone/);
  assert.match(workspace, /optionLabelFrom\(PROPERTY_TYPE_OPTIONS/);
  const css = read("app/v3-screens.css");
  for (const tone of ["main", "rental", "second", "vacant"]) assert.match(css, new RegExp(`data-occupancy="${tone}"\\] \\{ background: #[0-9A-F]{6} !important; box-shadow: inset 4px`));
  assert.match(read("components/forms/asset/ConfigDrivenAssetFields.tsx"), /field\.required \|\| field\.primary/);
  assert.match(read("lib/assets/fieldDictionary.ts"), /primary: true, showWhen: \{ fieldKey: "digital_asset_type", equals: "social_media" \}/);
});

test("a failed delete is shown, not hidden behind the edit form (28 Nov 2026)", () => {
  const workspace = screenSource("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /stopSaveForValidation\(`It wasn't deleted: \$\{result\.error\.message\}/);
});

test("a direct debit can be paid to a company not in the vault, with its account details (29 Nov 2026)", () => {
  const workspace = screenSource("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /value: NEW_PAYEE, label: "A company or person not in my Vault"/);
  assert.match(workspace, /options\.to\.filter\(\(item\) => item\.value !== form\.payment_from_id\)/);
  assert.match(workspace, /label="Name on the account \(optional\)"/);
  assert.match(workspace, /label="Your account or customer number with them \(optional\)"/);
  assert.match(workspace, /payment_account_name: form\.payment_account_name\.trim\(\) \|\| null/);
  assert.match(workspace, /payment_link_id: parseLinkRef\(form\.payment_link_id\) \? form\.payment_link_id : null/);
});

test("direct debits only pay payable things; open apps offer a refresh after a release (29 Nov 2026)", () => {
  const workspace = screenSource("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /if \(\["legal", "property", "business", "possessions"\]\.includes\(section\)\) return false;/);
  assert.match(workspace, /!== "social_media"/);
  assert.match(workspace, /assets\.filter\(\(row\) => isPayable\(row\)\)/);
  const prompt = read("components/ui/NewVersionPrompt.tsx");
  assert.match(prompt, /fetch\("\/api\/version", \{ cache: "no-store" \}\)/);
  assert.doesNotMatch(prompt, /reload\(\);\s*\}\s*catch/);
  assert.match(read("app/(app)/layout.tsx"), /<NewVersionPrompt \/>/);
});
