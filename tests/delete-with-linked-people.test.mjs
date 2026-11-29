import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("records with people linked can be deleted; owner re-roles or keeps each person (29 Nov 2026)", () => {
  const migration = read("supabase/migrations/20261129090000_delete_with_linked_people.sql");
  for (const column of ["source_attachment_id", "source_document_id", "suggestion_id"]) {
    assert.match(migration, new RegExp(`FOREIGN KEY \\(${column}\\) REFERENCES [^;]+ON DELETE SET NULL;`));
  }
  assert.match(migration, /UPDATE public\.record_links l SET removed_at = timezone\('utc', now\(\)\)\s+WHERE l\.owner_user_id = auth\.uid\(\)/);
  assert.match(migration, /SECURITY INVOKER/);
  assert.doesNotMatch(migration, /SECURITY DEFINER|GRANT |CREATE POLICY|DROP POLICY|DISABLE ROW LEVEL/);
  assert.match(migration, /provenance can't be edited by hand/);
  const workspace = read("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /const decisions = await linkedPeopleDeleteDialog\(/);
  assert.match(workspace, /saveRecordLinkedPerson\(supabase, \{ ownerUserId: user\.id, recordType: decision\.targetRecordType, recordId: decision\.targetRecordId, existingPersonId: decision\.personId/);
  const dialog = read("components/ui/linkedPeopleDeleteDialog.tsx");
  assert.match(dialog, /Give them a role on something else in your vault/);
  assert.match(dialog, /Choose what they can see in your vault next/);
  assert.match(workspace, /targets: await loadVaultRoleTargets\(supabase, user\.id, recordId\)/);
  // Access is never granted here: the owner is taken to that person's Vault access page to choose.
  assert.match(workspace, /router\.push\(`\/people-access\?view=people&contact=\$\{encodeURIComponent\(accessNextFor\)\}&access=1`\)/);
  assert.match(dialog, /Keep them in People without this role/);
  assert.match(dialog, /action: targets\.length \? "move" : "keep"/);
});
