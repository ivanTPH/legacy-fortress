import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = readFileSync("scripts/hosted-cross-account-isolation.mjs", "utf8");
const workflow = readFileSync(".github/workflows/staging-release.yml", "utf8");

test("every TEST release runs the cross-account security test (owner, 11 Dec 2026)", () => {
  assert.match(workflow, /- name: Run hosted cross-account security test[\s\S]*run: node scripts\/hosted-cross-account-isolation\.mjs/);
  assert.match(workflow, /BASE_URL: https:\/\/test\.mylegacyfortress\.com/);
});

test("the test covers rows, files, forging, signed-out access and the app's own API, and cleans up", () => {
  for (const table of ["records", "attachments", "assets", "documents", "contacts", "section_entries", "contact_invitations", "user_profiles"]) assert.match(script, new RegExp(`"${table}"`));
  assert.match(script, /A cannot get a link to B's \$\{label\}/);
  assert.match(script, /A cannot put a file in B's folder/);
  assert.match(script, /A cannot remove B's document file/);
  assert.match(script, /Signed out cannot read/);
  assert.match(script, /App API \(Will gifts\) shows A none of B's/);
  assert.match(script, /Every fixture was created/);
  assert.match(script, /const failures = await cleanup\(admin, users, storage\)/);
  // Synthetic users only, TEST only (the shared fixtures refuse anything else).
  assert.match(script, /createSyntheticUser\(admin, "xacct-a"\)/);
  // Sessions are confirmed devices, so a refusal comes from the ownership rules, not the new-device check.
  assert.match(script, /A's session is confirmed and can read A's own Vault/);
  assert.match(script, /await removeRows\(admin, users\)/);
});

test("every TEST release runs an accessibility check on the main Vault, Admin and Partner pages (11 Dec 2026)", () => {
  const spec = readFileSync("tests/e2e/staging-admin-role-boundary.spec.ts", "utf8");
  assert.match(spec, /test\("accessibility: main pages on a phone \(axe, WCAG 2\.1 AA\)"/);
  assert.match(spec, /values: \["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"\]/);
  assert.match(spec, /expect\(critical, `critical accessibility problems/);
});

test("a document or file can only be linked to the owner's own possession, wallet and record (11 Dec 2026)", () => {
  const migration = readFileSync("supabase/migrations/20261211230000_documents_link_only_to_own_records.sql", "utf8");
  assert.match(migration, /WHERE a\.id = p_asset AND a\.owner_user_id = p_owner AND \(p_wallet IS NULL OR a\.wallet_id = p_wallet\)/);
  assert.match(migration, /AND public\.lf_owner_links_own\(owner_user_id, asset_id, wallet_id, NULL\)/);
  assert.match(migration, /AND public\.lf_owner_links_own\(owner_user_id, NULL, NULL, record_id\)/);
  assert.match(script, /A cannot attach a file to B's bank record/);
  assert.match(script, /A cannot file a document in B's wallet/);
  assert.match(script, /`users\/\$\{ownerB\.id\}\/\$\{marker\}-pet-photo\.png`/);
});
