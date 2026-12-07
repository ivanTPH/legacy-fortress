import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createSupabaseAdminClient, getSupabaseAdminConfigIssue } from "../supabaseAdmin.ts";
import { MASTER_ADMIN_EMAIL, normalizeAdminEmail } from "../auth/adminRoles.ts";
import {
  deriveAdminRole,
  getAdminRoleCapabilities,
  getDeniedAdminCapabilityMessage,
  normalizeAdminRole,
  type AdminCapability,
  type AdminRole,
} from "./capabilities.ts";

export { MASTER_ADMIN_EMAIL, normalizeAdminEmail };

type AnySupabaseClient = SupabaseClient;
type AdminRoleOverride = AdminRole | "standard_user" | "revoked_admin";
type AdminRowResponse = {
  data: Record<string, unknown> | null;
  error: { message: string } | null;
};

export type AdminUserRow = {
  id: string;
  email_normalized: string;
  user_id: string | null;
  display_name: string | null;
  status: "active" | "inactive";
  is_master: boolean;
  role: AdminRole | string | null;
  granted_by_user_id: string | null;
  created_at: string;
  updated_at: string;
};

export type AdminAccessState = {
  user: User;
  emailNormalized: string;
  isMasterAdmin: boolean;
  adminRole: AdminRole;
  capabilities: AdminCapability[];
  adminRow: AdminUserRow;
  enterpriseScope?: EnterpriseAccessScope;
};

export type EnterpriseAccessScope = {
  canAccessEnterpriseWorkspace: boolean;
  organisationIds: string[];
  membershipIds: string[];
  membershipRoles: string[];
  organisationScoped: boolean;
};

type EnterpriseMembershipAccessRow = {
  id: string;
  organisation_id: string;
  organisation_role: string;
  membership_status: string;
  enterprise_organisations?: { status?: string | null } | null;
};

const ENTERPRISE_MEMBERSHIP_SELECT = "id,organisation_id,organisation_role,membership_status,enterprise_organisations(status)";

const ENTERPRISE_WORKSPACE_MEMBERSHIP_ROLES = new Set([
  "organisation_admin",
  "organisation_licence_manager",
  "organisation_user_manager",
  "organisation_reporting_viewer",
  "organisation_auditor",
  "licence_manager",
  "user_manager",
  "reporting_viewer",
  "read_only_auditor",
]);

const ENTERPRISE_MUTATION_CAPABILITIES_BY_ROLE: Record<string, AdminCapability[]> = {
  organisation_admin: [
    "organisation:view",
    "organisation:manage",
    "licence:view",
    "enterprise.membership.read",
    "enterprise.membership.manage",
    "enterprise.invitation.manage",
    "enterprise.enrolment_link.manage",
    "enterprise.report.read",
    "licence:audit",
    "partner.campaign.read",
    "partner.campaign.manage",
    "partner.cohort.evaluate",
  ],
  organisation_licence_manager: [
    "organisation:view",
    "licence:view",
    "licence:edit",
    "licence:seats",
    "licence:renew",
    "licence:lifecycle",
    "licence:audit",
    "enterprise.membership.read",
  ],
  licence_manager: [
    "organisation:view",
    "licence:view",
    "licence:edit",
    "licence:seats",
    "licence:renew",
    "licence:lifecycle",
    "licence:audit",
    "enterprise.membership.read",
  ],
  organisation_user_manager: [
    "organisation:view",
    "licence:view",
    "enterprise.membership.read",
    "enterprise.membership.manage",
    "enterprise.invitation.manage",
    "enterprise.enrolment_link.manage",
  ],
  user_manager: [
    "organisation:view",
    "licence:view",
    "enterprise.membership.read",
    "enterprise.membership.manage",
    "enterprise.invitation.manage",
    "enterprise.enrolment_link.manage",
  ],
  organisation_reporting_viewer: ["organisation:view", "licence:view", "enterprise.membership.read", "enterprise.report.read", "partner.campaign.read"],
  reporting_viewer: ["organisation:view", "licence:view", "enterprise.membership.read", "enterprise.report.read", "partner.campaign.read"],
  organisation_auditor: ["organisation:view", "licence:view", "enterprise.membership.read", "enterprise.report.read", "licence:audit", "partner.campaign.read"],
  read_only_auditor: ["organisation:view", "licence:view", "enterprise.membership.read", "enterprise.report.read", "licence:audit", "partner.campaign.read"],
};

const ADMIN_ROLE_OVERRIDE_COOKIE = "lf_admin_role_override";

const ADMIN_SELECT = "id,email_normalized,user_id,display_name,status,is_master,role,granted_by_user_id,created_at,updated_at";
const LEGACY_ADMIN_SELECT = "id,email_normalized,user_id,display_name,status,is_master,granted_by_user_id,created_at,updated_at";

