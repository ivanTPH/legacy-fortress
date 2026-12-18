import { isDeliverableAddress } from "../email/deliverable.ts";
import { DIRECT_ORIGIN, loadAccountOrigins, organisationDisplayName, type AccountOrigin } from "./accountOrigins.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminUserRow } from "./access.ts";
import { MASTER_ADMIN_EMAIL, normalizeAdminEmail } from "./access.ts";
import { normalizeAdminRole } from "./capabilities.ts";
import { adminLifecycleError } from "./lifecycleSecurity.ts";
import { buildVerificationActionKey, deriveBlockingState } from "../workflow/blockingModel.ts";
import { ROLE_RULES, type CollaboratorRole } from "../access-control/roles.ts";

type AnySupabaseClient = SupabaseClient;
type AdminRowsResponse = {
  data: Array<Record<string, unknown>> | null;
  error: { message: string } | null;
};
type AdminRowResponse = {
  data: Record<string, unknown> | null;
  error: { message: string } | null;
};

type AuthListUser = {
  id: string;
  email?: string | null;
  created_at?: string | null;
  last_sign_in_at?: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: { display_name?: string | null; full_name?: string | null } | null;
};

type UserProfileRow = {
  user_id: string;
  display_name?: string | null;
};

type VerificationQueueRow = {
  id: string;
  owner_user_id: string;
  role_assignment_id: string;
  request_type: string;
  request_status: string;
  evidence_document_path: string | null;
  submitted_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_notes: string | null;
};

type RoleAssignmentRow = {
  id: string;
  invitation_id: string;
  owner_user_id: string;
  assigned_role: string;
  activation_status: string;
  updated_at?: string | null;
};

type ContactInvitationRow = {
  id: string;
  contact_id: string | null;
  contact_name: string | null;
  contact_email: string | null;
  invitation_status: string;
  sent_at?: string | null;
  last_sent_at?: string | null;
  invited_at?: string | null;
  accepted_at?: string | null;
  rejected_at?: string | null;
  revoked_at?: string | null;
  accepted_user_id?: string | null;
  assigned_role?: string | null;
  permissions_override?: Record<string, unknown> | null;
  owner_user_id: string;
};

type ContactRow = {
  id: string;
  full_name: string;
  email: string | null;
  relationship: string | null;
};

type BillingProfileRow = {
  user_id: string;
  account_plan?: string | null;
  plan_status?: string | null;
  monthly_charge?: number | null;
  billing_currency?: string | null;
};

type EnterpriseMembershipContextRow = {
  user_id: string;
  organisation_id: string;
  organisation_role: string;
  membership_status: string;
};

type EnterpriseOrganisationContextRow = {
  id: string;
  name: string;
  status: string;
};
type EnterpriseOrganisationRow = { id: string; legal_name?: string | null; trading_name?: string | null; status: string };

export type AdminLookupResult = {
  userId: string;
  email: string;
  displayName: string;
  createdAt: string;
  lastSignInAt: string;
  hasProfile: boolean;
  counts: {
    assets: number;
    documents: number;
    contacts: number;
    invitations: number;
    linkedAccessGrants: number;
    verificationRequests: number;
  };
  commercial: {
    accountPlan: string;
    planStatus: string;
    monthlyCharge: number;
    billingCurrency: string;
  };
  organisations: Array<{
    id: string;
    name: string;
    role: string;
    status: string;
  }>;
  /** How the account was created (Direct / Via partner / Invited by a customer) and whether it is a test account. */
  origin: AccountOrigin;
  isTest: boolean;
};

export type AdminUserOperationalDetail = AdminLookupResult & {
  /** For support actions (20 Nov 2026): whether the sign-up email is confirmed, and whether email can be sent. */
  support: { emailConfirmed: boolean; deliverable: boolean };
  profile: {
    displayName: string | null;
    hasProfile: boolean;
  };
  /** People the customer added, without names or emails (owner decision 16 Nov 2026). */
  contacts: Array<{
    id: string;
    label: string;
    role: string | null;
    relationship: string | null;
    inviteStatus: string | null;
    verificationStatus: string | null;
  }>;
  /** Records and documents: area, type, status, size and dates only. */
  records: Array<{ id: string; area: string; type: string; status: string; createdAt: string; updatedAt: string }>;
  documentList: Array<{ id: string; area: string; kind: string; mimeType: string; sizeBytes: number; createdAt: string }>;
  invitations: Array<{
    id: string;
    assignedRole: string;
    invitationStatus: string;
    sentAt: string | null;
    acceptedAt: string | null;
    revokedAt: string | null;
  }>;
  accessGrants: Array<{
    id: string;
    invitationId: string | null;
    activationStatus: string;
    updatedAt: string | null;
  }>;
  verificationRequests: Array<{
    id: string;
    requestType: string;
    requestStatus: string;
    submittedAt: string;
    reviewedAt: string | null;
  }>;
  unavailableActions: Array<{
    action: string;
    reason: string;
  }>;
};

export type AdminVerificationItem = {
  id: string;
  ownerUserId: string;
  ownerName: string;
  assignedRole: string;
  activationStatus: string;
  requestType: string;
  requestStatus: string;
  submittedAt: string;
  reviewedAt: string | null;
  reviewNotes: string | null;
  contactName: string;
  contactEmail: string;
  evidencePath: string | null;
  providerKey?: string;
  purpose?: string;
  documentType?: string | null;
  documentCountry?: string | null;
  livenessStatus?: string | null;
  faceMatchResult?: string | null;
  assignedReviewerUserId?: string | null;
  assignedReviewerName?: string | null;
  manualReviewRequired?: boolean;
  reasonCode?: string | null;
};

export type AdminSupportSnapshot = {
  counts: {
    pendingInvitations: number;
    readyToSendInvitations: number;
    verificationAwaitingReview: number;
    linkedAccountsActive: number;
    invitationIssues: number;
  };
  issues: Array<{
    invitationId: string;
    ownerUserId: string;
    ownerName: string;
    contactName: string;
    contactEmail: string;
    assignedRole: string;
    invitationStatus: string;
    sentAt: string | null;
    activationStatus: string;
    issueLabel: string;
    caseId: string | null;
    caseStatus: string | null;
    casePriority: string | null;
    assignedAdminUserId: string | null;
  }>;
};

export type AdminSupportInvitationDetail = {
  case: AdminAccessOperationsCase | null;
  invitation: {
    id: string;
    ownerUserId: string;
    ownerName: string;
    ownerEmail: string | null;
    contactId: string | null;
    contactName: string;
    contactEmail: string;
    assignedRole: string;
    invitationStatus: string;
    activationStatus: string;
    sentAt: string | null;
    lastSentAt: string | null;
    invitedAt: string | null;
    acceptedAt: string | null;
    rejectedAt: string | null;
    revokedAt: string | null;
    linkedAccountUserId: string | null;
    issueLabel: string;
    availableActions: Array<"resend" | "revoke">;
  };
  contact: {
    id: string;
    fullName: string;
    email: string | null;
    relationship: string | null;
  } | null;
  roleAssignment: {
    id: string;
    assignedRole: string;
    activationStatus: string;
    updatedAt: string | null;
  } | null;
  accessGrant: {
    id: string;
    activationStatus: string;
    updatedAt: string | null;
  } | null;
  events: Array<{
    id: string;
    eventType: string;
    createdAt: string;
    payload: Record<string, unknown>;
  }>;
};

export type AdminAccessOperationsCase = {
  id: string;
  invitationId: string;
  status: string;
  priority: string;
  assignedAdminUserId: string | null;
  reasonCode: string | null;
  reasonSummary: string | null;
  resolutionCode: string | null;
  createdBy: string;
  updatedBy: string;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  notes: Array<{ id: string; note: string; createdBy: string; createdAt: string }>;
};

export type SupportOperationalState = "needs_attention" | "verification_required" | "terminal";

export type AdminAuditHistoryItem = {
  id: string;
  category: string;
  action: string;
  result: string;
  actorEmail: string | null;
  actorRole: string | null;
  resourceType: string;
  resourceLabel: string | null;
  route: string;
  policyDecision: string;
  createdAt: string;
};

export type VerificationAction = "approve" | "reject" | "review" | "retry" | "assign_to_me" | "assign" | "add_note";
export type AdminUserLifecycleAction = "activate" | "deactivate" | "change_role";
export type AdminUserLifecyclePlan = {
  adminUserId: string;
  action: AdminUserLifecycleAction;
  before: AdminUserRow;
  after: AdminUserRow;
  patch: Record<string, unknown>;
  reason: string | null;
};

export function normalizeAuditHistoryLimit(value: string | number | null | undefined) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return 50;
  return Math.min(Math.max(parsed, 1), 100);
}

export function buildVerificationMutation(action: VerificationAction) {
  if (action === "approve") {
    return {
      requestStatus: "approved",
      roleActivationStatus: "verified",
      grantActivationStatus: "verified",
    };
  }
  if (action === "reject") {
    return {
      requestStatus: "rejected",
      roleActivationStatus: "rejected",
      grantActivationStatus: "rejected",
    };
  }
  return {
    requestStatus: null,
    roleActivationStatus: null,
    grantActivationStatus: null,
  };
}

export function buildSupportIssueLabel(invitationStatus: string, activationStatus: string) {
  const invite = String(invitationStatus ?? "").trim().toLowerCase();
  const activation = String(activationStatus ?? "").trim().toLowerCase();
  if (invite === "pending") return "Invitation still pending";
  if (invite === "failed" || invite === "delivery_failed") return "Invitation delivery failed";
  if (activation === "verification_submitted") return "Awaiting verification review";
  if (activation === "pending_verification") return "Verification still pending";
  if (activation === "accepted") return "Accepted access awaiting activation";
  if (activation === "rejected") return "Rejected access requires follow-up";
  return "Needs support review";
}

export function getSupportOperationalState(invitationStatus: string, activationStatus: string): SupportOperationalState {
  const invite = String(invitationStatus ?? "").trim().toLowerCase();
  const activation = String(activationStatus ?? "").trim().toLowerCase();
  if (["revoked", "expired"].includes(invite) || ["rejected", "revoked"].includes(activation)) return "terminal";
  if (["pending_verification", "verification_submitted"].includes(activation)) return "verification_required";
  return "needs_attention";
}

