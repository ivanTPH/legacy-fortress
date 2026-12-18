import { sharedRead } from "../sharedRead.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CURRENT_TERMS_VERSION } from "../../config/onboarding.config.ts";
import {
  ROLE_RULES,
  canAccessSection,
  type AccessActivationStatus,
  type CollaboratorRole,
  type SectionKey,
} from "./roles.ts";
import {
  ACTIVE_PROTECTED_GRANT_STATUSES,
  CONTACT_WALLET_GRANT_STATUSES,
  LF_IDENTITY_LEVEL_1_AUTHENTICATED,
  type ExplicitAccessPermission,
  type IdentityAssuranceLevel,
  type VaultLifecycleState,
  hasExplicitPermission,
  isProtectedGrantActive,
  normalizeIdentityAssuranceLevel,
  vaultAllowsOwnerMutation,
} from "./securityPolicy.ts";

type AnySupabaseClient = SupabaseClient;

export const ACTIVE_LINKED_GRANT_STORAGE_KEY = "lf.activeLinkedGrantId";
const OWN_VAULT_SELECTION_PREFIX = "own-vault:";

export type AccountAccessGrantRow = {
  id: string;
  owner_user_id: string;
  linked_user_id: string;
  contact_id: string | null;
  invitation_id: string | null;
  assigned_role: CollaboratorRole;
  relationship: string | null;
  activation_status: AccessActivationStatus;
  permissions_override: Record<string, unknown> | null;
  required_identity_level?: number | null;
  vault_lifecycle_state?: VaultLifecycleState | string | null;
  source?: string | null;
  last_accessed_at: string | null;
  updated_at: string;
};

export type ViewerAccessState = {
  mode: "owner" | "linked";
  grantId: string | null;
  sessionUserId: string;
  targetOwnerUserId: string;
  accountHolderName: string;
  linkedContactId: string | null;
  linkedContactName: string;
  relationship: string | null;
  viewerRole: CollaboratorRole;
  activationStatus: AccessActivationStatus;
  readOnly: boolean;
  canUpgradeToOwnAccount: boolean;
  identityAssuranceLevel: IdentityAssuranceLevel;
  requiredIdentityLevel: IdentityAssuranceLevel;
  vaultLifecycleState: VaultLifecycleState;
  permissionsOverride: ViewerPermissionsOverride;
  /** Where the selected grant came from: owner_grant, legal_authority or estate_release. */
  grantSource?: string | null;
  /** The vault can't be opened for now (12 Dec 2026): the owner's payment stopped, or estate access has ended. Never says which. */
  vaultPaused?: boolean;
  assignedAssetIds: string[];
  assignedRecordIds: string[];
  editableAssetIds: string[];
  editableRecordIds: string[];
  assignedSectionKeys: SectionKey[];
};

export type ViewerPermissionsOverride = {
  readOnly?: boolean;
  allowedSections: SectionKey[];
  assetIds: string[];
  recordIds: string[];
  editableAssetIds: string[];
  editableRecordIds: string[];
  explicitPermissions: ExplicitAccessPermission[];
  ownerNotes?: string;
};

export type LinkedFortressSummary = {
  grantId: string;
  ownerUserId: string;
  ownerName: string;
  relationship: string | null;
  role: CollaboratorRole;
  activationStatus: AccessActivationStatus;
  identityAssuranceLevel: IdentityAssuranceLevel;
  requiredIdentityLevel: IdentityAssuranceLevel;
  vaultLifecycleState: VaultLifecycleState;
  sharedRecordCount: number;
  accessState: "no_records" | "records_shared" | "verification_required" | "estate_locked" | "released" | "unavailable";
};

export function buildInvitationAcceptPath(invitationId: string, token: string) {
  const params = new URLSearchParams({
    invitation: invitationId,
    token,
  });
  return `/invite/accept?${params.toString()}`;
}

export function buildInvitationAuthNextPath(invitationId: string, token: string) {
  return buildInvitationAcceptPath(invitationId, token);
}