export function isMasterAdminEmail(email: string | null | undefined) {
  return normalizeAdminEmail(email) === MASTER_ADMIN_EMAIL;
}

export function isLocalAdminRoleHarnessEnabled() {
  const url = String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  return process.env.NODE_ENV !== "production" && (url.includes("127.0.0.1") || url.includes("localhost"));
}

export function getLocalAdminRoleOverride(request: Request): AdminRoleOverride | null {
  if (!isLocalAdminRoleHarnessEnabled()) return null;
  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookie = cookieHeader
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${ADMIN_ROLE_OVERRIDE_COOKIE}=`));
  const value = decodeURIComponent(cookie?.split("=").slice(1).join("=") ?? "");
  if (value === "standard_user" || value === "revoked_admin") return value;
  return normalizeAdminRole(value);
}

export { ADMIN_ROLE_OVERRIDE_COOKIE };

export function isAdminAccessGranted(
  email: string | null | undefined,
  row: Pick<AdminUserRow, "status" | "is_master"> | null | undefined,
) {
  if (!row) return false;
  return row.status === "active";
}

function createSupabaseRequestAuthClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  return createClient(url, anon, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function extractBearerToken(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? "";
}

export async function getRequestUser(request: Request) {
  const token = extractBearerToken(request);
  if (!token) return { user: null, error: "missing_bearer_token" as const };

  const authClient = createSupabaseRequestAuthClient();
  if (!authClient) return { user: null, error: "missing_public_env" as const };

  const userRes = await authClient.auth.getUser(token);
  if (userRes.error || !userRes.data.user) {
    return { user: null, error: "invalid_session" as const };
  }

  return { user: userRes.data.user, error: null };
}

export async function ensureMasterAdminRecord(
  client: AnySupabaseClient,
  {
    userId,
  }: {
    userId: string | null;
  },
) {
  const now = new Date().toISOString();
  const upsert = await client
    .from("admin_users")
    .upsert(
      {
        email_normalized: MASTER_ADMIN_EMAIL,
        user_id: userId,
        display_name: "Master Admin",
        status: "active",
        is_master: true,
        role: "super_admin",
        granted_by_user_id: userId,
        updated_at: now,
      },
      { onConflict: "email_normalized" },
    )
    .select(ADMIN_SELECT)
    .single();

  if (upsert.error && /role/i.test(upsert.error.message)) {
    const legacyUpsert = await client
      .from("admin_users")
      .upsert(
        {
          email_normalized: MASTER_ADMIN_EMAIL,
          user_id: userId,
          display_name: "Master Admin",
          status: "active",
          is_master: true,
          granted_by_user_id: userId,
          updated_at: now,
        },
        { onConflict: "email_normalized" },
      )
      .select(LEGACY_ADMIN_SELECT)
      .single();
    if (legacyUpsert.error || !legacyUpsert.data) {
      throw new Error(legacyUpsert.error?.message || "Could not ensure master admin record.");
    }
    return { ...legacyUpsert.data, role: null } as AdminUserRow;
  }

  if (upsert.error || !upsert.data) {
    throw new Error(upsert.error?.message || "Could not ensure master admin record.");
  }

  return upsert.data as AdminUserRow;
}

/**
 * Two-step verification for staff (ADMIN_PARTNER.md: always required, short session).
 * The token has already been validated by getUser; this reads its assurance claims.
 * Confirmed working on TEST by the acceptance run on 31 Oct 2026 (release 53).
 */
export const STAFF_SESSION_HOURS = 12;

export function staffMfaRequired() {
  // Required (owner sign-off, ADMIN_PARTNER.md). Only a local dev server may set STAFF_MFA_REQUIRED=false.
  return process.env.STAFF_MFA_REQUIRED !== "false";
}

const STAFF_SECOND_STEPS = new Set(["totp", "mfa/totp", "mfa/webauthn"]);

export function tokenAssurance(token: string) {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { aal?: string; amr?: Array<{ method?: string; timestamp?: number }> };
    // Staff second step: an authenticator code or a passkey. Text-message codes never count for staff (7 Dec 2026).
    const totp = (payload.amr ?? []).filter((entry) => STAFF_SECOND_STEPS.has(String(entry.method ?? ""))).map((entry) => Number(entry.timestamp ?? 0));
    const lastTotp = totp.length ? Math.max(...totp) * 1000 : 0;
    return { aal2: payload.aal === "aal2", fresh: lastTotp > 0 && Date.now() - lastTotp < STAFF_SESSION_HOURS * 60 * 60 * 1000 };
  } catch {
    return { aal2: false, fresh: false };
  }
}

/** Who the person is on staff, returned when only the code step is missing (so menus can still link). */
export type PendingStaff = { isMasterAdmin: boolean; role: string | null; capabilities: string[] };

/** Staff only, checked after the role: a recent sign-in with an authenticator code. */
function staffAssuranceFailure(request: Request, staff: PendingStaff) {
  if (!staffMfaRequired()) return null;
  const assurance = tokenAssurance(extractBearerToken(request));
  if (assurance.aal2 && assurance.fresh) return null;
  return { ok: false as const, status: 401, message: "Sign in again with your 6-digit code.", issue: "mfa_required", staff };
}

export async function requireAdminAccess(request: Request): Promise<
  | { ok: true; access: AdminAccessState; adminClient: AnySupabaseClient }
  | { ok: false; status: number; message: string; issue?: string; staff?: PendingStaff }
> {
  const issue = getSupabaseAdminConfigIssue();
  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return {
      ok: false,
      status: 503,
      message: "Admin service is unavailable in this environment.",
      issue: issue ?? undefined,
    };
  }

  const requestUser = await getRequestUser(request);
  if (!requestUser.user) {
    return {
      ok: false,
      status: requestUser.error === "missing_public_env" ? 503 : 401,
      message:
        requestUser.error === "missing_public_env"
          ? "Public auth configuration is unavailable."
          : "You must be signed in to continue.",
      issue: requestUser.error === "missing_public_env" ? "missing_public_env" : requestUser.error ?? undefined,
    };
  }

  const emailNormalized = normalizeAdminEmail(requestUser.user.email);
  let rowRes = await adminClient
    .from("admin_users")
    .select(ADMIN_SELECT)
    .eq("email_normalized", emailNormalized)
    .maybeSingle() as AdminRowResponse;
  if (rowRes.error && /role/i.test(rowRes.error.message)) {
    rowRes = await adminClient
      .from("admin_users")
      .select(LEGACY_ADMIN_SELECT)
      .eq("email_normalized", emailNormalized)
      .maybeSingle() as AdminRowResponse;
    if (rowRes.data) {
      rowRes.data = { ...rowRes.data, role: null };
    }
  }

  let adminRow = (rowRes.data ?? null) as AdminUserRow | null;

  if (!adminRow && isMasterAdminEmail(emailNormalized)) {
    adminRow = await ensureMasterAdminRecord(adminClient, { userId: requestUser.user.id });
  }

  if (!isAdminAccessGranted(emailNormalized, adminRow)) {
    return {
      ok: false,
      status: 403,
      message: "Admin access is restricted.",
    };
  }

  if (adminRow && !adminRow.user_id) {
    let claimRes = await adminClient
      .from("admin_users")
      .update({ user_id: requestUser.user.id, updated_at: new Date().toISOString() })
      .eq("id", adminRow.id)
      .select(ADMIN_SELECT)
      .single() as AdminRowResponse;
    if (claimRes.error && /role/i.test(claimRes.error.message)) {
      claimRes = await adminClient
        .from("admin_users")
        .update({ user_id: requestUser.user.id, updated_at: new Date().toISOString() })
        .eq("id", adminRow.id)
        .select(LEGACY_ADMIN_SELECT)
        .single() as AdminRowResponse;
      if (claimRes.data) {
        claimRes.data = { ...claimRes.data, role: null };
      }
    }
    if (!claimRes.error && claimRes.data) {
      adminRow = claimRes.data as AdminUserRow;
    }
  }

  if (!adminRow) {
    return {
      ok: false,
      status: 403,
      message: "Admin access is restricted.",
    };
  }

  const normalizedAdminRole = normalizeAdminRole(adminRow.role);
  if (!adminRow.is_master && adminRow.role && !normalizedAdminRole) {
    return {
      ok: false,
      status: 403,
      message: "Admin access is restricted.",
      issue: "invalid_admin_role",
    };
  }

  const realRole = adminRow.is_master ? deriveAdminRole(adminRow) : normalizedAdminRole ?? deriveAdminRole(adminRow);
  const overrideRole = getLocalAdminRoleOverride(request);
  if (overrideRole === "standard_user" || overrideRole === "revoked_admin") {
    return {
      ok: false,
      status: 403,
      message: "Admin access is restricted.",
    };
  }
  const effectiveRole = overrideRole ?? realRole;
  const isMasterAdmin = isMasterAdminEmail(emailNormalized) || adminRow.is_master;
  const capabilities = getAdminRoleCapabilities(effectiveRole);
  const assuranceFailure = staffAssuranceFailure(request, { isMasterAdmin, role: effectiveRole, capabilities });
  if (assuranceFailure) return assuranceFailure;

  return {
    ok: true,
    access: {
      user: requestUser.user,
      emailNormalized,
      isMasterAdmin,
      adminRole: effectiveRole,
      capabilities,
      adminRow,
    },
    adminClient,
  };
}

export async function requireEnterpriseAccess(request: Request): Promise<
  | { ok: true; access: AdminAccessState; adminClient: AnySupabaseClient }
  | { ok: false; status: number; message: string; issue?: string; staff?: PendingStaff }
> {
  const admin = await requireAdminAccess(request);
  if (admin.ok) {
    return {
      ...admin,
      access: {
        ...admin.access,
        enterpriseScope: {
          canAccessEnterpriseWorkspace: admin.access.capabilities.includes("organisation:view"),
          organisationIds: [],
          membershipIds: [],
          membershipRoles: [],
          organisationScoped: false,
        },
      },
    };
  }

  if (admin.status !== 403) return admin;

  const issue = getSupabaseAdminConfigIssue();
  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return {
      ok: false,
      status: 503,
      message: "Admin service is unavailable in this environment.",
      issue: issue ?? undefined,
    };
  }

  const requestUser = await getRequestUser(request);
  if (!requestUser.user) {
    return {
      ok: false,
      status: requestUser.error === "missing_public_env" ? 503 : 401,
      message:
        requestUser.error === "missing_public_env"
          ? "Public auth configuration is unavailable."
          : "You must be signed in to continue.",
      issue: requestUser.error === "missing_public_env" ? "missing_public_env" : requestUser.error ?? undefined,
    };
  }

  const enterprise = await resolveEnterpriseMembershipAccess(adminClient, requestUser.user.id);
  if (!enterprise.scope.canAccessEnterpriseWorkspace) {
    return {
      ok: false,
      status: 403,
      message: "Enterprise Operations access is restricted.",
    };
  }

  const partnerAssurance = staffAssuranceFailure(request, { isMasterAdmin: false, role: "enterprise_admin", capabilities: enterprise.capabilities });
  if (partnerAssurance) return partnerAssurance;

  const emailNormalized = normalizeAdminEmail(requestUser.user.email);
  const firstMembershipId = enterprise.scope.membershipIds[0] ?? requestUser.user.id;
  const firstRole = enterprise.scope.membershipRoles[0] ?? "enterprise_admin";
  const adminRow: AdminUserRow = {
    id: `enterprise-membership:${firstMembershipId}`,
    email_normalized: emailNormalized,
    user_id: requestUser.user.id,
    display_name: String(requestUser.user.user_metadata?.full_name ?? requestUser.user.email ?? "Enterprise user"),
    status: "active",
    is_master: false,
    role: firstRole,
    granted_by_user_id: null,
    created_at: new Date(0).toISOString(),
    updated_at: new Date().toISOString(),
  };

  return {
    ok: true,
    adminClient,
    access: {
      user: requestUser.user,
      emailNormalized,
      isMasterAdmin: false,
      adminRole: "enterprise_admin",
      capabilities: enterprise.capabilities,
      adminRow,
      enterpriseScope: enterprise.scope,
    },
  };
}

export async function resolveEnterpriseMembershipAccess(client: AnySupabaseClient, userId: string) {
  const res = await client
    .from("enterprise_memberships")
    .select(ENTERPRISE_MEMBERSHIP_SELECT)
    .eq("user_id", userId)
    .eq("membership_status", "active") as {
      data: EnterpriseMembershipAccessRow[] | null;
      error: { message: string } | null;
    };

  if (res.error) throw new Error(res.error.message);

  const activeRows = (res.data ?? []).filter((row) => {
    const organisationStatus = row.enterprise_organisations?.status ?? "active";
    return ENTERPRISE_WORKSPACE_MEMBERSHIP_ROLES.has(row.organisation_role)
      && !["suspended", "cancelled", "archived"].includes(organisationStatus);
  });
  const capabilities = new Set<AdminCapability>();
  for (const row of activeRows) {
    for (const capability of ENTERPRISE_MUTATION_CAPABILITIES_BY_ROLE[row.organisation_role] ?? []) {
      capabilities.add(capability);
    }
  }

  return {
    capabilities: [...capabilities],
    scope: {
      canAccessEnterpriseWorkspace: activeRows.length > 0 && capabilities.has("organisation:view"),
      organisationIds: [...new Set(activeRows.map((row) => row.organisation_id))],
      membershipIds: [...new Set(activeRows.map((row) => row.id))],
      membershipRoles: [...new Set(activeRows.map((row) => row.organisation_role))],
      organisationScoped: activeRows.length > 0,
    },
  };
}

export function adminHasCapability(access: AdminAccessState, capability: AdminCapability) {
  return access.capabilities.includes(capability);
}

export function requireAdminCapability(access: AdminAccessState, capability: AdminCapability) {
  if (adminHasCapability(access, capability)) return null;
  return {
    status: 403,
    message: getDeniedAdminCapabilityMessage(capability),
    capability,
  };
}