export function getSupportNextStep(invitationStatus: string, activationStatus: string) {
  const state = getSupportOperationalState(invitationStatus, activationStatus);
  if (state === "terminal") return "This invitation is closed. The Vault owner can send a new one from People.";
  if (state === "verification_required") return "Waiting for an identity check. Access stays closed until it’s approved.";
  return "Resend the invitation, or open the case to see what happened.";
}

const ACCESS_CASE_SELECT = "id,invitation_id,case_type,status,priority,assigned_admin_user_id,reason_code,reason_summary,resolution_code,created_by,updated_by,resolved_at,closed_at,created_at,updated_at";

function mapAccessOperationsCase(row: Record<string, unknown>, notes: Array<Record<string, unknown>> = []): AdminAccessOperationsCase {
  return {
    id: String(row.id ?? ""),
    invitationId: String(row.invitation_id ?? ""),
    status: String(row.status ?? "open"),
    priority: String(row.priority ?? "normal"),
    assignedAdminUserId: typeof row.assigned_admin_user_id === "string" ? row.assigned_admin_user_id : null,
    reasonCode: typeof row.reason_code === "string" ? row.reason_code : null,
    reasonSummary: typeof row.reason_summary === "string" ? row.reason_summary : null,
    resolutionCode: typeof row.resolution_code === "string" ? row.resolution_code : null,
    createdBy: String(row.created_by ?? ""),
    updatedBy: String(row.updated_by ?? ""),
    resolvedAt: typeof row.resolved_at === "string" ? row.resolved_at : null,
    closedAt: typeof row.closed_at === "string" ? row.closed_at : null,
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
    notes: notes.map((note) => ({
      id: String(note.id ?? ""),
      note: String(note.note ?? ""),
      createdBy: String(note.created_by ?? ""),
      createdAt: String(note.created_at ?? ""),
    })),
  };
}

export async function loadAccessOperationsCase(client: AnySupabaseClient, invitationId: string) {
  const caseRes = await client.from("access_operations_cases").select(ACCESS_CASE_SELECT).eq("invitation_id", invitationId).maybeSingle() as AdminRowResponse;
  if (caseRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", caseRes.error.message);
  if (!caseRes.data) return null;
  const notesRes = await client.from("access_operations_case_notes").select("id,note,created_by,created_at").eq("case_id", String(caseRes.data.id)).order("created_at", { ascending: false }).limit(100);
  if (notesRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", notesRes.error.message);
  return mapAccessOperationsCase(caseRes.data, (notesRes.data ?? []) as Array<Record<string, unknown>>);
}

async function loadAccessOperationsCaseById(client: AnySupabaseClient, caseId: string) {
  const caseRes = await client.from("access_operations_cases").select(ACCESS_CASE_SELECT).eq("id", caseId).maybeSingle() as AdminRowResponse;
  if (caseRes.error || !caseRes.data) throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "access_operations_case_not_found");
  const notesRes = await client.from("access_operations_case_notes").select("id,note,created_by,created_at").eq("case_id", caseId).order("created_at", { ascending: false }).limit(100);
  if (notesRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", notesRes.error.message);
  return mapAccessOperationsCase(caseRes.data, (notesRes.data ?? []) as Array<Record<string, unknown>>);
}

export async function createAccessOperationsCase(client: AnySupabaseClient, input: { invitationId: string; actorUserId: string; priority?: string; reasonCode?: string | null; reasonSummary?: string | null }) {
  const result = await client.from("access_operations_cases").insert({
    invitation_id: input.invitationId,
    priority: input.priority ?? "normal",
    reason_code: input.reasonCode ?? null,
    reason_summary: input.reasonSummary ?? null,
    created_by: input.actorUserId,
    updated_by: input.actorUserId,
  }).select(ACCESS_CASE_SELECT).single() as AdminRowResponse;
  if (result.error || !result.data) throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", result.error?.message ?? "access_operations_case_create_failed");
  return mapAccessOperationsCase(result.data);
}

export async function mutateAccessOperationsCase(client: AnySupabaseClient, input: { caseId: string; invitationId: string; actorUserId: string; action: string; priority?: string; resolutionCode?: string; assignedAdminUserId?: string | null }) {
  const current = await client.from("access_operations_cases").select(ACCESS_CASE_SELECT).eq("id", input.caseId).maybeSingle() as AdminRowResponse;
  if (current.error || !current.data) throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "access_operations_case_not_found");
  if (String(current.data.invitation_id ?? "") !== input.invitationId) throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "access_operations_case_scope_mismatch");
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { updated_by: input.actorUserId, updated_at: now };
  if (input.action === "assign_to_me") patch.assigned_admin_user_id = input.actorUserId;
  else if (input.action === "reassign") {
    if (input.assignedAdminUserId) {
      const adminRes = await client.from("admin_users").select("user_id,status").eq("user_id", input.assignedAdminUserId).eq("status", "active").maybeSingle();
      if (adminRes.error || !adminRes.data) throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "access_case_assignee_not_authorised");
    }
    patch.assigned_admin_user_id = input.assignedAdminUserId ?? null;
  }
  else if (input.action === "escalate") { patch.status = "escalated"; patch.priority = input.priority ?? "high"; }
  else if (input.action === "resolve") { patch.status = "resolved"; patch.resolution_code = input.resolutionCode ?? null; patch.resolved_at = now; }
  else if (input.action === "close") { if (String(current.data.status) !== "resolved") throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "access_case_must_be_resolved_before_close"); patch.status = "closed"; patch.closed_at = now; }
  else if (input.action === "reopen") { patch.status = "open"; patch.closed_at = null; patch.resolved_at = null; patch.resolution_code = null; }
  else throw adminLifecycleError("ADMIN_INVALID_STATUS", "invalid_access_case_action");
  const result = await client.from("access_operations_cases").update(patch).eq("id", input.caseId).select(ACCESS_CASE_SELECT).single() as AdminRowResponse;
  if (result.error || !result.data) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", result.error?.message ?? "access_operations_case_update_failed");
  return loadAccessOperationsCaseById(client, input.caseId);
}

export async function addAccessOperationsCaseNote(client: AnySupabaseClient, input: { caseId: string; actorUserId: string; note: string }) {
  const note = input.note.trim();
  if (!note || note.length > 4000) throw adminLifecycleError("ADMIN_INVALID_STATUS", "support_note_must_be_between_1_and_4000_characters");
  const result = await client.from("access_operations_case_notes").insert({ case_id: input.caseId, note, created_by: input.actorUserId }).select("id,note,created_by,created_at").single();
  if (result.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", result.error.message);
  return loadAccessOperationsCaseById(client, input.caseId);
}

export async function listAdminUsers(client: AnySupabaseClient) {
  let res = await client
    .from("admin_users")
    .select("id,email_normalized,user_id,display_name,status,is_master,role,granted_by_user_id,created_at,updated_at")
    .order("is_master", { ascending: false })
    .order("created_at", { ascending: true }) as AdminRowsResponse;

  if (res.error && /role/i.test(res.error.message)) {
    res = await client
      .from("admin_users")
      .select("id,email_normalized,user_id,display_name,status,is_master,granted_by_user_id,created_at,updated_at")
      .order("is_master", { ascending: false })
      .order("created_at", { ascending: true }) as AdminRowsResponse;
    if (res.data) {
      res.data = res.data.map((row) => ({ ...row, role: null }));
    }
  }

  if (res.error) {
    throw new Error(res.error.message);
  }

  const rows = (res.data ?? []) as AdminUserRow[];
  return rows.sort((a, b) => Number(b.is_master) - Number(a.is_master) || a.email_normalized.localeCompare(b.email_normalized));
}

export async function loadAuditHistory(client: AnySupabaseClient, limit: number, resourceId: string | null = null) {
  const boundedLimit = normalizeAuditHistoryLimit(limit);
  // ?resource= (owner, 6 Dec 2026): one item's history, e.g. a campaign, customer, organisation or licence.
  let query = client
    .from("audit_events")
    .select("id,category,action,result,actor_email_normalized,actor_role,resource_type,resource_label,route,policy_decision,created_at");
  if (resourceId) query = query.eq("resource_id", resourceId);
  const res = await query
    .order("created_at", { ascending: false })
    .limit(boundedLimit) as AdminRowsResponse;

  if (res.error) {
    throw new Error(res.error.message);
  }

  return (res.data ?? []).map((row) => ({
    id: String(row.id ?? ""),
    category: String(row.category ?? ""),
    action: String(row.action ?? ""),
    result: String(row.result ?? ""),
    actorEmail: typeof row.actor_email_normalized === "string" ? row.actor_email_normalized : null,
    actorRole: typeof row.actor_role === "string" ? row.actor_role : null,
    resourceType: String(row.resource_type ?? ""),
    resourceLabel: typeof row.resource_label === "string" ? row.resource_label : null,
    route: String(row.route ?? ""),
    policyDecision: String(row.policy_decision ?? ""),
    createdAt: String(row.created_at ?? ""),
  })) satisfies AdminAuditHistoryItem[];
}

export async function addAdminUser(
  client: AnySupabaseClient,
  {
    email,
    grantedByUserId,
  }: {
    email: string;
    grantedByUserId: string;
  },
) {
  const normalized = normalizeAdminEmail(email);
  if (!normalized) {
    throw new Error("Admin email is required.");
  }
  if (normalized === MASTER_ADMIN_EMAIL) {
    return upsertAdminUser(client, {
      emailNormalized: normalized,
      displayName: "Master Admin",
      grantedByUserId,
      isMaster: true,
    });
  }
  return upsertAdminUser(client, {
    emailNormalized: normalized,
    displayName: null,
    grantedByUserId,
    isMaster: false,
  });
}

export function normalizeAdminUserLifecycleAction(value: string | null | undefined): AdminUserLifecycleAction | null {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "activate" || normalized === "deactivate" || normalized === "change_role") return normalized;
  return null;
}