export function getRoleLabel(role: CollaboratorRole) {
  return ROLE_RULES[role]?.label ?? role.replace(/_/g, " ");
}

export function getLinkedFortressAccessLabel(summary: Pick<LinkedFortressSummary, "accessState" | "sharedRecordCount">) {
  if (summary.accessState === "unavailable") return "Not available at the moment";
  if (summary.accessState === "released") return "Released · view only";
  if (summary.accessState === "estate_locked") return "Estate access locked";
  if (summary.accessState === "verification_required") return "Verification required";
  if (summary.accessState === "records_shared") return `${summary.sharedRecordCount} record${summary.sharedRecordCount === 1 ? "" : "s"} shared`;
  return "No records shared";
}

export function getStoredLinkedGrantId() {
  if (typeof window === "undefined") return "";
  const selection = window.localStorage.getItem(ACTIVE_LINKED_GRANT_STORAGE_KEY) ?? "";
  return selection.startsWith(OWN_VAULT_SELECTION_PREFIX) ? "" : selection;
}

export function isOwnVaultSelected(sessionUserId: string) {
  if (typeof window === "undefined" || !sessionUserId) return false;
  return window.localStorage.getItem(ACTIVE_LINKED_GRANT_STORAGE_KEY) === `${OWN_VAULT_SELECTION_PREFIX}${sessionUserId}`;
}

export function selectOwnVault(sessionUserId: string) {
  if (typeof window === "undefined" || !sessionUserId) return;
  window.localStorage.setItem(ACTIVE_LINKED_GRANT_STORAGE_KEY, `${OWN_VAULT_SELECTION_PREFIX}${sessionUserId}`);
}

export function setStoredLinkedGrantId(grantId: string) {
  if (typeof window === "undefined") return;
  if (grantId.trim()) {
    window.localStorage.setItem(ACTIVE_LINKED_GRANT_STORAGE_KEY, grantId.trim());
  } else {
    window.localStorage.removeItem(ACTIVE_LINKED_GRANT_STORAGE_KEY);
  }
}

export function clearStoredLinkedGrantId() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ACTIVE_LINKED_GRANT_STORAGE_KEY);
}

async function hasLinkedAccountAccessUncached(client: AnySupabaseClient, userId: string) {
  const res = await client
    .from("account_access_grants")
    .select("id")
    .eq("linked_user_id", userId)
    .in("activation_status", ACTIVE_PROTECTED_GRANT_STATUSES)
    .limit(1);

  if (res.error) return false;
  return Boolean((res.data ?? []).length);
}

function hasOwnVaultAccess(client: AnySupabaseClient, userId: string) {
  return sharedRead(`own-vault:${userId}`, () => hasOwnVaultAccessUncached(client, userId));
}

async function hasOwnVaultAccessUncached(client: AnySupabaseClient, userId: string) {
  const { data, error } = await client
    .from("user_onboarding_state")
    .select("is_completed")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || data?.is_completed !== true) return false;
  const terms = await client
    .from("terms_acceptances")
    .select("accepted,terms_version")
    .eq("user_id", userId)
    .maybeSingle();
  return !terms.error && terms.data?.accepted === true && terms.data.terms_version === CURRENT_TERMS_VERSION;
}

