import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("release on a confirmed death needs a death certificate and holds back the Will from nominees", () => {
  const sql = read("supabase/migrations/20261130150000_release_at_death_will_at_probate.sql");
  assert.match(sql, /auth\.uid\(\) IS NOT NULL THEN\s+RAISE EXCEPTION 'Releases are approved by the review team'/);
  assert.match(sql, /v_state <> 'ESTATE_LOCKED'/);
  assert.match(sql, /d\.status = 'confirmed'[\s\S]{0,200}e\.evidence_type = 'death_certificate'/);
  assert.match(sql, /r\.section_key = 'legal' AND r\.category_key = 'wills'/);
  assert.match(sql, /IF NOT v_probate THEN[\s\S]{0,200}WHERE NOT \(v_wills \? value\)/);
  assert.match(sql, /lower\(l\.role\) LIKE '%executor%'/);
  assert.match(sql, /lf_identity_assurance_level\(v_linked\) < 2 THEN v_waiting/);
  assert.match(sql, /'read_only', true/);
  assert.match(sql, /e\.evidence_type = 'probate_grant'/);
});

test("confirming a death runs the release; the probate step adds the Will", () => {
  const route = read("app/api/internal/admin/estate-cases/death-reports/[reportId]/actions/route.ts");
  assert.match(route, /if \(action === "confirm_death"\)[\s\S]{0,200}releaseNominations\([\s\S]{0,160}probateCaseId: null/);
  const probate = read("app/api/internal/admin/probate-cases/[caseId]/release/route.ts");
  assert.match(probate, /probateCaseId: hasGrantOfProbate \? caseId : null/);
  assert.match(read("components/people-access/VaultAccessWorkspace.tsx"), /Your Will is held back until the grant of probate/);
});

test("admin sees executors on the Will; executors are told when the Will opens to them", () => {
  const lib = read("lib/admin/estateRelease.ts");
  assert.match(lib, /async function loadExecutorReadiness/);
  assert.match(lib, /permissions_override\?\.executor_of_will && !row\.permissions_override\?\.nomination_id/);
  assert.match(read("components/admin/ProbateReleasePanel.tsx"), /Executors on the Will/);
});