export async function planAdminUserLifecycleUpdate(
  client: AnySupabaseClient,
  {
    adminUserId,
    action,
    role,
    actorUserId,
    reason,
    expectedUpdatedAt,
  }: {
    adminUserId: string;
    action: AdminUserLifecycleAction;
    role?: string | null;
    actorUserId: string;
    reason?: string | null;
    expectedUpdatedAt?: string | null;
  },
) {
  const targetRes = await client
    .from("admin_users")
    .select("id,email_normalized,user_id,display_name,status,is_master,role,granted_by_user_id,created_at,updated_at")
    .eq("id", adminUserId)
    .single() as AdminRowResponse;

  if (targetRes.error || !targetRes.data) {
    throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", targetRes.error?.message || "admin_user_not_found");
  }

  const target = targetRes.data as AdminUserRow;
  const expected = String(expectedUpdatedAt ?? "").trim();
  if (expected && expected !== target.updated_at) {
    throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "stale_admin_lifecycle_target");
  }
  const normalizedReason = String(reason ?? "").trim();
  if ((action === "deactivate" || action === "change_role") && !normalizedReason) {
    throw adminLifecycleError("ADMIN_INVALID_STATUS", "missing_lifecycle_reason");
  }

  const nextRole = action === "change_role" ? normalizeAdminRole(role) : null;
  if (action === "change_role" && !nextRole) {
    throw adminLifecycleError("ADMIN_INVALID_ROLE", "invalid_lifecycle_role");
  }

  if (isProtectedMasterAdminRow(target) && (action === "deactivate" || (action === "change_role" && nextRole !== "super_admin"))) {
    throw adminLifecycleError("ADMIN_PROTECTED_ACCOUNT", "protected_master_identity_change_blocked");
  }

  if (target.user_id && target.user_id === actorUserId && (action === "deactivate" || (action === "change_role" && nextRole !== "super_admin"))) {
    throw adminLifecycleError("ADMIN_SELF_ACTION_BLOCKED", "self_lifecycle_change_blocked");
  }

  if (removesActiveSuperAdmin(target, action, nextRole)) {
    await assertAnotherActiveMasterAdminExists(client, target.id);
  }

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { updated_at: now };
  if (action === "activate") {
    patch.status = "active";
  } else if (action === "deactivate") {
    patch.status = "inactive";
    patch.is_master = false;
    if (target.role === "super_admin") patch.role = "support_agent";
  } else {
    patch.role = nextRole;
    patch.is_master = nextRole === "super_admin";
    if (nextRole === "super_admin") patch.status = "active";
  }

  return {
    adminUserId,
    action,
    before: target,
    after: { ...target, ...patch } as AdminUserRow,
    patch,
    reason: normalizedReason || null,
  } satisfies AdminUserLifecyclePlan;
}

export async function applyAdminUserLifecycleUpdate(
  client: AnySupabaseClient,
  plan: AdminUserLifecyclePlan,
  {
    auditEventId,
  }: {
    auditEventId: string;
  },
) {
  if (!auditEventId) {
    throw adminLifecycleError("ADMIN_AUDIT_FAILED", "missing_lifecycle_audit_event_id");
  }

  const updateRes = await client
    .from("admin_users")
    .update(plan.patch)
    .eq("id", plan.adminUserId)
    .eq("updated_at", plan.before.updated_at)
    .select("id,email_normalized,user_id,display_name,status,is_master,role,granted_by_user_id,created_at,updated_at")
    .single() as AdminRowResponse;

  if (updateRes.error || !updateRes.data) {
    throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", updateRes.error?.message || "admin_lifecycle_update_failed");
  }

  return {
    before: plan.before,
    after: updateRes.data as AdminUserRow,
    reason: plan.reason,
    auditEventId,
  };
}

export async function updateAdminUserLifecycle(
  client: AnySupabaseClient,
  input: {
    adminUserId: string;
    action: AdminUserLifecycleAction;
    role?: string | null;
    actorUserId: string;
    reason?: string | null;
    expectedUpdatedAt?: string | null;
    auditEventId: string;
  },
) {
  const plan = await planAdminUserLifecycleUpdate(client, input);
  return applyAdminUserLifecycleUpdate(client, plan, { auditEventId: input.auditEventId });
}

async function assertAnotherActiveMasterAdminExists(client: AnySupabaseClient, excludedAdminUserId: string) {
  const res = await client
    .from("admin_users")
    .select("id,is_master,role")
    .eq("status", "active")
    .neq("id", excludedAdminUserId)
    .limit(10);
  if (res.error) {
    throw adminLifecycleError("ADMIN_INTERNAL_ERROR", res.error.message);
  }
  const rows = (res.data ?? []) as Pick<AdminUserRow, "is_master" | "role">[];
  if (!rows.some(isActiveSuperAdminMarker)) {
    throw adminLifecycleError("ADMIN_LAST_SUPER_ADMIN", "last_active_super_admin_blocked");
  }
}

export function isProtectedMasterAdminRow(row: Pick<AdminUserRow, "email_normalized" | "is_master">) {
  return normalizeAdminEmail(row.email_normalized) === MASTER_ADMIN_EMAIL;
}

function isActiveSuperAdminMarker(row: Pick<AdminUserRow, "is_master" | "role">) {
  return Boolean(row.is_master) || normalizeAdminRole(row.role) === "super_admin";
}

function removesActiveSuperAdmin(row: AdminUserRow, action: AdminUserLifecycleAction, nextRole: ReturnType<typeof normalizeAdminRole>) {
  if (row.status !== "active" || !isActiveSuperAdminMarker(row)) return false;
  if (action === "deactivate") return true;
  return action === "change_role" && nextRole !== "super_admin";
}

async function upsertAdminUser(
  client: AnySupabaseClient,
  {
    emailNormalized,
    displayName,
    grantedByUserId,
    isMaster,
  }: {
    emailNormalized: string;
    displayName: string | null;
    grantedByUserId: string;
    isMaster: boolean;
  },
) {
  const now = new Date().toISOString();
  let res = await client
    .from("admin_users")
    .upsert(
      {
        email_normalized: emailNormalized,
        display_name: displayName,
        status: "active",
        is_master: isMaster,
        role: isMaster ? "super_admin" : "support_agent",
        granted_by_user_id: grantedByUserId,
        updated_at: now,
      },
      { onConflict: "email_normalized" },
    )
    .select("id,email_normalized,user_id,display_name,status,is_master,role,granted_by_user_id,created_at,updated_at")
    .single() as AdminRowResponse;

  if (res.error && /role/i.test(res.error.message)) {
    res = await client
      .from("admin_users")
      .upsert(
        {
          email_normalized: emailNormalized,
          display_name: displayName,
          status: "active",
          is_master: isMaster,
          granted_by_user_id: grantedByUserId,
          updated_at: now,
        },
        { onConflict: "email_normalized" },
      )
      .select("id,email_normalized,user_id,display_name,status,is_master,granted_by_user_id,created_at,updated_at")
      .single() as AdminRowResponse;
    if (res.data) {
      res.data = { ...res.data, role: null };
    }
  }

  if (res.error || !res.data) {
    throw new Error(res.error?.message || "Could not store admin user.");
  }

  return res.data as AdminUserRow;
}

/**
 * Addresses that can only belong to automated checks: the example domains and the .test/.invalid/.localhost
 * names are reserved and never reach a real person (RFC 2606). Hidden from Admin's lists unless asked for.
 */
export function isTestAccountEmail(email: string | null | undefined) {
  const domain = String(email ?? "").trim().toLowerCase().split("@")[1] ?? "";
  return /^example\.(test|com|net|org)$/.test(domain) || /\.(test|invalid|localhost)$/.test(domain);
}

/**
 * Every account, newest first. Several Admin pages ask at once (Overview, Customers, the Inbox), and on a large
 * TEST project each full list is many pages, so one list is shared for a few seconds and calls in flight are joined.
 */
const AUTH_LIST_TTL_MS = 10_000;
let authListCache: { at: number; value: Promise<AuthListUser[]> } | null = null;
export async function listAuthUsersNewestFirst(client: AnySupabaseClient): Promise<AuthListUser[]> {
  if (authListCache && Date.now() - authListCache.at < AUTH_LIST_TTL_MS) return authListCache.value;
  const value = fetchAuthUsersNewestFirst(client);
  authListCache = { at: Date.now(), value };
  value.catch(() => { if (authListCache?.value === value) authListCache = null; });
  return value;
}

type AccountRow = { id: string; email: string | null; display_name: string | null; created_at: string | null; last_sign_in_at: string | null; email_confirmed_at: string | null; total_count: number };
const toAuthListUser = (row: AccountRow): AuthListUser => ({
  id: row.id, email: row.email, created_at: row.created_at, last_sign_in_at: row.last_sign_in_at,
  email_confirmed_at: row.email_confirmed_at, user_metadata: { display_name: row.display_name },
});

/**
 * Accounts from the database in one query (owner, 17 Dec 2026: quicker and more resilient), newest first, paged.
 * Returns null if the database function isn't there yet, so callers fall back to the Auth API.
 */
export async function queryAdminAccounts(client: AnySupabaseClient, options: { query?: string; includeTests?: boolean; onlyIds?: string[] | null; limit?: number; offset?: number } = {}) {
  const result = await client.rpc("lf_admin_accounts", {
    p_query: options.query?.trim() || null, p_include_tests: options.includeTests ?? false, p_only_ids: options.onlyIds ?? null,
    p_limit: options.limit ?? 20, p_offset: options.offset ?? 0,
  });
  if (result.error) return null;
  const rows = (result.data ?? []) as AccountRow[];
  return { users: rows.map(toAuthListUser), total: Number(rows[0]?.total_count ?? 0) };
}

