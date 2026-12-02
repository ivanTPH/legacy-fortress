import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("activation follows the authority's own terms", () => {
  const sql = read("supabase/migrations/20261202140000_attorney_request_access.sql");
  assert.match(sql, /authority_type IN \('lpa_property_finance', 'lpa_health_welfare', 'enduring_poa'\) AND v_auth\.registered = 'no'/);
  assert.match(sql, /usable_when = 'lacks_capacity_only' AND NOT EXISTS \([\s\S]{0,200}r\.status = 'approved'[\s\S]{0,200}legal_authority_use_evidence/);
  assert.match(sql, /authority_type = 'lpa_health_welfare' THEN\s+v_areas := ARRAY\(SELECT a FROM unnest\(v_areas\) a WHERE a = 'profile'\)/);
  assert.match(sql, /array_remove\(v_auth\.scope_areas, 'legal'\)/);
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
