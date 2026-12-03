#!/usr/bin/env node

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const APPROVED_BASE_URL = "https://test.mylegacyfortress.com";
const APPROVED_SUPABASE_URL = "https://supabase-test.mylegacyfortress.com";
const EXPECTED_SHA = process.env.EXPECTED_STAGING_SHA ?? "";

function required(name) {
  const value = String(process.env[name] ?? "").trim();
  if (!value) throw new Error(`missing_${name}`);
  return value;
}

function safeError(error) {
  const source = error && typeof error === "object" ? error : { message: String(error ?? "error") };
  const text = ["code", "message", "details", "hint"].map((field) => source[field]).filter(Boolean).join("; ") || "error";
  return String(text)
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/[\w.+-]+@[\w.-]+/g, "[email]")
    .replace(/(token|secret|password|api[_-]?key|authorization)\s*[=:]\s*[^;\s]+/gi, "$1=[redacted]")
    .slice(0, 600);
}

async function proveEnvironment() {
  if (process.env.LEGACY_FORTRESS_ALLOW_STAGING_ACCEPTANCE !== "true") throw new Error("staging_acceptance_not_authorised");
  if (process.env.APP_ENV !== "staging" || process.env.LEGACY_FORTRESS_ENV !== "staging") throw new Error("staging_environment_marker_missing");
  const baseUrl = required("BASE_URL").replace(/\/$/, "");
  const supabaseUrl = required("NEXT_PUBLIC_SUPABASE_URL").replace(/\/$/, "");
  if (baseUrl !== APPROVED_BASE_URL || supabaseUrl !== APPROVED_SUPABASE_URL) throw new Error("not_the_approved_staging_target");
  if (/(production|prod|live|\.supabase\.co)/i.test(`${baseUrl} ${supabaseUrl}`)) throw new Error("looks_production");
  if (!EXPECTED_SHA) throw new Error("missing_EXPECTED_STAGING_SHA");
  const version = await (await fetch(`${baseUrl}/api/version`, { cache: "no-store" })).json();
  if (version.env !== "staging" || version.commitSha !== EXPECTED_SHA) throw new Error("staging_version_mismatch");
  return { baseUrl, supabaseUrl, anonKey: required("NEXT_PUBLIC_SUPABASE_ANON_KEY"), serviceRoleKey: required("SUPABASE_SERVICE_ROLE_KEY") };
}

const makeClient = (url, key) => createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

async function must(promise, label) {
  const result = await promise;
  if (result.error) throw new Error(`${label}:${safeError(result.error)}`);
  return result.data;
}

async function mustFail(promise, label) {
  const result = await promise;
  if (!result.error) throw new Error(`${label}_unexpectedly_allowed`);
  return result.error;
}

let admin;
let config;
const created = { owners: [], users: [], admins: [], identityRequests: [] };

async function createPerson(run, role, password) {
  const email = `${run}-${role}@example.test`;
  const result = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `${run} ${role}`, synthetic_run_marker: run } });
  if (result.error || !result.data.user) throw new Error(`create_${role}:${safeError(result.error)}`);
  created.users.push(result.data.user.id);
  const client = makeClient(config.supabaseUrl, config.anonKey);
  const session = await client.auth.signInWithPassword({ email, password });
  if (session.error || !session.data.session) throw new Error(`sign_in_${role}:${safeError(session.error)}`);
  await trustSession(admin, session.data.session.access_token);
  return { id: result.data.user.id, email, client, token: session.data.session.access_token };
}

/**
 * New-device check (4 Nov 2026): this synthetic harness signs in with a password through the API, which
 * the database treats as a new device. Mark the session trusted with the server key, exactly as
 * "Remember this device" does after an emailed code. Harmless while the switch is off.
 */
async function trustSession(adminClient, accessToken) {
  try {
    const claims = JSON.parse(Buffer.from(String(accessToken).split(".")[1] ?? "", "base64url").toString("utf8"));
    if (!claims.session_id || !claims.sub) return;
    await adminClient.from("trusted_sessions").upsert({ session_id: claims.session_id, user_id: claims.sub, method: "remembered_device" }, { onConflict: "session_id" });
  } catch { /* before the new-device migration there is nothing to record */ }
}