async function fetchAuthUsersNewestFirst(client: AnySupabaseClient): Promise<AuthListUser[]> {
  const fromDatabase: AuthListUser[] = [];
  for (let offset = 0; offset < 10_000; offset += 5_000) {
    const page = await queryAdminAccounts(client, { includeTests: true, limit: 5_000, offset });
    if (!page) { fromDatabase.length = 0; break; }
    fromDatabase.push(...page.users);
    if (fromDatabase.length >= page.total || page.users.length < 5_000) return fromDatabase;
  }
  if (fromDatabase.length) return fromDatabase;
  // Fallback: the Auth API, 200 at a time.
  const all: AuthListUser[] = [];
  for (let page = 1; page <= 50; page += 1) {
    const result = await client.auth.admin.listUsers({ page, perPage: 200 });
    if (result.error) throw new Error(result.error.message);
    const batch = (result.data?.users ?? []) as AuthListUser[];
    all.push(...batch);
    if (batch.length < 200) break;
  }
  return all.sort((left, right) => String(right.created_at ?? "").localeCompare(String(left.created_at ?? "")));
}

/** How many accounts were opened in the last `days` days. Counts only; no names or emails. */
export async function countNewAccounts(client: AnySupabaseClient, days = 7, now = Date.now(), includeTests = false) {
  const since = new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
  if (!includeTests) {
    const counts = await client.rpc("lf_admin_account_counts", { p_since: since });
    const row = (counts.data as Array<{ new_customers_since: number }> | null)?.[0];
    if (!counts.error && row) return Number(row.new_customers_since);
  }
  return (await listAuthUsersNewestFirst(client))
    .filter((user) => String(user.created_at ?? "") >= since && (includeTests || !isTestAccountEmail(user.email))).length;
}

export async function lookupUsers(client: AnySupabaseClient, query: string, includeTests = false, onlyIds: string[] | null = null) {
  const normalizedQuery = query.trim().toLowerCase();
  const only = onlyIds ? new Set(onlyIds) : null;
  // Newest accounts first (owner, 16 Nov 2026: "how would I know if someone opened a new vault?"). With no search,
  // this is the "New accounts" list.
  const fromDatabase = await queryAdminAccounts(client, { query: normalizedQuery, includeTests, onlyIds, limit: onlyIds ? 50 : 20 });
  const users = fromDatabase ? fromDatabase.users : (await listAuthUsersNewestFirst(client)).filter((user) => {
    if (only && !only.has(user.id)) return false;
    if (!includeTests && !normalizedQuery && isTestAccountEmail(user.email)) return false;
    if (!normalizedQuery) return true;
    const email = String(user.email ?? "").toLowerCase();
    const displayName = String(user.user_metadata?.display_name ?? user.user_metadata?.full_name ?? "").toLowerCase();
    return email.includes(normalizedQuery) || displayName.includes(normalizedQuery);
  }).slice(0, only ? 50 : 20);

  const userIds = users.map((user) => user.id);
  const profileRes = userIds.length
    ? await client.from("user_profiles").select("user_id,display_name").in("user_id", userIds)
    : { data: [], error: null };
  if (profileRes.error) {
    throw new Error(profileRes.error.message);
  }
  const profiles = new Map(((profileRes.data ?? []) as UserProfileRow[]).map((row) => [row.user_id, row]));
  const billingRes = userIds.length
    ? await client.from("billing_profiles").select("user_id,account_plan,plan_status,monthly_charge,billing_currency").in("user_id", userIds)
    : { data: [], error: null };
  if (billingRes.error) {
    throw new Error(billingRes.error.message);
  }
  const billingByUserId = new Map(((billingRes.data ?? []) as BillingProfileRow[]).map((row) => [row.user_id, row]));
  const membershipRes = userIds.length
    ? await client.from("enterprise_memberships").select("user_id,organisation_id,organisation_role,membership_status").in("user_id", userIds)
    : { data: [], error: null };
  if (membershipRes.error) throw new Error(membershipRes.error.message);
  const memberships = (membershipRes.data ?? []) as EnterpriseMembershipContextRow[];
  const organisationIds = [...new Set(memberships.map((row) => row.organisation_id))];
  const organisationRes = organisationIds.length
    ? await client.from("enterprise_organisations").select("id,legal_name,trading_name,status").in("id", organisationIds)
    : { data: [], error: null };
  if (organisationRes.error) throw new Error(organisationRes.error.message);
  const organisations = new Map((organisationRes.data ?? []).map((row) => {
    const item = row as EnterpriseOrganisationRow;
    return [item.id, { id: item.id, name: organisationDisplayName(item), status: item.status } satisfies EnterpriseOrganisationContextRow];
  }));

  const origins = await loadAccountOrigins(client, userIds);
  const results = await Promise.all(
    users.map(async (user) => {
      const [assets, documents, contacts, invitations, grants, verifications] = await Promise.all([
        countRows(client, "assets", "owner_user_id", user.id),
        countRows(client, "documents", "owner_user_id", user.id),
        countRows(client, "contacts", "owner_user_id", user.id),
        countRows(client, "contact_invitations", "owner_user_id", user.id),
        countRows(client, "account_access_grants", "owner_user_id", user.id),
        countRows(client, "verification_requests", "owner_user_id", user.id),
      ]);

      const profile = profiles.get(user.id);
      const billing = billingByUserId.get(user.id);
      return {
        userId: user.id,
        email: String(user.email ?? ""),
        displayName:
          String(profile?.display_name ?? "").trim()
          || String(user.user_metadata?.display_name ?? user.user_metadata?.full_name ?? "").trim()
          || "Unnamed user",
        createdAt: String(user.created_at ?? ""),
        lastSignInAt: String(user.last_sign_in_at ?? ""),
        hasProfile: Boolean(profile?.display_name),
        counts: {
          assets,
          documents,
          contacts,
          invitations,
          linkedAccessGrants: grants,
          verificationRequests: verifications,
        },
        commercial: {
          accountPlan: String(billing?.account_plan ?? "starter"),
          planStatus: String(billing?.plan_status ?? "active"),
          monthlyCharge: Number(billing?.monthly_charge ?? 0),
          billingCurrency: String(billing?.billing_currency ?? "GBP"),
        },
        organisations: memberships.filter((membership) => membership.user_id === user.id).map((membership) => ({
          id: membership.organisation_id,
          name: organisations.get(membership.organisation_id)?.name ?? "Organisation unavailable",
          role: membership.organisation_role,
          status: membership.membership_status,
        })),
        origin: origins.get(user.id) ?? DIRECT_ORIGIN,
        isTest: isTestAccountEmail(user.email),
      } satisfies AdminLookupResult;
    }),
  );

  return results;
}

