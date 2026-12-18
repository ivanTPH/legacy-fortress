import { screenSource } from "./helpers/screenSource.mjs";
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
  const workspace = screenSource("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /const decisions = await linkedPeopleDeleteDialog\(/);
  assert.match(workspace, /saveRecordLinkedPerson\(supabase, \{ ownerUserId: user\.id, recordType: decision\.targetRecordType, recordId: decision\.targetRecordId, existingPersonId: decision\.personId/);
  const dialog = read("components/ui/linkedPeopleDeleteDialog.tsx");
  assert.match(dialog, /Give them a role on something else/);
  assert.match(dialog, /Keep them in People as family, a friend or an adviser/);
  assert.match(dialog, /Remove them from People completely/);
  // Role first: only records that role fits are offered, and the person's own role is kept only where it exists.
  assert.match(dialog, /const roleTargets = choice\.role \? targetsFor\(targets, choice\.role\) : \[\]/);
  assert.match(dialog, /action: sameRoleTargets\.length \? "move" : "keep"/);
  // Removing someone connected, with access or other roles needs a tick; attorneys/nominees are ended first.
  assert.match(dialog, /needsRemoveConfirm\(person\) && !choice\.removeConfirmed/);
  assert.match(workspace, /They're your attorney under a Power of Attorney/);
  assert.match(workspace, /await removePeopleContact\(supabase, \{ ownerUserId: user\.id, contactId: personId \}\)/);
  const removal = read("supabase/migrations/20261129210000_remove_person_with_roles.sql");
  assert.match(removal, /FOREIGN KEY \(person_id\) REFERENCES public\.contacts\(id\) ON DELETE CASCADE;/);
  assert.doesNotMatch(removal, /SECURITY DEFINER|GRANT |CREATE POLICY|DROP POLICY|DISABLE ROW LEVEL|vault_nominations|legal_authorities\b.*ALTER/);
  assert.match(workspace, /const targets = await loadVaultRoleTargets\(supabase, user\.id, recordId\)/);
  // Access is never granted here: the owner is taken to that person's Vault access page to choose.
  assert.match(workspace, /router\.push\(`\/people-access\?view=people&contact=\$\{encodeURIComponent\(accessNextFor\)\}&access=1`\)/);
  assert.match(workspace, /decision\.action !== "remove" && decision\.thenAccess/);
});

test("short role list with Family or friend; no executors on loans/cards/payments; live named-people line (29 Nov 2026)", () => {
  const dialog = read("components/ui/linkedPeopleDeleteDialog.tsx");
  assert.match(dialog, /export const FAMILY_OR_FRIEND = "Family or friend";/);
  assert.match(dialog, /\{ label: "Joint holder", recordRoles: \["Joint account holder", "Joint owner", "Joint borrower", "Joint holder"\] \}/);
  assert.doesNotMatch(dialog, /Managing agent|Guarantor|Bank contact|Broker/);
  const config = read("lib/linkedPeople/recordLinkedPeople.ts");
  assert.match(config, /roles: \["Joint borrower", "Guarantor", "Other"\]/);
  assert.match(config, /roles: \["Additional cardholder", "Joint account holder", "Other"\]/);
  const workspace = screenSource("components/records/UniversalRecordWorkspace.tsx");
  assert.match(workspace, /showsNamedPeople \? namedPeople\[row\.id\] \|\| "" : row\.summary/);
  assert.match(workspace, /return `\$\{isWill \? "Executors" : "Attorneys"\}: /);
  assert.match(read("components/records/LinkedPeopleSection.tsx"), /onPeopleChanged\(links\.map/);
});
