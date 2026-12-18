import { screenSource } from "./helpers/screenSource.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("activation follows the authority's own terms", () => {
  const sql = read("supabase/migrations/20261202140000_attorney_request_access.sql");
  assert.match(sql, /authority_type IN \('lpa_property_finance', 'lpa_health_welfare', 'enduring_poa'\) AND v_auth\.registered = 'no'/);
  assert.match(sql, /usable_when = 'lacks_capacity_only' AND NOT EXISTS \([\s\S]{0,200}r\.status = 'approved'[\s\S]{0,200}legal_authority_use_evidence/);
  assert.match(sql, /SELECT p_type <> 'lpa_health_welfare' AND \(/);
  assert.match(sql, /p_section, ''\) = 'finances' AND 'finances' = ANY\(p_areas\) AND NOT \(COALESCE\(p_category, ''\) = ANY/);
  assert.match(sql, /p_section, ''\) = 'property' AND 'property' = ANY\(p_areas\)/);
  assert.match(sql, /FUNCTION lf_vault_access_private\.authority_document_parent/);
  assert.match(sql, /Categories left out can only be added to/);
  assert.match(sql, /'read_only', true/);
  assert.match(sql, /auth\.uid\(\) IS NOT NULL THEN\s+RAISE EXCEPTION 'Authorities are activated by the review team'/);
});

test("requests: server-written, one open at a time, owner told at once, evidence for the review team only", () => {
  const sql = read("supabase/migrations/20261202140000_attorney_request_access.sql");
  assert.match(sql, /REVOKE ALL ON public\.legal_authority_use_requests FROM anon, authenticated;/);
  assert.match(sql, /GRANT SELECT ON public\.legal_authority_use_requests TO authenticated;/);
  assert.match(sql, /USING \(owner_user_id = auth\.uid\(\) OR attorney_user_id = auth\.uid\(\)\)/);
  assert.doesNotMatch(sql, /CREATE POLICY [a-z_]+ ON public\.legal_authority_use_evidence/);
  assert.match(sql, /legal_authority_use_requests_one_open ON public\.legal_authority_use_requests \(authority_id\) WHERE status = 'submitted'/);
  assert.match(sql, /notify\(NEW\.owner_user_id, 'authority_use_requested', NEW\.attorney_user_id, '\/authority-requests'\)/);
});

test("app: attorney must be the named person; owner can object; admin approves once and it switches on", () => {
  const lib = read("lib/attorney/useRequests.ts");
  assert.match(lib, /linked_user_id !== input\.attorneyUserId\) \{\s+throw new AttorneyRequestError\("We couldn't find that Power of Attorney\.", 404\)/);
  assert.match(lib, /\.eq\("owner_user_id", input\.ownerUserId\)\.eq\("status", "submitted"\)/);
  const route = read("app/api/internal/admin/legal-authorities/[authorityId]/use-requests/[requestId]/route.ts");
  assert.match(route, /requireAdminCapability\(admin\.access, "verification:decide"\)/);
  assert.match(route, /if \(decision === "approved"\) \{[\s\S]{0,200}action: "activate"/);
  assert.match(read("app/(app)/authority-requests/page.tsx"), /I can still manage: object/);
  assert.match(read("app/(app)/attorney/page.tsx"), /never the Will/);
});

test("every record a linked person opens is logged; only the owner (and the review team) can read the log", () => {
  const sql = read("supabase/migrations/20261202140000_attorney_request_access.sql");
  assert.match(sql, /CREATE POLICY linked_record_views_owner_select ON public\.linked_record_views\s+FOR SELECT TO authenticated USING \(owner_user_id = auth\.uid\(\)\)/);
  assert.match(sql, /g\.linked_user_id = auth\.uid\(\) AND g\.activation_status = 'active'\s+AND COALESCE\(g\.permissions_override -> \(p_kind \|\| '_ids'\), '\[\]'::jsonb\) \? p_record_id::text/);
  assert.match(screenSource("components/records/UniversalRecordWorkspace.tsx"), /supabase\.rpc\("lf_log_linked_view"/);
  assert.match(read("components/people-access/VaultAccessWorkspace.tsx"), /What \{name\} has opened/);
  assert.match(read("lib/admin/legalAuthorities.ts"), /from\("linked_record_views"\)\.select\("owner_user_id,viewer_user_id,viewed_at"\)/);
});