async function invite(owner, person, run, role) {
  const now = new Date().toISOString();
  const contact = await must(admin.from("contacts").insert({
    owner_user_id: owner.id, user_id: owner.id, full_name: `${run} ${role}`, email: person.email, email_normalized: person.email,
    contact_role: role === "attorney" ? "power_of_attorney" : "trusted_contact", invite_status: "invite_sent", verification_status: "not_verified",
    source_type: "invitation", linked_context: [], created_at: now, updated_at: now,
  }).select("id").single(), `contact_${role}`);
  const token = crypto.randomUUID().replaceAll("-", "");
  const invitation = await must(admin.from("contact_invitations").insert({
    owner_user_id: owner.id, contact_id: contact.id, contact_name: `${run} ${role}`, contact_email: person.email,
    assigned_role: role === "attorney" ? "power_of_attorney" : "friend_or_family", invitation_status: "pending",
    invite_token_hash: crypto.createHash("sha256").update(token).digest("hex"), invited_at: now, sent_at: now, last_sent_at: now,
    expires_at: new Date(Date.now() + 30 * 86400000).toISOString(), permissions_override: { asset_ids: [] }, updated_at: now,
  }).select("id").single(), `invitation_${role}`);
  const accepted = await person.client.rpc("accept_contact_invitation", { p_invitation_id: invitation.id, p_token: token });
  if (accepted.error || !accepted.data?.[0]?.grant_id) throw new Error(`accept_${role}:${safeError(accepted.error)}`);
  return { contactId: contact.id, grantId: accepted.data[0].grant_id };
}


