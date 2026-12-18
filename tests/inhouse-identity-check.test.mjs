import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("automatic verification only on a clear pass, never for case-bound checks, and never gives access", () => {
  const service = read("lib/identity-verification/service.ts");
  assert.match(service, /if \(assessment\.outcome === "auto_verified" && !caseBound\)/);
  assert.match(service, /const caseBound = request\.verification_purpose === "admin_review";/);
  const face = read("lib/identity-verification/faceAnalysis.ts");
  assert.match(face, /outcome: reasons\.length === 0 \? "auto_verified" : "needs_review"/);
  assert.match(face, /motion_check_not_passed/);
  assert.match(face, /antispoof_below_threshold/);
  assert.doesNotMatch(face, /insert\(|upsert\(|from\("/);

  const provider = read("lib/identity-verification/inhouseReviewProvider.ts");
  assert.match(provider, /decision: usable \? "review_required" : "failed"/);
  assert.match(provider, /identityLevel: null/);
  assert.match(provider, /inhouse_review_level_2_only/);
  const ui = read("components/identity/ReviewerIdentityCheck.tsx");
  assert.match(ui, /Checking your ID doesn’t give you access to anything/);
});

test("only reviewer checks can be approved by hand, by a different person, with notes", () => {
  const service = read("lib/identity-verification/service.ts");
  const decide = service.slice(service.indexOf("export async function recordReviewerDecision"));
  assert.match(decide, /request\.provider_key !== INHOUSE_REVIEW_PROVIDER_KEY\) throw new Error\("identity_manual_decision_not_supported"\)/);
  assert.match(decide, /request\.status !== "review_required"/);
  assert.match(decide, /identity_self_review_not_permitted/);
  assert.match(decide, /cleanupExpiredIdentityEvidence/);
  const ops = read("lib/admin/operations.ts");
  assert.match(ops, /throw new Error\("identity_manual_decision_not_supported"\)/);
  const adminRoute = read("app/api/internal/admin/verifications/route.ts");
  assert.match(adminRoute, /identityRequest\.data\.provider_key === INHOUSE_REVIEW_PROVIDER_KEY/);
  assert.match(read("lib/identity-verification/inhouseReviewProvider.ts"), /INHOUSE_REVIEW_PROVIDER_KEY = "lf_inhouse_review_v1"/);
  const route = read("app/api/internal/admin/verifications/route.ts");
  assert.match(route, /Decision notes are required before approving or rejecting verification/);
});

test("reviewers see photos only through short-lived, audited links while a check is waiting", () => {
  const route = read("app/api/internal/admin/verifications/[requestId]/evidence/route.ts");
  assert.match(route, /verification:decide/);
  assert.match(route, /Identity evidence viewed/);
  // Audit records only whether photos existed, never the links.
  assert.match(route, /metadata: \{ document_present: Boolean\(links\.documentUrl\), selfie_present: Boolean\(links\.selfieUrl\), expires_in_seconds: links\.expiresInSeconds \}/);
  const service = read("lib/identity-verification/service.ts");
  assert.match(service, /const expiresInSeconds = 60;/);
  assert.match(service, /identity_evidence_not_reviewable/);
});

test("the email code is hashed, short-lived and limited", () => {
  const code = read("lib/identity-verification/presenceCode.ts");
  assert.match(code, /createHmac\("sha256"/);
  assert.match(code, /const CODE_MINUTES = 10;/);
  assert.match(code, /const MAX_ATTEMPTS = 5;/);
  assert.match(code, /timingSafeEqual/);
  assert.match(code, /presence_code_requires_verified_id/);
  assert.doesNotMatch(code, /presence_code: code|console\.log/);
});

test("every identity event the service writes is allowed by the database", () => {
  const service = read("lib/identity-verification/service.ts");
  const migrations = fs.readdirSync(new URL("../supabase/migrations/", import.meta.url)).filter((name) => name.endsWith(".sql")).sort();
  const definitions = migrations.map((name) => read(`supabase/migrations/${name}`)).join("\n");
  const lastCheck = definitions.lastIndexOf("CHECK (event_type IN (");
  assert.ok(lastCheck > 0, "event type constraint not found");
  const allowed = new Set([...definitions.slice(lastCheck, lastCheck + 4000).matchAll(/'([a-z_]+)'/g)].map((match) => match[1]));
  const used = [...service.matchAll(/recordIdentityEvent\([^;]*?"([a-z_]+)"(?: : "([a-z_]+)")?, "(?:user|admin|system|provider)"/g)].flatMap((match) => [match[1], match[2]]).filter(Boolean);
  assert.ok(used.length > 5);
  for (const name of used) assert.ok(allowed.has(name), `identity event not allowed by the database: ${name}`);
});

test("the identity queue stays bounded and looks rows up in small batches", () => {
  const ops = read("lib/admin/operations.ts");
  // Since 18 Dec 2026: waiting checks always load (up to 1,000), plus the newest 200 of everything else.
  const queue = ops.slice(ops.indexOf('const IDENTITY_SELECT = "id,user_id,verification_purpose'));
  assert.match(queue, /\.limit\(1000\)/);
  assert.match(queue, /\.limit\(200\)/);
  assert.match(queue, /index \+= 50/);
  assert.doesNotMatch(queue.slice(0, 3000), /\.in\("request_id", identityRequestIds\)/);
});

test("death reports and Powers of Attorney need a fresh check that only a person decides", () => {
  const service = read("lib/identity-verification/service.ts");
  assert.match(service, /identity_case_check_decided_with_case/);
  assert.match(service, /report\.data\.claimant_user_id !== userId\) throw new Error\("identity_case_invalid"\)/);
  assert.match(service, /contact\.data\?\.linked_user_id !== userId\) throw new Error\("identity_case_invalid"\)/);
  const authorities = read("lib/admin/legalAuthorities.ts");
  assert.match(authorities, /The attorney hasn’t done a fresh ID check for this authority yet/);
  const release = read("components/admin/ProbateReleasePanel.tsx");
  assert.match(release, /Only a person can release a Vault/);
  assert.match(release, /!evidenceChecked/);
  const evidence = read("app/api/internal/admin/estate-cases/death-reports/[reportId]/evidence/route.ts");
  assert.match(evidence, /verification:decide/);
  assert.match(evidence, /Death report evidence viewed/);
  assert.match(read("lib/estate-lifecycle/service.ts"), /request_evidence\"\) update\.status = \"evidence_required\"/);
});

test("ID result email: never to synthetic addresses, no photos or scores, says where to look", async () => {
  const { isDeliverableAddress, renderIdentityResultEmail } = await import("../lib/identity-verification/resultEmail.ts");
  for (const address of ["a@example.test", "x@example.com", "y@foo.invalid", "nobody", "", null]) assert.equal(isDeliverableAddress(address), false, String(address));
  assert.equal(isDeliverableAddress("ivan@me.com"), true);
  const ok = renderIdentityResultEmail("verified", "https://test.mylegacyfortress.com/");
  assert.match(ok.text, /verified/);
  assert.match(ok.text, /https:\/\/test\.mylegacyfortress\.com\/profile/);
  const no = renderIdentityResultEmail("not_verified", "https://test.mylegacyfortress.com");
  for (const message of [ok, no]) assert.doesNotMatch(`${message.text}${message.html}`, /score|similarity|<img/i);
});

test("an existing ID check is reused on acceptance, never for death reports or Powers of Attorney", () => {
  const service = read("lib/identity-verification/service.ts");
  const reuse = service.slice(service.indexOf("export async function reuseExistingVerification"));
  assert.match(reuse, /identity_level/);
  assert.match(reuse, /expires <= Date\.now\(\)/);
  assert.match(reuse, /linked_user_id !== userId/);
  // Only the identity gate on the person's own grant changes; never which records they can see.
  assert.doesNotMatch(reuse, /permissions_override|asset_ids|record_ids/);
  const accept = read("app/invite/accept/InvitationAcceptPageClient.tsx");
  assert.match(accept, /\/api\/identity-verification\/reuse/);
  // Case-bound checks (death report, Power of Attorney) still always start fresh.
  assert.match(read("components/identity/ReviewerIdentityCheck.tsx"), /A fresh check for a case always starts new/);
});

test("a sent invitation is never shown as accepted", async () => {
  const { describeInvitationEvent } = await import("../lib/notifications/invitationEvents.ts");
  assert.equal(describeInvitationEvent("auth_request_accepted", { contact_email: "a@b.test" }).title, "Invite sent");
  assert.equal(describeInvitationEvent("auth_request_accepted", { contact_email: "a@b.test" }, "Jacqui Yardley").title, "Invite sent to Jacqui");
  assert.equal(describeInvitationEvent("person_told", { contact_name: "Jacqui" }).title, "Invite sent to Jacqui");
  assert.equal(describeInvitationEvent("accepted").title, "Invitation accepted");
  assert.equal(describeInvitationEvent("failed").kind, "failed");
});
