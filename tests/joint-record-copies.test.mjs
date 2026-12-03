import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mayReceiveLink } from "../lib/contacts/peopleGroups.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const none = { sharedRecordCount: 0, isAttorney: false, isNominee: false };

test("a copy goes only to a joint holder on the owner's own record, and is seen only after joining and an ID check", () => {
  const sql = read("supabase/migrations/20261203100000_joint_record_copies.sql");
  assert.match(sql, /a\.id = p_asset_id AND a\.owner_user_id = v_me AND a\.deleted_at IS NULL/);
  assert.match(sql, /lower\(l\.role\) LIKE 'joint%'/);
  assert.match(sql, /c\.linked_user_id = auth\.uid\(\)\)\s+AND public\.lf_identity_assurance_level\(auth\.uid\(\)\) >= 2\)/);
  assert.match(sql, /- ARRAY\['visibility', 'asset_category_token', 'asset_category_id', 'category_slug'\]/);
  assert.match(sql, /a\.owner_user_id = v_me AND a\.deleted_at IS NULL\s+AND a\.created_at > timezone\('utc', now\(\)\) - interval '1 hour'/);
  assert.match(sql, /REVOKE ALL ON public\.joint_record_copies FROM anon, authenticated;\s+GRANT SELECT ON public\.joint_record_copies TO authenticated;/);
});

test("joint holders can be sent a link; the copy is created in the recipient's own Vault", () => {
  assert.equal(mayReceiveLink({ linked_context: [{ role: "Joint account holder" }] }, none), true);
  assert.equal(mayReceiveLink({ linked_context: [{ role: "Joint owner" }] }, none), true);
  const client = read("lib/jointCopies/client.ts");
  assert.match(client, /createAsset\(client, \{ userId, categorySlug/);
  assert.match(client, /lf_answer_joint_copy", \{ p_id: offer\.id, p_accept: true, p_copy_asset_id: created\.id \}/);
  assert.match(read("components/records/LinkedPeopleSection.tsx"), /Send them a copy/);
});

test("property ownership and joint accounts explain how they pass", () => {
  const fields = read("lib/assets/fieldDictionary.ts");
  assert.match(fields, /Joint tenants \(passes to the other owner\)/);
  assert.match(fields, /Tenants in common \(your share passes under your will\)/);
  assert.match(fields, /A joint account normally passes straight to the other holder, outside your will\./);
});

test("adding a joint holder: role choice comes into view, the button says what's missing, the copy is offered, the Inbox confirms", () => {
  const ui = read("components/records/LinkedPeopleSection.tsx");
  assert.match(ui, /scrollIntoView\(\{ behavior: "smooth", block: "center" \}\)/);
  assert.match(ui, /!personId \? "Choose a person first" : !role \? "Choose their role above"/);
  assert.match(ui, /Send \$\{firstNameOf\(saved\.full_name\)\} a copy/);
  assert.match(read("lib/notifications/inboxUpdates.ts"), /You sent \$\{first\} a copy of \$\{record\}/);
});

test("records (investments, cards, loans): copied without identifying numbers; accepting tells the owner with a link", () => {
  const sql = read("supabase/migrations/20261203190000_joint_copies_for_records.sql");
  assert.match(sql, /v_record\.category_key IN \('investments', 'cards', 'debts'\)/);
  assert.match(sql, /sort_\?code\|iban\|swift\|bic/);
  assert.match(sql, /CHECK \(\(asset_id IS NULL\) <> \(record_id IS NULL\)\)/);
  assert.match(sql, /notify\(v_offer\.owner_user_id, 'joint_copy_accepted', v_me, '\/people-access\?view=people'\)/);
  assert.doesNotMatch(sql, /'joint_copy_accepted', v_me, NULL\)/);
  assert.match(read("lib/jointCopies/client.ts"), /if \(offer\.record_id\) \{[\s\S]{0,300}from\("records"\)\.insert/);
});
