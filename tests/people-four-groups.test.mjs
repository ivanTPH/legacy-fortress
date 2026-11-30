import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PEOPLE_GROUPS, mayReceiveLink, peopleGroupsOf } from "../lib/contacts/peopleGroups.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const none = { sharedRecordCount: 0, isAttorney: false, isNominee: false };

test("four groups, in order", () => {
  assert.deepEqual(PEOPLE_GROUPS.map((group) => group.label), ["Access now", "If I can't manage", "After I die", "Linked only"]);
});

test("grouping reads what is saved; someone can be in more than one group", () => {
  assert.deepEqual(peopleGroupsOf({ relationship: "Son", linked_context: [{ role: "Beneficiary" }] }, none), ["linked_only"]);
  assert.deepEqual(peopleGroupsOf({}, { ...none, sharedRecordCount: 3 }), ["access_now"]);
  assert.deepEqual(peopleGroupsOf({ contact_role: "power_of_attorney" }, none), ["attorney"]);
  assert.deepEqual(peopleGroupsOf({}, { ...none, isAttorney: true, isNominee: true }), ["attorney", "after_death"]);
  assert.deepEqual(peopleGroupsOf({ contact_role: "executor" }, none), ["linked_only"]);
});

test("links: executors, advisers, attorneys, nominees and people with access now; never someone only named on the will", () => {
  assert.equal(mayReceiveLink({ contact_role: "executor" }, none), true);
  assert.equal(mayReceiveLink({ linked_context: [{ role: "Replacement executor" }] }, none), true);
  assert.equal(mayReceiveLink({ contact_role: "financial_advisor" }, none), true);
  assert.equal(mayReceiveLink({ contact_role: "power_of_attorney" }, none), true);
  assert.equal(mayReceiveLink({}, { ...none, isNominee: true }), true);
  assert.equal(mayReceiveLink({ relationship: "Daughter", linked_context: [{ role: "Beneficiary" }] }, none), false);
  assert.equal(mayReceiveLink({ contact_role: "friend_or_family", relationship: "Brother" }, none), false);
});

test("People screen uses the four groups and hides Invite for people only named on records", () => {
  const ui = read("components/contacts/ContactsNetworkWorkspace.tsx");
  assert.match(ui, /from\("legal_authorities"\)\.select\("person_id,status"\)\.eq\("owner_user_id", ownerUserId\)/);
  assert.match(ui, /from\("vault_nominations"\)\.select\("person_id,status"\)\.eq\("owner_user_id", ownerUserId\)\.eq\("status", "active"\)/);
  assert.match(ui, /contact\.invite_status === "not_invited" && contact\.email && !viewer\.readOnly && mayReceiveLink\(contact, factsFor\(contact\)\)/);
  assert.match(ui, /contact\.invite_status === "not_invited" && contact\.email && !namedOnly \?/);
  assert.match(ui, /label: "Named on records"/);
  assert.doesNotMatch(read("lib/contacts/peopleGroups.ts"), /supabase|insert|update/);
});

test("Remove person asks once: no extra page before the confirmation", () => {
  const ui = read("components/contacts/ContactsNetworkWorkspace.tsx");
  assert.doesNotMatch(ui, /handled by the canonical contact service/);
  assert.match(ui, /if \(view !== "remove" \|\| removeAsked\.current\) return;[\s\S]{0,80}void removePerson\(\)/);
  assert.match(ui, /confirmLabel: "Remove", tone: "danger" \}\)\)\) \{ onBack\(\); return; \}/);
});

test("no double asks: invitations send from the button that says Send; approving a request is one tap", () => {
  const people = read("components/contacts/ContactsNetworkWorkspace.tsx");
  assert.match(people, /contact\.invite_status === "not_invited" && !namedOnly \? <div className="lf-pp-row-action"><button[^>]*onClick=\{\(\) => void onInvite\(\)\}/);
  const linked = read("components/records/LinkedPeopleSection.tsx");
  assert.doesNotMatch(linked, /confirmInvite/);
  assert.match(linked, /void sendInvitation\(\); \}\}>\{busy \? "Sending…"/);
  assert.match(linked, /!savedMayGetLink \? <p>\{NAMED_ONLY_EXPLANATION\}<\/p>/);
  const requests = read("components/access-requests/AccessRequestsWorkspace.tsx");
  assert.match(requests, /void decideOwnerRequest\(selectedRequest, "approved"\); \}\}>Approve request/);
});