export async function loadViewerAccessState(
  client: AnySupabaseClient,
  sessionUserId: string,
  {
    preferredGrantId,
    fallbackDisplayName = "Secure Account",
    includePreVerificationGrants = false,
    preferOwnVault = false,
  }: {
    preferredGrantId?: string | null;
    fallbackDisplayName?: string;
    includePreVerificationGrants?: boolean;
    preferOwnVault?: boolean;
  } = {},
): Promise<ViewerAccessState> {
  const allowedGrantStatuses = includePreVerificationGrants ? CONTACT_WALLET_GRANT_STATUSES : ACTIVE_PROTECTED_GRANT_STATUSES;
  const grantsRes = await client
    .from("account_access_grants")
    .select("id,owner_user_id,linked_user_id,contact_id,invitation_id,assigned_role,relationship,activation_status,permissions_override,required_identity_level,vault_lifecycle_state,last_accessed_at,updated_at,source")
    .eq("linked_user_id", sessionUserId)
    .in("activation_status", allowedGrantStatuses)
    .order("updated_at", { ascending: false });

  const grants = ((grantsRes.data ?? []) as AccountAccessGrantRow[]).filter(Boolean);
  const ownVaultAllowed = preferOwnVault && !preferredGrantId
    ? await hasOwnVaultAccess(client, sessionUserId)
    : false;
  const selectedGrant = ownVaultAllowed
    ? null
    : grants.find((row) => row.id === String(preferredGrantId ?? "").trim())
      ?? grants[0]
      ?? null;

  if (!selectedGrant) {
    return {
      mode: "owner",
      grantId: null,
      sessionUserId,
      targetOwnerUserId: sessionUserId,
      accountHolderName: fallbackDisplayName,
      linkedContactId: null,
      linkedContactName: "",
      relationship: null,
      viewerRole: "owner",
      activationStatus: "active",
      readOnly: false,
      canUpgradeToOwnAccount: false,
      identityAssuranceLevel: LF_IDENTITY_LEVEL_1_AUTHENTICATED,
      requiredIdentityLevel: LF_IDENTITY_LEVEL_1_AUTHENTICATED,
      vaultLifecycleState: "OWNER_ACTIVE",
      permissionsOverride: EMPTY_VIEWER_PERMISSIONS_OVERRIDE,
      grantSource: null,
      assignedAssetIds: [],
      assignedRecordIds: [],
      editableAssetIds: [],
      editableRecordIds: [],
      assignedSectionKeys: [],
    };
  }

  const permissionsOverride = normalizePermissionsOverride(selectedGrant.permissions_override);
  const identityAssuranceLevel = await loadIdentityAssuranceLevel(client, sessionUserId);
  const requiredIdentityLevel = normalizeIdentityAssuranceLevel(selectedGrant.required_identity_level ?? 2);
  const vaultLifecycleState = normalizeVaultLifecycleState(selectedGrant.vault_lifecycle_state);
  // Paused vault (12 Dec 2026): the database already refuses the reads; this only lets the screen say so.
  const pausedRes = typeof (client as { rpc?: unknown }).rpc === "function"
    ? await client.rpc("lf_linked_vault_paused", { p_owner_user_id: selectedGrant.owner_user_id }).then((res: { data: unknown; error: unknown }) => res, () => ({ data: false, error: true }))
    : { data: false, error: true };
  const vaultPaused = !pausedRes.error && pausedRes.data === true;

  const [contactRes, profileRes, legacyProfileRes, assetLinksRes, recordLinksRes] = await Promise.all([
    selectedGrant.contact_id
      ? client
          .from("contacts")
          .select("id,full_name,relationship")
          .eq("owner_user_id", selectedGrant.owner_user_id)
          .eq("id", selectedGrant.contact_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    client
      .from("user_profiles")
      .select("display_name")
      .eq("user_id", selectedGrant.owner_user_id)
      .maybeSingle(),
    client
      .from("profiles")
      .select("display_name")
      .eq("user_id", selectedGrant.owner_user_id)
      .maybeSingle(),
    selectedGrant.contact_id
      ? client
          .from("contact_links")
          .select("source_id,section_key")
          .eq("owner_user_id", selectedGrant.owner_user_id)
          .eq("contact_id", selectedGrant.contact_id)
          .eq("source_kind", "asset")
      : Promise.resolve({ data: [], error: null }),
    selectedGrant.contact_id
      ? client
          .from("record_contacts")
          .select("record_id")
          .eq("owner_user_id", selectedGrant.owner_user_id)
          .eq("contact_id", selectedGrant.contact_id)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const accountHolderName =
    String((profileRes as { data?: { display_name?: string | null } | null }).data?.display_name ?? "").trim()
    || String((legacyProfileRes as { data?: { display_name?: string | null } | null }).data?.display_name ?? "").trim()
    || fallbackDisplayName;

  const linkedContact = (contactRes as { data?: { full_name?: string | null; relationship?: string | null } | null }).data;
  const linkedContactName = String(linkedContact?.full_name ?? "").trim();
  const linkedAssetIds = ((assetLinksRes as { data?: Array<{ source_id?: string | null }> | null }).data ?? [])
    .map((row) => String(row.source_id ?? "").trim())
    .filter(Boolean);
  const linkedRecordIds = ((recordLinksRes as { data?: Array<{ record_id?: string | null }> | null }).data ?? [])
    .map((row) => String(row.record_id ?? "").trim())
    .filter(Boolean);
  const assignedAssetIds = Array.from(new Set([...permissionsOverride.assetIds, ...linkedAssetIds]));
  const recordSectionKeys = linkedRecordIds.length
    ? await loadRecordSectionKeys(client, selectedGrant.owner_user_id, linkedRecordIds)
    : [];
  // Resolve the assigned IDs through this caller's RLS view. Legacy contact links
  // may not carry a section key, and a role alone must not reveal an area.
  const linkedAssetSectionKeys = assignedAssetIds.length
    ? await loadAssetSectionKeys(client, selectedGrant.owner_user_id, assignedAssetIds)
    : [];
  const assetSectionKeys = ((assetLinksRes as { data?: Array<{ section_key?: string | null }> | null }).data ?? [])
    .map((row) => normalizeSectionKey(row.section_key))
    .filter((value): value is SectionKey => Boolean(value));
  const assignedSectionKeys = Array.from(new Set([
    ...permissionsOverride.allowedSections,
    ...assetSectionKeys,
    ...linkedAssetSectionKeys,
    ...recordSectionKeys,
  ]));

  return {
    mode: "linked",
    grantId: selectedGrant.id,
    sessionUserId,
    targetOwnerUserId: selectedGrant.owner_user_id,
    accountHolderName,
    linkedContactId: selectedGrant.contact_id ?? null,
    linkedContactName,
    relationship: selectedGrant.relationship ?? (String(linkedContact?.relationship ?? "").trim() || null),
    viewerRole: selectedGrant.assigned_role,
    activationStatus: selectedGrant.activation_status,
    readOnly: permissionsOverride.readOnly ?? true,
    canUpgradeToOwnAccount: true,
    identityAssuranceLevel,
    requiredIdentityLevel,
    vaultLifecycleState,
    permissionsOverride,
    grantSource: selectedGrant.source ?? null,
    vaultPaused,
    assignedAssetIds,
    assignedRecordIds: Array.from(new Set([...permissionsOverride.recordIds, ...linkedRecordIds])),
    editableAssetIds: permissionsOverride.editableAssetIds,
    editableRecordIds: permissionsOverride.editableRecordIds,
    assignedSectionKeys,
  };
}

export async function loadLinkedFortressSummaries(client: AnySupabaseClient, sessionUserId: string): Promise<LinkedFortressSummary[]> {
  if (!sessionUserId) return [];
  const grantsRes = await client
    .from("account_access_grants")
    .select("id,activation_status,updated_at")
    .eq("linked_user_id", sessionUserId)
    .in("activation_status", CONTACT_WALLET_GRANT_STATUSES)
    .order("updated_at", { ascending: false });
  if (grantsRes.error) return [];

  const summaries = await Promise.all(
    ((grantsRes.data ?? []) as Array<{ id?: string }>).map(async (grant) => {
      const grantId = String(grant.id ?? "").trim();
      if (!grantId) return null;
      const viewer = await loadViewerAccessState(client, sessionUserId, {
        preferredGrantId: grantId,
        includePreVerificationGrants: true,
      });
      if (viewer.mode !== "linked" || !viewer.grantId) return null;
      const sharedRecordCount = new Set([...viewer.assignedAssetIds, ...viewer.assignedRecordIds]).size;
      const accessState = linkedAccessStateFor(viewer, sharedRecordCount);
      return {
        grantId: viewer.grantId,
        ownerUserId: viewer.targetOwnerUserId,
        ownerName: viewer.accountHolderName,
        relationship: viewer.relationship,
        role: viewer.viewerRole,
        activationStatus: viewer.activationStatus,
        identityAssuranceLevel: viewer.identityAssuranceLevel,
        requiredIdentityLevel: viewer.requiredIdentityLevel,
        vaultLifecycleState: viewer.vaultLifecycleState,
        sharedRecordCount,
        accessState,
      } satisfies LinkedFortressSummary;
    }),
  );
  return summaries.filter((summary): summary is LinkedFortressSummary => Boolean(summary));
}

export function mapPathnameToSectionKey(pathname: string): SectionKey | null {
  const value = pathname.trim().toLowerCase();
  if (!value) return null;
  if (value === "/dashboard" || value === "/app/dashboard") return "dashboard";
  if (value.startsWith("/profile")) return "profile";
  if (value.startsWith("/contacts") || value.startsWith("/people-access")) return "personal";
  // Gifts & legacies holds only "personal" records, so it follows the same access as Personal (18 Dec 2026).
  if (value.startsWith("/personal") || value.startsWith("/trust") || value.startsWith("/vault/personal") || value === "/gifts" || value.startsWith("/gifts/")) return "personal";
  if (value.startsWith("/legal") || value.startsWith("/vault/legal")) return "legal";
  if (value.startsWith("/property") || value.startsWith("/vault/property")) return "property";
  if (value.startsWith("/business") || value.startsWith("/vault/business")) return "business";
  if (value.startsWith("/finances") || value.startsWith("/vault/financial")) return "financial";
  if (value.startsWith("/vault/digital")) return "digital";
  if (value.startsWith("/settings") || value.startsWith("/account")) return "settings";
  return null;
}

export function canViewPath(pathname: string, viewer: ViewerAccessState) {
  if (viewer.mode === "linked" && pathname.startsWith("/contact-wallet")) return true;
  if (viewer.mode === "linked" && ["/actions", "/action-centre", "/contacts", "/profile", "/add", "/add-to-fortress", "/account", "/settings"].some((path) => pathname === path || pathname.startsWith(`${path}/`))) return false;
  if (viewer.mode === "linked" && !isProtectedGrantActive(viewer.activationStatus)) return false;
  const section = mapPathnameToSectionKey(pathname);
  if (!section) return true;
  if (!canAccessSection(viewer.viewerRole, section, "view", viewer.activationStatus)) return false;
  if (viewer.mode !== "linked") return true;
  if (section !== "dashboard" && viewer.identityAssuranceLevel < viewer.requiredIdentityLevel) return false;
  if (pathname.startsWith("/account") || pathname.startsWith("/settings")) return false;
  if (viewer.assignedSectionKeys.length === 0 && section !== "dashboard") return false;
  if (viewer.assignedSectionKeys.length > 0 && section !== "dashboard" && !viewer.assignedSectionKeys.includes(section)) {
    return false;
  }
  return true;
}

export function filterNavigationTreeForViewer<
  T extends { path: string; children?: T[] },
>(nodes: T[], viewer: ViewerAccessState): T[] {
  return nodes
    .filter((node) => canViewPath(node.path, viewer))
    .map((node) => ({
      ...node,
      children: node.children ? filterNavigationTreeForViewer(node.children, viewer) : node.children,
    }));
}

export function filterAssetIdsForViewer<T extends { id: string; section_key?: string | null; sectionKey?: string | null }>(
  rows: T[],
  viewer: ViewerAccessState,
) {
  if (viewer.mode !== "linked") return rows;
  const allowedIds = new Set(viewer.assignedAssetIds);
  return rows.filter((row) => {
    const id = String(row.id ?? "").trim();
    if (!id || !allowedIds.has(id)) return false;
    const section = normalizeSectionKey(row.section_key ?? row.sectionKey);
    return section ? canViewPath(sectionPathMap[section], viewer) : true;
  });
}

export function filterRecordIdsForViewer<T extends { id?: string; record_id?: string | null; recordId?: string | null }>(
  rows: T[],
  viewer: ViewerAccessState,
) {
  if (viewer.mode !== "linked") return rows;
  const allowedIds = new Set(viewer.assignedRecordIds);
  return rows.filter((row) => {
    const id = String(row.record_id ?? row.recordId ?? row.id ?? "").trim();
    return Boolean(id) && allowedIds.has(id);
  });
}

export function canEditAssetForViewer(assetId: string | null | undefined, viewer: ViewerAccessState) {
  const normalizedId = String(assetId ?? "").trim();
  if (!normalizedId) return false;
  if (viewer.mode !== "linked") return true;
  return false;
}

export function canEditRecordForViewer(recordId: string | null | undefined, viewer: ViewerAccessState) {
  const normalizedId = String(recordId ?? "").trim();
  if (!normalizedId) return false;
  if (viewer.mode !== "linked") return true;
  return false;
}

export function canContributeDocumentForViewer(assetId: string | null | undefined, viewer: ViewerAccessState) {
  const normalizedId = String(assetId ?? "").trim();
  if (!normalizedId) return false;
  if (viewer.mode !== "linked") return vaultAllowsOwnerMutation(viewer.vaultLifecycleState);
  if (!viewer.assignedAssetIds.includes(normalizedId)) return false;
  return (
    isProtectedGrantActive(viewer.activationStatus)
    && viewer.identityAssuranceLevel >= viewer.requiredIdentityLevel
    && hasExplicitPermission({ explicit_permissions: viewer.permissionsOverride.explicitPermissions }, "contribute_document")
    && vaultAllowsOwnerMutation(viewer.vaultLifecycleState)
  );
}

const EMPTY_VIEWER_PERMISSIONS_OVERRIDE: ViewerPermissionsOverride = {
  allowedSections: [],
  assetIds: [],
  recordIds: [],
  editableAssetIds: [],
  editableRecordIds: [],
  explicitPermissions: [],
};

const sectionPathMap: Record<SectionKey, string> = {
  dashboard: "/dashboard",
  profile: "/profile",
  personal: "/personal",
  financial: "/finances",
  legal: "/legal",
  property: "/property",
  business: "/business",
  digital: "/vault/digital",
  settings: "/account",
};

function normalizePermissionsOverride(value: Record<string, unknown> | null): ViewerPermissionsOverride {
  const source = value && typeof value === "object" ? value : {};
  return {
    readOnly: readOptionalBoolean(source["read_only"]),
    allowedSections: normalizeSectionKeys(source["allowed_sections"] ?? source["section_keys"]),
    assetIds: normalizeStringArray(source["asset_ids"]),
    recordIds: normalizeStringArray(source["record_ids"]),
    editableAssetIds: normalizeStringArray(source["editable_asset_ids"]),
    editableRecordIds: normalizeStringArray(source["editable_record_ids"]),
    explicitPermissions: normalizeExplicitPermissions(source["permissions"] ?? source["explicit_permissions"]),
    ownerNotes: typeof source["owner_notes"] === "string" ? source["owner_notes"].trim() : undefined,
  };
}

function normalizeExplicitPermissions(value: unknown): ExplicitAccessPermission[] {
  const allowed = new Set<ExplicitAccessPermission>([
    "view",
    "view_summary",
    "view_detail",
    "download",
    "contribute_document",
    "manage_access",
    "high_risk_access_change",
  ]);
  return normalizeStringArray(value).filter((item): item is ExplicitAccessPermission => allowed.has(item as ExplicitAccessPermission));
}

function readOptionalBoolean(value: unknown) {
  if (typeof value === "boolean") return value;
  return undefined;
}

function normalizeStringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item ?? "").trim())
    .filter(Boolean);
}

