import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wishes = readFileSync("components/wishes/WishesRecordsWorkspace.tsx", "utf8");
const section = readFileSync("components/sections/SectionWorkspace.tsx", "utf8");

test("pets and gifts to charity use the asset cards and one-page summary (owner, 10 Dec 2026)", () => {
  assert.match(wishes, /className="lf-asset-summary"/);
  assert.match(wishes, /lf-v52-category-add lf-round-add/);
  assert.match(wishes, /className="lf-asset-tile"/);
  assert.match(wishes, /aria-label=\{`More for \$\{row\.title\}`\}/);
  // Tapping a card opens its summary; editing returns there; Delete sits at the bottom of the summary.
  assert.match(wishes, /router\.push\(`\$\{pathname\}\?record=/);
  assert.match(wishes, /className="lf-bank-delete"/);
  // Star and order are kept in the owner's preferences, never on the record; read-only viewers get no tools.
  assert.match(wishes, /saveVaultPreferences\(supabase, data\.user\.id, next\)/);
  assert.match(wishes, /\{readOnly \? null : <div className="lf-asset-tile-tools">/);
  // Delete still asks first and soft-deletes (Recently deleted for 30 days).
  assert.match(wishes, /window\.confirm\("Remove this record\? You can restore it from Recently deleted for 30 days\."\)/);
  assert.match(wishes, /update\(\{ deleted_at: now, updated_at: now \}\)/);
});

test("personal wishes, employment and cars use the same cards and summary page", () => {
  assert.match(section, /className="lf-asset-summary"/);
  assert.match(section, /className="lf-asset-tile"/);
  assert.match(section, /className="lf-bank-delete"/);
  assert.match(section, /title: "Delete this record\?"/);
  assert.match(section, /\{viewer\.mode !== "linked" \? <div className="lf-asset-tile-tools">/);
  const page = readFileSync("app/(app)/personal/wishes/page.tsx", "utf8");
  assert.match(page, /showValue=\{false\}/);
  assert.match(page, /backHref="\/funeral-wishes"/);
});

test("a pet can have a photo, shown in place of the icon (owner, 10 Dec 2026)", () => {
  const pets = readFileSync("app/(app)/personal/pets/page.tsx", "utf8");
  assert.match(pets, /\n\s+photos\n/);
  // Stored as the record's own photo document, images only, signed briefly; a new photo replaces the old one.
  assert.match(wishes, /createCanonicalAssetDocument\(supabase, \{ context, file, kind: "photo"/);
  assert.match(wishes, /allowedMimeTypes: IMAGE_UPLOAD_MIME_TYPES/);
  assert.match(wishes, /createSignedUrl\(doc\.path, 900\)/);
  assert.match(wishes, /if \(previous\) await deletePhotoFile\(previous\)/);
  // Removing asks first; the card and summary show the photo instead of the icon.
  assert.match(wishes, /title: "Remove this photo\?"/);
  assert.match(wishes, /<span className="lf-asset-tile-logo">\{logoFor\(row\)\}<\/span>/);
});