export async function loadUserOperationalDetail(client: AnySupabaseClient, userId: string) {
  const id = String(userId ?? "").trim();
  if (!id) throw adminLifecycleError("ADMIN_INVALID_STATUS", "missing_user_id");

  const authRes = await client.auth.admin.getUserById(id);
  if (authRes.error || !authRes.data?.user) {
    throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "user_not_found");
  }
  const user = authRes.data.user as AuthListUser;

  const [
    profileRes,
    billingRes,
    contactsRes,
    invitationsRes,
    grantsRes,
    verificationRes,
    membershipsRes,
    assets,
    documents,
    assetListRes,
    recordListRes,
    documentListRes,
    attachmentListRes,
  ] = await Promise.all([
    client.from("user_profiles").select("user_id,display_name").eq("user_id", id).maybeSingle(),
    client.from("billing_profiles").select("user_id,account_plan,plan_status,monthly_charge,billing_currency").eq("user_id", id).maybeSingle(),
    client
      .from("contacts")
      // Owner decision 16 Nov 2026: Admin never shows the names or emails of the people a customer adds.
      .select("id,contact_role,invite_status,verification_status")
      .eq("owner_user_id", id)
      .order("updated_at", { ascending: false })
      .limit(20),
    client
      .from("contact_invitations")
      .select("id,assigned_role,invitation_status,sent_at,accepted_at,revoked_at")
      .eq("owner_user_id", id)
      .order("updated_at", { ascending: false })
      .limit(20),
    client
      .from("account_access_grants")
      .select("id,invitation_id,activation_status,updated_at")
      .eq("owner_user_id", id)
      .order("updated_at", { ascending: false })
      .limit(20),
    client
      .from("verification_requests")
      .select("id,request_type,request_status,submitted_at,reviewed_at")
      .eq("owner_user_id", id)
      .order("submitted_at", { ascending: false })
      .limit(20),
    client
      .from("enterprise_memberships")
      .select("user_id,organisation_id,organisation_role,membership_status")
      .eq("user_id", id)
      .order("updated_at", { ascending: false }),
    countRows(client, "assets", "owner_user_id", id),
    countRows(client, "documents", "owner_user_id", id),
    // Details only for the summary's drop-down lists: area, type, status and dates. Never titles, values,
    // file names, storage paths or contents.
    client.from("assets").select("id,section_key,category_key,status,created_at,updated_at").eq("owner_user_id", id).is("deleted_at", null).order("created_at", { ascending: false }).limit(100),
    client.from("records").select("id,section_key,category_key,status,created_at,updated_at").eq("owner_user_id", id).order("created_at", { ascending: false }).limit(100),
    client.from("documents").select("id,asset_id,mime_type,size_bytes,document_kind,created_at").eq("owner_user_id", id).is("deleted_at", null).order("created_at", { ascending: false }).limit(100),
    client.from("attachments").select("id,record_id,mime_type,size_bytes,created_at").eq("owner_user_id", id).order("created_at", { ascending: false }).limit(100),
  ]);

  if (profileRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", profileRes.error.message);
  if (billingRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", billingRes.error.message);
  if (contactsRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", contactsRes.error.message);
  if (invitationsRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", invitationsRes.error.message);
  if (grantsRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", grantsRes.error.message);
  if (verificationRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", verificationRes.error.message);
  if (membershipsRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", membershipsRes.error.message);

  const profile = profileRes.data as UserProfileRow | null;
  const billing = billingRes.data as BillingProfileRow | null;
  const contacts = (contactsRes.data ?? []) as Array<{ id: string; contact_role?: string | null; invite_status?: string | null; verification_status?: string | null }>;
  const invitations = (invitationsRes.data ?? []) as Array<{ id: string; assigned_role?: string | null; invitation_status: string; sent_at?: string | null; accepted_at?: string | null; revoked_at?: string | null }>;
  const grants = (grantsRes.data ?? []) as Array<Record<string, unknown>>;
  const verifications = (verificationRes.data ?? []) as Array<Record<string, unknown>>;
  const memberships = (membershipsRes.data ?? []) as EnterpriseMembershipContextRow[];
  const organisationIds = [...new Set(memberships.map((row) => row.organisation_id))];
  const organisationRes = organisationIds.length
    ? await client.from("enterprise_organisations").select("id,legal_name,trading_name,status").in("id", organisationIds)
    : { data: [], error: null };
  if (organisationRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", organisationRes.error.message);
  const organisations = new Map((organisationRes.data ?? []).map((row) => {
    const item = row as EnterpriseOrganisationRow;
    return [item.id, { id: item.id, name: organisationDisplayName(item), status: item.status } satisfies EnterpriseOrganisationContextRow];
  }));
  const displayName =
    String(profile?.display_name ?? "").trim()
    || String(user.user_metadata?.display_name ?? user.user_metadata?.full_name ?? "").trim()
    || "Unnamed user";

  return {
    userId: id,
    email: String(user.email ?? ""),
    displayName,
    createdAt: String(user.created_at ?? ""),
    lastSignInAt: String(user.last_sign_in_at ?? ""),
    hasProfile: Boolean(profile?.display_name),
    support: { emailConfirmed: Boolean(user.email_confirmed_at), deliverable: isDeliverableAddress(String(user.email ?? "")) },
    profile: {
      displayName: profile?.display_name ?? null,
      hasProfile: Boolean(profile?.display_name),
    },
    counts: {
      assets,
      documents,
      contacts: contacts.length,
      invitations: invitations.length,
      linkedAccessGrants: grants.length,
      verificationRequests: verifications.length,
    },
    commercial: {
      accountPlan: String(billing?.account_plan ?? "starter"),
      planStatus: String(billing?.plan_status ?? "active"),
      monthlyCharge: Number(billing?.monthly_charge ?? 0),
      billingCurrency: String(billing?.billing_currency ?? "GBP"),
    },
    organisations: memberships.map((membership) => ({
      id: membership.organisation_id,
      name: organisations.get(membership.organisation_id)?.name ?? "Organisation unavailable",
      role: membership.organisation_role,
      status: membership.membership_status,
    })),
    origin: (await loadAccountOrigins(client, [id])).get(id) ?? DIRECT_ORIGIN,
    isTest: isTestAccountEmail(user.email),
    contacts: contacts.map((row, index) => ({
      id: row.id,
      label: `Person ${index + 1}`,
      role: String(row.contact_role ?? "") || null,
      relationship: null,
      inviteStatus: row.invite_status ?? null,
      verificationStatus: row.verification_status ?? null,
    })),
    records: [...((assetListRes.data ?? []) as Array<Record<string, unknown>>), ...((recordListRes.data ?? []) as Array<Record<string, unknown>>)]
      .map((row) => ({ id: String(row.id), area: String(row.section_key ?? ""), type: String(row.category_key ?? ""), status: String(row.status ?? "active"), createdAt: String(row.created_at ?? ""), updatedAt: String(row.updated_at ?? "") }))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    documentList: (() => {
      const areaById = new Map([...((assetListRes.data ?? []) as Array<Record<string, unknown>>), ...((recordListRes.data ?? []) as Array<Record<string, unknown>>)].map((row) => [String(row.id), String(row.section_key ?? "")]));
      return [
        ...((documentListRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({ id: String(row.id), area: areaById.get(String(row.asset_id ?? "")) ?? "", kind: String(row.document_kind ?? "document"), mimeType: String(row.mime_type ?? ""), sizeBytes: Number(row.size_bytes ?? 0), createdAt: String(row.created_at ?? "") })),
        ...((attachmentListRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({ id: String(row.id), area: areaById.get(String(row.record_id ?? "")) ?? "", kind: "document", mimeType: String(row.mime_type ?? ""), sizeBytes: Number(row.size_bytes ?? 0), createdAt: String(row.created_at ?? "") })),
      ].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    })(),
    invitations: invitations.map((row) => ({
      id: row.id,
      assignedRole: row.assigned_role ?? "professional_advisor",
      invitationStatus: row.invitation_status,
      sentAt: row.sent_at ?? null,
      acceptedAt: row.accepted_at ?? null,
      revokedAt: row.revoked_at ?? null,
    })),
    accessGrants: grants.map((row) => ({
      id: String(row.id ?? ""),
      invitationId: typeof row.invitation_id === "string" ? row.invitation_id : null,
      activationStatus: String(row.activation_status ?? ""),
      updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
    })),
    verificationRequests: verifications.map((row) => ({
      id: String(row.id ?? ""),
      requestType: String(row.request_type ?? ""),
      requestStatus: String(row.request_status ?? ""),
      submittedAt: String(row.submitted_at ?? ""),
      reviewedAt: typeof row.reviewed_at === "string" ? row.reviewed_at : null,
    })),
    unavailableActions: [
      {
        action: "Inline user audit timeline",
        reason: "Use the canonical Audit history page; the user detail service does not duplicate audit retrieval.",
      },
      {
        action: "Lock account, change plan or restore records",
        reason: "Not approved for support staff (owner decision 20 Nov 2026). Use the support actions above for sign-in help.",
      },
      {
        action: "Impersonate user",
        reason: "Impersonation is intentionally unavailable; administrators must not enter private vault contexts.",
      },
    ],
  } satisfies AdminUserOperationalDetail;
}

export async function loadVerificationQueue(client: AnySupabaseClient) {
  const verificationRes = await client
    .from("verification_requests")
    .select("id,owner_user_id,role_assignment_id,request_type,request_status,evidence_document_path,submitted_at,reviewed_at,reviewed_by,review_notes")
    .in("request_status", ["pending", "submitted"])
    .order("submitted_at", { ascending: true });

  if (verificationRes.error) {
    throw new Error(verificationRes.error.message);
  }

  const verificationRows = (verificationRes.data ?? []) as VerificationQueueRow[];
  const roleIds = [...new Set(verificationRows.map((row) => row.role_assignment_id))];
  const rolesRes = await client
    .from("role_assignments")
    .select("id,invitation_id,owner_user_id,assigned_role,activation_status,updated_at")
    .in("id", roleIds);
  if (rolesRes.error) {
    throw new Error(rolesRes.error.message);
  }
  const roleMap = new Map(((rolesRes.data ?? []) as RoleAssignmentRow[]).map((row) => [row.id, row]));

  const invitationIds = [...new Set(((rolesRes.data ?? []) as RoleAssignmentRow[]).map((row) => row.invitation_id).filter(Boolean))];
  const invitationsRes = invitationIds.length
    ? await client
        .from("contact_invitations")
        .select("id,contact_id,contact_name,contact_email,invitation_status,owner_user_id")
        .in("id", invitationIds)
    : { data: [], error: null };
  if (invitationsRes.error) {
    throw new Error(invitationsRes.error.message);
  }
  const invitations = (invitationsRes.data ?? []) as ContactInvitationRow[];
  const invitationMap = new Map(invitations.map((row) => [row.id, row]));

  const contactIds = [...new Set(invitations.map((row) => String(row.contact_id ?? "").trim()).filter(Boolean))];
  const contactsRes = contactIds.length
    ? await client.from("contacts").select("id,full_name,email,relationship").in("id", contactIds)
    : { data: [], error: null };
  if (contactsRes.error) {
    throw new Error(contactsRes.error.message);
  }
  const contactMap = new Map(((contactsRes.data ?? []) as ContactRow[]).map((row) => [row.id, row]));

  const ownerIds = [...new Set(verificationRows.map((row) => row.owner_user_id))];
  const profilesRes = ownerIds.length
    ? await client.from("user_profiles").select("user_id,display_name").in("user_id", ownerIds)
    : { data: [], error: null };
  if (profilesRes.error) {
    throw new Error(profilesRes.error.message);
  }
  const profileMap = new Map((((profilesRes.data ?? []) as UserProfileRow[])).map((row) => [row.user_id, row.display_name ?? "Secure Account"]));

  const queue = verificationRows.map((row) => {
    const role = roleMap.get(row.role_assignment_id);
    const invitation = role ? invitationMap.get(role.invitation_id) : null;
    const contact = invitation?.contact_id ? contactMap.get(invitation.contact_id) : null;
    return {
      id: row.id,
      ownerUserId: row.owner_user_id,
      ownerName: String(profileMap.get(row.owner_user_id) ?? "Secure Account"),
      assignedRole: role?.assigned_role ?? "executor",
      activationStatus: role?.activation_status ?? "invited",
      requestType: row.request_type,
      requestStatus: row.request_status,
      submittedAt: row.submitted_at,
      reviewedAt: row.reviewed_at,
      reviewNotes: row.review_notes,
      contactName: contact?.full_name ?? invitation?.contact_name ?? "Unknown contact",
      contactEmail: contact?.email ?? invitation?.contact_email ?? "",
      evidencePath: row.evidence_document_path,
    } satisfies AdminVerificationItem;
  });

  const blockingItems = deriveBlockingState(
    {
      profile: {
        hasProfile: true,
        hasAddress: true,
        hasContact: true,
      },
    },
    {
      personal: { total: 1 },
      financial: { total: 1 },
      legal: { total: 1 },
      property: { total: 1 },
      business: { total: 1 },
      digital: { total: 1 },
      verificationRequests: verificationRows.map((row) => ({
        id: row.id,
        requestType: row.request_type,
        requestStatus: row.request_status,
        contactName:
          contactMap.get(String(invitationMap.get(roleMap.get(row.role_assignment_id)?.invitation_id ?? "")?.contact_id ?? ""))?.full_name
          ?? invitationMap.get(roleMap.get(row.role_assignment_id)?.invitation_id ?? "")?.contact_name
          ?? "Unknown contact",
      })),
    },
  );
  const priorityByActionKey = new Map(blockingItems.map((item) => [item.actionKey, item.priority]));

  // Owner report (18 Dec 2026): an email said "1 ID check waiting" but the list showed nothing. The list loaded only
  // the newest 200 checks of any kind, and release checks on TEST make many, so an older waiting check fell off.
  // Checks that need someone (review or a retry) are now always loaded, however old; the newest 200 fill the rest.
  const IDENTITY_SELECT = "id,user_id,verification_purpose,status,requested_identity_level,achieved_identity_level,provider_key,manual_review_required,submitted_at,verified_at,created_at,updated_at,assigned_reviewer_user_id,last_reason_code";
  const [identityWaitingRes, identityRecentRes] = await Promise.all([
    client.from("identity_verification_requests").select(IDENTITY_SELECT)
      .in("status", ["review_required", "failed", "expired"])
      .order("created_at", { ascending: false })
      .limit(1000),
    client.from("identity_verification_requests").select(IDENTITY_SELECT)
      .in("status", ["started", "document_required", "document_processing", "camera_required", "comparison_processing", "review_required", "failed", "expired", "verified"])
      // Newest first and bounded: the queue must not grow with every request ever made.
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  const identityQueueRes = identityWaitingRes.error ? identityRecentRes : identityRecentRes.error ? identityWaitingRes : {
    error: null,
    data: [...new Map([...((identityWaitingRes.data ?? []) as Array<Record<string, unknown>>), ...((identityRecentRes.data ?? []) as Array<Record<string, unknown>>)]
      .map((row) => [String(row.id ?? ""), row])).values()]
      .sort((left, right) => String(right.created_at ?? "").localeCompare(String(left.created_at ?? ""))),
  };
  if (!identityQueueRes.error) {
    const identityRows = (identityQueueRes.data ?? []) as Array<Record<string, unknown>>;
    const identityRequestIds = identityRows.map((row) => String(row.id ?? "")).filter(Boolean);
    // Look-ups by ID go in batches so the request URL stays short however many rows there are.
    const inBatches = async (table: string, columns: string, orderColumn: string) => {
      const rows: Array<Record<string, unknown>> = [];
      for (let index = 0; index < identityRequestIds.length; index += 50) {
        const batch = await client.from(table).select(columns).in("request_id", identityRequestIds.slice(index, index + 50)).order(orderColumn, { ascending: false });
        if (batch.error) return { data: null, error: batch.error };
        rows.push(...((batch.data ?? []) as unknown as Array<Record<string, unknown>>));
      }
      return { data: rows, error: null };
    };
    const documentsRes = await inBatches("identity_verification_documents", "request_id,document_type,document_country,extraction_status,extraction_warnings,created_at", "created_at");
    const challengesRes = await inBatches("identity_presence_challenges", "request_id,liveness_status,liveness_confidence,created_at", "created_at");
    const decisionsRes = await inBatches("identity_verification_decisions", "request_id,decision,liveness_result,decision_reason_codes,decided_at", "decided_at");
    if (documentsRes.error || challengesRes.error || decisionsRes.error) {
      throw new Error(documentsRes.error?.message ?? challengesRes.error?.message ?? decisionsRes.error?.message ?? "identity_verification_details_unavailable");
    }
    const latestByRequest = <T extends Record<string, unknown>>(rows: T[]) => {
      const map = new Map<string, T>();
      for (const row of rows) if (!map.has(String(row.request_id))) map.set(String(row.request_id), row);
      return map;
    };
    const documentMap = latestByRequest((documentsRes.data ?? []) as Array<Record<string, unknown>>);
    const challengeMap = latestByRequest((challengesRes.data ?? []) as Array<Record<string, unknown>>);
    const decisionMap = latestByRequest((decisionsRes.data ?? []) as Array<Record<string, unknown>>);
    const userIds = [...new Set(identityRows.map((row) => String(row.user_id ?? "")).filter(Boolean))];
    const identityProfileRows: UserProfileRow[] = [];
    for (let index = 0; index < userIds.length; index += 50) {
      const batch = await client.from("user_profiles").select("user_id,display_name").in("user_id", userIds.slice(index, index + 50));
      if (!batch.error) identityProfileRows.push(...((batch.data ?? []) as UserProfileRow[]));
    }
    const identityProfilesRes = { data: identityProfileRows, error: null };
    const identityProfileMap = new Map((((identityProfilesRes.data ?? []) as UserProfileRow[])).map((row) => [row.user_id, row.display_name ?? "Person being checked"]));
    const reviewerIds = [...new Set(identityRows.map((row) => String(row.assigned_reviewer_user_id ?? "")).filter(Boolean))];
    const reviewerRes = reviewerIds.length ? await client.from("admin_users").select("user_id,display_name,email_normalized").in("user_id", reviewerIds).eq("status", "active") : { data: [], error: null };
    const reviewerMap = new Map(((reviewerRes.data ?? []) as Array<Record<string, unknown>>).map((row) => [String(row.user_id), String(row.display_name ?? row.email_normalized ?? "Reviewer")]));
    queue.push(...identityRows.map((row) => {
      const requestId = String(row.id);
      const document = documentMap.get(requestId);
      const challenge = challengeMap.get(requestId);
      const decision = decisionMap.get(requestId);
      const reasonCodes = Array.isArray(decision?.decision_reason_codes) ? decision.decision_reason_codes.map(String) : [];
      const faceMatchResult = reasonCodes.some((code) => code.includes("face_match_passed")) ? "match" : reasonCodes.some((code) => code.includes("face_match_below_threshold")) ? "no_match" : null;
      return ({
      id: requestId,
      ownerUserId: String(row.user_id),
      ownerName: String(identityProfileMap.get(String(row.user_id)) ?? "Person being checked"),
      assignedRole: String(row.verification_purpose ?? "identity_verification"),
      activationStatus: String(row.status ?? "review_required"),
      requestType: `identity_${String(row.requested_identity_level ?? "2")}`,
      requestStatus: String(row.status ?? "review_required"),
      submittedAt: String(row.submitted_at ?? row.created_at ?? ""),
      reviewedAt: String(row.verified_at ?? "") || null,
      reviewNotes: null,
      contactName: "Person being checked",
      contactEmail: "",
      evidencePath: null,
      providerKey: String(row.provider_key ?? ""),
      purpose: String(row.verification_purpose ?? ""),
      assignedReviewerUserId: typeof row.assigned_reviewer_user_id === "string" ? row.assigned_reviewer_user_id : null,
      assignedReviewerName: reviewerMap.get(String(row.assigned_reviewer_user_id ?? "")) ?? null,
      manualReviewRequired: Boolean(row.manual_review_required),
      reasonCode: typeof row.last_reason_code === "string" ? row.last_reason_code : null,
      documentType: typeof document?.document_type === "string" ? document.document_type : null,
      documentCountry: typeof document?.document_country === "string" ? document.document_country : null,
      livenessStatus: typeof challenge?.liveness_status === "string" ? challenge.liveness_status : typeof decision?.liveness_result === "string" ? decision.liveness_result : null,
      faceMatchResult,
    } satisfies AdminVerificationItem);
    }));
  }

  return queue.sort((left, right) => {
    const leftPriority = priorityByActionKey.get(buildVerificationActionKey(left.id)) ?? Number.MAX_SAFE_INTEGER;
    const rightPriority = priorityByActionKey.get(buildVerificationActionKey(right.id)) ?? Number.MAX_SAFE_INTEGER;
    if (leftPriority !== rightPriority) return leftPriority - rightPriority;
    return left.submittedAt.localeCompare(right.submittedAt);
  });
}

export async function applyVerificationAction(
  client: AnySupabaseClient,
  {
    requestId,
    action,
    reviewNotes,
    reviewedByUserId,
    note,
    assigneeUserId,
  }: {
    requestId: string;
    action: VerificationAction;
    reviewNotes?: string | null;
    reviewedByUserId: string;
    note?: string | null;
    assigneeUserId?: string | null;
  },
) {
  const requestRes = await client
    .from("verification_requests")
    .select("id,role_assignment_id,request_status")
    .eq("id", requestId)
    .single();

  if (requestRes.error || !requestRes.data) {
    const identityRes = await client
      .from("identity_verification_requests")
      .select("id,user_id,status,requested_identity_level,attempt_count")
      .eq("id", requestId)
      .single();
    if (identityRes.error || !identityRes.data) {
      throw new Error(requestRes.error?.message || "Verification request not found.");
    }
    await applyIdentityVerificationReviewAction(client, {
      request: identityRes.data as Record<string, unknown>,
      action,
      reviewNotes,
      reviewedByUserId,
      note,
      assigneeUserId,
    });
    return;
  }
  if (action === "assign") throw new Error("verification_assign_not_supported");

  const roleRes = await client
    .from("role_assignments")
    .select("id,invitation_id")
    .eq("id", requestRes.data.role_assignment_id)
    .single();

  if (roleRes.error || !roleRes.data) {
    throw new Error(roleRes.error?.message || "Role assignment not found.");
  }

  const mutation = buildVerificationMutation(action);
  const now = new Date().toISOString();

  const requestUpdate: Record<string, unknown> = {
    reviewed_at: now,
    reviewed_by: reviewedByUserId,
    review_notes: String(reviewNotes ?? "").trim() || null,
    updated_at: now,
  };
  if (mutation.requestStatus) {
    requestUpdate.request_status = mutation.requestStatus;
  }

  const requestUpdateRes = await client
    .from("verification_requests")
    .update(requestUpdate)
    .eq("id", requestId);
  if (requestUpdateRes.error) {
    throw new Error(requestUpdateRes.error.message);
  }

  if (mutation.roleActivationStatus) {
    const roleUpdateRes = await client
      .from("role_assignments")
      .update({ activation_status: mutation.roleActivationStatus, updated_at: now })
      .eq("id", roleRes.data.id);
    if (roleUpdateRes.error) {
      throw new Error(roleUpdateRes.error.message);
    }
  }

  if (mutation.grantActivationStatus) {
    const grantUpdateRes = await client
      .from("account_access_grants")
      .update({ activation_status: mutation.grantActivationStatus, updated_at: now })
      .eq("invitation_id", roleRes.data.invitation_id);
    if (grantUpdateRes.error) {
      throw new Error(grantUpdateRes.error.message);
    }
  }
}

async function applyIdentityVerificationReviewAction(
  client: AnySupabaseClient,
  {
    request,
    action,
    reviewNotes,
    reviewedByUserId,
    note,
    assigneeUserId,
  }: {
    request: Record<string, unknown>;
    action: VerificationAction;
    reviewNotes?: string | null;
    reviewedByUserId: string;
    note?: string | null;
    assigneeUserId?: string | null;
  },
) {
  const now = new Date().toISOString();
  const requestId = String(request.id);
  const userId = String(request.user_id);
  const requestedLevel = Number(request.requested_identity_level ?? 2);
  if (action === "approve" || action === "reject") {
    // Reviewer-check decisions are made in the server route (app/api/internal/admin/verifications),
    // never here; simulator and commercial results are never overridden by hand.
    throw new Error("identity_manual_decision_not_supported");
  }
  if (action === "assign_to_me" || action === "assign") {
    // "assign" hands the check to another registered reviewer; the route has already checked they may review.
    const assignee = action === "assign" ? String(assigneeUserId ?? "") : reviewedByUserId;
    if (!assignee) throw new Error("identity_review_assignee_required");
    const update = await client.from("identity_verification_requests").update({ assigned_reviewer_user_id: assignee, updated_at: now }).eq("id", requestId);
    if (update.error) throw new Error(update.error.message);
    await client.from("identity_verification_events").insert({ request_id: requestId, user_id: userId, event_type: "identity_review_assigned", ["actor" + "_user_id"]: reviewedByUserId, actor_type: "admin", provider_key: "manual_review", metadata: { assigned_to_self: assignee === reviewedByUserId } });
    return;
  }
  if (action === "add_note") {
    const cleanNote = String(note ?? "").trim();
    if (!cleanNote || cleanNote.length > 4000) throw new Error("identity_review_note_invalid");
    const noteInsert = await client.from("identity_verification_review_notes").insert({ request_id: requestId, note: cleanNote, created_by: reviewedByUserId });
    if (noteInsert.error) throw new Error(noteInsert.error.message);
    await client.from("identity_verification_events").insert({ request_id: requestId, user_id: userId, event_type: "identity_review_note_added", ["actor" + "_user_id"]: reviewedByUserId, actor_type: "admin", provider_key: "manual_review", metadata: { note_present: true } });
    return;
  }
  if (action === "retry") {
    if (!["failed", "review_required", "expired"].includes(String(request.status))) throw new Error("identity_retry_not_permitted");
    if (Number(request.attempt_count ?? 0) >= 3) throw new Error("identity_retry_limit_reached");
    const update = await client.from("identity_verification_requests").update({ status: "document_required", attempt_count: Number(request.attempt_count ?? 0) + 1, manual_review_required: false, last_reason_code: String(reviewNotes ?? "retry_requested").trim().slice(0, 120), updated_at: now }).eq("id", requestId);
    if (update.error) throw new Error(update.error.message);
    await client.from("identity_verification_events").insert({ request_id: requestId, user_id: userId, event_type: "identity_verification_retry_requested", ["actor" + "_user_id"]: reviewedByUserId, actor_type: "admin", provider_key: "manual_review", metadata: { attempt_number: Number(request.attempt_count ?? 0) + 1 } });
    return;
  }
  if (action === "review") {
    const update = await client
      .from("identity_verification_requests")
      .update({ status: "review_required", manual_review_required: true, updated_at: now, metadata: { manual_review_note_present: Boolean(String(reviewNotes ?? "").trim()) } })
      .eq("id", requestId);
    if (update.error) throw new Error(update.error.message);
    return;
  }
  const approved = action === "approve";
  const status = approved ? "verified" : "failed";
  const achievedLevel = approved && (requestedLevel === 2 || requestedLevel === 3) ? requestedLevel : null;
  const expiresAt = approved
    ? new Date(Date.now() + (achievedLevel === 3 ? 10 * 60_000 : 365 * 24 * 60 * 60_000)).toISOString()
    : null;
  const update = await client
    .from("identity_verification_requests")
    .update({
      status,
      achieved_identity_level: achievedLevel,
      manual_review_required: false,
      verified_at: approved ? now : null,
      expires_at: expiresAt,
      updated_at: now,
      metadata: { manual_review_note_present: Boolean(String(reviewNotes ?? "").trim()), reviewed_by: reviewedByUserId },
    })
    .eq("id", requestId);
  if (update.error) throw new Error(update.error.message);
  await client.from("identity_verification_decisions").insert({
    request_id: requestId,
    user_id: userId,
    provider_key: "manual_review",
    provider_assurance_class: achievedLevel === 3 ? "manual_level_3_presence" : "manual_level_2_review",
    decision: approved ? "verified" : "failed",
    decision_reason_codes: [approved ? "manual_review_approved" : "manual_review_rejected"],
    requested_identity_level: requestedLevel,
    achieved_identity_level: achievedLevel,
    requires_manual_review: false,
    evidence_references: { request_id: requestId },
    retention_summary: { decision_metadata_retained: true },
    decided_at: now,
  });
  await client.from("identity_verification_events").insert({
    request_id: requestId,
    user_id: userId,
    event_type: approved ? "manual_review_approved" : "manual_review_rejected",
    ["actor" + "_user_id"]: reviewedByUserId,
    actor_type: "admin",
    provider_key: "manual_review",
    metadata: { review_notes_present: Boolean(String(reviewNotes ?? "").trim()) },
  });
  if (approved && achievedLevel) {
    await client.from("identity_assurance_states").upsert({
      user_id: userId,
      identity_level: achievedLevel,
      provider_key: "manual_review",
      provider_assurance_class: achievedLevel === 3 ? "manual_level_3_presence" : "manual_level_2_review",
      verified_at: now,
      presence_reverified_at: achievedLevel === 3 ? now : null,
      expires_at: expiresAt,
      evidence_reference: requestId,
      metadata: { request_id: requestId, manual_review: true },
      updated_at: now,
    }, { onConflict: "user_id" });
  }
}

export async function loadSupportSnapshot(client: AnySupabaseClient, options: { includeTests?: boolean; testIds?: Set<string> } = {}) {
  // Test accounts are left out of the counts and the list alike (16 Nov 2026), unless asked for.
  const skip = options.includeTests ? new Set<string>() : options.testIds ?? new Set<string>();
  const [pendingInvitations, readyToSendInvitations, verificationAwaitingReview, linkedAccountsActive, invitationRowsRes, roleRowsRes, ownerProfilesRes, casesRes] = await Promise.all([
    countOwned(client, "contact_invitations", skip, (query) => query.eq("invitation_status", "pending").not("sent_at", "is", null)),
    countOwned(client, "contact_invitations", skip, (query) => query.eq("invitation_status", "pending").is("sent_at", null)),
    countOwned(client, "verification_requests", skip, (query) => query.in("request_status", ["pending", "submitted"])),
    countOwned(client, "account_access_grants", skip, (query) => query.in("activation_status", ["accepted", "verified", "active"])),
    client
      .from("contact_invitations")
      .select("id,contact_id,contact_name,contact_email,invitation_status,sent_at,owner_user_id")
      .order("updated_at", { ascending: false })
      .limit(skip.size ? 1000 : 40),
    client
      .from("role_assignments")
      .select("id,invitation_id,owner_user_id,assigned_role,activation_status,updated_at")
      .order("updated_at", { ascending: false })
      .limit(40),
    client.from("user_profiles").select("user_id,display_name"),
    client.from("access_operations_cases").select("id,invitation_id,status,priority,assigned_admin_user_id"),
  ]);

  if (invitationRowsRes.error) throw new Error(invitationRowsRes.error.message);
  if (roleRowsRes.error) throw new Error(roleRowsRes.error.message);
  if (ownerProfilesRes.error) throw new Error(ownerProfilesRes.error.message);
  if (casesRes.error) throw new Error(casesRes.error.message);

  const roleMap = new Map(((roleRowsRes.data ?? []) as RoleAssignmentRow[]).map((row) => [row.invitation_id, row]));
  const profileMap = new Map((((ownerProfilesRes.data ?? []) as UserProfileRow[])).map((row) => [row.user_id, row.display_name ?? "Secure Account"]));
  const caseMap = new Map(((casesRes.data ?? []) as Array<Record<string, unknown>>).map((row) => [String(row.invitation_id ?? ""), row]));

  const issues = ((invitationRowsRes.data ?? []) as ContactInvitationRow[])
    .map((invitation) => {
      const role = roleMap.get(invitation.id);
      const issueLabel = buildSupportIssueLabel(invitation.invitation_status, role?.activation_status ?? "invited");
      return {
        invitationId: invitation.id,
        ownerUserId: invitation.owner_user_id,
        ownerName: String(profileMap.get(invitation.owner_user_id) ?? "Secure Account"),
        contactName: invitation.contact_name ?? "Unknown contact",
        contactEmail: invitation.contact_email ?? "",
        assignedRole: role?.assigned_role ?? "professional_advisor",
        invitationStatus: invitation.invitation_status,
        sentAt: invitation.sent_at ?? null,
        activationStatus: role?.activation_status ?? "invited",
        issueLabel,
        caseId: typeof caseMap.get(invitation.id)?.id === "string" ? String(caseMap.get(invitation.id)?.id) : null,
        caseStatus: typeof caseMap.get(invitation.id)?.status === "string" ? String(caseMap.get(invitation.id)?.status) : null,
        casePriority: typeof caseMap.get(invitation.id)?.priority === "string" ? String(caseMap.get(invitation.id)?.priority) : null,
        assignedAdminUserId: typeof caseMap.get(invitation.id)?.assigned_admin_user_id === "string" ? String(caseMap.get(invitation.id)?.assigned_admin_user_id) : null,
      };
    })
    .filter((item) => !skip.has(item.ownerUserId))
    .filter((item) =>
      (item.invitationStatus === "pending" && Boolean(item.sentAt))
      || ["failed", "delivery_failed"].includes(item.invitationStatus)
      || ["accepted", "pending_verification", "verification_submitted", "rejected"].includes(item.activationStatus)
    )
    .slice(0, 12);

  return {
    counts: {
      pendingInvitations,
      readyToSendInvitations,
      verificationAwaitingReview,
      linkedAccountsActive,
      invitationIssues: issues.length,
    },
    issues,
  } satisfies AdminSupportSnapshot;
}

export async function loadSupportInvitationDetail(client: AnySupabaseClient, invitationId: string) {
  const id = String(invitationId ?? "").trim();
  if (!id) throw adminLifecycleError("ADMIN_INVALID_STATUS", "missing_invitation_id");

  const invitationRes = await client
    .from("contact_invitations")
    .select("id,contact_id,contact_name,contact_email,assigned_role,invitation_status,owner_user_id,invited_at,sent_at,last_sent_at,accepted_at,rejected_at,revoked_at,accepted_user_id,permissions_override")
    .eq("id", id)
    .maybeSingle() as AdminRowResponse;
  if (invitationRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", invitationRes.error.message);
  if (!invitationRes.data) throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "contact_invitation_not_found");

  const invitation = invitationRes.data as ContactInvitationRow;
  const [ownerProfileRes, contactRes, roleRes, grantRes, eventsRes, ownerAuthRes, operationsCase] = await Promise.all([
    client.from("user_profiles").select("user_id,display_name").eq("user_id", invitation.owner_user_id).maybeSingle(),
    invitation.contact_id
      ? client.from("contacts").select("id,full_name,email,relationship").eq("id", invitation.contact_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    client.from("role_assignments").select("id,assigned_role,activation_status,updated_at").eq("invitation_id", id).maybeSingle(),
    client.from("account_access_grants").select("id,activation_status,updated_at").eq("invitation_id", id).maybeSingle(),
    client.from("invitation_events").select("id,event_type,created_at,payload").eq("invitation_id", id).order("created_at", { ascending: false }).limit(20),
    client.auth.admin.getUserById(invitation.owner_user_id).catch((error: unknown) => ({ data: { user: null }, error })),
    loadAccessOperationsCase(client, id),
  ]);

  if (ownerProfileRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", ownerProfileRes.error.message);
  if (contactRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", contactRes.error.message);
  if (roleRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", roleRes.error.message);
  if (grantRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", grantRes.error.message);
  if (eventsRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", eventsRes.error.message);

  const role = roleRes.data as Record<string, unknown> | null;
  const grant = grantRes.data as Record<string, unknown> | null;
  const contact = contactRes.data as ContactRow | null;
  const ownerUser = "data" in ownerAuthRes ? ownerAuthRes.data.user : null;
  const activationStatus = String(role?.activation_status ?? "invited");

  return {
    case: operationsCase,
    invitation: {
      id: invitation.id,
      ownerUserId: invitation.owner_user_id,
      ownerName: String((ownerProfileRes.data as UserProfileRow | null)?.display_name ?? ownerUser?.email ?? "Secure Account"),
      ownerEmail: typeof ownerUser?.email === "string" ? ownerUser.email : null,
      contactId: invitation.contact_id,
      contactName: invitation.contact_name ?? contact?.full_name ?? "Unknown contact",
      contactEmail: invitation.contact_email ?? contact?.email ?? "",
      assignedRole: invitation.assigned_role ?? String(role?.assigned_role ?? "professional_advisor"),
      invitationStatus: invitation.invitation_status,
      activationStatus,
      sentAt: invitation.sent_at ?? null,
      lastSentAt: invitation.last_sent_at ?? null,
      invitedAt: invitation.invited_at ?? null,
      acceptedAt: invitation.accepted_at ?? null,
      rejectedAt: invitation.rejected_at ?? null,
      revokedAt: invitation.revoked_at ?? null,
      linkedAccountUserId: invitation.accepted_user_id ?? null,
      issueLabel: buildSupportIssueLabel(invitation.invitation_status, activationStatus),
      availableActions: getSupportInvitationActions(invitation.invitation_status),
    },
    contact: contact
      ? {
          id: contact.id,
          fullName: contact.full_name,
          email: contact.email,
          relationship: contact.relationship,
        }
      : null,
    roleAssignment: role
      ? {
          id: String(role.id ?? ""),
          assignedRole: String(role.assigned_role ?? ""),
          activationStatus: String(role.activation_status ?? ""),
          updatedAt: typeof role.updated_at === "string" ? role.updated_at : null,
        }
      : null,
    accessGrant: grant
      ? {
          id: String(grant.id ?? ""),
          activationStatus: String(grant.activation_status ?? ""),
          updatedAt: typeof grant.updated_at === "string" ? grant.updated_at : null,
        }
      : null,
    events: ((eventsRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id ?? ""),
      eventType: String(row.event_type ?? ""),
      createdAt: String(row.created_at ?? ""),
      payload: sanitizeInvitationEventPayload(row.payload),
    })),
  } satisfies AdminSupportInvitationDetail;
}

export async function resendSupportInvitation(client: AnySupabaseClient, invitationId: string, origin: string | null) {
  const detail = await loadSupportInvitationDetail(client, invitationId);
  const invitation = detail.invitation;
  if (!getSupportInvitationActions(invitation.invitationStatus).includes("resend")) {
    throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "contact_invitation_terminal_state");
  }
  if (!invitation.contactEmail) {
    throw adminLifecycleError("ADMIN_INVALID_EMAIL", "missing_contact_invitation_email");
  }
  const role = normalizeCollaboratorRole(invitation.assignedRole);
  if (!role) {
    throw adminLifecycleError("ADMIN_INVALID_ROLE", "invalid_contact_invitation_role");
  }

  const { sendContactInvite } = await import("../contacts/sendContactInvite.ts");
  await sendContactInvite(client, {
    ownerUserId: invitation.ownerUserId,
    ownerEmail: detail.invitation.ownerEmail,
    contactId: invitation.contactId,
    contactName: invitation.contactName,
    contactEmail: invitation.contactEmail,
    contactRelationship: detail.contact?.relationship ?? null,
    assignedRole: role,
    invitationId,
    invitedAt: invitation.invitedAt,
    activationStatus: normalizeActivationStatus(invitation.activationStatus),
    resend: Boolean(invitation.sentAt),
    origin,
  });

  return loadSupportInvitationDetail(client, invitationId);
}

export async function revokeSupportInvitation(client: AnySupabaseClient, invitationId: string, reason: string | null = null) {
  const detail = await loadSupportInvitationDetail(client, invitationId);
  const invitation = detail.invitation;
  if (!getSupportInvitationActions(invitation.invitationStatus).includes("revoke")) {
    throw adminLifecycleError("ADMIN_OPERATION_CONFLICT", "contact_invitation_terminal_state");
  }

  const now = new Date().toISOString();
  const [invitationRes, roleRes, grantRes, contactRes, eventRes] = await Promise.all([
    client.from("contact_invitations").update({ invitation_status: "revoked", revoked_at: now, updated_at: now }).eq("id", invitationId),
    client.from("role_assignments").update({ activation_status: "revoked", updated_at: now }).eq("invitation_id", invitationId),
    client.from("account_access_grants").update({ activation_status: "revoked", updated_at: now }).eq("invitation_id", invitationId),
    invitation.contactId
      ? client.from("contacts").update({ invite_status: "revoked", verification_status: "revoked", updated_at: now }).eq("id", invitation.contactId).eq("owner_user_id", invitation.ownerUserId)
      : Promise.resolve({ error: null }),
    client.from("invitation_events").insert({
      owner_user_id: invitation.ownerUserId,
      invitation_id: invitationId,
      event_type: "revoked",
      payload: {
        reason_present: Boolean(String(reason ?? "").trim()),
        actor: "platform_admin",
      },
    }),
  ]);

  if (invitationRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", invitationRes.error.message);
  if (roleRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", roleRes.error.message);
  if (grantRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", grantRes.error.message);
  if (contactRes.error) throw adminLifecycleError("ADMIN_INTERNAL_ERROR", contactRes.error.message);
  if (eventRes.error) throw adminLifecycleError("ADMIN_AUDIT_FAILED", eventRes.error.message);

  return loadSupportInvitationDetail(client, invitationId);
}

function getSupportInvitationActions(status: string) {
  const normalized = String(status ?? "").trim().toLowerCase();
  if (["accepted", "revoked", "expired"].includes(normalized)) return [];
  if (["pending", "failed", "delivery_failed"].includes(normalized)) return ["resend", "revoke"] as Array<"resend" | "revoke">;
  return [];
}

function normalizeCollaboratorRole(value: string): CollaboratorRole | null {
  const normalized = String(value ?? "").trim().toLowerCase().replace(/-/g, "_");
  return normalized in ROLE_RULES ? normalized as CollaboratorRole : null;
}

function normalizeActivationStatus(value: string) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (["invited", "accepted", "pending_verification", "verification_submitted", "verified", "active", "rejected", "revoked"].includes(normalized)) {
    return normalized as "invited" | "accepted" | "pending_verification" | "verification_submitted" | "verified" | "active" | "rejected" | "revoked";
  }
  return "invited";
}

function sanitizeInvitationEventPayload(value: unknown) {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const safe: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(input)) {
    if (/token|accept_path|body_text|password|secret|key/i.test(key)) continue;
    safe[key] = entry;
  }
  return safe;
}

async function countRows(client: AnySupabaseClient, table: string, column: string, value: string) {
  const res = await client.from(table).select("id", { count: "exact", head: true }).eq(column, value);
  if (res.error) return 0;
  return res.count ?? 0;
}

/** Counts rows by owner, leaving out the given owners (test accounts). */
async function countOwned(
  client: AnySupabaseClient,
  table: string,
  skip: Set<string>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  apply: (query: any) => any,
) {
  if (!skip.size) {
    const res = await apply(client.from(table).select("id", { count: "exact", head: true })) as { count: number | null; error: unknown };
    return res.error ? 0 : res.count ?? 0;
  }
  const res = await apply(client.from(table).select("owner_user_id").limit(20000)) as { data: unknown[] | null; error: unknown };
  if (res.error) return 0;
  return ((res.data ?? []) as Array<{ owner_user_id?: string | null }>).filter((row) => !skip.has(String(row.owner_user_id ?? ""))).length;
}