async function api(person, path, body, method = "POST") {
  const init = { method, headers: { authorization: `Bearer ${person.token}` } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { init.headers["content-type"] = "application/json"; init.body = JSON.stringify(body); }
  const response = await fetch(`${config.baseUrl}${path}`, init);
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

const ids = (rows) => rows.map((row) => row.id).sort();
const seenRecords = async (person) => ids(await must(person.client.from("records").select("id"), "visible_records"));
const seenAssets = async (person) => ids(await must(person.client.from("assets").select("id"), "visible_assets"));
const syntheticPdf = () => new Blob([Buffer.concat([Buffer.from("%PDF-1.4\n% synthetic acceptance only\n"), crypto.randomBytes(2048)])], { type: "application/pdf" });

/*
 * Journeys added 30 Nov – 3 Dec 2026 (owner: "Do all please"). Synthetic people only, on TEST, cleaned up below.
 *   A. After-death access follows the legal process: on a confirmed death with a death certificate the nominee sees
 *      their records but not the Will; the executor named on the Will sees the Will; at probate the nominee gets it.
 *   B. Attorney ("only if I lack capacity"): nothing until a request with evidence is approved; the owner can object;
 *      then Finances minus left-out categories, view only, never the Will; each view is logged for the owner.
 *   C. Adviser suggested change: only allowed details; nothing changes until the owner approves; then exactly that.
 *   D. Joint copy: offered only to a joint holder, without identifying numbers; accepted as their own record.
 */
async function main() {
  config = await proveEnvironment();
  admin = makeClient(config.supabaseUrl, config.serviceRoleKey);
  const run = `journeys-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const password = `Synthetic-${crypto.randomUUID()}-Only!`;
  const results = [];

  // ---- A. Death, then probate -------------------------------------------------------------------------------
  {
    const owner = await createPerson(run, "a-owner", password);
    const nominee = await createPerson(run, "a-nominee", password);
    const executor = await createPerson(run, "a-executor", password);
    const stranger = await createPerson(run, "a-stranger", password);
    created.owners.push(owner.id);
    const org = await must(admin.from("organisations").insert({ owner_user_id: owner.id, name: `${run} a org` }).select("id").single(), "a_org");
    const wallet = await must(admin.from("wallets").insert({ organisation_id: org.id, owner_user_id: owner.id }).select("id").single(), "a_wallet");
    const record = async (section, category, title, metadata = {}) => (await must(admin.from("records").insert({ owner_user_id: owner.id, section_key: section, category_key: category, title, metadata }).select("id").single(), `a_${category}`)).id;
    const pension = await record("finances", "pensions", `${run} pension`, { pension_type: "workplace_pension" });
    const will = await record("legal", "wills", `${run} will`);
    const nomineeLink = await invite(owner, nominee, run, "a-nominee");
    const executorLink = await invite(owner, executor, run, "a-executor");
    await must(admin.from("identity_assurance_states").upsert([nominee, executor].map((person) => ({ user_id: person.id, identity_level: 2, provider_key: "synthetic_acceptance" })), { onConflict: "user_id" }), "a_identity");
    await must(admin.from("record_links").insert({ owner_user_id: owner.id, record_id: will, record_type: "record", person_id: executorLink.contactId, role: "Executor", source: "manual", manual_origin: "people", created_by: owner.id }), "a_executor_link");
    await must(owner.client.rpc("lf_save_vault_nomination", { p_person_id: nomineeLink.contactId, p_scope: "whole_vault", p_records: [], p_notify_person: true }), "a_nominate");
    assert.deepEqual(await seenRecords(nominee), [], "nominee sees records while the owner is alive");

    await must(admin.from("wallets").update({ vault_lifecycle_state: "ESTATE_LOCKED" }).eq("id", wallet.id), "a_lock");
    const report = await must(admin.from("death_reports").insert({ owner_user_id: owner.id, claimant_user_id: stranger.id, claimant_role: "family_member", status: "confirmed", declaration_accepted: true, claimant_identity_level: 2, vault_state_at_report: "OWNER_ACTIVE" }).select("id").single(), "a_report");
    await mustFail(admin.rpc("lf_release_vault_nominations", { p_owner_user_id: owner.id, p_reviewer_user_id: owner.id, p_probate_case_id: null }), "a_release_without_certificate");
    await must(admin.from("death_report_evidence").insert({ death_report_id: report.id, owner_user_id: owner.id, uploaded_by_user_id: stranger.id, evidence_type: "death_certificate", storage_path: `synthetic/${run}/certificate.pdf`, file_name: "synthetic-certificate.pdf", mime_type: "application/pdf", size_bytes: 1 }), "a_certificate");
    await mustFail(owner.client.rpc("lf_release_vault_nominations", { p_owner_user_id: owner.id, p_reviewer_user_id: owner.id, p_probate_case_id: null }), "a_signed_in_release");
    const atDeath = await must(admin.rpc("lf_release_vault_nominations", { p_owner_user_id: owner.id, p_reviewer_user_id: owner.id, p_probate_case_id: null }), "a_release_death");
    assert.equal(atDeath[0].released, 2, "nominee and executor should both be released at death");
    assert.deepEqual(await seenRecords(nominee), [pension], "at death the nominee sees their records but not the Will");
    assert.deepEqual(await seenRecords(executor), [will], "at death the executor sees the Will only");
    assert.deepEqual(await seenRecords(stranger), [], "the reporter sees nothing");

    const probateCase = await must(admin.from("probate_cases").insert({ owner_user_id: owner.id, status: "approved", case_type: "probate_access", applicant_status_message: "Synthetic acceptance", required_evidence: [], audit_event_ids: [] }).select("id").single(), "a_case");
    await mustFail(admin.rpc("lf_release_vault_nominations", { p_owner_user_id: owner.id, p_reviewer_user_id: owner.id, p_probate_case_id: probateCase.id }), "a_probate_without_grant");
    await must(admin.from("probate_case_evidence").insert({ case_id: probateCase.id, owner_user_id: owner.id, evidence_type: "probate_grant", source: "case_upload", storage_bucket: "vault-docs", storage_path: `synthetic/${run}/grant.pdf`, file_name: "synthetic-grant.pdf", mime_type: "application/pdf", size_bytes: 1 }), "a_grant");
    await must(admin.rpc("lf_release_vault_nominations", { p_owner_user_id: owner.id, p_reviewer_user_id: owner.id, p_probate_case_id: probateCase.id }), "a_release_probate");
    assert.deepEqual(await seenRecords(nominee), [pension, will].sort(), "at probate the nominee gets the Will");
    await mustFail(nominee.client.from("records").update({ title: "changed" }).eq("id", pension).select("id").single(), "a_nominee_edit");
    results.push("death and probate: nominee records but not the Will at death, executor the Will, Will to nominee at probate, view only");
  }

  // ---- B. Attorney asks with evidence ------------------------------------------------------------------------
  {
    const owner = await createPerson(run, "b-owner", password);
    const attorney = await createPerson(run, "b-attorney", password);
    created.owners.push(owner.id);
    const org = await must(admin.from("organisations").insert({ owner_user_id: owner.id, name: `${run} b org` }).select("id").single(), "b_org");
    const wallet = await must(admin.from("wallets").insert({ organisation_id: org.id, owner_user_id: owner.id }).select("id").single(), "b_wallet");
    const record = async (section, category, title, metadata = {}) => (await must(admin.from("records").insert({ owner_user_id: owner.id, section_key: section, category_key: category, title, metadata }).select("id").single(), `b_${category}`)).id;
    const pension = await record("finances", "pensions", `${run} pension`, { pension_type: "workplace_pension" });
    const insurance = await record("finances", "insurance", `${run} insurance`, { policy_type: "life_insurance" });
    const will = await record("legal", "wills", `${run} will`);
    const house = (await must(admin.from("assets").insert({ organisation_id: org.id, wallet_id: wallet.id, owner_user_id: owner.id, section_key: "property", category_key: "property", title: `${run} house` }).select("id").single(), "b_house")).id;
    const link = await invite(owner, attorney, run, "attorney");
    await must(admin.from("identity_assurance_states").upsert({ user_id: attorney.id, identity_level: 2, provider_key: "synthetic_acceptance" }, { onConflict: "user_id" }), "b_identity");
    const authority = await must(owner.client.from("legal_authorities").insert({
      owner_user_id: owner.id, vault_id: wallet.id, person_id: link.contactId, authority_type: "lpa_property_finance",
      registered: "yes", usable_when: "lacks_capacity_only", scope_areas: ["finances"], excluded_categories: ["insurance"], created_by: owner.id,
    }).select("id").single(), "b_record_authority");
    await must(admin.from("legal_authorities").update({ status: "confirmed" }).eq("id", authority.id), "b_confirm");
    await mustFail(admin.rpc("lf_activate_legal_authority", { p_authority_id: authority.id, p_reviewer_user_id: owner.id }), "b_activate_without_request");

    const listed = await api(attorney, "/api/attorney/authorities", undefined, "GET");
    assert.equal(listed.status, 200);
    assert.ok(listed.payload.authorities?.some((item) => item.id === authority.id && item.canRequest), "attorney can't see the authority to ask");
    const ask = async () => { const form = new FormData(); form.set("statement", "Synthetic acceptance: capacity letter"); form.set("file", syntheticPdf(), "synthetic-letter.pdf"); return api(attorney, `/api/attorney/authorities/${authority.id}/request`, form); };
    const first = await ask();
    assert.equal(first.status, 200, `request failed: ${safeError(first.payload)}`);
    assert.equal((await ask()).status, 409, "a second open request was accepted");
    const ownerSees = await must(owner.client.from("legal_authority_use_requests").select("id,status"), "b_owner_requests");
    assert.equal(ownerSees.length, 1, "owner can't see the request");
    const kinds = async (person) => (await must(person.client.from("user_notifications").select("kind"), "b_kinds")).map((row) => row.kind);
    assert.ok((await kinds(owner)).includes("authority_use_requested"), "owner not told at once");
    const evidenceRead = await attorney.client.from("legal_authority_use_evidence").select("id");
    assert.ok(evidenceRead.error || evidenceRead.data.length === 0, "attorney can read evidence rows"); // no table access at all for signed-in people
    const objected = await api(owner, `/api/authority-requests/${first.payload.requestId}/object`, {});
    assert.equal(objected.status, 200, `objection failed: ${safeError(objected.payload)}`);
    await mustFail(admin.rpc("lf_activate_legal_authority", { p_authority_id: authority.id, p_reviewer_user_id: owner.id }), "b_activate_after_objection");

    const second = await ask();
    assert.equal(second.status, 200, `second request failed: ${safeError(second.payload)}`);
    await must(admin.from("legal_authority_use_requests").update({ status: "approved", reviewed_by: owner.id, reviewed_at: new Date().toISOString() }).eq("id", second.payload.requestId), "b_approve");
    await must(admin.rpc("lf_activate_legal_authority", { p_authority_id: authority.id, p_reviewer_user_id: owner.id }), "b_activate");
    assert.deepEqual(await seenRecords(attorney), [pension], "attorney should see Finances minus insurance, never the Will");
    assert.deepEqual(await seenAssets(attorney), [], "attorney sees Property without it being ticked");
    await mustFail(attorney.client.from("records").update({ title: "changed" }).eq("id", pension).select("id").single(), "b_attorney_edit");
    await must(attorney.client.rpc("lf_log_linked_view", { p_owner_user_id: owner.id, p_kind: "record", p_record_id: pension }), "b_log");
    await must(attorney.client.rpc("lf_log_linked_view", { p_owner_user_id: owner.id, p_kind: "record", p_record_id: will }), "b_log_will");
    const log = await must(owner.client.from("linked_record_views").select("record_id"), "b_owner_log");
    assert.deepEqual(log.map((row) => row.record_id), [pension], "view log should hold the pension only");
    assert.equal((await must(attorney.client.from("linked_record_views").select("id"), "b_attorney_log")).length, 0, "attorney can read the log");
    void insurance; void will; void house;
    results.push("attorney: nothing until a request with evidence is approved, owner told and objection blocks, Finances minus left-out category, view only, views logged");
  }

  // ---- C. Adviser suggests a change ---------------------------------------------------------------------------
  {
    const owner = await createPerson(run, "c-owner", password);
    const adviser = await createPerson(run, "c-adviser", password);
    created.owners.push(owner.id);
    const org = await must(admin.from("organisations").insert({ owner_user_id: owner.id, name: `${run} c org` }).select("id").single(), "c_org");
    const wallet = await must(admin.from("wallets").insert({ organisation_id: org.id, owner_user_id: owner.id }).select("id").single(), "c_wallet");
    const asset = (await must(admin.from("assets").insert({ organisation_id: org.id, wallet_id: wallet.id, owner_user_id: owner.id, section_key: "finances", category_key: "bank", title: `${run} account`, metadata_json: { account_type: "current_account", estimated_value: "1000", account_holder: "Synthetic" } }).select("id").single(), "c_asset")).id;
    const link = await invite(owner, adviser, run, "c-adviser");
    await must(admin.from("identity_assurance_states").upsert({ user_id: adviser.id, identity_level: 2, provider_key: "synthetic_acceptance" }, { onConflict: "user_id" }), "c_identity");
    // What the completed ID check does to the link (verified, no records); suggesting still needs the owner's permission below.
    await must(admin.from("account_access_grants").update({ activation_status: "verified" }).eq("id", link.grantId), "c_verified");
    const before = await api(adviser, "/api/suggestions/change", { assetId: asset, changes: { estimated_value: "2500" } });
    assert.equal(before.status, 403, "suggested without permission");
    await must(admin.from("record_suggestion_permissions").insert({ owner_user_id: owner.id, grant_id: link.grantId, asset_id: asset }), "c_permission");
    const sent = await api(adviser, "/api/suggestions/change", { assetId: asset, changes: { estimated_value: "£2,500.00", account_number: "12345678" }, note: "Synthetic statement" });
    assert.equal(sent.status, 200, `suggestion failed: ${safeError(sent.payload)}`);
    const unchanged = await must(admin.from("assets").select("metadata_json").eq("id", asset).single(), "c_unchanged");
    assert.equal(unchanged.metadata_json.estimated_value, "1000", "suggesting changed the record");
    const pending = await must(owner.client.from("record_suggestions").select("id,kind,proposed_changes,status"), "c_owner_sees");
    assert.equal(pending.length, 1);
    assert.deepEqual(pending[0].proposed_changes, { estimated_value: "2500.00" }, "only allowed details should be suggested");
    const approved = await api(owner, `/api/suggestions/${pending[0].id}`, { action: "approve" });
    assert.equal(approved.status, 200, `approve failed: ${safeError(approved.payload)}`);
    const after = await must(admin.from("assets").select("metadata_json,value_minor").eq("id", asset).single(), "c_after");
    assert.equal(after.metadata_json.estimated_value, "2500.00");
    assert.equal(after.metadata_json.account_holder, "Synthetic", "other details changed");
    assert.equal(Number(after.value_minor), 250000);
    assert.equal((await must(owner.client.from("record_suggestions").select("status").eq("id", pending[0].id).single(), "c_status")).status, "applied");
    results.push("adviser change: refused without permission, only allowed details, nothing until approved, then exactly that");
  }

  // ---- D. Joint holder gets their own copy -------------------------------------------------------------------
  {
    const owner = await createPerson(run, "d-owner", password);
    const holder = await createPerson(run, "d-holder", password);
    const other = await createPerson(run, "d-other", password);
    created.owners.push(owner.id);
    const original = (await must(admin.from("records").insert({
      owner_user_id: owner.id, section_key: "finances", category_key: "investments", title: `${run} joint ISA`, value_minor: 1234500, currency_code: "GBP",
      metadata: { investment_type: "stocks_and_shares_isa", account_number: "12345678", sort_code: "00-00-00", platform: "Synthetic" },
    }).select("id").single(), "d_record")).id;
    const holderLink = await invite(owner, holder, run, "d-holder");
    const otherLink = await invite(owner, other, run, "d-other");
    await must(admin.from("identity_assurance_states").upsert([holder, other].map((person) => ({ user_id: person.id, identity_level: 2, provider_key: "synthetic_acceptance" })), { onConflict: "user_id" }), "d_identity");
    // What the completed ID check does to each link (verified, no records shared).
    await must(admin.from("account_access_grants").update({ activation_status: "verified" }).in("id", [holderLink.grantId, otherLink.grantId]), "d_verified");
    await must(owner.client.from("record_links").insert({ owner_user_id: owner.id, record_id: original, record_type: "record", person_id: holderLink.contactId, role: "Joint holder", source: "manual", manual_origin: "people", created_by: owner.id }), "d_joint_link");
    const notJoint = await api(owner, "/api/joint-copies/offer", { assetId: original, personId: otherLink.contactId, kind: "record" });
    assert.equal(notJoint.status, 403, "offered a copy to someone who isn't a joint holder");
    const offered = await api(owner, "/api/joint-copies/offer", { assetId: original, personId: holderLink.contactId, kind: "record" });
    assert.equal(offered.status, 200, `offer failed: ${safeError(offered.payload)}`);
    assert.equal((await must(other.client.from("joint_record_copies").select("id"), "d_other_offers")).length, 0, "someone else sees the offer");
    const offers = await must(holder.client.from("joint_record_copies").select("*"), "d_offers");
    assert.equal(offers.length, 1, "joint holder can't see the offer");
    assert.deepEqual(Object.keys(offers[0].snapshot.metadata ?? {}).sort(), ["investment_type", "platform"], "identifying numbers in the copy");
    assert.deepEqual(await seenRecords(holder), [], "an offer opened the owner's record");
    const copy = await must(holder.client.from("records").insert({
      owner_user_id: holder.id, section_key: offers[0].snapshot.section_key, category_key: offers[0].snapshot.category_key, title: offers[0].snapshot.title,
      value_minor: offers[0].snapshot.value_minor, currency_code: offers[0].snapshot.currency_code, metadata: { ...offers[0].snapshot.metadata, joint_with: offers[0].owner_name ?? "" },
    }).select("id").single(), "d_copy");
    await must(holder.client.rpc("lf_answer_joint_copy", { p_id: offers[0].id, p_accept: true, p_copy_asset_id: copy.id }), "d_accept");
    assert.deepEqual(await seenRecords(holder), [copy.id], "joint holder should see only their own copy");
    assert.equal((await must(owner.client.from("joint_record_copies").select("status").eq("id", offers[0].id).single(), "d_status")).status, "accepted");
    const ownerKinds = (await must(owner.client.from("user_notifications").select("kind"), "d_kinds")).map((row) => row.kind);
    assert.ok(ownerKinds.includes("joint_copy_accepted"), "owner not told the copy was accepted");
    await mustFail(holder.client.rpc("lf_answer_joint_copy", { p_id: offers[0].id, p_accept: true, p_copy_asset_id: copy.id }), "d_accept_twice");
    results.push("joint copy: only to a joint holder, no identifying numbers, holder gets their own copy (not the original), owner told");
  }

  console.log(JSON.stringify({ hosted: true, run, checks: results }, null, 2));
  if (process.env.GITHUB_ACTIONS === "true") console.log(`::notice title=Journeys acceptance::passed ${results.length} journeys: ${results.map((item) => item.split(":")[0]).join(", ")}`);
}

async function cleanup() {
  if (!admin) return [];
  const failures = [];
  for (const ownerId of created.owners) {
    const grants = await admin.from("account_access_grants").update({ activation_status: "revoked", paused_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("owner_user_id", ownerId);
    if (grants.error) failures.push("grants");
    const invitations = await admin.from("contact_invitations").update({ invitation_status: "revoked", revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("owner_user_id", ownerId);
    if (invitations.error) failures.push("invitations");
  }
  for (const userId of created.users) {
    const identity = await admin.from("identity_assurance_states").delete().eq("user_id", userId);
    if (identity.error) failures.push("identity");
  }
  return failures;
}

try {
  await main();
} catch (error) {
  console.error(JSON.stringify({ hosted: false, error: safeError(error) }));
  if (process.env.GITHUB_ACTIONS === "true") console.log(`::error title=Journeys acceptance::${safeError(error).replace(/[\r\n]+/g, " ")}`);
  process.exitCode = 1;
} finally {
  const failures = await cleanup();
  if (failures.length) { console.error(JSON.stringify({ cleanup: "FAILED", failures })); process.exitCode = 1; }
  else if (admin) console.error(JSON.stringify({ cleanup: "synthetic_fixture_cleanup_complete", grants: "revoked", auth_users_and_rows: "retained_for_audit_integrity" }));
}