function normalizeSectionKeys(value: unknown) {
  return normalizeStringArray(value)
    .map((item) => normalizeSectionKey(item))
    .filter((item): item is SectionKey => Boolean(item));
}

function normalizeSectionKey(value: unknown): SectionKey | null {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === "finances") return "financial";
  if (normalized === "vault/digital" || normalized === "digital") return "digital";
  if (normalized === "settings" || normalized === "account") return "settings";
  if (normalized === "profile" || normalized === "dashboard" || normalized === "personal" || normalized === "financial" || normalized === "legal" || normalized === "property" || normalized === "business") {
    return normalized as SectionKey;
  }
  return null;
}

function normalizeVaultLifecycleState(value: unknown): VaultLifecycleState {
  const normalized = String(value ?? "").trim().toUpperCase();
  if (
    normalized === "DEATH_REPORTED"
    || normalized === "PROTECTIVE_LOCK"
    || normalized === "ESTATE_LOCKED"
    || normalized === "DEATH_STATUS_DISPUTED"
    || normalized === "OWNER_RECOVERY"
  ) {
    return normalized;
  }
  return "OWNER_ACTIVE";
}

async function loadIdentityAssuranceLevel(client: AnySupabaseClient, userId: string): Promise<IdentityAssuranceLevel> {
  const result = await client
    .from("identity_assurance_states")
    .select("identity_level")
    .eq("user_id", userId)
    .maybeSingle();
  if (result.error) return LF_IDENTITY_LEVEL_1_AUTHENTICATED;
  return normalizeIdentityAssuranceLevel((result.data as { identity_level?: number | null } | null)?.identity_level);
}

