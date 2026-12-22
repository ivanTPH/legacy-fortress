import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");

test("release checks remove their throwaway accounts after every run (owner, 22 Dec 2026)", () => {
  const workflow = read(".github/workflows/staging-release.yml");
  assert.match(workflow, /Remove this run's throwaway test accounts\n\s+if: always\(\)/);
  assert.match(workflow, /"mode":"clear-release-accounts"/);
  const tool = read("scripts/staging/test-data.mjs");
  assert.match(tool, /if \(!email \|\| isKept\(email\)\) continue;/, "kept accounts are never removed");
  assert.match(tool, /email\.endsWith\("@example\.test"\)/);
});

test("only offers made by synthetic accounts can be removed; real campaigns stay locked", () => {
  const sql = read("supabase/migrations/20261222230000_purge_synthetic_offer_campaigns.sql");
  assert.match(sql, /IF v_email IS NULL OR v_email !~ '@example\\.test\$' THEN\s+RAISE EXCEPTION 'Only synthetic test accounts can be purged';/);
  assert.match(sql, /AND EXISTS \(SELECT 1 FROM auth\.users u WHERE u\.id = c\.created_by AND lower\(u\.email\) ~ '@example\\.test\$'\)/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.lf_purge_synthetic_offers\(uuid\) FROM PUBLIC, anon, authenticated;/);
  assert.match(sql, /RAISE EXCEPTION 'Links cannot be changed once a campaign has been submitted';/);
});

test("Admin opens showing real customers each visit", () => {
  const pref = read("lib/admin/includeTestsPreference.ts");
  assert.match(pref, /window\.sessionStorage\.getItem\(KEY\) === "1"/);
  assert.doesNotMatch(pref, /localStorage/);
});
