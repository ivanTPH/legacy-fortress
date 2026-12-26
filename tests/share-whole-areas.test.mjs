import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { areaOfItem, suggestedAreasForRole, SHAREABLE_AREAS } from "../lib/vaultAccess/areaSharing.ts";
import { buildScopedPermissionPayload, normalizeContactPermissionsOverride } from "../lib/contacts/contactPermissions.ts";

const read = (p) => fs.readFileSync(p, "utf8");

test("whole areas map like the database: funeral wishes aren't Legal; employment is Business (owner, 26 Dec 2026)", () => {
  assert.deepEqual(SHAREABLE_AREAS.map((a) => a.key), ["finances", "legal", "property", "business", "digital"]);
  assert.equal(areaOfItem("legal", "wills"), "legal");
  assert.equal(areaOfItem("legal", "funeral-wishes"), null);
  assert.equal(areaOfItem("employment", "records"), "business");
  assert.equal(areaOfItem("personal", "jewellery"), null);
  assert.deepEqual(suggestedAreasForRole("lawyer"), ["legal", "property"]);
  const sql = read("supabase/migrations/20261226130000_share_whole_areas.sql");
  assert.match(sql, /WHEN NEW\.section_key = 'legal' AND COALESCE\(NEW\.category_key, ''\) <> 'funeral-wishes' THEN 'legal'/);
  assert.match(sql, /COALESCE\(g\.source, 'owner_grant'\) = 'owner_grant'/, "only the owner's own grants");
  assert.match(sql, /g\.ends_at IS NULL OR g\.ends_at > timezone\('utc', now\(\)\)/, "never an ended grant");
  assert.match(sql, /EXCEPTION WHEN OTHERS THEN\s+NULL;/, "saving a record never fails because of this");
  assert.doesNotMatch(sql, /CREATE POLICY|linked_grant_allows/, "access checks unchanged");
});

test("changing single records keeps the whole areas", () => {
  const p = normalizeContactPermissionsOverride({ asset_ids: ["a"], shared_areas: ["legal"], suggest_in_areas: true });
  const payload = buildScopedPermissionPayload({ allowedSections: [], assetIds: ["a", "b"], recordIds: [], editableAssetIds: [], editableRecordIds: [], ownerNotes: "", sharedAreas: p.shared_areas, suggestInAreas: p.suggest_in_areas });
  assert.deepEqual(payload.shared_areas, ["legal"]);
  assert.equal(payload.suggest_in_areas, true);
  assert.match(read("components/access/AccessSharingWorkspace.tsx"), /sharedAreas: permissions\.shared_areas,/);
  assert.match(read("components/contacts/ContactsNetworkWorkspace.tsx"), /sharedAreas: currentPermissions\.shared_areas,/);
  assert.match(read("components/people-access/VaultAccessWorkspace.tsx"), /<WholeAreas ownerId=\{ownerId\} grantId=\{grant\.id\}/);
});