async function loadRecordSectionKeys(client: AnySupabaseClient, ownerUserId: string, recordIds: string[]) {
  const result = await client
    .from("records")
    .select("section_key")
    .eq("owner_user_id", ownerUserId)
    .in("id", recordIds);
  if (result.error) return [];
  return ((result.data ?? []) as Array<{ section_key?: string | null }>)
    .map((row) => normalizeSectionKey(row.section_key))
    .filter((value): value is SectionKey => Boolean(value));
}

async function loadAssetSectionKeys(client: AnySupabaseClient, ownerUserId: string, assetIds: string[]) {
  const result = await client
    .from("assets")
    .select("section_key")
    .eq("owner_user_id", ownerUserId)
    .in("id", assetIds);
  if (result.error) return [];
  return ((result.data ?? []) as Array<{ section_key?: string | null }>)
    .map((row) => normalizeSectionKey(row.section_key))
    .filter((value): value is SectionKey => Boolean(value));
}


/** One rule for every screen: released estate access, locked estate, ID needed, shared, nothing. */
export function linkedAccessStateFor(
  viewer: Pick<ViewerAccessState, "vaultLifecycleState" | "identityAssuranceLevel" | "requiredIdentityLevel" | "grantSource" | "vaultPaused">,
  sharedRecordCount: number,
): LinkedFortressSummary["accessState"] {
  if (viewer.vaultPaused) return "unavailable";
  if (viewer.grantSource === "estate_release" && viewer.vaultLifecycleState === "ESTATE_LOCKED") {
    return viewer.identityAssuranceLevel < viewer.requiredIdentityLevel ? "verification_required" : "released";
  }
  if (viewer.vaultLifecycleState !== "OWNER_ACTIVE") return "estate_locked";
  if (viewer.identityAssuranceLevel < viewer.requiredIdentityLevel) return "verification_required";
  return sharedRecordCount > 0 ? "records_shared" : "no_records";
}

export function hasLinkedAccountAccess(client: AnySupabaseClient, userId: string) {
  return sharedRead(`linked-access:${userId}`, () => hasLinkedAccountAccessUncached(client, userId));
}
