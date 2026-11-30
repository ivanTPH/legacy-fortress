import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

test("People I Trust uses compact rows with progressive person details", () => {
  const contactsWorkspace = fs.readFileSync(path.join(root, "components/contacts/ContactsNetworkWorkspace.tsx"), "utf8");
  const invitationManager = fs.readFileSync(path.join(root, "app/(app)/components/dashboard/ContactInvitationManager.tsx"), "utf8");

  assert.match(contactsWorkspace, /PersonDetailDrawer/);
  assert.match(contactsWorkspace, /lf-person-drawer/);
  assert.match(contactsWorkspace, /InvitationProgressTracker/);
  assert.doesNotMatch(contactsWorkspace, /<InvitationProgressTracker contact=\{contact\} compact \/>/);
  assert.match(contactsWorkspace, /setDismissedContactId/);
  assert.match(contactsWorkspace, /document\.body\.style\.overflow/);
  assert.match(contactsWorkspace, /event\.key === "Escape"/);
  assert.match(contactsWorkspace, /onClose=\{closeContact\}/);
  assert.match(contactsWorkspace, /label="Edit"/);
  // Invite is a labelled button (UX review Stage 3), not a paper-plane icon.
  assert.match(contactsWorkspace, /className="lf-contact-invite-button"/);
  assert.match(contactsWorkspace, /"Sending…" : "Invite"/);
  assert.match(contactsWorkspace, /variant="round"/);
  assert.doesNotMatch(contactsWorkspace, /CONTACTS BUILD CHECK/);
  assert.doesNotMatch(contactsWorkspace, /Linked to record(?!s)/);
  assert.doesNotMatch(contactsWorkspace, /Manage selected contact/);
  assert.match(contactsWorkspace, /Friend or family/);
  assert.match(contactsWorkspace, /startAddContact/);
  assert.match(contactsWorkspace, /Add contact/);
  assert.match(contactsWorkspace, /Edit relationship/);
  assert.match(contactsWorkspace, /Changing a relationship does not grant Vault access/);
  assert.match(contactsWorkspace, /RELATIONSHIP_ROLE_GROUPS/);
  assert.match(contactsWorkspace, /<optgroup/);
  assert.doesNotMatch(contactsWorkspace, /label: "Advisor"/);
  assert.match(contactsWorkspace, /PersonVaultAccessSummary/);
  // Person panel follows V5.2 Vault access › N (va-n1).
  assert.match(contactsWorkspace, /Linked to records/);
  assert.match(contactsWorkspace, /Nominate for after I die/);
  assert.match(contactsWorkspace, /view=after&setup=/);
  assert.match(contactsWorkspace, /Being linked, invited or ID-checked never opens your Vault/);
  assert.match(contactsWorkspace, /Access granted/);
  assert.match(contactsWorkspace, /Edit access/);
  assert.match(contactsWorkspace, /sharedRecords\.map/);
  assert.match(contactsWorkspace, /Can see/);
  assert.match(contactsWorkspace, /contact\.invite_status === "not_invited" && contact\.email && !namedOnly \? <button[^\n]*onInvite/);
  assert.match(contactsWorkspace, /Choose individual records/);
  assert.match(contactsWorkspace, /Give access/);
  assert.match(contactsWorkspace, /getAddContactPreset/);
  assert.match(contactsWorkspace, /Cancel/);
  assert.match(contactsWorkspace, /<ContactInvitationManager[\s\S]*mode="full"/);

  assert.match(invitationManager, /Add contact/);
  assert.match(invitationManager, /My wallet - all/);
  assert.match(invitationManager, /initialAllowedSections/);
  assert.match(invitationManager, /Send invite/);
  assert.match(invitationManager, /Resend invite/);
  assert.match(invitationManager, /Replace/);
  assert.match(invitationManager, /Remove/);
  assert.match(invitationManager, /Cancel/);
  assert.match(invitationManager, /Save this contact setup/);
  assert.ok(
    invitationManager.indexOf("Save this contact setup") < invitationManager.indexOf("Linked records and document permissions"),
    "contact save controls must appear before expanded linked-record permission details",
  );
  assert.match(invitationManager, /const showInvitationQueue = isDashboardMode;/);
});

test("person presentation keeps relationship, invitation and access distinct", () => {
  const contactsWorkspace = fs.readFileSync(path.join(root, "components/contacts/ContactsNetworkWorkspace.tsx"), "utf8");
  const invitationManager = fs.readFileSync(path.join(root, "app/(app)/components/dashboard/ContactInvitationManager.tsx"), "utf8");

  assert.match(contactsWorkspace, /Recorded/);
  assert.match(contactsWorkspace, /Invitation awaiting acceptance/);
  assert.match(contactsWorkspace, /Being recorded as an executor does not give this person access/i);
  assert.match(contactsWorkspace, /invitation has not been accepted.*never grants record access/i);
  assert.match(contactsWorkspace, /source_kind !== "invitation"/);
  assert.match(invitationManager, /Being linked does not automatically give this person access/);
  assert.match(invitationManager, /Identity verification does not establish legal authority/);
});

test("focused People I Trust actions use canonical invitation and scoped access persistence", { skip: "superseded design or behaviour; kept for history (cleanup 23 Nov 2026)" }, () => {
  const contactsWorkspace = fs.readFileSync(path.join(root, "components/contacts/ContactsNetworkWorkspace.tsx"), "utf8");

  assert.match(contactsWorkspace, /toAccessActivationStatus\(contact\.verification_status\)/);
  assert.match(contactsWorkspace, /revoked_at: new Date\(\)\.toISOString\(\)/);
  assert.match(contactsWorkspace, /sendContactInvite\(supabase/);
  assert.match(contactsWorkspace, /buildScopedPermissionPayload/);
  assert.match(contactsWorkspace, /loadPeopleScopeResourcesForOwner/);
  assert.match(contactsWorkspace, /account_access_grants.*update|from\("account_access_grants"\)/s);
  assert.match(contactsWorkspace, /role_assignments.*update|from\("role_assignments"\)/s);
  assert.match(contactsWorkspace, /access_updated/);
  assert.match(contactsWorkspace, /access_revoked/);
  assert.match(contactsWorkspace, /Save access/);
  assert.match(contactsWorkspace, /Revoke all/);
  assert.doesNotMatch(contactsWorkspace, /Delivered|Opened/);
});
