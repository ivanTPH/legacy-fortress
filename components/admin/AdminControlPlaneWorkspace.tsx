"use client";

import type { ActivationFunnel } from "@/lib/admin/activationFunnel";
import type { AdminAnalytics } from "@/lib/admin/analytics";
import AdminAccountTags from "@/components/admin/AdminAccountTags";
import type { AccountOrigin } from "@/lib/admin/accountOrigins";
import Link from "next/link";
import BrandMark from "@/components/ui/BrandMark";
import type { CSSProperties, FormEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AdminDataTable, { AdminContextHelp, AdminEmptyState, AdminFilterChips, AdminMetricCard, AdminNote, AdminStatStrip, AdminStatusBadge, sentenceCaseStatus } from "@/components/admin/AdminPrimitives";
import AdminWorkspaceShell from "@/components/admin/AdminWorkspaceShell";
import AdminLegalAuthorities from "@/components/admin/AdminLegalAuthorities";
import AdminOffers from "@/components/admin/AdminOffers";
import AdminPartnerBranding from "@/components/admin/AdminPartnerBranding";
import AdminPlanNotice from "@/components/admin/AdminPlanNotice";
import AdminRevenue from "@/components/admin/AdminRevenue";
import AdminPrivacyRequests from "@/components/admin/AdminPrivacyRequests";
import ProbateReleasePanel from "@/components/admin/ProbateReleasePanel";
import IdentityReviewCompare from "@/components/admin/IdentityReviewCompare";
import AssignReviewer from "@/components/admin/AssignReviewer";
import InfoTip from "@/components/ui/InfoTip";
import Icon from "@/components/ui/Icon";
import SupportActionsPanel from "@/components/admin/SupportActionsPanel";
import { filterAdminNavigation, PLATFORM_ADMIN_NAVIGATION } from "@/components/admin/adminNavigation";
import AdminInbox from "@/components/admin/AdminInbox";
import { INCLUDE_TESTS_EVENT, readIncludeTests, writeIncludeTests } from "@/lib/admin/includeTestsPreference";
import AdminAccountSummary from "@/components/admin/AdminAccountSummary";
import { waitForActiveUser } from "@/lib/auth/session";
import { supabase } from "@/lib/supabaseClient";
import { getSupportNextStep, getSupportOperationalState } from "@/lib/admin/operations";

type AdminControlPlaneSection =
  | "overview"
  | "reports"
  | "inbox"
  | "organisations"
  | "organisation-detail"
  | "organisation-users"
  | "organisation-invitations"
  | "organisation-licences"
  | "licences"
  | "licence-detail"
  | "users"
  | "user-detail"
  | "admin-users"
  | "admin-user-detail"
  | "invitations"
  | "access"
  | "verification"
  | "verification-detail"
  | "probate"
  | "probate-detail"
  | "authorities"
  | "authority-detail"
  | "offers"
  | "partner-branding"
  | "plan-notice"
  | "revenue"
  | "requests"
  | "support"
  | "audit"
  | "system-health"
  | "settings";

type AdminConfirmation = {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void | Promise<void>;
};

type AdminSessionPayload = {
  ok?: boolean;
  admin?: {
    email: string;
    isMasterAdmin?: boolean;
    role: string;
    capabilities: string[];
    displayName: string;
  };
  admins?: AdminUser[];
  invitations?: AdminInvitation[];
  message?: string;
};

type AdminUser = {
  id: string;
  email_normalized: string;
  user_id: string | null;
  display_name: string | null;
  status: string;
  is_master: boolean;
  role: string | null;
  created_at: string;
  updated_at: string;
};

type AdminInvitation = {
  id: string;
  email_normalized: string;
  full_name: string | null;
  role_template: string;
  scope_type: string;
  organisation_id: string | null;
  status: string;
  require_mfa: boolean;
  expires_at: string;
  access_expires_at: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
};

type EnterprisePortfolio = {
  summary: {
    organisations: number;
    activeLicences: number;
    pendingInvitations: number;
    seats: {
      purchased: number;
      active: number;
      invited: number;
      available?: number;
    };
  };
  organisations: EnterpriseOrganisation[];
  licences: EnterpriseLicence[];
  invitations: EnterpriseInvitation[];
  memberships: EnterpriseMembership[];
};

type EnterpriseOrganisation = {
  id: string;
  name: string;
  legalName: string;
  tradingName: string | null;
  type: string;
  status: string;
  risk: string;
  primaryContactEmail: string | null;
  accountOwner: string | null;
  onboardingStatus: string;
  nominatedAdminName: string | null;
  nominatedAdminEmail: string | null;
  registrationNumber: string | null;
  createdAt: string;
  updatedAt: string;
};

type EnterpriseLicence = {
  id: string;
  organisationId: string;
  plan: string;
  customPlanName: string | null;
  startDate: string;
  renewalDate: string;
  endDate: string | null;
  purchasedSeats: number;
  activeSeats: number;
  invitedSeats: number;
  availableSeats: number;
  billingStatus: string;
  status: string;
  accountOwner: string | null;
  renewalRisk: string;
  updatedAt: string;
};

type EnterpriseInvitation = {
  id: string;
  organisationId: string;
  licenceId: string | null;
  email: string;
  fullName: string | null;
  invitationType: string;
  roleTemplate: string;
  status: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  sentAt?: string | null;
  createdAt?: string;
  failedAt?: string | null;
  failureReason?: string | null;
};

type EnterpriseMembership = {
  id: string;
  organisationId: string;
  licenceId: string | null;
  email: string;
  fullName: string | null;
  organisationRole: string;
  status: string;
  onboardingStatus: string;
  consentStatus: string;
  lastActiveAt: string | null;
};

type DashboardMetric = {
  key: string;
  label: string;
  value: number | null;
  available: boolean;
  status: "ok" | "warning" | "unavailable";
  definition: string;
  source: string;
  warning?: string;
};

type SupportSnapshot = {
  counts: {
    pendingInvitations: number;
    readyToSendInvitations?: number;
    verificationAwaitingReview: number;
    linkedAccountsActive: number;
    invitationIssues: number;
  };
  issues: Array<{
    invitationId: string;
    ownerUserId?: string;
    ownerName: string;
    contactName: string | null;
    contactEmail: string | null;
    assignedRole: string;
    invitationStatus?: string;
    sentAt?: string | null;
    activationStatus?: string;
    issueLabel: string;
    caseId?: string | null;
    caseStatus?: string | null;
    casePriority?: string | null;
    assignedAdminUserId?: string | null;
    /** True when the invited person has no account yet: name and email are not sent to Admin. */
    inviteeHidden?: boolean;
  }>;
};

type SupportInvitationDetail = {
  case: {
    id: string;
    invitationId: string;
    status: string;
    priority: string;
    assignedAdminUserId: string | null;
    reasonCode: string | null;
    reasonSummary: string | null;
    resolutionCode: string | null;
    resolvedAt: string | null;
    closedAt: string | null;
    createdAt: string;
    updatedAt: string;
    notes: Array<{ id: string; note: string; createdBy: string; createdAt: string }>;
  } | null;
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

type VerificationItem = {
  id: string;
  ownerName: string;
  contactName: string;
  contactEmail: string | null;
  assignedRole: string;
  requestType: string;
  requestStatus: string;
  activationStatus: string;
  submittedAt: string;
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

type ProbateCase = {
  id: string;
  ownerName: string;
  contactName: string;
  contactEmail: string | null;
  caseType: string;
  status: string;
  assignedRole: string;
  submittedAt: string;
  decidedAt?: string | null;
  decisionReason?: string | null;
  applicantStatusMessage: string;
  evidence: Array<{
    id: string;
    fileName: string;
    evidenceType: string;
    source?: string;
    mimeType: string;
    sizeBytes?: number;
    reviewStatus?: string;
    createdAt: string;
  }>;
};

type EstateOperations = {
  deathReports: Array<{
    id: string;
    ownerUserId: string;
    claimantUserId: string;
    claimantRole: string;
    status: string;
    dateOfDeath: string | null;
    submittedAt: string | null;
    reviewedAt: string | null;
    vaultStateAtReport: string;
  }>;
  estateClaims: Array<{
    id: string;
    deathReportId: string | null;
    ownerUserId: string;
    claimantUserId: string;
    roleClaimed: string;
    status: string;
    authorityEvidenceStatus: string;
    approvedAt: string | null;
    suspendedAt: string | null;
    revokedAt: string | null;
  }>;
};

type ProbateAction = "request_information" | "review" | "approve" | "reject" | "revoke";

type AuditEvent = {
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

type LookupUser = {
  userId: string;
  /** Absent from older server responses; treated as Direct. */
  origin?: AccountOrigin;
  isTest?: boolean;
  email: string | null;
  displayName: string;
  createdAt: string;
  lastSignInAt: string | null;
  hasProfile: boolean;
  commercial: {
    accountPlan: string;
    planStatus: string;
    monthlyCharge: number;
    billingCurrency: string;
  };
  counts: {
    assets: number;
    documents: number;
    contacts: number;
    invitations: number;
    linkedAccessGrants: number;
    verificationRequests: number;
  };
  organisations: Array<{ id: string; name: string; role: string; status: string }>;
};

type UserOperationalDetail = LookupUser & {
  support?: { emailConfirmed: boolean; deliverable: boolean };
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

type HealthState = {
  status: "ok" | "warning" | "unavailable" | null;
  generatedAt: string | null;
  deployment: {
    commitSha: string | null;
    buildId: string | null;
    environment: string | null;
  } | null;
  checks: Array<{
    key: string;
    label: string;
    status: "ok" | "warning" | "unavailable";
    detail: string;
    count?: number | null;
  }>;
};

const PAGE_COPY: Record<AdminControlPlaneSection, { title: string; eyebrow: string; description: string }> = {
  overview: {
    title: "Home",
    eyebrow: "Platform Admin",
    description: "What needs you today. Customer Vault contents and documents are never shown in admin.",
  },
  // Reports (owner, 10 Dec 2026): the figures moved off Home so Home shows only what needs a decision.
  reports: {
    title: "Reports",
    eyebrow: "Platform Admin",
    description: "Counts only: sign-ups, what customers record, sharing and plans. Never names, values or documents.",
  },
  inbox: {
    title: "Inbox",
    eyebrow: "Platform Admin",
    description: "New accounts, plan changes, links, documents and what's waiting for you, newest first.",
  },
  users: {
    title: "Customers",
    eyebrow: "Customers",
    description: "Find a customer to help with their account. Record names, values and documents are never shown.",
  },
  "user-detail": {
    title: "Customer",
    eyebrow: "Customers",
    description: "Account details for support. Record names, values and documents are never shown.",
  },
  "admin-users": {
    title: "Admin users",
    eyebrow: "Team and settings",
    description: "Legacy Fortress staff who can sign in to Platform Admin, and what each one can do.",
  },
  "admin-user-detail": {
    title: "Administrator",
    eyebrow: "Team and settings",
    description: "Role, status and recent changes for this administrator.",
  },
  invitations: {
    title: "Invitations",
    eyebrow: "Invitations and help",
    description: "Every invitation on the platform: customers inviting trusted people, organisations and administrators.",
  },
  organisations: {
    title: "Organisations",
    eyebrow: "Partners",
    description: "Partner organisations, their licences and administrators. Members’ Vaults are never shown.",
  },
  "organisation-detail": {
    title: "Organisation",
    eyebrow: "Partners",
    description: "Licence, seats, people and invitations for this organisation.",
  },
  "organisation-users": {
    title: "Users & seats",
    eyebrow: "Partners",
    description: "People using this organisation’s seats.",
  },
  "organisation-invitations": {
    title: "Invitations",
    eyebrow: "Partners",
    description: "Invitations sent by or for this organisation.",
  },
  "organisation-licences": {
    title: "Licences",
    eyebrow: "Partners",
    description: "Licences held by this organisation.",
  },
  licences: {
    title: "Licences",
    eyebrow: "Partners",
    description: "Seats each organisation has bought, and when they renew.",
  },
  "licence-detail": {
    title: "Licence",
    eyebrow: "Partners",
    description: "Seats, renewal and the organisation this licence belongs to.",
  },
  access: {
    title: "Access requests",
    eyebrow: "Cases",
    description: "Requests to see more of someone’s Vault, and executor requests after a death. Admins route cases; Vault owners decide on access.",
  },
  verification: {
    title: "ID checks",
    eyebrow: "Checks",
    description: "Check people who failed an automatic identity check. Approving confirms who someone is; it doesn’t give them access to anything.",
  },
  "verification-detail": {
    title: "Identity check",
    eyebrow: "Checks",
    description: "Approving confirms who someone is. It never gives access to records.",
  },
  probate: {
    title: "Probate cases",
    eyebrow: "Cases",
    description: "Review death reports and executor authority. Identity, authority, evidence and access are separate decisions, and each one is recorded.",
  },
  authorities: {
    title: "Powers of Attorney",
    eyebrow: "Checks",
    description: "Check authorities owners record. The attorney’s identity, the authority and whether it can be used now are separate checks. Only Activate opens records.",
  },
  requests: {
    title: "Account requests",
    eyebrow: "Customers",
    description: "Owners asking to close their account, for a copy of their data, or other data questions. Answer within one month.",
  },
  "plan-notice": {
    title: "Free plan notice",
    eyebrow: "Customers",
    description: "Tell customers still on the free plan that their own vault will need Premium, with 30 days’ notice. Counts only.",
  },
  revenue: {
    title: "Revenue and rebates",
    eyebrow: "Partners",
    description: "Each month's plans, payments collected, refused and refunded, and what each partner is owed.",
  },
  "partner-branding": {
    title: "Partner branding",
    eyebrow: "Partners",
    description: "A partner’s logo, colours and icon style for its own customers, its links, and a counts-only report of customers and commission.",
  },
  offers: {
    title: "Campaigns",
    eyebrow: "Campaigns",
    description: "Offers to customers who chose to receive them, in the brand of whoever they belong to. Counts only, never who.",
  },
  "authority-detail": {
    title: "Power of Attorney",
    eyebrow: "Checks",
    description: "The three checks, the document and the decision for this authority.",
  },
  "probate-detail": {
    title: "Probate case",
    eyebrow: "Cases",
    description: "Evidence, decisions and the next step for this case.",
  },
  support: {
    title: "Help and support",
    eyebrow: "Invitations and help",
    description: "Problems with invitations, sharing and ID checks that need someone to follow up.",
  },
  audit: {
    title: "Audit",
    eyebrow: "Audit and health",
    description: "Every admin, commercial and probate action in one read-only log.",
  },
  "system-health": {
    title: "System health",
    eyebrow: "Audit and health",
    description: "Whether each part of the platform is working. Secrets, tokens and passwords are never displayed.",
  },
  settings: {
    title: "Settings",
    eyebrow: "Team and settings",
    description: "How the platform is configured.",
  },
};

export default function AdminControlPlaneWorkspace({
  section = "overview",
  resourceId = null,
}: {
  section?: AdminControlPlaneSection;
  resourceId?: string | null;
}) {
  const router = useRouter();
  const [state, setState] = useState<"checking" | "ready" | "denied" | "error">("checking");
  const [message, setMessage] = useState("");
  const [admin, setAdmin] = useState<NonNullable<AdminSessionPayload["admin"]> | null>(null);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [adminInvitations, setAdminInvitations] = useState<AdminInvitation[]>([]);
  const [metrics, setMetrics] = useState<DashboardMetric[]>([]);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [funnel, setFunnel] = useState<ActivationFunnel | null>(null);
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  // "Viewing": all customers or one partner's members (owner, 5 Dec 2026). Kept in the address as ?org=.
  const [viewingOrg, setViewingOrgState] = useState<string>(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("org") ?? ""));
  const [viewingWeeks, setViewingWeeksState] = useState<number>(() => {
    const value = typeof window === "undefined" ? 12 : Number(new URLSearchParams(window.location.search).get("weeks"));
    return [4, 12, 26, 52].includes(value) ? value : 12;
  });
  const setViewingWeeks = useCallback((value: number) => {
    setViewingWeeksState(value);
    const url = new URL(window.location.href);
    if (value !== 12) url.searchParams.set("weeks", String(value)); else url.searchParams.delete("weeks");
    window.history.replaceState(null, "", url.toString());
  }, []);
  const setViewingOrg = useCallback((value: string) => {
    setViewingOrgState(value);
    const url = new URL(window.location.href);
    if (value) url.searchParams.set("org", value); else url.searchParams.delete("org");
    window.history.replaceState(null, "", url.toString());
  }, []);
  const [support, setSupport] = useState<SupportSnapshot | null>(null);
  const [supportDetail, setSupportDetail] = useState<SupportInvitationDetail | null>(null);
  const [supportDetailLoading, setSupportDetailLoading] = useState(false);
  const [supportActionLoading, setSupportActionLoading] = useState("");
  const [verificationQueue, setVerificationQueue] = useState<VerificationItem[]>([]);
  const [verificationActionLoading, setVerificationActionLoading] = useState("");
  const [verificationReviewNote, setVerificationReviewNote] = useState("");
  const [probateCases, setProbateCases] = useState<ProbateCase[]>([]);
  const [estateOperations, setEstateOperations] = useState<EstateOperations | null>(null);
  const [probateActionLoading, setProbateActionLoading] = useState("");
  const [probateEvidenceLoading, setProbateEvidenceLoading] = useState("");
  const [probateDecisionNotes, setProbateDecisionNotes] = useState<Record<string, string>>({});
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [enterprisePortfolio, setEnterprisePortfolio] = useState<EnterprisePortfolio | null>(null);
  const [enterpriseInvitationActionLoading, setEnterpriseInvitationActionLoading] = useState("");
  const [enterpriseSearch, setEnterpriseSearch] = useState("");
  const [enterpriseStatusFilter, setEnterpriseStatusFilter] = useState("");
  const [enterpriseTypeFilter, setEnterpriseTypeFilter] = useState("");
  const [enterpriseLicenceFilter, setEnterpriseLicenceFilter] = useState("");
  const [enterprisePlanFilter, setEnterprisePlanFilter] = useState("");
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupResults, setLookupResults] = useState<LookupUser[]>([]);
  // With the search empty, Users shows the newest accounts first and how many opened this week (16 Nov 2026).
  const [newThisWeek, setNewThisWeek] = useState<number | null>(null);
  const [showingNewest, setShowingNewest] = useState(false);
  const [segmentInfo, setSegmentInfo] = useState<{ key: string; title: string; total: number } | null>(null);
  const [lookupLoading, setLookupLoading] = useState(true);
  // One "Show test accounts" choice for all of Admin; changing it reloads the page's data.
  const [includeTestAccounts, setIncludeTestAccountsState] = useState(false);
  useEffect(() => {
    // A staff email about test-account checks links here with ?tests=1 so they are visible (25 Nov 2026).
    try { if (new URLSearchParams(window.location.search).get("tests") === "1") writeIncludeTests(true); } catch { /* optional */ }
    queueMicrotask(() => setIncludeTestAccountsState(readIncludeTests()));
    const onChange = (event: Event) => setIncludeTestAccountsState(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(INCLUDE_TESTS_EVENT, onChange);
    return () => window.removeEventListener(INCLUDE_TESTS_EVENT, onChange);
  }, []);
  const setIncludeTestAccounts = useCallback((value: boolean) => writeIncludeTests(value), []);
  const [userDetail, setUserDetail] = useState<UserOperationalDetail | null>(null);
  const [userDetailLoading, setUserDetailLoading] = useState(false);
  const [auditFilter, setAuditFilter] = useState("");
  const [adminFilter, setAdminFilter] = useState<"real-active" | "all" | "synthetic" | "inactive">("real-active");
  const [adminInviteForm, setAdminInviteForm] = useState({
    email: "",
    fullName: "",
    roleTemplate: "support_agent",
    scopeType: "platform",
    expiryDays: 7,
    requireMfa: true,
  });
  const [adminInviteOpen, setAdminInviteOpen] = useState(false);
  const [adminLifecycleForm, setAdminLifecycleForm] = useState({
    adminUserId: "",
    action: "activate",
    role: "support_agent",
    reason: "",
    expectedUpdatedAt: "",
  });
  const [adminLifecycleActionLoading, setAdminLifecycleActionLoading] = useState(false);
  const [health, setHealth] = useState<HealthState>({
    status: null,
    generatedAt: null,
    deployment: null,
    checks: [],
  });
  const [confirmation, setConfirmation] = useState<AdminConfirmation | null>(null);

  const authFetch = useCallback(async (input: string, init?: RequestInit) => {
    const sessionRes = await supabase.auth.getSession();
    const token = sessionRes.data.session?.access_token ?? "";
    const headers = new Headers(init?.headers ?? {});
    if (token) headers.set("authorization", `Bearer ${token}`);
    if (readIncludeTests()) headers.set("x-lf-include-tests", "1");
    if (!headers.has("content-type") && init?.body && !(init.body instanceof FormData)) headers.set("content-type", "application/json");
    return fetch(input, { ...init, headers });
  }, []);

  const capabilities = useMemo(() => admin?.capabilities ?? [], [admin?.capabilities]);

  function requestConfirmation(input: Omit<AdminConfirmation, "onConfirm">, onConfirm: AdminConfirmation["onConfirm"]) {
    setConfirmation({ ...input, onConfirm });
  }

  const loadAll = useCallback(async () => {
    setState("checking");
    setMessage("");
    const user = await waitForActiveUser(supabase, { attempts: 4, delayMs: 120 });
    if (!user) {
      router.replace(`/admin/sign-in?next=${encodeURIComponent(currentHrefForSection(section, resourceId))}`);
      return;
    }

    const sessionRes = await authFetch("/api/internal/admin/session");
    const sessionJson = (await sessionRes.json().catch(() => ({}))) as AdminSessionPayload;
    if (sessionRes.status === 401) {
      router.replace(`/admin/sign-in?next=${encodeURIComponent(currentHrefForSection(section, resourceId))}`);
      return;
    }
    if (!sessionRes.ok || !sessionJson.ok || !sessionJson.admin) {
      setState("denied");
      setMessage(sessionJson.message || "Admin access is restricted.");
      return;
    }
    setAdmin(sessionJson.admin);
    setAdmins(sessionJson.admins ?? []);
    setAdminInvitations(sessionJson.invitations ?? []);

    // Speed (23 Nov 2026): on the Overview the measures are the slowest request, so the page shows without
    // waiting for them and they fill in when ready.
    const allRequested = requestsForSection(section, sessionJson.admin.capabilities);
    const deferSummary = section === "overview" || section === "reports";
    const requested = deferSummary ? allRequested.filter((item) => item.key !== "summary") : allRequested;
    if (deferSummary && allRequested.some((item) => item.key === "summary")) {
      setMetricsLoading(true);
      void authFetch("/api/internal/admin/dashboard-summary")
        .then(async (res) => (res.ok ? ((await res.json().catch(() => ({}))) as { summary?: { metrics?: DashboardMetric[] } }).summary?.metrics ?? [] : []))
        .then((value) => setMetrics(value))
        .catch(() => undefined)
        .finally(() => setMetricsLoading(false));
    }
    const responses = await Promise.all(requested.map((item) => authFetch(item.url).then(async (res) => ({ ...item, res, json: await res.json().catch(() => ({})) }))));
    for (const item of responses) {
      if (!item.res.ok) continue;
      if (item.key === "summary") setMetrics(item.json.summary?.metrics ?? []);
      if (item.key === "support") setSupport(item.json.support ?? null);
      if (item.key === "verification") setVerificationQueue(item.json.queue ?? []);
      if (item.key === "probate") setProbateCases(item.json.cases ?? []);
      if (item.key === "audit") setAuditEvents(item.json.events ?? []);
      if (item.key === "enterprise") setEnterprisePortfolio(item.json.portfolio ?? null);
    }
    if (section === "system-health") {
      const systemHealth = await authFetch("/api/internal/admin/system-health");
      const systemHealthJson = await systemHealth.json().catch(() => ({}));
      setHealth({
        status: systemHealthJson.status ?? (systemHealth.ok ? "ok" : "unavailable"),
        generatedAt: systemHealthJson.generatedAt ?? null,
        deployment: systemHealthJson.deployment ?? null,
        checks: Array.isArray(systemHealthJson.checks) ? systemHealthJson.checks : [],
      });
    }
    setState("ready");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when "Show test accounts" changes
  }, [authFetch, resourceId, router, section, includeTestAccounts]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadAll]);

  // The sign-up funnel loads after the Overview has shown, so it never holds the page up.
  useEffect(() => {
    if (state !== "ready" || (section !== "overview" && section !== "reports") || !admin?.capabilities.includes("admin.dashboard.read")) return;
    let live = true;
    const org = viewingOrg ? `&org=${encodeURIComponent(viewingOrg)}` : "";
    setFunnel(null);
    setAnalytics(null);
    void authFetch(`/api/internal/admin/dashboard-summary?part=funnel${org}&weeks=${viewingWeeks}`)
      .then(async (res) => (res.ok ? ((await res.json().catch(() => ({}))) as { funnel?: ActivationFunnel | null }).funnel ?? null : null))
      .then((value) => { if (live) setFunnel(value); })
      .catch(() => undefined);
    void authFetch(`/api/internal/admin/dashboard-summary?part=analytics${org}`)
      .then(async (res) => (res.ok ? ((await res.json().catch(() => ({}))) as { analytics?: AdminAnalytics | null }).analytics ?? null : null))
      .then((value) => { if (live) setAnalytics(value); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [state, section, admin, authFetch, includeTestAccounts, viewingOrg, viewingWeeks]);

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) {
      setMessage("Sign out could not be completed. Please try again.");
      return;
    }
    setState("checking");
    setMessage("");
    setAdmin(null);
    setAdmins([]);
    setAdminInvitations([]);
    setMetrics([]);
    setSupport(null);
    setSupportDetail(null);
    setVerificationQueue([]);
    setProbateCases([]);
    setEstateOperations(null);
    setProbateDecisionNotes({});
    setAuditEvents([]);
    setEnterprisePortfolio(null);
    setLookupResults([]);
    setUserDetail(null);
    router.replace("/admin/sign-in");
    router.refresh();
  }

  const runLookup = useCallback(async (query = "") => {
    const trimmed = query.trim();
    setLookupLoading(true);
    // An Overview chart or tile opens this list with ?segment= (owner, 5 Dec 2026).
    const params = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
    const org = params.get("org") ?? "";
    const segment = params.get("segment") ?? (org ? "all" : "");
    const weeksParam = params.get("weeks") ? `&weeks=${encodeURIComponent(params.get("weeks") ?? "")}` : "";
    const res = await authFetch(`/api/internal/admin/users?q=${encodeURIComponent(trimmed)}${segment ? `&segment=${encodeURIComponent(segment)}` : ""}${org ? `&org=${encodeURIComponent(org)}` : ""}${weeksParam}`).finally(() => setLookupLoading(false));
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; users?: LookupUser[]; newThisWeek?: number | null; message?: string; segment?: { key: string; title: string; total: number } | null };
    if (!res.ok || !json.ok) {
      setMessage(json.message || "Could not search users.");
      setLookupResults([]);
      return;
    }
    setLookupResults(json.users ?? []);
    setSegmentInfo(json.segment ?? null);
    setShowingNewest(!trimmed && !json.segment);
    if (!trimmed) setNewThisWeek(typeof json.newThisWeek === "number" ? json.newThisWeek : null);
  }, [authFetch, includeTestAccounts]);

  useEffect(() => {
    if (state !== "ready" || section !== "users") return;
    const timer = window.setTimeout(() => { void runLookup(""); }, 0);
    // Back/forward between an Overview list and all customers reloads the right list.
    const onPop = () => { void runLookup(""); };
    window.addEventListener("popstate", onPop);
    return () => { window.clearTimeout(timer); window.removeEventListener("popstate", onPop); };
  }, [runLookup, section, state]);

  const loadUserDetail = useCallback(async (userId: string) => {
    setMessage("");
    setUserDetailLoading(true);
    const res = await authFetch(`/api/internal/admin/users/${encodeURIComponent(userId)}`);
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: UserOperationalDetail; message?: string; code?: string };
    setUserDetailLoading(false);
    if (!res.ok || !json.ok || !json.detail) {
      setMessage(json.message || json.code || "Could not load user detail.");
      setUserDetail(null);
      return;
    }
    setUserDetail(json.detail);
  }, [authFetch]);

  useEffect(() => {
    if (state !== "ready" || section !== "user-detail" || !resourceId) return;
    const timer = window.setTimeout(() => {
      void loadUserDetail(resourceId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadUserDetail, resourceId, section, state]);

  async function sendAdminInvitation() {
    setMessage("");
    const res = await authFetch("/api/internal/admin/admin-users", {
      method: "POST",
      body: JSON.stringify(adminInviteForm),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; admins?: AdminUser[]; invitations?: AdminInvitation[]; message?: string };
    if (!res.ok || !json.ok) {
      setMessage(json.message || "Could not send admin invitation.");
      return;
    }
    setAdmins(json.admins ?? []);
    setAdminInvitations(json.invitations ?? []);
    setAdminInviteForm({ email: "", fullName: "", roleTemplate: "support_agent", scopeType: "platform", expiryDays: 7, requireMfa: true });
    setAdminInviteOpen(false);
    setMessage("Admin invitation sent. The recipient is not active until they accept and satisfy required checks.");
  }

  async function runAdminLifecycleRequest() {
    setMessage("");
    if (!adminLifecycleForm.adminUserId) {
      setMessage("Select an administrator before confirming a lifecycle action.");
      return;
    }
    if (!adminLifecycleForm.reason.trim()) {
      setMessage("Reason is required before confirming an administrator lifecycle action.");
      return;
    }
    setAdminLifecycleActionLoading(true);
    try {
      const res = await authFetch("/api/internal/admin/admin-users", {
        method: "PATCH",
        body: JSON.stringify(adminLifecycleForm),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; admins?: AdminUser[]; invitations?: AdminInvitation[]; message?: string; code?: string };
      if (!res.ok || !json.ok) {
        setMessage(json.message || json.code || "Admin lifecycle action was blocked.");
        return;
      }
      setAdmins(json.admins ?? []);
      if (json.invitations) setAdminInvitations(json.invitations);
      setAdminLifecycleForm({ adminUserId: "", action: "activate", role: "support_agent", reason: "", expectedUpdatedAt: "" });
      setMessage("Admin lifecycle action completed and audit recorded.");
    } finally {
      setAdminLifecycleActionLoading(false);
    }
  }

  function runAdminLifecycle() {
    const action = adminLifecycleForm.action;
    if (action === "deactivate" || action === "change_role") {
      requestConfirmation({
        title: action === "deactivate" ? "Suspend administrator access" : "Change administrator role",
        message: action === "deactivate"
          ? "This removes platform administrator access without deleting the authentication account or Personal Vault. A reason is required and the action is audited."
          : "This changes platform capabilities for the selected administrator. Confirm the selected role and reason before continuing.",
        confirmLabel: action === "deactivate" ? "Suspend access" : "Change role",
      }, () => runAdminLifecycleRequest());
      return;
    }
    void runAdminLifecycleRequest();
  }

  async function runAdminInvitationLifecycle(invitationId: string, action: "resend_invitation" | "revoke_invitation") {
    const res = await authFetch("/api/internal/admin/admin-users", {
      method: "PATCH",
      body: JSON.stringify({ invitationId, action }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      code?: string;
      admins?: AdminUser[];
      invitations?: AdminInvitation[];
    };
    if (!res.ok || !json.ok) {
      setMessage(json.message || json.code || "Admin invitation lifecycle action failed.");
      return;
    }
    if (json.admins) setAdmins(json.admins);
    if (json.invitations) setAdminInvitations(json.invitations);
    setMessage(action === "revoke_invitation" ? "Admin invitation revoked and audit recorded." : "Admin invitation resent and audit recorded.");
  }

  async function runEnterpriseInvitationAction(invitationId: string, action: "resend" | "revoke") {
    if (action === "revoke") {
      requestConfirmation({
        title: "Revoke organisation invitation",
        message: "The invitation will become unusable and any reserved organisation seat will be released by the canonical service.",
        confirmLabel: "Revoke invitation",
      }, () => runEnterpriseInvitationActionConfirmed(invitationId, action));
      return;
    }
    await runEnterpriseInvitationActionConfirmed(invitationId, action);
  }

  async function runEnterpriseInvitationActionConfirmed(invitationId: string, action: "resend" | "revoke") {
    setMessage("");
    setEnterpriseInvitationActionLoading(`${invitationId}:${action}`);
    const res = await authFetch("/api/internal/admin/enterprise", {
      method: "POST",
      body: JSON.stringify({
        action: "update_invitation",
        invitationId,
        status: action === "revoke" ? "revoked" : "sent",
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; portfolio?: EnterprisePortfolio; message?: string; capability?: string };
    setEnterpriseInvitationActionLoading("");
    if (!res.ok || !json.ok || !json.portfolio) {
      setMessage(json.message || json.capability || "Organisation invitation action was blocked.");
      return;
    }
    setEnterprisePortfolio(json.portfolio);
    setMessage(action === "revoke" ? "Organisation invitation revoked and audit recorded." : "Organisation invitation marked for resend and audit recorded.");
  }

  async function loadSupportInvitationDetail(invitationId: string) {
    setMessage("");
    setSupportDetailLoading(true);
    const res = await authFetch(`/api/internal/admin/support/${encodeURIComponent(invitationId)}`);
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: SupportInvitationDetail; message?: string; code?: string };
    setSupportDetailLoading(false);
    if (!res.ok || !json.ok || !json.detail) {
      setMessage(json.message || json.code || "Could not load invitation detail.");
      return;
    }
    setSupportDetail(json.detail);
  }

  async function runSupportInvitationAction(invitationId: string, action: "resend" | "revoke") {
    if (action === "revoke") {
      requestConfirmation({
        title: "Revoke invitation",
        message: "The recipient will not gain access from this invitation after it is revoked.",
        confirmLabel: "Revoke invitation",
      }, () => runSupportInvitationActionConfirmed(invitationId, action));
      return;
    }
    await runSupportInvitationActionConfirmed(invitationId, action);
  }

  async function runSupportInvitationActionConfirmed(invitationId: string, action: "resend" | "revoke") {
    setMessage("");
    setSupportActionLoading(`${invitationId}:${action}`);
    const res = await authFetch(`/api/internal/admin/support/${encodeURIComponent(invitationId)}`, {
      method: "PATCH",
      body: JSON.stringify({ action }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: SupportInvitationDetail; message?: string; code?: string };
    setSupportActionLoading("");
    if (!res.ok || !json.ok || !json.detail) {
      setMessage(json.message || json.code || "Support invitation action was blocked.");
      return;
    }
    setSupportDetail(json.detail);
    const supportRes = await authFetch("/api/internal/admin/support");
    const supportJson = (await supportRes.json().catch(() => ({}))) as { ok?: boolean; support?: SupportSnapshot };
    if (supportRes.ok && supportJson.ok) setSupport(supportJson.support ?? null);
    setMessage(action === "revoke" ? "Contact invitation revoked and audit recorded." : "Contact invitation resent and audit recorded.");
  }

  async function createSupportCase(invitationId: string) {
    setSupportActionLoading(`${invitationId}:create_case`);
    const res = await authFetch(`/api/internal/admin/support/${encodeURIComponent(invitationId)}`, { method: "POST", body: JSON.stringify({}) });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: SupportInvitationDetail; message?: string; code?: string };
    setSupportActionLoading("");
    if (!res.ok || !json.ok || !json.detail) {
      setMessage(json.message || json.code || "Could not open the operations case.");
      return;
    }
    setSupportDetail(json.detail);
    setMessage("Operations case opened and audit recorded.");
  }

  async function runSupportCaseAction(invitationId: string, action: "assign_to_me" | "escalate" | "resolve" | "close" | "reopen", resolutionCode?: string) {
    const caseDetail = supportDetail?.case;
    if (!caseDetail) return;
    if (action === "resolve" && !resolutionCode) return;
    if (action === "close") {
      requestConfirmation({
        title: "Close operations case",
        message: "Only close this case after its resolution has been reviewed.",
        confirmLabel: "Close case",
      }, () => runSupportCaseActionConfirmed(invitationId, action, resolutionCode));
      return;
    }
    await runSupportCaseActionConfirmed(invitationId, action, resolutionCode);
  }

  async function runSupportCaseActionConfirmed(invitationId: string, action: "assign_to_me" | "escalate" | "resolve" | "close" | "reopen", resolutionCode?: string) {
    const caseDetail = supportDetail?.case;
    if (!caseDetail) return;
    setSupportActionLoading(`${invitationId}:${action}`);
    const res = await authFetch(`/api/internal/admin/support/${encodeURIComponent(invitationId)}`, { method: "PATCH", body: JSON.stringify({ action, caseId: caseDetail.id, resolutionCode, priority: action === "escalate" ? "high" : undefined }) });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: SupportInvitationDetail; message?: string; code?: string };
    setSupportActionLoading("");
    if (!res.ok || !json.ok || !json.detail) {
      setMessage(json.message || json.code || "Operations case action was blocked.");
      return;
    }
    setSupportDetail(json.detail);
    setMessage(`Operations case ${action.replace(/_/g, " ")} completed and audit recorded.`);
  }

  const loadVerificationAssignees = useCallback(async () => {
    const res = await authFetch("/api/internal/admin/assignees?for=verification");
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; assignees?: Array<{ userId: string; name: string }> };
    return res.ok && json.ok ? json.assignees ?? [] : [];
  }, [authFetch]);

  async function runVerificationAction(requestId: string, action: "retry" | "assign_to_me" | "assign" | "add_note", assigneeUserId?: string) {
    if (action === "add_note" && !verificationReviewNote.trim()) return;
    setVerificationActionLoading(`${requestId}:${action}`);
    const res = await authFetch("/api/internal/admin/verifications", {
      method: "POST",
      body: JSON.stringify({ requestId, action, reviewNotes: action === "add_note" || action === "retry" ? verificationReviewNote.trim() : null, assigneeUserId: action === "assign" ? assigneeUserId : undefined }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; queue?: VerificationItem[]; message?: string; capability?: string };
    setVerificationActionLoading("");
    if (!res.ok || !json.ok) {
      setMessage(json.message || json.capability || "Verification action was blocked.");
      return;
    }
    setVerificationQueue(json.queue ?? []);
    if (action === "add_note" || action === "retry") setVerificationReviewNote("");
    setMessage(action === "assign_to_me" ? "Assigned to you. This is recorded in Audit."
      : action === "assign" ? "Handed over. This is recorded in Audit."
      : action === "add_note" ? "Note added. This is recorded in Audit."
      : "Retry requested. They’ll be asked to do the ID check again. This is recorded in Audit.");
  }

  async function addSupportCaseNote(invitationId: string, note: string) {
    if (!supportDetail?.case || !note.trim()) return;
    setSupportActionLoading(`${invitationId}:add_note`);
    const res = await authFetch(`/api/internal/admin/support/${encodeURIComponent(invitationId)}`, { method: "PATCH", body: JSON.stringify({ action: "add_note", caseId: supportDetail.case.id, note }) });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; detail?: SupportInvitationDetail; message?: string; code?: string };
    setSupportActionLoading("");
    if (!res.ok || !json.ok || !json.detail) {
      setMessage(json.message || json.code || "Support note could not be saved.");
      return;
    }
    setSupportDetail(json.detail);
    setMessage("Support note added.");
  }

  async function runProbateCaseAction(caseId: string, action: ProbateAction) {
    const reason = (probateDecisionNotes[caseId] ?? "").trim();
    if (!reason) {
      setMessage("Decision notes are required before changing a probate case.");
      return;
    }
    if (["approve", "reject", "revoke"].includes(action)) {
      requestConfirmation({
        title: `Confirm ${action.replace(/_/g, " ")}`,
        message: "This decision is recorded in the probate audit trail and does not override ID checks or the access rules.",
        confirmLabel: labelise(action),
      }, () => runProbateCaseActionConfirmed(caseId, action, reason));
      return;
    }
    await runProbateCaseActionConfirmed(caseId, action, reason);
  }

  async function runProbateCaseActionConfirmed(caseId: string, action: ProbateAction, reason: string) {

    setMessage("");
    setProbateActionLoading(`${caseId}:${action}`);
    const res = await authFetch(`/api/internal/admin/probate-cases/${encodeURIComponent(caseId)}/actions`, {
      method: "POST",
      body: JSON.stringify({ action, reason }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; case?: ProbateCase; message?: string; code?: string };
    setProbateActionLoading("");
    if (!res.ok || !json.ok || !json.case) {
      setMessage(json.message || json.code || "Probate case action was blocked.");
      return;
    }
    setProbateCases((current) => current.map((item) => item.id === json.case?.id ? json.case : item));
    setProbateDecisionNotes((current) => {
      const next = { ...current };
      delete next[caseId];
      return next;
    });
    setMessage(`Probate case ${action.replace(/_/g, " ")} saved and audit recorded.`);
  }

  async function openProbateEvidence(caseId: string, evidenceId: string) {
    setMessage("");
    setProbateEvidenceLoading(`${caseId}:${evidenceId}`);
    try {
      const res = await authFetch(`/api/internal/admin/probate-cases/${encodeURIComponent(caseId)}/evidence/${encodeURIComponent(evidenceId)}/signed-url`);
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; signedUrl?: string; message?: string; code?: string };
      if (!res.ok || !json.ok || !json.signedUrl) {
        setMessage(json.message || json.code || "Evidence link could not be created.");
        return;
      }
      window.open(json.signedUrl, "_blank", "noopener,noreferrer");
      setMessage("Evidence opened with a short-lived case-scoped link and audit recorded.");
    } catch {
      setMessage("Evidence link could not be created.");
    } finally {
      setProbateEvidenceLoading("");
    }
  }

  const visibleNav = useMemo(() => {
    return filterAdminNavigation(PLATFORM_ADMIN_NAVIGATION, capabilities);
  }, [capabilities]);

  const page = PAGE_COPY[section];
  const currentPathname = currentHrefForSection(section, resourceId);
  const enterpriseViews = useMemo(() => {
    return buildEnterpriseViews(enterprisePortfolio, {
      search: enterpriseSearch,
      status: enterpriseStatusFilter,
      type: enterpriseTypeFilter,
      licence: enterpriseLicenceFilter,
      plan: enterprisePlanFilter,
    });
  }, [enterpriseLicenceFilter, enterprisePlanFilter, enterprisePortfolio, enterpriseSearch, enterpriseStatusFilter, enterpriseTypeFilter]);

  if (state === "checking") {
    return (
      <main style={loadingPageStyle}>
        <section style={panelStyle} aria-live="polite">
          <p style={eyebrowStyle}>Legacy Fortress Admin</p>
          <h1 style={h1Style}>Checking admin access</h1>
          <p style={mutedStyle}>Confirming your signed-in session and server-side permissions.</p>
        </section>
      </main>
    );
  }

  if (state === "denied") {
    return (
      <main style={loadingPageStyle}>
        <section style={panelStyle}>
          <p style={eyebrowStyle}>Access denied</p>
          <h1 style={h1Style}>Admin access is restricted</h1>
          <p style={mutedStyle}>{message || "This area is available only to authorised admin users."}</p>
          <Link href="/dashboard" style={secondaryLinkStyle}>Return to customer app</Link>
        </section>
      </main>
    );
  }

  return (
    <AdminWorkspaceShell
      workspaceLabel={section === "probate" || section === "probate-detail" ? "Platform Probate Review" : "Platform Administration"}
      eyebrow={page.eyebrow}
      title={page.title}
      description={page.description}
      currentPathname={currentPathname}
      navigation={visibleNav}
      onSignOut={signOut}
      identityLabel={admin?.displayName || admin?.email || "Admin user"}
      identityDetail={admin ? `${admin.role.replace(/_/g, " ")} · ${admin.email}` : undefined}
      adminRole={admin?.role}
      breadcrumbs={buildPlatformBreadcrumbs(section, resourceId, enterprisePortfolio, page.title)}
      primaryAction={section === "admin-users" ? <button type="button" style={primaryButtonStyle} onClick={() => setAdminInviteOpen(true)}><Icon name="person_add" size={18} /> Invite administrator</button> : undefined}
    >
        {/* Owner report 18 Nov 2026: on a phone the result of an action appeared at the top of the page, out of
            view, so buttons seemed to do nothing. It now shows where it can be seen, until closed. */}
        {message ? <section className="lf-admin-toast" role="status" aria-live="polite"><span>{message}</span><button type="button" aria-label="Close message" onClick={() => setMessage("")}><Icon name="close" size={20} /></button></section> : null}
        {confirmation ? <AdminConfirmationDialog confirmation={confirmation} onCancel={() => setConfirmation(null)} onConfirm={() => { const action = confirmation.onConfirm; setConfirmation(null); void action(); }} /> : null}

        {["overview", "reports", "invitations", "access", "support", "verification", "probate", "authorities"].includes(section) ? (
          <label className="lf-admin-test-toggle lf-admin-page-test-toggle"><input type="checkbox" checked={includeTestAccounts} onChange={(event) => setIncludeTestAccounts(event.target.checked)} /> Show test accounts</label>
        ) : null}
        {section === "inbox" ? <AdminInbox authFetch={authFetch} /> : null}
        {section === "overview" ? <AdminHome metrics={metrics} support={support} verification={verificationQueue} probate={probateCases} capabilities={capabilities} funnel={funnel} analytics={analytics} includeTests={includeTestAccounts} /> : null}
        {section === "reports" ? renderOverview(metrics, support, verificationQueue, probateCases, enterprisePortfolio, capabilities, funnel, metricsLoading, analytics, viewingOrg, setViewingOrg, viewingWeeks, setViewingWeeks, includeTestAccounts) : null}
        {section === "organisations" ? renderPlatformOrganisations(enterpriseViews, {
          search: enterpriseSearch,
          status: enterpriseStatusFilter,
          type: enterpriseTypeFilter,
          licence: enterpriseLicenceFilter,
          plan: enterprisePlanFilter,
        }, {
          setSearch: setEnterpriseSearch,
          setStatus: setEnterpriseStatusFilter,
          setType: setEnterpriseTypeFilter,
          setLicence: setEnterpriseLicenceFilter,
          setPlan: setEnterprisePlanFilter,
          reset: () => {
            setEnterpriseSearch("");
            setEnterpriseStatusFilter("");
            setEnterpriseTypeFilter("");
            setEnterpriseLicenceFilter("");
            setEnterprisePlanFilter("");
          },
        }) : null}
        {section === "organisation-detail" || section === "organisation-users" || section === "organisation-invitations" || section === "organisation-licences" ? renderPlatformOrganisationDetail(section, resourceId, enterprisePortfolio) : null}
        {section === "licences" ? renderPlatformLicences(enterpriseViews) : null}
        {section === "licence-detail" ? renderPlatformLicenceDetail(resourceId, enterprisePortfolio) : null}
        {section === "admin-users" || section === "admin-user-detail" ? renderAdminUsers(admins, adminInvitations, adminFilter, setAdminFilter, adminInviteForm, setAdminInviteForm, sendAdminInvitation, adminInviteOpen, setAdminInviteOpen, adminLifecycleForm, setAdminLifecycleForm, runAdminLifecycle, runAdminInvitationLifecycle, (input, onConfirm) => requestConfirmation(input, onConfirm), resourceId, adminLifecycleActionLoading) : null}
        {section === "users" || section === "user-detail" ? renderUsers(lookupQuery, setLookupQuery, lookupResults, (query) => runLookup(query ?? lookupQuery), resourceId, userDetail, userDetailLoading, showingNewest, newThisWeek, includeTestAccounts, setIncludeTestAccounts, lookupLoading, capabilities.includes("support:manage") && capabilities.includes("audit:write") ? authFetch : null, segmentInfo) : null}
        {section === "support" || section === "invitations" ? renderSupport(section, support, supportDetail, supportDetailLoading, supportActionLoading, loadSupportInvitationDetail, runSupportInvitationAction, createSupportCase, runSupportCaseAction, addSupportCaseNote, capabilities, enterprisePortfolio, enterpriseInvitationActionLoading, runEnterpriseInvitationAction) : null}
        {section === "verification" || section === "verification-detail" ? renderVerification(verificationQueue, resourceId, capabilities, verificationActionLoading, verificationReviewNote, setVerificationReviewNote, runVerificationAction, loadVerificationAssignees) : null}
        {section === "access" || section === "probate" || section === "probate-detail" ? renderProbate(probateCases, estateOperations, resourceId, capabilities, probateDecisionNotes, setProbateDecisionNotes, probateActionLoading, probateEvidenceLoading, runProbateCaseAction, openProbateEvidence, section === "access" ? "Access and estate cases" : "Probate queue") : null}
        {section === "offers" ? <AdminOffers authFetch={authFetch} /> : null}
        {section === "partner-branding" ? <AdminPartnerBranding authFetch={authFetch} /> : null}
        {section === "plan-notice" ? <AdminPlanNotice authFetch={authFetch} /> : null}
        {section === "revenue" ? <AdminRevenue authFetch={authFetch} /> : null}
        {section === "requests" ? <AdminPrivacyRequests authFetch={authFetch} /> : null}
        {section === "authorities" || section === "authority-detail" ? <AdminLegalAuthorities key={includeTestAccounts ? "with-tests" : "customers"} authFetch={authFetch} resourceId={section === "authority-detail" ? resourceId : null} capabilities={capabilities} /> : null}
        {section === "audit" ? renderAudit(auditEvents, auditFilter, setAuditFilter) : null}
        {section === "system-health" ? renderSystemHealth(health, metrics, support) : null}
        {section === "settings" ? renderSettings(capabilities) : null}
    </AdminWorkspaceShell>
  );
}

function requestsForSection(section: AdminControlPlaneSection, capabilities: string[]) {
  const requests: Array<{ key: string; url: string }> = [];
  if (section === "overview" || section === "reports" || section === "system-health") requests.push({ key: "summary", url: "/api/internal/admin/dashboard-summary" });
  if (["support", "invitations", "access", "overview", "reports", "system-health"].includes(section) && capabilities.includes("support:read")) {
    requests.push({ key: "support", url: "/api/internal/admin/support" });
  }
  if (["verification", "verification-detail", "overview"].includes(section) && capabilities.includes("verification:read")) {
    requests.push({ key: "verification", url: "/api/internal/admin/verifications" });
  }
  if (["probate", "probate-detail", "overview"].includes(section) && capabilities.includes("verification:read")) {
    requests.push({ key: "probate", url: "/api/internal/admin/probate-cases" });
  }
  if (["access", "probate", "probate-detail", "overview"].includes(section) && capabilities.includes("verification:read")) {
    requests.push({ key: "estate", url: "/api/internal/admin/estate-cases" });
  }
  if (["audit", "admin-user-detail"].includes(section) && capabilities.includes("audit:read")) {
    const auditResource = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("resource") ?? "";
    requests.push({ key: "audit", url: `/api/internal/admin/audit-history?limit=${auditResource ? 200 : 50}${auditResource ? `&resource=${encodeURIComponent(auditResource)}` : ""}` });
  }
  if (["organisations", "organisation-detail", "organisation-users", "organisation-invitations", "organisation-licences", "licences", "licence-detail", "overview", "invitations"].includes(section) && capabilities.includes("organisation:view")) {
    requests.push({ key: "enterprise", url: "/api/internal/admin/enterprise" });
  }
  return requests;
}

function currentHrefForSection(section: AdminControlPlaneSection, resourceId: string | null) {
  if (section === "overview") return "/admin";
  if (section === "reports") return "/admin/reports";
  if (section === "organisation-detail") return `/admin/organisations/${resourceId ?? ""}`;
  if (section === "organisation-users") return `/admin/organisations/${resourceId ?? ""}/users`;
  if (section === "organisation-invitations") return `/admin/organisations/${resourceId ?? ""}/invitations`;
  if (section === "organisation-licences") return `/admin/organisations/${resourceId ?? ""}/licences`;
  if (section === "licence-detail") return `/admin/licences/${resourceId ?? ""}`;
  if (section === "admin-user-detail") return `/admin/admin-users/${resourceId ?? ""}`;
  if (section === "user-detail") return `/admin/users/${resourceId ?? ""}`;
  if (section === "verification-detail") return `/admin/verification/${resourceId ?? ""}`;
  if (section === "probate-detail") return `/admin/probate/${resourceId ?? ""}`;
  if (section === "authority-detail") return `/admin/authorities/${resourceId ?? ""}`;
  return `/admin/${section}`;
}

const MENU_GROUP_HOME: Record<string, string> = {
  Customers: "/admin/users", "Invitations and help": "/admin/invitations", Cases: "/admin/probate", Checks: "/admin/verification",
  Partners: "/admin/organisations", "Audit and health": "/admin/audit", "Team and settings": "/admin/admin-users",
};

function buildPlatformBreadcrumbs(section: AdminControlPlaneSection, resourceId: string | null, portfolio: EnterprisePortfolio | null, fallbackTitle: string) {
  // Breadcrumbs start with the menu item the page sits under (UX review 2 menu, 18 Nov 2026).
  const group = PAGE_COPY[section]?.eyebrow ?? "Platform Admin";
  const crumbs: Array<{ label: string; href?: string }> = group === fallbackTitle ? [] : [{ label: group, href: MENU_GROUP_HOME[group] }];
  if (["organisations", "organisation-detail", "organisation-users", "organisation-invitations", "organisation-licences"].includes(section)) {
    crumbs.push({ label: "Organisations", href: "/admin/organisations" });
    if (resourceId && section !== "organisations") {
      const org = portfolio?.organisations.find((item) => item.id === resourceId);
      crumbs.push({ label: org?.name ?? "Selected organisation", href: `/admin/organisations/${resourceId}` });
    }
    if (section === "organisation-users") crumbs.push({ label: "Users" });
    if (section === "organisation-invitations") crumbs.push({ label: "Invitations" });
    if (section === "organisation-licences") crumbs.push({ label: "Licences" });
    return crumbs;
  }
  if (section === "licences" || section === "licence-detail") {
    crumbs.push({ label: "Licences", href: "/admin/licences" });
    if (resourceId && section === "licence-detail") {
      const licence = portfolio?.licences.find((item) => item.id === resourceId);
      crumbs.push({ label: licence ? licenceLabel(licence) : "Selected licence" });
    }
    return crumbs;
  }
  crumbs.push({ label: fallbackTitle });
  return crumbs;
}

const MEASURE_STATUS_LABEL: Record<string, string> = { ok: "Healthy", warning: "Attention", error: "Problem", unavailable: "Not measured" };

/** The list behind each funnel step: the customers who have NOT reached it yet, which is who an admin can help. */
const FUNNEL_STEP_SEGMENT: Record<string, string> = { set_up: "not_set_up", first_record: "no_record", invited: "not_invited", premium: "not_premium" };

/**
 * Sign-ups each week and what new customers have done since (UX review 2). Counts only. Compact by default
 * (owner, 5 Dec 2026): the chart and one headline, steps behind "Show steps"; every bar and step opens its list.
 */
function ActivationFunnelCard({ funnel, withOrg = (href) => href }: { funnel: ActivationFunnel; withOrg?: (href: string) => string }) {
  const peak = Math.max(1, ...funnel.weeks.map((week) => week.signUps));
  const total = funnel.weeks.reduce((sum, week) => sum + week.signUps, 0);
  const premium = funnel.steps.find((step) => step.key === "premium");
  const weekLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <section className="lf-admin-funnel" aria-labelledby="admin-funnel-title">
      <div className="lf-admin-funnel-head">
        <h2 id="admin-funnel-title">Sign-ups</h2>
        <span><Link href={withOrg("/admin/users?segment=all")}>{total.toLocaleString("en-GB")} in {funnel.windowWeeks} weeks</Link>{premium ? <> · <Link href={withOrg("/admin/users?segment=premium")}>{premium.percent}% chose Premium</Link></> : null}</span>
      </div>
      <div className="lf-admin-funnel-weeks" aria-label="Sign-ups by week. Choose a week to see who signed up.">
        {funnel.weeks.map((week) => (
          <Link key={week.weekStart} href={withOrg(`/admin/users?segment=week:${week.weekStart}`)} title={`Week of ${weekLabel(week.weekStart)}: ${week.signUps}`} aria-label={`Week of ${weekLabel(week.weekStart)}: ${week.signUps} sign-ups`}>
            <span className="lf-admin-funnel-bar" style={{ height: `${Math.max(4, (week.signUps / peak) * 100)}%` }} />
          </Link>
        ))}
      </div>
      <details className="lf-admin-funnel-details">
        <summary>Show steps<Icon name="expand_more" size={18} /></summary>
        <ol className="lf-admin-funnel-steps">
          {funnel.steps.map((step) => {
            const segment = FUNNEL_STEP_SEGMENT[step.key];
            const body = (
              <>
                <span className="lf-admin-funnel-label">{step.label}</span>
                <span className="lf-admin-funnel-track" aria-hidden="true"><span style={{ width: `${step.percent}%` }} /></span>
                <strong>{step.count.toLocaleString("en-GB")}</strong>
                <small>{step.percent}%</small>
              </>
            );
            return <li key={step.key}>{segment ? <Link href={withOrg(`/admin/users?segment=${segment}`)} aria-label={`${step.label}: ${step.count}. See the ${(funnel.steps[0]?.count ?? 0) - step.count} who haven't yet`}>{body}</Link> : <Link href={withOrg("/admin/users?segment=all")} className="is-plain" aria-label={`${step.label}: ${step.count}. See the newest customers`}>{body}</Link>}</li>;
          })}
        </ol>
        <p className="lf-admin-funnel-note">Choose a step to see who hasn&apos;t done it yet.</p>
      </details>
    </section>
  );
}

/**
 * What customers have recorded, sharing and legal access, and banded estate values (owner, 5 Dec 2026).
 * Counts open customer lists; value bands never do (values only for 10+ customers, never per customer).
 */
function AnalyticsCards({ analytics, withOrg, canVerify }: { analytics: AdminAnalytics; withOrg: (href: string) => string; canVerify: boolean }) {
  const total = Math.max(1, analytics.scope.customers);
  const percent = (value: number) => Math.round((value / total) * 100);
  const bar = (key: string, label: string, value: number, href: string | null) => {
    const body = (
      <>
        <span className="lf-admin-funnel-label">{label}</span>
        <span className="lf-admin-funnel-track" aria-hidden="true"><span style={{ width: `${percent(value)}%` }} /></span>
        <strong>{value.toLocaleString("en-GB")}</strong>
        <small>{percent(value)}%</small>
      </>
    );
    return <li key={key}>{href ? <Link href={href} aria-label={`${label}: ${value} customers`}>{body}</Link> : <span className="lf-admin-funnel-static">{body}</span>}</li>;
  };
  const { sharing } = analytics;
  const sharingRows = [
    { key: "nominating", label: "Sharing records after death", value: sharing.nominating, href: withOrg("/admin/users?segment=nominating") },
    { key: "joint", label: "Joint copies offered", value: sharing.jointOffered, href: withOrg("/admin/users?segment=joint_offering") },
    { key: "joint-accepted", label: "Joint copies accepted", value: sharing.jointAccepted, href: withOrg("/admin/users?segment=joint_offering") },
    { key: "suggestions", label: "Suggested changes waiting for the owner", value: sharing.suggestionsWaiting, href: withOrg("/admin/users?segment=suggestions_waiting") },
    ...(canVerify ? [
      { key: "attorney", label: "Attorney requests waiting", value: sharing.attorneyWaiting, href: "/admin/authorities" },
      { key: "objected", label: "Owner objections", value: sharing.attorneyObjected, href: "/admin/authorities" },
      { key: "in-effect", label: "Powers of attorney in effect", value: sharing.authoritiesInEffect, href: "/admin/authorities" },
    ] : []),
  ];
  const valuePeak = Math.max(1, ...(analytics.values?.bands.map((band) => band.count ?? 0) ?? [1]));
  return (
    <>
      <section className="lf-admin-funnel" aria-labelledby="admin-recorded-title">
        <div className="lf-admin-funnel-head"><h2 id="admin-recorded-title">What customers have recorded</h2><span>{analytics.scope.customers.toLocaleString("en-GB")} customers</span></div>
        <ol className="lf-admin-funnel-steps">
          {analytics.types.map((type) => bar(type.key, type.label, type.customers, withOrg(`/admin/users?segment=has:${type.key}`)))}
          {bar("executor", "Executor named", analytics.activity.withExecutor, withOrg("/admin/users?segment=has_executor"))}
          {bar("invited", "Invited someone", analytics.activity.invited, withOrg("/admin/users?segment=invited"))}
          {bar("premium", "Premium", analytics.activity.premium, withOrg("/admin/users?segment=premium"))}
        </ol>
        <p className="lf-admin-funnel-note">Customers with at least one of each. Choose a line to see who.</p>
      </section>
      <section className="lf-admin-overview-decisions" aria-labelledby="admin-sharing-title">
        <h2 id="admin-sharing-title">Sharing and legal access</h2>
        {sharingRows.map((row) => (
          <Link key={row.key} href={row.href} className="lf-admin-decision-row">
            <span className="lf-admin-decision-copy"><strong>{row.label}</strong></span>
            <span className="lf-admin-sharing-count">{row.value.toLocaleString("en-GB")}</span>
            <Icon name="chevron_right" size={20} />
          </Link>
        ))}
      </section>
      <section className="lf-admin-funnel" aria-labelledby="admin-values-title">
        <div className="lf-admin-funnel-head"><h2 id="admin-values-title">Estate values</h2>{analytics.values?.typicalBand ? <span>Typical: {analytics.values.typicalBand}</span> : null}</div>
        {analytics.values ? (
          <ol className="lf-admin-funnel-steps">
            {analytics.values.bands.map((band) => (
              <li key={band.key}><span className="lf-admin-funnel-static">
                <span className="lf-admin-funnel-label">{band.label}</span>
                <span className="lf-admin-funnel-track" aria-hidden="true"><span style={{ width: `${((band.count ?? 0) / valuePeak) * 100}%` }} /></span>
                <strong>{band.count === null ? "Fewer than 5" : `about ${band.count.toLocaleString("en-GB")}`}</strong><small />
              </span></li>
            ))}
          </ol>
        ) : <p className="lf-admin-muted">Not shown: fewer than {analytics.minGroup} customers have recorded values in this group.</p>}
        <p className="lf-admin-funnel-note">Totals of recorded values, debts taken off. Bands only, for groups of {analytics.minGroup} or more; counts are rounded to the nearest 5 and a band with fewer than 5 people isn&apos;t counted. Never per customer, and never a list.</p>
      </section>
    </>
  );
}

/** "Download counts (CSV)" (owner, 6 Dec 2026): the numbers on the Overview, counts only, no names. */
function downloadOverviewCsv(input: { funnel: ActivationFunnel | null; analytics: AdminAnalytics | null; metrics: DashboardMetric[]; viewingWeeks: number; partner: string | null; includeTests: boolean }) {
  const rows: string[][] = [["Section", "Measure", "Value"]];
  rows.push(["Scope", "Customers of", input.partner ?? "All customers"], ["Scope", "Period (weeks)", String(input.viewingWeeks)], ["Scope", "Test accounts included", input.includeTests ? "Yes" : "No"]);
  for (const week of input.funnel?.weeks ?? []) rows.push(["Sign-ups by week", week.weekStart, String(week.signUps)]);
  for (const step of input.funnel?.steps ?? []) rows.push(["Sign-up steps", step.label, String(step.count)]);
  for (const type of input.analytics?.types ?? []) rows.push(["Recorded", type.label, String(type.customers)]);
  if (input.analytics) {
    const sharing = input.analytics.sharing;
    rows.push(["Sharing", "Sharing records after death", String(sharing.nominating)], ["Sharing", "Joint copies offered", String(sharing.jointOffered)], ["Sharing", "Joint copies accepted", String(sharing.jointAccepted)], ["Sharing", "Suggested changes waiting", String(sharing.suggestionsWaiting)], ["Legal access", "Attorney requests waiting", String(sharing.attorneyWaiting)], ["Legal access", "Owner objections", String(sharing.attorneyObjected)], ["Legal access", "Powers of attorney in effect", String(sharing.authoritiesInEffect)]);
    for (const band of input.analytics.values?.bands ?? []) rows.push(["Estate values", band.label, band.count === null ? "Fewer than 5" : `about ${band.count}`]);
  }
  if (!input.partner) for (const metric of input.metrics) if (metric.available) rows.push(["Across all Vaults", metric.label, String(metric.value ?? "")]);
  const csvText = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csvText], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `legacy-fortress-overview-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Where each Overview tile opens: the list an admin can act on (owner, 5 Dec 2026). */
function metricDestination(key: string) {
  const destinations: Record<string, string> = {
    totalUsers: "/admin/users",
    activeVaults: "/admin/users?segment=active",
    incompleteVaults: "/admin/users?segment=incomplete",
    usersWithoutWill: "/admin/users?segment=no_will",
    usersWithoutExecutor: "/admin/users?segment=no_executor",
    staleWills: "/admin/users?segment=stale_will",
    oldDocuments: "/admin/users?segment=old_documents",
    pendingInvitations: "/admin/invitations",
    readyToSendInvitations: "/admin/invitations?status=ready",
    failedEmails: "/admin/access",
    pendingProbateReviews: "/admin/probate",
    openSupportIssues: "/admin/support",
  };
  return destinations[key] ?? "/admin/system-health";
}

/** Counts that are neither good nor bad get no badge ("Healthy" on a user count meant nothing). */
const NEUTRAL_MEASURES = new Set(["totalUsers", "activeVaults", "enterpriseOrganisations", "licenceSeats"]);

function OverviewTile({ metric }: { metric: { key: string; label: string; definition?: string; value?: number | null; status?: string } }) {
  const [explain, setExplain] = useState(false);
  const status = String(metric.status ?? "").toLowerCase();
  const tone = NEUTRAL_MEASURES.has(metric.key) ? "neutral" : status === "error" ? "error" : status === "warning" ? "warning" : "ok";
  return (
    <li className={`lf-admin-tile is-${tone}`}>
      <Link href={metricDestination(metric.key)} className="lf-admin-tile-link">
        <span className="lf-admin-tile-label">{tone !== "neutral" ? <span className="lf-admin-tile-dot" aria-label={MEASURE_STATUS_LABEL[status] ?? ""} /> : null}{metric.label}</span>
        <strong>{typeof metric.value === "number" ? metric.value.toLocaleString("en-GB") : "–"}</strong>
      </Link>
      {metric.definition ? <button type="button" className="lf-admin-tile-info" aria-expanded={explain} aria-label={`What "${metric.label}" means`} onClick={() => setExplain((value) => !value)}><Icon name="info" size={16} /></button> : null}
      {explain ? <small className="lf-admin-tile-definition">{metric.definition}</small> : null}
    </li>
  );
}

type AdminDecision = { icon: string; label: string; detail: string; count: number; href: string };

/** What needs an admin's decision, for Home (owner, 10 Dec 2026). Counts only; each opens the list to act on. */
function adminDecisions(input: { metrics: DashboardMetric[]; support: SupportSnapshot | null; verification: VerificationItem[]; probate: ProbateCase[]; capabilities: string[]; analytics: AdminAnalytics | null }): AdminDecision[] {
  const { metrics, support, verification, probate, capabilities, analytics } = input;
  const canVerify = capabilities.includes("verification:read");
  const canViewInvitations = capabilities.includes("support:read");
  const pending = support?.counts.verificationAwaitingReview ?? verification.length;
  const probateToReview = probate.filter((item) => PROBATE_FILTERS.find((filter) => filter.key === "review")!.matches(item)).length;
  const metric = (key: string) => {
    const found = metrics.find((item) => item.key === key && item.available);
    return typeof found?.value === "number" ? found.value : 0;
  };
  return [
    canVerify && pending > 0 ? { icon: "verified_user", label: "ID checks to review", detail: "Waiting for a reviewer", count: pending, href: "/admin/verification" } : null,
    // Same rule as the Probate page's "Needs review" (16 Nov 2026: Overview said 100 while Probate said 0; all were closed).
    canVerify && probateToReview > 0 ? { icon: "gavel", label: "Probate evidence to review", detail: `${probateToReview === 1 ? "1 case" : `${probateToReview} cases`} awaiting a decision`, count: probateToReview, href: "/admin/probate" } : null,
    canVerify && (analytics?.sharing.attorneyWaiting ?? 0) > 0 ? { icon: "balance", label: "Attorney requests to review", detail: "Evidence of need waiting for a decision", count: analytics?.sharing.attorneyWaiting ?? 0, href: "/admin/authorities" } : null,
    canVerify && (analytics?.sharing.attorneyObjected ?? 0) > 0 ? { icon: "report", label: "Owner objected to an attorney request", detail: "Access stays off; check the request", count: analytics?.sharing.attorneyObjected ?? 0, href: "/admin/authorities" } : null,
    (analytics?.campaignsAwaitingApproval ?? 0) > 0 && capabilities.includes("partner.campaign.manage") ? { icon: "campaign", label: "Offer campaigns to approve", detail: "A second admin must approve before sending", count: analytics?.campaignsAwaitingApproval ?? 0, href: "/admin/offers" } : null,
    canViewInvitations && (support?.counts.invitationIssues ?? 0) > 0 ? { icon: "forward_to_inbox", label: "Invitation issues", detail: "Delivery or acceptance problems", count: support?.counts.invitationIssues ?? 0, href: "/admin/access" } : null,
    metric("failedEmails") > 0 ? { icon: "mail", label: "Emails that didn’t send", detail: "Check delivery and resend", count: metric("failedEmails"), href: "/admin/access" } : null,
    metric("openSupportIssues") > 0 ? { icon: "support_agent", label: "Help requests open", detail: "Customers waiting for a reply", count: metric("openSupportIssues"), href: "/admin/support" } : null,
    metric("riskFlags") > 0 ? { icon: "warning", label: "Operational alerts", detail: "Something on the platform needs checking", count: metric("riskFlags"), href: "/admin/system-health" } : null,
  ].filter((item): item is AdminDecision => item !== null);
}

/**
 * Admin Home (owner, 10 Dec 2026): the Vault's pattern. A summary card says how many things need you, a short
 * list opens each one, then four areas. Every figure that is only interesting moved to Reports.
 */
function AdminHome({ metrics, support, verification, probate, capabilities, funnel, analytics }: { metrics: DashboardMetric[]; support: SupportSnapshot | null; verification: VerificationItem[]; probate: ProbateCase[]; capabilities: string[]; funnel: ActivationFunnel | null; analytics: AdminAnalytics | null; includeTests: boolean }) {
  const decisions = adminDecisions({ metrics, support, verification, probate, capabilities, analytics });
  const waiting = decisions.length;
  const canVerify = capabilities.includes("verification:read");
  const totalUsers = metrics.find((item) => item.key === "totalUsers" && item.available)?.value;
  const casesWaiting = decisions.filter((item) => ["/admin/verification", "/admin/probate", "/admin/authorities"].includes(item.href)).reduce((sum, item) => sum + item.count, 0);
  const messagesWaiting = decisions.filter((item) => ["/admin/access", "/admin/support"].includes(item.href)).reduce((sum, item) => sum + item.count, 0);
  const areas = [
    capabilities.includes("users:lookup") ? { icon: "groups", label: "Customers", line: [typeof totalUsers === "number" ? totalUsers.toLocaleString("en-GB") : null, funnel ? `${funnel.today.toLocaleString("en-GB")} new today` : null].filter(Boolean).join(" · ") || "Find a customer", href: "/admin/users" } : null,
    canVerify ? { icon: "gavel", label: "Cases and checks", line: casesWaiting ? `${casesWaiting} waiting` : "Nothing waiting", href: "/admin/probate" } : null,
    capabilities.includes("support:read") ? { icon: "forward_to_inbox", label: "Messages and help", line: messagesWaiting ? `${messagesWaiting} to look at` : "All sent", href: "/admin/invitations" } : null,
    capabilities.includes("admin.dashboard.read") ? { icon: "analytics", label: "Reports", line: funnel ? `${funnel.last7.toLocaleString("en-GB")} sign-ups this week` : "Sign-ups, records, plans", href: "/admin/reports" } : null,
  ].filter((item): item is { icon: string; label: string; line: string; href: string } => item !== null);
  return (
    <div className="lf-admin-home">
      <section className="lf-admin-home-summary" aria-live="polite">
        <strong>{waiting === 0 ? "All clear" : `${waiting} ${waiting === 1 ? "thing needs" : "things need"} you today`}</strong>
        <small>Counts only. Vault contents are never shown.</small>
      </section>
      {waiting ? <section className="lf-admin-home-list" aria-label="Needs you">
        {decisions.map((item) => (
          <Link key={`${item.href}-${item.label}`} href={item.href} className="lf-admin-home-row">
            <span className="lf-admin-home-row-icon" aria-hidden="true"><Icon name={item.icon} size={22} /></span>
            <span className="lf-admin-home-row-text"><strong>{item.label}</strong><small>{item.detail}</small></span>
            <span className="lf-admin-home-row-count" aria-label={`${item.count} waiting`}>{item.count.toLocaleString("en-GB")}</span>
            <Icon name="chevron_right" size={20} />
          </Link>
        ))}
      </section> : null}
      <nav className="lf-admin-home-areas" aria-label="Areas">
        {areas.map((area) => (
          <Link key={area.href} href={area.href} className="lf-admin-home-area">
            <span className="lf-admin-home-area-icon" aria-hidden="true"><Icon name={area.icon} size={22} /></span>
            <strong>{area.label}</strong>
            <small>{area.line}</small>
          </Link>
        ))}
      </nav>
    </div>
  );
}

function renderOverview(metrics: DashboardMetric[], support: SupportSnapshot | null, verification: VerificationItem[], probate: ProbateCase[], _portfolio: EnterprisePortfolio | null, capabilities: string[], funnel: ActivationFunnel | null = null, metricsLoading = false, analytics: AdminAnalytics | null = null, viewingOrg = "", setViewingOrg: (value: string) => void = () => undefined, viewingWeeks = 12, setViewingWeeks: (value: number) => void = () => undefined, includeTests = false) {
  const withOrg = (href: string) => {
    if (!href.startsWith("/admin/users")) return href;
    const extra = [viewingOrg ? `org=${encodeURIComponent(viewingOrg)}` : "", viewingWeeks !== 12 ? `weeks=${viewingWeeks}` : ""].filter(Boolean).join("&");
    return extra ? `${href}${href.includes("?") ? "&" : "?"}${extra}` : href;
  };
  const canVerify = capabilities.includes("verification:read");
  const canViewInvitations = capabilities.includes("support:read");
  const canSeeCustomers = capabilities.includes("users:lookup");
  // "Saved but not sent" is the customer's choice, not an admin decision (owner, 5 Dec 2026): a tile, not a decision.
  const readyToSend = canViewInvitations ? support?.counts.readyToSendInvitations ?? 0 : 0;
  const tiles = [
    ...metrics.filter((metric) => metric.available && String(metric.status).toLowerCase() !== "unavailable"),
    ...(canViewInvitations && support ? [{ key: "readyToSendInvitations", label: "Invitations saved, not sent", definition: "Customers added someone but haven't sent the invitation yet.", value: readyToSend, status: "ok" }] : []),
  ];
  const today = [
    funnel && canSeeCustomers ? { label: "New today", value: funnel.today, href: withOrg("/admin/users?segment=today") } : null,
    funnel && canSeeCustomers ? { label: "Last 7 days", value: funnel.last7, href: withOrg("/admin/users?segment=new7") } : null,
    // "ID checks waiting" and "Cases waiting" are on Home's list; not repeated here (owner, 11 Dec 2026).
  ].filter((item): item is { label: string; value: number; href: string } => item !== null);
  return (
    <div style={stackStyle} className="lf-admin-overview">
      <div className="lf-admin-viewing-row">
      <label className="lf-admin-viewing">
        <span>Period</span>
        <select value={viewingWeeks} onChange={(event) => setViewingWeeks(Number(event.target.value))}>
          <option value={4}>Last 4 weeks</option>
          <option value={12}>Last 12 weeks</option>
          <option value={26}>Last 6 months</option>
          <option value={52}>Last 12 months</option>
        </select>
      </label>
      {analytics || funnel ? <button type="button" className="lf-admin-row-button" onClick={() => downloadOverviewCsv({ funnel, analytics, metrics, viewingWeeks, partner: analytics?.partners.find((item) => item.id === viewingOrg)?.name ?? null, includeTests })}><Icon name="download" size={16} /> Download counts (CSV)</button> : null}
      </div>
      {analytics?.partners.length ? (
        <label className="lf-admin-viewing">
          <span>Viewing</span>
          <select value={viewingOrg} onChange={(event) => setViewingOrg(event.target.value)}>
            <option value="">All customers</option>
            {analytics.partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
          </select>
          <small>{analytics.scope.customers.toLocaleString("en-GB")} {analytics.scope.customers === 1 ? "customer" : "customers"}</small>
        </label>
      ) : null}
      {today.length ? (
        <nav className="lf-admin-today" aria-label="Today">
          {today.map((item) => <Link key={item.label} href={item.href}><strong>{item.value.toLocaleString("en-GB")}</strong><span>{item.label}</span></Link>)}
        </nav>
      ) : null}
      {funnel ? <ActivationFunnelCard funnel={funnel} withOrg={withOrg} /> : null}
      {analytics ? <AnalyticsCards analytics={analytics} withOrg={withOrg} canVerify={canVerify} /> : <p className="lf-admin-muted" role="status">Loading analytics…</p>}
      {viewingOrg ? <p className="lf-admin-measures-note">Platform-wide measures show when Viewing is set to All customers.</p> : <section className="lf-admin-overview-measures" aria-labelledby="admin-measures-title">
        <h2 id="admin-measures-title">Across all Vaults</h2>
        <p className="lf-admin-measures-note">Counts only. Choose a tile to see the customers behind it; their Vault contents are never shown.</p>
        {tiles.length ? <ul className="lf-admin-tiles">{tiles.map((metric) => <OverviewTile key={metric.key} metric={metric} />)}</ul>
          : metricsLoading ? <p role="status" className="lf-admin-muted">Loading measures…</p> : <AdminEmptyState title="No measures">No summary metrics are available for this role.</AdminEmptyState>}
      </section>}
    </div>
  );
}

function buildEnterpriseViews(portfolio: EnterprisePortfolio | null, filters: { search: string; status: string; type: string; licence: string; plan: string }) {
  const empty = { organisations: [] as EnterpriseOrganisation[], licences: [] as EnterpriseLicence[] };
  if (!portfolio) return empty;
  const search = filters.search.trim().toLowerCase();
  const organisations = portfolio.organisations.filter((org) => {
    const orgLicences = portfolio.licences.filter((licence) => licence.organisationId === org.id);
    if (search && !`${org.name} ${org.legalName} ${org.registrationNumber ?? ""} ${org.primaryContactEmail ?? ""} ${org.nominatedAdminEmail ?? ""}`.toLowerCase().includes(search)) return false;
    if (filters.status && org.status !== filters.status) return false;
    if (filters.type && org.type !== filters.type) return false;
    if (filters.licence && !orgLicences.some((licence) => licence.status === filters.licence)) return false;
    if (filters.plan && !orgLicences.some((licence) => licence.plan === filters.plan)) return false;
    return true;
  });
  const visibleOrganisationIds = new Set(organisations.map((org) => org.id));
  const licences = portfolio.licences.filter((licence) => {
    const org = portfolio.organisations.find((item) => item.id === licence.organisationId);
    if (!visibleOrganisationIds.has(licence.organisationId)) return false;
    if (search && !`${org?.name ?? ""} ${licence.plan} ${licence.status} ${licence.billingStatus}`.toLowerCase().includes(search)) return false;
    if (filters.licence && licence.status !== filters.licence) return false;
    if (filters.plan && licence.plan !== filters.plan) return false;
    return true;
  });
  return { organisations, licences };
}

function renderPlatformOrganisations(
  views: { organisations: EnterpriseOrganisation[]; licences: EnterpriseLicence[] },
  filters: { search: string; status: string; type: string; licence: string; plan: string },
  actions: {
    setSearch: (value: string) => void;
    setStatus: (value: string) => void;
    setType: (value: string) => void;
    setLicence: (value: string) => void;
    setPlan: (value: string) => void;
    reset: () => void;
  },
) {
  return (
    <div style={stackStyle}>
      <section style={gridStyle} aria-label="Enterprise portfolio metrics">
        <AdminMetricCard label="Organisations" value={String(views.organisations.length)} detail="Visible in Platform Administration" actionLabel="Open register" href="/admin/organisations" />
        <AdminMetricCard label="Licences" value={String(views.licences.length)} detail="Linked to listed organisations" actionLabel="Open register" href="/admin/licences" />
        <AdminMetricCard label="Purchased seats" value={String(views.licences.reduce((sum, licence) => sum + licence.purchasedSeats, 0))} detail="Across listed licences" />
        <AdminMetricCard label="Active seats" value={String(views.licences.reduce((sum, licence) => sum + licence.activeSeats, 0))} detail="Currently consuming entitlement" />
      </section>
      {renderPlatformFilterToolbar(filters, actions)}
      <section style={panelStyle}>
        <AdminDataTable
          caption="Platform enterprise organisations"
          description={<p style={mutedStyle}>Global organisation register. Select an organisation before managing licence, users, invitations, seats, or activity.</p>}
          columns={[
            { key: "organisation", header: "Organisation", render: (org) => <div className="lf-v52-organisation-identity"><BrandMark name={org.name} /><span><Link href={`/admin/organisations/${org.id}`}>{org.name}</Link><small>{org.registrationNumber ?? org.legalName}</small></span></div> },
            { key: "type", header: "Type", render: (org) => labelise(org.type) },
            { key: "status", header: "Status", render: (org) => <AdminStatusBadge status={org.status} /> },
            { key: "licence", header: "Licence", render: (org) => renderOrgLicenceSummary(org, views.licences) },
            { key: "admin", header: "Primary administrator", render: (org) => <>{org.nominatedAdminEmail ?? org.primaryContactEmail ?? "Not assigned"}<small>{org.nominatedAdminName ?? "Manage administrator from detail"}</small></> },
            { key: "risk", header: "Risk", render: (org) => <AdminStatusBadge status={org.risk} /> },
            { key: "actions", header: "Actions", render: (org) => renderOrganisationActions(org, views.licences) },
          ]}
          rows={views.organisations}
          getRowKey={(org) => org.id}
          emptyState={<AdminEmptyState title="No organisations found">No enterprise organisations match the current filters.</AdminEmptyState>}
        />
      </section>
    </div>
  );
}

function renderPlatformFilterToolbar(
  filters: { search: string; status: string; type: string; licence: string; plan: string },
  actions: {
    setSearch: (value: string) => void;
    setStatus: (value: string) => void;
    setType: (value: string) => void;
    setLicence: (value: string) => void;
    setPlan: (value: string) => void;
    reset: () => void;
  },
) {
  return (
    <section className="lf-admin-organisation-filters" style={compactFilterStyle} aria-label="Organisation filters">
      <label style={labelStyle}>Search
        <input value={filters.search} onChange={(event) => actions.setSearch(event.target.value)} placeholder="Organisation, contact or registration" />
      </label>
      <label style={labelStyle}>Status
        <select value={filters.status} onChange={(event) => actions.setStatus(event.target.value)}>
          <option value="">Any</option>
          <option value="active">Active</option>
          <option value="pending_setup">Pending setup</option>
          <option value="suspended">Suspended</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      <label style={labelStyle}>Organisation type
        <select value={filters.type} onChange={(event) => actions.setType(event.target.value)}>
          <option value="">Any</option>
          <option value="employer">Employer</option>
          <option value="law_firm">Law firm</option>
          <option value="wealth_manager">Wealth manager</option>
          <option value="insurer">Insurer</option>
          <option value="enterprise_reseller">Enterprise reseller</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label style={labelStyle}>Licence status
        <select value={filters.licence} onChange={(event) => actions.setLicence(event.target.value)}>
          <option value="">Any</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="cancelled">Cancelled</option>
          <option value="expired">Expired</option>
        </select>
      </label>
      <label style={labelStyle}>Plan
        <select value={filters.plan} onChange={(event) => actions.setPlan(event.target.value)}>
          <option value="">Any</option>
          <option value="starter">Starter</option>
          <option value="professional">Professional</option>
          <option value="enterprise">Enterprise</option>
          <option value="custom">Custom</option>
        </select>
      </label>
      <button type="button" style={secondaryButtonStyle} onClick={actions.reset}>Reset</button>
    </section>
  );
}

function renderPlatformOrganisationDetail(section: AdminControlPlaneSection, organisationId: string | null, portfolio: EnterprisePortfolio | null) {
  const org = portfolio?.organisations.find((item) => item.id === organisationId);
  if (!portfolio || !org) {
    return <AdminEmptyState title="Organisation unavailable">The selected organisation was not found or is outside your authorised scope.</AdminEmptyState>;
  }
  const licences = portfolio.licences.filter((licence) => licence.organisationId === org.id);
  const invitations = portfolio.invitations.filter((invitation) => invitation.organisationId === org.id);
  const memberships = portfolio.memberships.filter((membership) => membership.organisationId === org.id);
  const primaryLicence = licences[0] ?? null;
  return (
    <div style={stackStyle}>
      <section style={panelStyle}>
        <Link href="/admin/organisations" style={secondaryLinkStyle}>Back to organisations</Link>
        <div style={sectionHeaderStyle}>
          <div>
            <h2 style={h2Style}>{org.name}</h2>
            <p style={mutedStyle}>{labelise(org.type)} · {org.primaryContactEmail ?? "No primary contact"} · updated {formatDate(org.updatedAt)}</p>
          </div>
          <div style={actionRowStyle}>
            <AdminStatusBadge status={org.status} />
            <AdminStatusBadge status={org.risk} />
          </div>
        </div>
        <nav aria-label="Organisation sections" style={contextNavStyle}>
          <Link href={`/admin/organisations/${org.id}`}>Overview</Link>
          <Link href={`/admin/organisations/${org.id}/licences`}>Licence</Link>
          <Link href={`/admin/organisations/${org.id}/users`}>Users</Link>
          <Link href={`/admin/organisations/${org.id}/invitations`}>Invitations</Link>
          <Link href={`/admin/audit?resource=organisation:${org.id}`}>Activity</Link>
        </nav>
        <AdminContextHelp label="Platform context">You are inspecting an enterprise organisation from Platform Administration. This does not switch you into the enterprise customer workspace.</AdminContextHelp>
      </section>
      {section === "organisation-users" ? renderOrganisationMembers(memberships) : null}
      {section === "organisation-invitations" ? renderOrganisationInvitations(invitations) : null}
      {section === "organisation-licences" ? renderScopedLicences(licences, portfolio) : null}
      {section === "organisation-detail" ? (
        <>
          <section style={gridStyle}>
            <AdminMetricCard label="Licence plan" value={primaryLicence ? licenceLabel(primaryLicence) : "None"} detail={primaryLicence ? labelise(primaryLicence.status) : "No active licence configured"} actionLabel={primaryLicence ? "Open licence" : undefined} href={primaryLicence ? `/admin/organisations/${org.id}/licences/${primaryLicence.id}` : undefined} />
            <AdminMetricCard label="Purchased seats" value={String(licences.reduce((sum, licence) => sum + licence.purchasedSeats, 0))} detail="Across organisation licences" />
            <AdminMetricCard label="Active seats" value={String(licences.reduce((sum, licence) => sum + licence.activeSeats, 0))} detail="Current seat use" />
            <AdminMetricCard label="Pending invitations" value={String(invitations.filter((item) => ["sent", "scheduled", "delivered"].includes(item.status)).length)} detail="Organisation invitations" actionLabel="Open invitations" href={`/admin/organisations/${org.id}/invitations`} />
          </section>
          <section style={panelStyle}>
            <h2 style={h2Style}>Authorised actions</h2>
            <div style={actionRowStyle}>
              <button type="button" style={secondaryButtonStyle} disabled title="Platform edit form has not yet been promoted from the enterprise detail workflow.">Edit organisation unavailable</button>
              {primaryLicence ? <Link href={`/admin/organisations/${org.id}/licences/${primaryLicence.id}`} style={secondaryLinkStyle}>View licence</Link> : <button type="button" style={secondaryButtonStyle} disabled title="Licence creation remains in Enterprise Operations until the platform create form is promoted.">Add licence unavailable</button>}
              <button type="button" style={secondaryButtonStyle} disabled title="Platform administrator invitation for organisations remains a recorded workflow blocker.">Invite administrator unavailable</button>
              <Link href={`/admin/audit?resource=organisation:${org.id}`} style={secondaryLinkStyle}>View audit history</Link>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}

function renderPlatformLicences(views: { organisations: EnterpriseOrganisation[]; licences: EnterpriseLicence[] }) {
  return <PlatformLicences views={views} />;
}

const LICENCE_FILTERS: Array<{ key: "all" | "approval" | "active" | "renewing"; label: string; matches: (licence: EnterpriseLicence) => boolean }> = [
  { key: "all", label: "All", matches: () => true },
  { key: "approval", label: "Waiting for approval", matches: (licence) => /pending|draft|approval/i.test(licence.status) },
  { key: "active", label: "Active", matches: (licence) => licence.status === "active" },
  { key: "renewing", label: "Renewing soon", matches: (licence) => /due|soon|high|at_risk/i.test(String(licence.renewalRisk ?? "")) },
];

function PlatformLicences({ views }: { views: { organisations: EnterpriseOrganisation[]; licences: EnterpriseLicence[] } }) {
  const [filter, setFilter] = useState<"all" | "approval" | "active" | "renewing">("all");
  const portfolio = { organisations: views.organisations, licences: views.licences };
  const active = LICENCE_FILTERS.find((option) => option.key === filter) ?? LICENCE_FILTERS[0];
  return (
    <div style={stackStyle}>
      <AdminFilterChips label="Filter licences" value={filter} onChange={setFilter} options={LICENCE_FILTERS.map((option) => ({ key: option.key, label: option.label, count: views.licences.filter(option.matches).length }))} />
      <div className="lf-admin-table-card">
        <AdminDataTable
          caption="Licences"
          columns={[
            { key: "organisation", header: "Organisation", render: (licence) => orgLink(licence.organisationId, views.organisations) },
            { key: "plan", header: "Plan", render: (licence) => <><Link href={`/admin/licences/${licence.id}`}>{licenceLabel(licence)}</Link><small>{sentenceCaseStatus(licence.billingStatus)}</small></> },
            { key: "seats", header: "Seats", render: (licence) => <>{licence.activeSeats} of {licence.purchasedSeats}<small>{licence.availableSeats} available</small></> },
            { key: "renewal", header: "Renews", render: (licence) => formatDate(licence.renewalDate) },
            { key: "status", header: "Status", render: (licence) => <AdminStatusBadge status={licence.status} /> },
            { key: "actions", header: "", render: (licence) => renderLicenceActions(licence, portfolio) },
          ]}
          rows={views.licences.filter(active.matches)}
          getRowKey={(licence) => licence.id}
          emptyState={<AdminEmptyState icon="workspace_premium" title="No licences here">Licences appear here when an organisation buys seats.</AdminEmptyState>}
        />
      </div>
    </div>
  );
}

function renderPlatformLicenceDetail(licenceId: string | null, portfolio: EnterprisePortfolio | null) {
  const licence = portfolio?.licences.find((item) => item.id === licenceId);
  const org = licence ? portfolio?.organisations.find((item) => item.id === licence.organisationId) : null;
  if (!portfolio || !licence || !org) {
    return <AdminEmptyState title="Licence unavailable">The selected licence was not found or is outside your authorised scope.</AdminEmptyState>;
  }
  const memberships = portfolio.memberships.filter((item) => item.licenceId === licence.id);
  return (
    <div style={stackStyle}>
      <section style={panelStyle}>
        <Link href="/admin/licences" style={secondaryLinkStyle}>Back to licences</Link>
        <div style={sectionHeaderStyle}>
          <div>
            <h2 style={h2Style}>{licenceLabel(licence)}</h2>
            <p style={mutedStyle}>Linked to <Link href={`/admin/organisations/${org.id}`}>{org.name}</Link> · renewal {formatDate(licence.renewalDate)}</p>
          </div>
          <AdminStatusBadge status={licence.status} />
        </div>
      </section>
      <section style={gridStyle}>
        <AdminMetricCard label="Purchased seats" value={String(licence.purchasedSeats)} detail="Configured entitlement" />
        <AdminMetricCard label="Active seats" value={String(licence.activeSeats)} detail="Current usage" />
        <AdminMetricCard label="Available seats" value={String(licence.availableSeats)} detail={`${licence.invitedSeats} invited or reserved`} />
        <AdminMetricCard label="Billing status" value={labelise(licence.billingStatus)} detail="No private payment details shown" />
      </section>
      <section style={panelStyle}>
        <h2 style={h2Style}>Authorised actions</h2>
        <div style={actionRowStyle}>
          <button type="button" style={secondaryButtonStyle} disabled title="Platform licence edit form has not yet been promoted.">Edit licence unavailable</button>
          <Link href={`/admin/organisations/${org.id}`} style={secondaryLinkStyle}>View organisation</Link>
          <Link href={`/admin/organisations/${org.id}/users`} style={secondaryLinkStyle}>View users consuming seats</Link>
          <Link href={`/admin/audit?resource=licence:${licence.id}`} style={secondaryLinkStyle}>View audit history</Link>
        </div>
        <p style={mutedStyle}>Suspend, cancel, renewal, and seat-allocation changes remain available through the existing authorised licence detail action surface until the platform edit form is promoted.</p>
      </section>
      {renderOrganisationMembers(memberships)}
    </div>
  );
}

function renderOrganisationMembers(memberships: EnterpriseMembership[]) {
  return (
    <section style={panelStyle}>
      <AdminDataTable
        caption="Organisation users and seats"
        columns={[
          { key: "user", header: "User", render: (membership) => <>{membership.fullName ?? membership.email}<small>{membership.email}</small></> },
          { key: "role", header: "Role", render: (membership) => labelise(membership.organisationRole) },
          { key: "status", header: "Status", render: (membership) => <AdminStatusBadge status={membership.status} /> },
          { key: "onboarding", header: "Onboarding", render: (membership) => labelise(membership.onboardingStatus) },
          { key: "consent", header: "Consent", render: (membership) => <AdminStatusBadge status={membership.consentStatus} /> },
        ]}
        rows={memberships}
        getRowKey={(membership) => membership.id}
        emptyState={<AdminEmptyState title="No users found">No users are linked to this organisation in the current scope.</AdminEmptyState>}
      />
    </section>
  );
}

function renderOrganisationInvitations(invitations: EnterpriseInvitation[]) {
  return (
    <section style={panelStyle}>
      <AdminDataTable
        caption="Organisation invitations"
        columns={[
          { key: "recipient", header: "Recipient", render: (invitation) => <>{invitation.fullName ?? invitation.email}<small>{invitation.email}</small></> },
          { key: "type", header: "Type", render: (invitation) => labelise(invitation.invitationType) },
          { key: "role", header: "Role", render: (invitation) => labelise(invitation.roleTemplate) },
          { key: "status", header: "Status", render: (invitation) => <AdminStatusBadge status={invitation.status} /> },
          { key: "expiry", header: "Expiry", render: (invitation) => formatDate(invitation.expiresAt) },
        ]}
        rows={invitations}
        getRowKey={(invitation) => invitation.id}
        emptyState={<AdminEmptyState title="No invitations found">No invitations are linked to this organisation.</AdminEmptyState>}
      />
    </section>
  );
}

function renderScopedLicences(licences: EnterpriseLicence[], portfolio: EnterprisePortfolio) {
  return renderPlatformLicences({ organisations: portfolio.organisations, licences });
}

function renderOrgLicenceSummary(org: EnterpriseOrganisation, licences: EnterpriseLicence[]) {
  const orgLicences = licences.filter((licence) => licence.organisationId === org.id);
  const primary = orgLicences[0];
  if (!primary) return "No licence configured";
  return (
    <>
      <Link href={`/admin/organisations/${org.id}/licences/${primary.id}`}>{licenceLabel(primary)}</Link>
      <small>{primary.activeSeats}/{primary.purchasedSeats} active seats · renews {formatDate(primary.renewalDate)}</small>
    </>
  );
}

function renderOrganisationActions(org: EnterpriseOrganisation, licences: EnterpriseLicence[]) {
  const licence = licences.find((item) => item.organisationId === org.id);
  return (
    <div style={actionsCellStyle}>
      <Link href={`/admin/organisations/${org.id}`}>View organisation</Link>
      {licence ? <Link href={`/admin/organisations/${org.id}/licences/${licence.id}`}>View licence</Link> : <span title="No licence exists for this organisation yet.">No licence</span>}
      <Link href={`/admin/organisations/${org.id}/users`}>Users</Link>
      <Link href={`/admin/organisations/${org.id}/invitations`}>Invitations</Link>
    </div>
  );
}

function renderLicenceActions(licence: EnterpriseLicence, portfolio: { organisations: EnterpriseOrganisation[]; licences: EnterpriseLicence[] }) {
  // ADMIN_PARTNER: one trailing control per row; the organisation and its users are reached from the licence.
  const org = portfolio.organisations.find((item) => item.id === licence.organisationId);
  return <Link href={`/admin/licences/${licence.id}`} className="lf-admin-row-chevron" aria-label={`Open licence${org ? ` for ${org.name}` : ""}`}><Icon name="chevron_right" size={20} /></Link>;
}

function orgLink(organisationId: string, organisations: EnterpriseOrganisation[]) {
  const org = organisations.find((item) => item.id === organisationId);
  if (!org) return "Unknown organisation";
  return <Link href={`/admin/organisations/${org.id}`}>{org.name}</Link>;
}

function licenceLabel(licence: EnterpriseLicence) {
  return licence.plan === "custom" ? licence.customPlanName || "Custom licence" : `${labelise(licence.plan)} licence`;
}

function renderAdminUsers(
  admins: AdminUser[],
  invitations: AdminInvitation[],
  filter: string,
  setFilter: (value: "real-active" | "all" | "synthetic" | "inactive") => void,
  inviteForm: {
    email: string;
    fullName: string;
    roleTemplate: string;
    scopeType: string;
    expiryDays: number;
    requireMfa: boolean;
  },
  setInviteForm: (value: {
    email: string;
    fullName: string;
    roleTemplate: string;
    scopeType: string;
    expiryDays: number;
    requireMfa: boolean;
  }) => void,
  sendAdminInvitation: () => Promise<void>,
  inviteOpen: boolean,
  setInviteOpen: (value: boolean) => void,
  lifecycleForm: {
    adminUserId: string;
    action: string;
    role: string;
    reason: string;
    expectedUpdatedAt: string;
  },
  setLifecycleForm: (value: {
    adminUserId: string;
    action: string;
    role: string;
    reason: string;
    expectedUpdatedAt: string;
  }) => void,
  runAdminLifecycle: () => void,
  runAdminInvitationLifecycle: (invitationId: string, action: "resend_invitation" | "revoke_invitation") => Promise<void>,
  requestConfirmation: (input: Omit<AdminConfirmation, "onConfirm">, onConfirm: AdminConfirmation["onConfirm"]) => void,
  resourceId: string | null,
  lifecycleActionLoading: boolean,
) {
  const filtered = admins.filter((item) => {
    const synthetic = isSyntheticAdmin(item);
    if (filter === "synthetic") return synthetic;
    if (filter === "inactive") return item.status !== "active";
    if (filter === "real-active") return !synthetic && item.status === "active";
    return true;
  });
  const selected = resourceId ? admins.find((item) => item.id === resourceId) : null;
  if (resourceId) {
    return (
      <div style={stackStyle}>
        <section style={panelStyle}>
          <Link href="/admin/admin-users" style={secondaryLinkStyle}>Back to administrators</Link>
          {selected ? renderAdminDetail(selected) : <AdminEmptyState title="Administrator unavailable">The selected administrator was not found or is outside your authorised scope.</AdminEmptyState>}
        </section>
        {selected ? (
          <section style={panelStyle}>
            <h2 style={h2Style}>Permitted lifecycle actions</h2>
            <p style={mutedStyle}>Lifecycle mutations use the canonical admin-user API and remain subject to self-action, stale-state and last-super-admin safeguards.</p>
            <div style={formGridStyle}>
              <label>Action
                <select value={lifecycleForm.adminUserId === selected.id ? lifecycleForm.action : ""} onChange={(event) => setLifecycleForm({ ...lifecycleForm, adminUserId: selected.id, action: event.target.value, role: selected.role ?? lifecycleForm.role, expectedUpdatedAt: selected.updated_at })}>
                  <option value="">Select action</option>
                  <option value="activate">Reactivate access</option>
                  <option value="deactivate">Suspend access</option>
                  <option value="change_role">Edit role</option>
                </select>
              </label>
              <label>New role
                <select value={lifecycleForm.role} disabled={lifecycleForm.action !== "change_role" || lifecycleForm.adminUserId !== selected.id} onChange={(event) => setLifecycleForm({ ...lifecycleForm, role: event.target.value })}>
                  <option value="super_admin">Super administrator</option>
                  <option value="support_agent">Support agent</option>
                  <option value="probate_reviewer">Probate reviewer</option>
                  <option value="auditor">Auditor</option>
                  <option value="enterprise_admin">Enterprise administrator</option>
                </select>
              </label>
              <label>Reason
                <input value={lifecycleForm.adminUserId === selected.id ? lifecycleForm.reason : ""} onChange={(event) => setLifecycleForm({ ...lifecycleForm, adminUserId: selected.id, reason: event.target.value })} />
              </label>
            </div>
            <section style={permissionSummaryStyle}>
              <strong>Stale-update protection</strong>
              <span>This action will only apply if the administrator row still matches the currently loaded version from {formatDate(selected.updated_at)}.</span>
            </section>
            <button type="button" onClick={() => void runAdminLifecycle()} disabled={lifecycleActionLoading || lifecycleForm.adminUserId !== selected.id || !lifecycleForm.action || !lifecycleForm.reason.trim()} style={primaryButtonStyle}>{lifecycleActionLoading ? "Applying..." : "Confirm lifecycle action"}</button>
          </section>
        ) : null}
      </div>
    );
  }
  const adminFilters: Array<{ key: "real-active" | "inactive" | "synthetic" | "all"; label: string; count: number }> = [
    { key: "real-active", label: "Active", count: admins.filter((item) => !isSyntheticAdmin(item) && item.status === "active").length },
    { key: "inactive", label: "Suspended", count: admins.filter((item) => item.status !== "active").length },
    { key: "synthetic", label: "Test accounts", count: admins.filter(isSyntheticAdmin).length },
    { key: "all", label: "All", count: admins.length },
  ];
  return (
    <div style={stackStyle}>
      <AdminNote icon="shield_person">You can’t remove the last master admin or suspend your own account. Every role change needs a reason.</AdminNote>
      {inviteOpen ? (
        <section className="lf-admin-table-card lf-admin-form-card" aria-label="Invite administrator form">
          <h2>Invite administrator</h2>
          <div style={formGridStyle}>
            <label>Email address
              <input type="email" value={inviteForm.email} onChange={(event) => setInviteForm({ ...inviteForm, email: event.target.value })} required />
            </label>
            <label>Full name (optional)
              <input value={inviteForm.fullName} onChange={(event) => setInviteForm({ ...inviteForm, fullName: event.target.value })} />
            </label>
            <label>Role
              <select value={inviteForm.roleTemplate} onChange={(event) => setInviteForm({ ...inviteForm, roleTemplate: event.target.value })}>
                <option value="super_admin">Super administrator</option>
                <option value="support_agent">Support agent</option>
                <option value="probate_reviewer">Probate reviewer</option>
                <option value="auditor">Auditor</option>
                <option value="enterprise_admin">Enterprise administrator</option>
                <option value="read_only_operations">Read-only operations user</option>
              </select>
            </label>
            <label>What they can reach
              <select value={inviteForm.scopeType} onChange={(event) => setInviteForm({ ...inviteForm, scopeType: event.target.value })}>
                <option value="platform">Whole platform</option>
                <option value="organisation">One organisation</option>
                <option value="support_only">Support only</option>
                <option value="probate_only">Probate only</option>
                <option value="read_only">Read-only</option>
                <option value="time_limited">For a limited time</option>
              </select>
            </label>
            <label>Invitation lasts (days)
              <input type="number" min={1} max={90} value={inviteForm.expiryDays} onChange={(event) => setInviteForm({ ...inviteForm, expiryDays: Number(event.target.value) })} />
            </label>
            <label style={checkboxLineStyle}>
              <input type="checkbox" checked={inviteForm.requireMfa} onChange={(event) => setInviteForm({ ...inviteForm, requireMfa: event.target.checked })} />
              Require two-step verification
            </label>
          </div>
          <AdminNote><strong>Permission summary.</strong> {permissionSummaryForRole(inviteForm.roleTemplate)}</AdminNote>
          <div style={actionRowStyle}>
            <button type="button" onClick={() => void sendAdminInvitation()} style={primaryButtonStyle}>Review and send invitation</button>
            <button type="button" onClick={() => setInviteOpen(false)} className="lf-admin-row-button">Cancel</button>
          </div>
        </section>
      ) : null}
      <AdminFilterChips label="Filter administrators" value={filter as "real-active" | "inactive" | "synthetic" | "all"} onChange={setFilter} options={adminFilters} />
      <div className="lf-admin-table-card">
        <AdminDataTable
          caption="Admin users"
          columns={[
            { key: "name", header: "Name", render: (item) => <><span className="lf-admin-cell-title">{item.display_name || item.email_normalized}</span><small>{item.email_normalized}{isSyntheticAdmin(item) ? " · Synthetic staging admin" : ""}</small></> },
            { key: "role", header: "Role", render: (item) => formatRoleLabel(item.role, item.is_master) },
            { key: "status", header: "Status", render: (item) => <AdminStatusBadge status={item.status} /> },
            { key: "created", header: "Added", render: (item) => formatDate(item.created_at) },
            { key: "open", header: "", render: (item) => <Link className="lf-admin-row-chevron" href={`/admin/admin-users/${item.id}`} aria-label={`Open ${item.display_name || item.email_normalized}`}><Icon name="chevron_right" size={20} /></Link> },
          ]}
          rows={filtered}
          getRowKey={(item) => item.id}
          emptyState={<AdminEmptyState icon="admin_panel_settings" title="No administrators here">No administrators match this filter.</AdminEmptyState>}
        />
      </div>
      <div className="lf-admin-table-card">
        <h2>Administrator invitations</h2>
        <AdminDataTable
          caption="Administrator invitations"
          columns={[
            { key: "recipient", header: "Recipient", render: (item) => <><span className="lf-admin-cell-title">{item.full_name || item.email_normalized}</span><small>{item.email_normalized}</small></> },
            { key: "role", header: "Role", render: (item) => formatRoleLabel(item.role_template, item.role_template === "super_admin") },
            { key: "status", header: "Status", render: (item) => <AdminStatusBadge status={item.status} /> },
            { key: "mfa", header: "Two-step verification", render: (item) => item.require_mfa ? "Required" : "Not required" },
            { key: "expires", header: "Expires", render: (item) => formatDate(item.expires_at) },
            { key: "actions", header: "", render: (item) => ["draft", "pending", "sent", "delivered", "failed"].includes(item.status) ? (
              <div style={actionsCellStyle}>
                <button type="button" className="lf-admin-row-button" onClick={() => void runAdminInvitationLifecycle(item.id, "resend_invitation")}>Resend</button>
                <button type="button" className="lf-admin-row-button" onClick={() => requestConfirmation({ title: "Revoke admin invitation", message: "The recipient will not become active and no authentication account will be deleted.", confirmLabel: "Revoke invitation" }, () => runAdminInvitationLifecycle(item.id, "revoke_invitation"))}>Revoke</button>
              </div>
            ) : null },
          ]}
          rows={invitations}
          getRowKey={(item) => item.id}
          emptyState={<AdminEmptyState icon="forward_to_inbox" title="No administrator invitations">Invitations you send appear here until they’re accepted.</AdminEmptyState>}
        />
      </div>
    </div>
  );
}

function permissionSummaryForRole(role: string) {
  if (role === "super_admin") return "Full platform administration, admin invitations, lifecycle actions, audit, enterprise management, probate and support.";
  if (role === "enterprise_admin") return "Enterprise organisations, licences, invitations, consent-aware reporting and governed export requests.";
  if (role === "probate_reviewer") return "Probate and verification queues with decision permissions; no enterprise licence management.";
  if (role === "auditor") return "Read-only audit and reporting review; no user mutation.";
  if (role === "read_only_operations") return "Read-only operational review only. Mutation actions stay blocked.";
  return "Support user lookup, invitations and support queues. Probate approval and enterprise licence management stay blocked.";
}

function renderAdminDetail(item: AdminUser) {
  return (
    <section className="lf-admin-table-card" aria-label="Administrator details">
      <header className="lf-admin-detail-head" style={{ padding: "16px 18px 0" }}>
        <div><h2>{item.display_name || item.email_normalized}</h2><p>{item.email_normalized}</p></div>
        <AdminStatusBadge status={item.status} />
      </header>
      <dl className="lf-admin-keyvalues">
        <div><dt>Role</dt><dd>{formatRoleLabel(item.role, item.is_master)}</dd></div>
        <div><dt>Account type</dt><dd>{isSyntheticAdmin(item) ? "Test account" : "Staff account"}</dd></div>
        <div><dt>Added</dt><dd>{formatDate(item.created_at)}</dd></div>
        <div><dt>Last changed</dt><dd>{formatDate(item.updated_at)}</dd></div>
      </dl>
    </section>
  );
}

function renderUsers(
  query: string,
  setQuery: (value: string) => void,
  results: LookupUser[],
  runLookup: (query?: string) => Promise<void>,
  resourceId: string | null,
  detail: UserOperationalDetail | null,
  detailLoading: boolean,
  showingNewest = false,
  newThisWeek: number | null = null,
  includeTests = false,
  setIncludeTests: (value: boolean) => void = () => undefined,
  loading = false,
  supportFetch: ((input: string, init?: RequestInit) => Promise<Response>) | null = null,
  segment: { key: string; title: string; total: number } | null = null,
) {
  return (
    <div style={stackStyle}>
      {segment && !resourceId ? (
        <p className="lf-admin-segment" role="status">
          <span><strong>{segment.title}</strong> · {segment.total.toLocaleString("en-GB")} {segment.total === 1 ? "customer" : "customers"}{segment.total > 50 ? " (newest 50 shown)" : ""}{includeTests ? "" : " · test accounts hidden"}</span>
          <button type="button" className="lf-admin-row-button" onClick={() => { window.history.replaceState(null, "", "/admin/users"); void runLookup(""); }}>Show all customers</button>
        </p>
      ) : null}
      <form className="lf-admin-toolbar lf-admin-toolbar--search" role="search" onSubmit={(event) => { event.preventDefault(); void runLookup(); }}>
        <label className="lf-admin-search"><Icon name="search" size={18} /><span className="lf-visually-hidden">Search customers</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by email or name" />
        </label>
        <button type="submit" className="lf-admin-row-button">Search</button>
        <button type="button" className="lf-admin-row-button" aria-label="Refresh" onClick={() => void runLookup()}><Icon name="refresh" size={18} />&nbsp;Refresh</button>
      </form>
      {resourceId ? renderUserOperationalDetail(detail, detailLoading, resourceId, supportFetch) : null}
      {showingNewest && !resourceId ? (
        // The Vault's summary card (owner, 10 Dec 2026): what this list is, then the cards.
        <section className="lf-admin-home-summary lf-admin-list-summary" role="status">
          <strong>Newest accounts first</strong>
          <small>{newThisWeek === null ? "Search by email or name to find anyone." : `${newThisWeek} new in the last 7 days${includeTests ? "" : " · test accounts hidden"}. Search to find anyone else.`}</small>
          <label className="lf-admin-test-toggle"><input type="checkbox" checked={includeTests} onChange={(event) => setIncludeTests(event.target.checked)} /> Show test accounts</label>
        </section>
      ) : null}
      {loading && !results.length && !resourceId ? <p className="lf-admin-muted" role="status">Loading accounts…</p> : null}
      {(resourceId || loading) && !results.length ? null : <div className="lf-admin-table-card">
        <AdminDataTable
          caption={showingNewest ? "Newest customer accounts" : "Customer users"}
          columns={[
            { key: "user", header: "Customer", render: (item) => <><span className="lf-admin-cell-title">{item.displayName}</span><small>{item.email ?? "No email"}</small></> },
            { key: "joined", header: "How they joined", render: (item) => <AdminAccountTags origin={item.origin} isTest={item.isTest} /> },
            { key: "signed-up", header: "Signed up", render: (item) => item.createdAt ? formatDate(item.createdAt) : "Unknown" },
            { key: "last-sign-in", header: "Last sign-in", render: (item) => item.lastSignInAt ? formatDate(item.lastSignInAt) : "Never" },
            { key: "plan", header: "Plan", render: (item) => <AdminStatusBadge status={item.commercial.planStatus} label={sentenceCaseStatus(item.commercial.accountPlan)} /> },
            { key: "open", header: "", render: (item) => <Link className="lf-admin-row-chevron" href={`/admin/users/${encodeURIComponent(item.userId)}`} prefetch={false} aria-label={`Open ${item.displayName}`}><Icon name="chevron_right" size={20} /></Link> },
          ]}
          rows={results}
          getRowKey={(item) => item.userId}
          emptyState={showingNewest
            ? <AdminEmptyState icon="person_search" title="No customer accounts yet">New accounts appear here, newest first.</AdminEmptyState>
            : <AdminEmptyState icon="person_search" title="No customers found">Try another email address or name. Results show account details only.</AdminEmptyState>}
        />
      </div>}
    </div>
  );
}

function renderUserOperationalDetail(detail: UserOperationalDetail | null, loading: boolean, userId: string, supportFetch: ((input: string, init?: RequestInit) => Promise<Response>) | null = null) {
  if (loading) return <section className="lf-admin-table-card lf-admin-form-card" aria-live="polite"><h2>Loading customer</h2><p className="lf-admin-muted">Getting account details…</p></section>;
  if (!detail) return <AdminEmptyState icon="person_search" title="Customer not found">No account details are available for <code>{userId.slice(0, 8)}</code>. Search again, or check the account exists.</AdminEmptyState>;
  return (
    <div className="lf-admin-detail">
      <header className="lf-admin-detail-head">
        <div>
          <h2>{detail.displayName}</h2>
          <p>{detail.email || "No email recorded"} · joined {formatDate(detail.createdAt)} · last signed in {detail.lastSignInAt ? formatDate(detail.lastSignInAt) : "never"}</p>
          <AdminAccountTags origin={detail.origin} isTest={detail.isTest} />
          <a href={`/admin/audit?resource=${userId}`} className="lf-admin-history-link">View history for this customer</a>
        </div>
        <AdminStatusBadge status={detail.commercial.planStatus} label={sentenceCaseStatus(detail.commercial.accountPlan)} />
      </header>
      {/* Privacy-bounded account summary: Secure notes, document contents, storage paths and recovery data are not exposed. */}
      <AdminNote icon="shield_lock">Select a count to see details. Record names, values, documents, notes, recovery details and the names of the people a customer adds are never shown in admin.</AdminNote>
      <AdminAccountSummary detail={detail} />
      {supportFetch && detail.support ? <SupportActionsPanel key={detail.userId} userId={detail.userId} emailConfirmed={detail.support.emailConfirmed} deliverable={detail.support.deliverable} authFetch={supportFetch} /> : null}
      <div className="lf-admin-detail-pair">
          <section className="lf-admin-table-card lf-admin-form-card" aria-label="Organisation context">
            <h2>Organisation</h2>
            {detail.organisations.length ? detail.organisations.map((organisation) => <p key={organisation.id} className="lf-admin-muted"><Link href={`/admin/organisations/${organisation.id}`} prefetch={false}>{organisation.name}</Link> · {labelise(organisation.role).toLowerCase()} · {labelise(organisation.status).toLowerCase()}</p>) : <p className="lf-admin-muted">Personal account, not part of an organisation.</p>}
          </section>
          {/* Opens in place, like the Vault's summary sections (owner, 10 Dec 2026). */}
          <details className="lf-admin-table-card lf-admin-form-card lf-admin-fold" aria-label="Unavailable actions">
            <summary><h2>Not available in admin</h2><Icon name="expand_more" size={20} /></summary>
            <ul className="lf-admin-plain-list">
              {detail.unavailableActions.map((item) => <li key={item.action}><strong>{sentenceCaseStatus(item.action)}</strong><small>{item.reason}</small></li>)}
            </ul>
          </details>
      </div>
      <Link className="lf-admin-row-button" href="/admin/audit" prefetch={false}>Open audit history</Link>
    </div>
  );
}

function renderSupport(
  section: AdminControlPlaneSection,
  support: SupportSnapshot | null,
  detail: SupportInvitationDetail | null,
  detailLoading: boolean,
  actionLoading: string,
  loadDetail: (invitationId: string) => Promise<void>,
  runAction: (invitationId: string, action: "resend" | "revoke") => Promise<void>,
  createCase: (invitationId: string) => Promise<void>,
  runCaseAction: (invitationId: string, action: "assign_to_me" | "escalate" | "resolve" | "close" | "reopen", resolutionCode?: string) => Promise<void>,
  addCaseNote: (invitationId: string, note: string) => Promise<void>,
  capabilities: string[],
  enterprisePortfolio: EnterprisePortfolio | null,
  enterpriseInvitationActionLoading: string,
  runEnterpriseInvitationAction: (invitationId: string, action: "resend" | "revoke") => Promise<void>,
) {
  const title = section === "invitations" ? "Invitation issues" : section === "access" ? "Linked-access issues" : "Support issues";
  const canManageSupport = capabilities.includes("support:manage");
  const counts = support?.counts;
  const statItems = section === "invitations"
    ? [
      { label: "Waiting for recipient", value: counts?.pendingInvitations ?? "–" },
      { label: "Saved, not sent", value: counts?.readyToSendInvitations ?? "–" },
      { label: "Organisation invitations", value: enterprisePortfolio?.invitations.length ?? "–" },
      { label: "Need follow-up", value: counts?.invitationIssues ?? "–" },
    ]
    : [
      { label: "Invitation problems", value: counts?.invitationIssues ?? "–" },
      { label: "Saved, not sent", value: counts?.readyToSendInvitations ?? "–" },
      { label: "Verification hand-offs", value: counts?.verificationAwaitingReview ?? "–" },
      { label: "Active linked accounts", value: counts?.linkedAccountsActive ?? "–" },
    ];
  return (
    <div style={stackStyle}>
      <AdminStatStrip label={title} items={statItems} />
      <div className="lf-admin-table-card">
        {section === "invitations" ? <h2>Trusted people</h2> : null}
        <AdminDataTable
          caption={`${title} table`}
          columns={[
            { key: "contact", header: "Person", render: (item) => inviteeHiddenFor(item)
              ? <><span className="lf-admin-cell-title">{labelise(item.assignedRole)}</span><small>No account yet · name hidden</small></>
              : <><span className="lf-admin-cell-title">{item.contactName || item.contactEmail || "Unknown person"}</span><small>{item.contactEmail || "No email recorded"} · {labelise(item.assignedRole)}</small></> },
            { key: "owner", header: "Vault owner", render: (item) => item.ownerName },
            { key: "issue", header: "Problem", render: (item) => <>{item.issueLabel}<small>{getSupportNextStep(item.invitationStatus ?? "", item.activationStatus ?? "")}</small></> },
            { key: "status", header: "Status", render: (item) => <AdminStatusBadge status={item.invitationStatus ?? item.activationStatus ?? "invited"} /> },
            { key: "actions", header: "", render: (item) => (
              <div style={actionsCellStyle}>
                {canManageSupport && item.invitationStatus !== "revoked" && item.invitationStatus !== "accepted" ? (
                  <button type="button" className="lf-admin-row-button" onClick={() => void runAction(item.invitationId, "resend")} disabled={actionLoading === `${item.invitationId}:resend`}>
                    {actionLoading === `${item.invitationId}:resend` ? "Sending…" : item.sentAt ? "Resend" : "Send"}
                  </button>
                ) : null}
                <button type="button" className="lf-admin-row-chevron" onClick={() => void loadDetail(item.invitationId)} disabled={detailLoading} aria-label={`Open case for ${inviteeHiddenFor(item) ? labelise(item.assignedRole).toLowerCase() : item.contactName || item.contactEmail || "this person"}`}><Icon name="chevron_right" size={20} /></button>
              </div>
            ) },
          ]}
          rows={support?.issues ?? []}
          getRowKey={(item) => item.invitationId}
          emptyState={support ? <AdminEmptyState icon={section === "invitations" ? "forward_to_inbox" : "support_agent"} title={section === "invitations" ? "No invitation problems" : "No support issues"}>Each issue appears here with a suggested next step, such as resending an invitation or restarting an identity check.</AdminEmptyState> : <AdminEmptyState title="Support unavailable">Support isn’t available for your role.</AdminEmptyState>}
        />
      </div>
      {section === "invitations" ? renderPlatformInvitationRegister(enterprisePortfolio, capabilities, enterpriseInvitationActionLoading, runEnterpriseInvitationAction) : null}
      {detail || detailLoading ? (
        <section style={panelStyle} aria-live="polite">
          {detailLoading ? <p style={mutedStyle}>Loading invitation…</p> : null}
          {detail ? renderSupportInvitationDetail(detail, canManageSupport, actionLoading, runAction, createCase, runCaseAction, addCaseNote) : null}
        </section>
      ) : null}
    </div>
  );
}

function renderPlatformInvitationRegister(
  portfolio: EnterprisePortfolio | null,
  capabilities: string[],
  actionLoading: string,
  runAction: (invitationId: string, action: "resend" | "revoke") => Promise<void>,
) {
  const invitations = portfolio?.invitations ?? [];
  const organisations = portfolio?.organisations ?? [];
  const canManage = capabilities.includes("enterprise.invitation.manage");
  return (
    <div className="lf-admin-table-card" aria-labelledby="platform-invitation-register-title">
      <h2 id="platform-invitation-register-title">Organisations and administrators</h2>
      <p className="lf-admin-table-card-note">Invitation links and identity evidence are never shown.</p>
      <AdminDataTable
        caption="Organisation invitations"
        columns={[
          { key: "recipient", header: "Recipient", render: (item) => <><span className="lf-admin-cell-title">{item.fullName || item.email}</span><small>{item.email}</small></> },
          { key: "type", header: "Type", render: (item) => sentenceCaseStatus(item.roleTemplate) },
          { key: "organisation", header: "Organisation", render: (item) => { const organisation = organisations.find((candidate) => candidate.id === item.organisationId); return organisation ? <Link href={`/admin/organisations/${organisation.id}`} prefetch={false}>{organisation.name}</Link> : "–"; } },
          { key: "status", header: "Status", render: (item) => <><AdminStatusBadge status={item.status} />{item.acceptedAt ? <small>Accepted {formatDate(item.acceptedAt)}</small> : item.sentAt ? <small>Sent {formatDate(item.sentAt)}</small> : null}</> },
          { key: "created", header: "Created", render: (item) => formatDate(item.createdAt ?? "") },
          { key: "actions", header: "", render: (item) => {
            const terminal = ["accepted", "expired", "revoked"].includes(item.status);
            if (!canManage || terminal) return null;
            return (
              <div style={actionsCellStyle}>
                <button type="button" className="lf-admin-row-button" aria-label={`Resend invitation to ${item.email}`} onClick={() => void runAction(item.id, "resend")} disabled={actionLoading === `${item.id}:resend`}>
                  {actionLoading === `${item.id}:resend` ? "Sending…" : "Resend"}
                </button>
                <button type="button" className="lf-admin-row-button" aria-label={`Revoke invitation for ${item.email}`} onClick={() => void runAction(item.id, "revoke")} disabled={actionLoading === `${item.id}:revoke`}>
                  {actionLoading === `${item.id}:revoke` ? "Revoking…" : "Revoke"}
                </button>
              </div>
            );
          } },
        ]}
        rows={invitations}
        getRowKey={(item) => item.id}
        emptyState={<AdminEmptyState icon="forward_to_inbox" title="No organisation invitations">Invitations to organisation admins and team members appear here.</AdminEmptyState>}
      />
    </div>
  );
}

function renderSupportInvitationDetail(
  detail: SupportInvitationDetail,
  canManageSupport: boolean,
  actionLoading: string,
  runAction: (invitationId: string, action: "resend" | "revoke") => Promise<void>,
  createCase: (invitationId: string) => Promise<void>,
  runCaseAction: (invitationId: string, action: "assign_to_me" | "escalate" | "resolve" | "close" | "reopen", resolutionCode?: string) => Promise<void>,
  addCaseNote: (invitationId: string, note: string) => Promise<void>,
) {
  const invitation = detail.invitation;
  const operationsCase = detail.case;
  return (
    <div style={stackStyle}>
      <div style={caseHeaderStyle}>
        <div>
          <p style={eyebrowStyle}>Access Operations</p>
          <h2 style={h2Style}>{operationsCase ? `Case ${operationsCase.id.slice(0, 8)}` : "Access issue"}</h2>
          <p style={mutedStyle}>{inviteeHiddenFor(invitation) ? `${labelise(invitation.assignedRole)} (no account yet)` : invitation.contactName || invitation.contactEmail || "Contact invitation"} · {invitation.ownerName}</p>
        </div>
        <div style={actionRowStyle}>
          {operationsCase ? <AdminStatusBadge status={operationsCase.status} /> : <AdminStatusBadge status={invitation.invitationStatus} />}
          {operationsCase ? <AdminStatusBadge status={operationsCase.priority} /> : null}
        </div>
      </div>
      {operationsCase ? <div style={caseActionBarStyle}>
        {canManageSupport && operationsCase.status !== "closed" ? <button type="button" style={secondaryButtonStyle} onClick={() => void runCaseAction(invitation.id, "assign_to_me")} disabled={actionLoading === `${invitation.id}:assign_to_me`}>{actionLoading === `${invitation.id}:assign_to_me` ? "Assigning..." : "Assign to me"}</button> : null}
        {canManageSupport && (operationsCase.status === "open" || operationsCase.status === "needs_attention" || operationsCase.status === "escalated") ? <ResolveCaseDialog loading={actionLoading === `${invitation.id}:resolve`} onResolve={(value) => void runCaseAction(invitation.id, "resolve", value)} /> : null}
        {canManageSupport && operationsCase.status !== "closed" && operationsCase.status !== "escalated" ? <button type="button" style={secondaryButtonStyle} onClick={() => void runCaseAction(invitation.id, "escalate")} disabled={actionLoading === `${invitation.id}:escalate`}>More actions: Escalate</button> : null}
        {canManageSupport && operationsCase.status === "resolved" ? <button type="button" style={secondaryButtonStyle} onClick={() => void runCaseAction(invitation.id, "close")} disabled={actionLoading === `${invitation.id}:close`}>Close case</button> : null}
        {canManageSupport && operationsCase.status === "closed" ? <button type="button" style={secondaryButtonStyle} onClick={() => void runCaseAction(invitation.id, "reopen")} disabled={actionLoading === `${invitation.id}:reopen`}>Reopen case</button> : null}
      </div> : null}
      {!operationsCase ? <section style={emptyCaseStyle}>
        <div><h3 style={h3Style}>No operations case opened</h3><p style={mutedStyle}>Open a support case to assign ownership and record the next step. This does not alter access, verification or invitation security state.</p></div>
        {canManageSupport ? <button type="button" style={primaryButtonStyle} onClick={() => void createCase(invitation.id)} disabled={actionLoading === `${invitation.id}:create_case`}>{actionLoading === `${invitation.id}:create_case` ? "Opening..." : "Open operations case"}</button> : <span style={mutedInlineStyle}>Read-only for this administrator role.</span>}
      </section> : null}
      <div style={twoColumnDetailStyle}>
      <section style={contextPanelStyle}>
        <h3 style={h3Style}>Security state <InfoTip label="Access state information" tone="security" message="This is the security decision and cannot be manually edited by Platform administrators." /></h3>
        <p style={mutedStyle}>Read only. Support-case actions never grant or remove vault authority.</p>
        <div style={compactDetailGridStyle}>
          <Detail label="Recipient" value={inviteeHiddenFor(invitation) ? "Hidden until they create an account" : invitation.contactEmail || "No email recorded"} />
          <Detail label="Owner" value={invitation.ownerEmail ? `${invitation.ownerName} (${invitation.ownerEmail})` : invitation.ownerName} />
          <Detail label="Role" value={invitation.assignedRole.replace(/_/g, " ")} />
          <Detail label="Invitation" value={labelise(invitation.invitationStatus)} />
          <Detail label="Access" value={labelise(invitation.activationStatus)} />
          <Detail label="Verification" value={invitation.linkedAccountUserId ? "Linked account" : "Not linked"} />
          <Detail label="Accepted" value={formatDate(invitation.acceptedAt)} />
          <Detail label="Revoked" value={formatDate(invitation.revokedAt)} />
        </div>
      </section>
      <section style={contextPanelStyle}>
        <h3 style={h3Style}>Operations case <InfoTip label="Operations case information" message="This tracks support activity. It does not grant or remove vault authority." /></h3>
        {operationsCase ? <>
          <div style={compactDetailGridStyle}>
            <Detail label="Status" value={labelise(operationsCase.status)} />
            <Detail label="Priority" value={labelise(operationsCase.priority)} />
            <Detail label="Assigned to" value={operationsCase.assignedAdminUserId ? "Assigned administrator" : "Unassigned"} />
            <Detail label="Created" value={formatDate(operationsCase.createdAt)} />
            <Detail label="Updated" value={formatDate(operationsCase.updatedAt)} />
            <Detail label="Resolved" value={formatDate(operationsCase.resolvedAt)} />
            <Detail label="Closed" value={formatDate(operationsCase.closedAt)} />
          </div>
          <p style={mutedStyle}>{operationsCase.resolutionCode ? `Outcome: ${operationsCase.resolutionCode}` : "Choose an outcome after reviewing the issue."}</p>
        </> : <p style={mutedStyle}>Open the case to begin operational follow-up.</p>}
      </section>
      </div>
      {operationsCase ? <section style={contextPanelStyle}>
        <SupportNotes notes={operationsCase.notes} canManage={canManageSupport} loading={actionLoading === `${invitation.id}:add_note`} onSave={(note) => addCaseNote(invitation.id, note)} />
      </section> : null}
      <section style={contextPanelStyle}>
        <h3 style={h3Style}>Issue and next step</h3>
        <p><strong>Reason</strong><br />{invitation.issueLabel || "Reason unavailable - review lifecycle events."}</p>
        <p><strong>Operational status</strong><br />{labelise(getSupportOperationalState(invitation.invitationStatus, invitation.activationStatus))}</p>
        <p style={mutedStyle}>{getSupportNextStep(invitation.invitationStatus, invitation.activationStatus)}</p>
        {getSupportOperationalState(invitation.invitationStatus, invitation.activationStatus) === "verification_required" ? <Link href="/admin/verification" prefetch={false}>Open verification review queue</Link> : null}
      </section>
      <section style={contextPanelStyle}>
        <h3 style={h3Style}>Permitted invitation actions</h3>
        <div style={rowStyle}>
          {canManageSupport && invitation.availableActions.includes("resend") ? (
            <button type="button" onClick={() => void runAction(invitation.id, "resend")} disabled={actionLoading === `${invitation.id}:resend`} style={primaryButtonStyle}>
              {actionLoading === `${invitation.id}:resend` ? "Sending..." : invitation.sentAt ? "Resend invitation" : "Send invitation"}
            </button>
          ) : null}
          {canManageSupport && invitation.availableActions.includes("revoke") ? (
            <button type="button" onClick={() => void runAction(invitation.id, "revoke")} disabled={actionLoading === `${invitation.id}:revoke`} style={dangerButtonStyle}>
              {actionLoading === `${invitation.id}:revoke` ? "Revoking..." : "Revoke invitation"}
            </button>
          ) : null}
          {!canManageSupport ? <span style={mutedInlineStyle}>You can inspect this invitation but cannot mutate it.</span> : null}
          {canManageSupport && invitation.availableActions.length === 0 ? <span style={mutedInlineStyle}>This access record is terminal or has no invitation mutation available. Its security history cannot be reopened or manually activated. Use the lifecycle above and the canonical Contacts or verification workflow for the next supported step.</span> : null}
        </div>
      </section>
      <section style={contextPanelStyle}>
        <h3 style={h3Style}>Lifecycle events</h3>
        {detail.events.length ? (
          <ul style={eventListStyle}>
            {detail.events.map((event) => (
              <li key={event.id}>
                <strong>{event.eventType.replace(/_/g, " ")}</strong>
                <span>{formatDate(event.createdAt)}</span>
                <small>{formatEventPayload(event.payload)}</small>
              </li>
            ))}
          </ul>
        ) : <p style={mutedStyle}>No invitation events have been recorded.</p>}
      </section>
    </div>
  );
}

function AdminConfirmationDialog({
  confirmation,
  onCancel,
  onConfirm,
}: {
  confirmation: AdminConfirmation;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dialogRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div style={modalBackdropStyle} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="admin-confirmation-title" tabIndex={-1} style={modalStyle}>
        <h2 id="admin-confirmation-title" style={h2Style}>{confirmation.title}</h2>
        <p style={mutedStyle}>{confirmation.message}</p>
        <div style={actionRowStyle}>
          <button type="button" style={secondaryButtonStyle} onClick={onCancel}>Cancel</button>
          <button type="button" style={confirmation.confirmLabel.toLowerCase().includes("revoke") ? dangerButtonStyle : primaryButtonStyle} onClick={onConfirm}>{confirmation.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

function ResolveCaseDialog({ loading, onResolve }: { loading: boolean; onResolve: (resolutionCode: string) => void }) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState("Security denial confirmed");
  const [note, setNote] = useState("");
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  function submit(event: FormEvent) {
    event.preventDefault();
    onResolve(note.trim() ? `${outcome}: ${note.trim()}` : outcome);
    setOpen(false);
    setNote("");
  }

  return <>
    <button type="button" style={primaryButtonStyle} onClick={() => setOpen(true)} disabled={loading}>{loading ? "Resolving..." : "Resolve case"}</button>
    {open ? <div style={modalBackdropStyle} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="resolve-case-title" tabIndex={-1} style={modalStyle}>
        <h2 id="resolve-case-title" style={h2Style}>Resolve case</h2>
        <p style={mutedStyle}>Resolving this support case does not change the underlying access decision.</p>
        <form onSubmit={submit} style={formGridStyle}>
          <label style={labelStyle}>Outcome
            <select value={outcome} onChange={(event) => setOutcome(event.target.value)}>
              <option>Security denial confirmed</option>
              <option>Verification completed</option>
              <option>Replacement workflow required</option>
              <option>User no longer requires access</option>
              <option>Duplicate request</option>
            </select>
          </label>
          <label style={labelStyle}>Resolution note
            <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} placeholder="Add operational context (optional)" />
          </label>
          <div style={actionRowStyle}><button type="button" style={secondaryButtonStyle} onClick={() => setOpen(false)}>Cancel</button><button type="submit" style={primaryButtonStyle} disabled={loading}>Resolve case</button></div>
        </form>
      </div>
    </div> : null}
  </>;
}

function SupportNotes({ notes, canManage, loading, onSave }: { notes: Array<{ id: string; note: string; createdAt: string }>; canManage: boolean; loading: boolean; onSave: (note: string) => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setNote("");
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);
  return <>
    <div style={sectionHeaderStyle}><div><h3 style={h3Style}>Notes</h3><p style={mutedStyle}>Compact operational history. Previous notes cannot be edited.</p></div>{canManage ? <button type="button" style={secondaryButtonStyle} onClick={() => setOpen(true)}>Add note</button> : null}</div>
    {open ? <div style={noteComposerStyle} role="dialog" aria-label="Add support note">
      <p style={mutedStyle}>Do not enter Personal Vault contents, financial information, identity-document details or biometric information.</p>
      <textarea autoFocus value={note} onChange={(event) => setNote(event.target.value)} placeholder="Add a support note" maxLength={4000} rows={3} aria-label="Support note" />
      <div style={actionRowStyle}><button type="button" style={secondaryButtonStyle} onClick={() => { setOpen(false); setNote(""); }}>Cancel</button><button type="button" style={primaryButtonStyle} onClick={() => { onSave(note.trim()); setOpen(false); setNote(""); }} disabled={!note.trim() || loading}>{loading ? "Saving..." : "Save note"}</button></div>
    </div> : null}
    {notes.length ? <ul style={eventListStyle}>{notes.map((item) => <li key={item.id}><strong>{formatDate(item.createdAt)}</strong><span>Platform administrator</span><small>{item.note}</small></li>)}</ul> : <p style={mutedStyle}>No notes yet.</p>}
  </>;
}

function renderVerification(
  queue: VerificationItem[],
  resourceId: string | null,
  capabilities: string[],
  actionLoading: string,
  reviewNote: string,
  setReviewNote: (value: string) => void,
  runAction: (requestId: string, action: "retry" | "assign_to_me" | "assign" | "add_note", assigneeUserId?: string) => Promise<void>,
  loadAssignees: () => Promise<Array<{ userId: string; name: string }>>,
) {
  const selected = resourceId ? queue.find((item) => item.id === resourceId) : null;
  const canReview = capabilities.includes("verification:review");
  return (
    <div style={stackStyle}>
      {selected ? (
        <div className="lf-admin-detail">
          <header className="lf-admin-detail-head">
            <div>
              <h2>{selected.ownerName}</h2>
              <p>Reference <code>{selected.id.slice(0, 8)}</code> · {labelise(selected.purpose ?? selected.requestType)} · started {formatDate(selected.submittedAt)}</p>
            </div>
            <AdminStatusBadge status={selected.requestStatus} />
          </header>
          <div className="lf-admin-detail-grid">
            <div className="lf-admin-detail-main">
              <section className="lf-admin-table-card" aria-labelledby="verification-checks-title">
                <h2 id="verification-checks-title">Checks</h2>
                <dl className="lf-admin-keyvalues">
                  <div><dt>Document</dt><dd>{selected.documentType ? labelise(selected.documentType) : "Not checked yet"}</dd></div>
                  <div><dt>Liveness</dt><dd>{selected.livenessStatus ? labelise(selected.livenessStatus) : "Not checked yet"}</dd></div>
                  <div><dt>Face match</dt><dd>{selected.faceMatchResult ? labelise(selected.faceMatchResult) : "Not checked yet"}</dd></div>
                  <div><dt>Why it needs review</dt><dd>{selected.reasonCode ? labelise(selected.reasonCode) : "Not recorded"}</dd></div>
                  <div><dt>Checked by</dt><dd>{selected.providerKey ? labelise(selected.providerKey) : "–"}</dd></div>
                  <div><dt>Reviewer</dt><dd>{selected.assignedReviewerName ?? "Unassigned"}</dd></div>
                </dl>
              </section>
              {selected.providerKey === "lf_inhouse_review_v1" && selected.requestStatus === "review_required"
                ? <IdentityReviewCompare requestId={selected.id} canDecide={capabilities.includes("verification:decide")} />
                : <AdminNote icon="shield_lock">Only check results are shown here. Photos are shown only to a reviewer while a reviewer check is waiting, and are deleted after the decision.</AdminNote>}
            </div>
            <aside className="lf-admin-detail-rail">
              {canReview ? <section className="lf-admin-table-card lf-admin-form-card" aria-label="Review actions">
                <h2>Review</h2>
                <label style={labelStyle}>Note or reason for a retry
                  <textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} rows={3} placeholder="Don’t enter document numbers or Vault details." />
                </label>
                {!reviewNote.trim() ? <p className="lf-admin-field-hint">Write a note first: Add review note and Request retry need one.</p> : null}
                <AssignReviewer currentReviewerId={selected.assignedReviewerUserId ?? null} busy={actionLoading === `${selected.id}:assign`} load={loadAssignees} onAssign={(userId) => void runAction(selected.id, "assign", userId)} />
                <div className="lf-admin-decision-actions">
                  {!selected.assignedReviewerUserId ? <button type="button" className="lf-admin-row-button" onClick={() => void runAction(selected.id, "assign_to_me")} disabled={actionLoading === `${selected.id}:assign_to_me`}>{actionLoading === `${selected.id}:assign_to_me` ? "Assigning…" : "Assign to me"}</button> : null}
                  <button type="button" className="lf-admin-row-button" onClick={() => void runAction(selected.id, "add_note")} disabled={!reviewNote.trim() || actionLoading === `${selected.id}:add_note`}>{actionLoading === `${selected.id}:add_note` ? "Saving…" : "Add review note"}</button>
                </div>
                {selected.requestStatus === "failed" || selected.requestStatus === "expired" || selected.requestStatus === "review_required" ? <div className="lf-admin-decision-footer"><span /><button type="button" style={primaryButtonStyle} onClick={() => void runAction(selected.id, "retry")} disabled={!reviewNote.trim() || actionLoading === `${selected.id}:retry`}>{actionLoading === `${selected.id}:retry` ? "Requesting…" : "Request retry"}</button></div> : null}
              </section> : null}
              <p className="lf-admin-verification-boundary"><Icon name="lock" size={20} />Approving identity confirms who someone is. It never gives access to records.</p>
            </aside>
          </div>
        </div>
      ) : null}
      {resourceId && !selected ? <AdminEmptyState title="Case unavailable">This case is not available to your role.</AdminEmptyState> : null}
      {!resourceId ? <section className="lf-admin-verification-queue">
        <VerificationMobileQueue queue={queue} />
        <VerificationDesktopQueue queue={queue} />
      </section> : null}
    </div>
  );
}

const VERIFICATION_FILTERS: Array<{ key: "review" | "waiting" | "verified" | "all"; label: string; matches: (item: VerificationItem) => boolean }> = [
  { key: "review", label: "Needs review", matches: (item) => item.manualReviewRequired || item.requestStatus === "review_required" },
  { key: "waiting", label: "Waiting on claimant", matches: (item) => ["pending", "requires_input", "retry_requested", "document_required", "camera_required"].includes(item.requestStatus) },
  { key: "verified", label: "Verified", matches: (item) => item.requestStatus === "verified" },
  { key: "all", label: "All", matches: () => true },
];

function verificationChecks(item: VerificationItem) {
  const parts = [item.documentType ? labelise(item.documentType) : "Document not checked", item.livenessStatus ? `liveness ${labelise(item.livenessStatus).toLowerCase()}` : null, item.faceMatchResult ? labelise(item.faceMatchResult).toLowerCase() : null].filter(Boolean);
  return parts.join(" · ");
}

function VerificationDesktopQueue({ queue }: { queue: VerificationItem[] }) {
  const [filter, setFilter] = useState<"review" | "waiting" | "verified" | "all">("review");
  const active = VERIFICATION_FILTERS.find((option) => option.key === filter) ?? VERIFICATION_FILTERS[0];
  const rows = queue.filter(active.matches);
  return (
    <div className="lf-admin-verification-desktop" style={stackStyle}>
      <AdminFilterChips label="Filter identity checks" value={filter} onChange={setFilter} options={VERIFICATION_FILTERS.map((option) => ({ key: option.key, label: option.label, count: queue.filter(option.matches).length }))} />
      <div className="lf-admin-table-card">
        <AdminDataTable
          caption="ID check queue"
          columns={[
            { key: "claimant", header: "Claimant", render: (item) => <><span className="lf-admin-cell-title">{item.ownerName || <code>{item.id.slice(0, 8)}</code>}</span><small>{formatDate(item.submittedAt)}</small></> },
            { key: "type", header: "Linked to", render: (item) => labelise(item.purpose ?? item.requestType) },
            { key: "checks", header: "Checks", render: (item) => verificationChecks(item) },
            { key: "status", header: "Status", render: (item) => <AdminStatusBadge status={item.requestStatus} /> },
            { key: "assigned", header: "Reviewer", render: (item) => item.assignedReviewerName ?? "Unassigned" },
            { key: "detail", header: "", render: (item) => item.manualReviewRequired || item.requestStatus === "review_required"
              ? <Link className="lf-admin-row-button" href={`/admin/verification/${item.id}`}>Review</Link>
              : <Link className="lf-admin-row-chevron" href={`/admin/verification/${item.id}`} aria-label={`Open check for ${item.ownerName}`}><Icon name="chevron_right" size={20} /></Link> },
          ]}
          rows={rows}
          getRowKey={(item) => item.id}
          emptyState={<AdminEmptyState icon="verified_user" title="Nothing to review">Identity checks that need a person to look at them appear here.</AdminEmptyState>}
        />
      </div>
    </div>
  );
}

function VerificationMobileQueue({ queue }: { queue: VerificationItem[] }) {
  const [filter, setFilter] = useState("all");
  const filters = [
    { key: "all", label: "All", matches: () => true },
    { key: "review", label: "Needs review", matches: (item: VerificationItem) => item.manualReviewRequired || item.requestStatus === "review_required" },
    { key: "progress", label: "In review", matches: (item: VerificationItem) => Boolean(item.assignedReviewerUserId) && item.requestStatus !== "review_required" },
    { key: "waiting", label: "Waiting", matches: (item: VerificationItem) => ["pending", "requires_input", "retry_requested"].includes(item.requestStatus) },
  ];
  const visible = queue.filter(filters.find((option) => option.key === filter)?.matches ?? filters[0].matches);
  return <div className="lf-admin-verification-mobile">
    <div className="lf-admin-verification-filters" aria-label="Filter verification requests">{filters.map((option) => <button key={option.key} type="button" onClick={() => setFilter(option.key)} aria-pressed={filter === option.key}>{option.label} {queue.filter(option.matches).length}</button>)}</div>
    <div className="lf-admin-verification-list">{visible.length ? visible.map((item) => <Link key={item.id} href={`/admin/verification/${item.id}`} className="lf-admin-verification-row">
      <span><strong><code>{item.id.slice(0, 8)}</code></strong> <small>{labelise(item.purpose ?? item.requestType)}</small></span>
      <span>{item.manualReviewRequired ? "Manual review required" : labelise(item.requestStatus)}</span>
      <span><AdminStatusBadge status={item.requestStatus} /> <small>{item.assignedReviewerName ?? "Unassigned"} · {formatDate(item.submittedAt)}</small></span>
      <Icon name="chevron_right" size={20} />
    </Link>) : <p>No requests match this filter.</p>}</div>
  </div>;
}

function renderProbate(
  cases: ProbateCase[],
  estate: EstateOperations | null,
  resourceId: string | null,
  capabilities: string[],
  decisionNotes: Record<string, string>,
  setDecisionNotes: (updater: (current: Record<string, string>) => Record<string, string>) => void,
  actionLoading: string,
  evidenceLoading: string,
  runAction: (caseId: string, action: ProbateAction) => Promise<void>,
  openEvidence: (caseId: string, evidenceId: string) => Promise<void>,
  heading = "Probate queue",
) {
  const selected = resourceId ? cases.find((item) => item.id === resourceId) : null;
  const canDecide = capabilities.includes("verification:decide");
  if (resourceId) {
    return (
      <div style={stackStyle}>
        <section style={panelStyle}>
          <Link href="/admin/probate" style={secondaryLinkStyle}>Back to probate queue</Link>
          {selected ? renderProbateDetail(selected, canDecide, decisionNotes, setDecisionNotes, actionLoading, evidenceLoading, runAction, openEvidence) : <AdminEmptyState title="Case unavailable">The selected case was not found or is outside your authorised scope.</AdminEmptyState>}
        </section>
      </div>
    );
  }
  return <ProbateQueue cases={cases} estate={estate} />;
}

const PROBATE_FILTERS: Array<{ key: "review" | "waiting" | "closed"; label: string; matches: (item: ProbateCase) => boolean }> = [
  { key: "review", label: "Needs review", matches: (item) => !getAllowedProbateActions(item.status).terminal && !/waiting|requested_more|awaiting_executor/i.test(item.status) },
  { key: "waiting", label: "Waiting on executor", matches: (item) => /waiting|requested_more|awaiting_executor/i.test(item.status) },
  { key: "closed", label: "Closed", matches: (item) => getAllowedProbateActions(item.status).terminal },
];

function ProbateQueue({ cases, estate }: { cases: ProbateCase[]; estate: EstateOperations | null }) {
  const [filter, setFilter] = useState<"review" | "waiting" | "closed">("review");
  const active = PROBATE_FILTERS.find((option) => option.key === filter) ?? PROBATE_FILTERS[0];
  const rows = cases.filter(active.matches);
  return (
    <div style={stackStyle}>
      <AdminFilterChips label="Filter probate cases" value={filter} onChange={setFilter} options={PROBATE_FILTERS.map((option) => ({ key: option.key, label: option.label, count: cases.filter(option.matches).length }))} />
      <div className="lf-admin-table-card">
        <AdminDataTable
          caption="Probate review queue"
          columns={[
            { key: "case", header: "Case", render: (item) => <><Link className="lf-admin-cell-title" href={`/admin/probate/${item.id}`}>{item.ownerName}</Link><small>Case {item.id.slice(0, 8)}</small></> },
            { key: "reporter", header: "Reported by", render: (item) => <>{item.contactName}<small>{labelise(item.assignedRole)}</small></> },
            { key: "evidence", header: "Evidence", render: (item) => `${item.evidence.length} file${item.evidence.length === 1 ? "" : "s"}` },
            { key: "status", header: "Stage", render: (item) => <AdminStatusBadge status={item.status} /> },
            { key: "updated", header: "Updated", render: (item) => formatDate(item.submittedAt) },
            { key: "actions", header: "", render: (item) => getAllowedProbateActions(item.status).terminal
              ? <Link className="lf-admin-row-chevron" href={`/admin/probate/${item.id}`} aria-label={`Open case for ${item.ownerName}`}><Icon name="chevron_right" size={20} /></Link>
              : <Link className="lf-admin-row-button" href={`/admin/probate/${item.id}`}>Review</Link> },
          ]}
          rows={rows}
          getRowKey={(item) => item.id}
          emptyState={<AdminEmptyState icon="gavel" title="No cases here">Death reports and executor requests appear here when someone starts the process.</AdminEmptyState>}
        />
      </div>
      {estate ? renderEstateOperations(estate) : null}
    </div>
  );
}

function renderEstateOperations(estate: EstateOperations) {
  return (
    <section style={panelStyle} aria-labelledby="estate-operations-title">
      <h2 id="estate-operations-title" style={h2Style}>Death and estate-state queue</h2>
      <p style={mutedStyle}>Death reports and estate claims are operational signals only. A report, certificate, or verified identity does not establish authority or activate access.</p>
      <AdminDataTable
        caption="Death report operations"
        columns={[
          { key: "report", header: "Report", render: (item) => <><code>{item.id.slice(0, 8)}</code><small>Owner {item.ownerUserId.slice(0, 8)}</small></> },
          { key: "status", header: "Report status", render: (item) => <AdminStatusBadge status={item.status} /> },
          { key: "estate", header: "Estate state", render: (item) => <AdminStatusBadge status={item.vaultStateAtReport} /> },
          { key: "evidence", header: "Evidence / next action", render: (item) => item.status === "submitted" || item.status === "under_review" ? "Review evidence and consider protective lock" : item.status === "protective_lock_applied" ? "Review evidence before confirming death" : "No automatic authority or access" },
        ]}
        rows={estate.deathReports}
        getRowKey={(item) => item.id}
        emptyState={<AdminEmptyState title="No death reports">No death reports are recorded.</AdminEmptyState>}
      />
      <AdminDataTable
        caption="Estate authority claims"
        columns={[
          { key: "claim", header: "Claim", render: (item) => <><code>{item.id.slice(0, 8)}</code><small>Owner {item.ownerUserId.slice(0, 8)}</small></> },
          { key: "role", header: "Role", render: (item) => labelise(item.roleClaimed) },
          { key: "authority", header: "Authority", render: (item) => <AdminStatusBadge status={item.status} /> },
          { key: "evidence", header: "Evidence", render: (item) => labelise(item.authorityEvidenceStatus) },
          { key: "access", header: "Access", render: (item) => item.status === "active" ? "Policy-gated active claim" : "Unavailable / pending" },
        ]}
        rows={estate.estateClaims}
        getRowKey={(item) => item.id}
        emptyState={<AdminEmptyState title="No estate claims">No estate authority claims are recorded.</AdminEmptyState>}
      />
    </section>
  );
}

function renderProbateDetail(
  item: ProbateCase,
  canDecide: boolean,
  decisionNotes: Record<string, string>,
  setDecisionNotes: (updater: (current: Record<string, string>) => Record<string, string>) => void,
  actionLoading: string,
  evidenceLoading: string,
  runAction: (caseId: string, action: ProbateAction) => Promise<void>,
  openEvidence: (caseId: string, evidenceId: string) => Promise<void>,
) {
  const actions = getAllowedProbateActions(item.status);
  const notes = decisionNotes[item.id] ?? "";
  const updateNotes = (value: string) => setDecisionNotes((current) => ({ ...current, [item.id]: value }));
  const history = buildProbateHistory(item);
  return (
    <div className="lf-admin-detail">
      <header className="lf-admin-detail-head">
        <div>
          <h2>{item.ownerName}</h2>
          <p>Case {item.id.slice(0, 8)} · reported by {item.contactName} ({labelise(item.assignedRole).toLowerCase()}) · {formatDate(item.submittedAt)}</p>
        </div>
        <AdminStatusBadge status={item.status} />
      </header>
      <div className="lf-admin-detail-grid">
        <div className="lf-admin-detail-main">
          <section className="lf-admin-table-card" aria-labelledby="probate-details-title">
            <h2 id="probate-details-title">Details</h2>
            <dl className="lf-admin-keyvalues">
              <div><dt>Reported by</dt><dd>{item.contactName}<small>{item.contactEmail ?? "No email"}</small></dd></div>
              <div><dt>Role</dt><dd>{labelise(item.assignedRole)}</dd></div>
              <div><dt>Case type</dt><dd>{labelise(item.caseType)}</dd></div>
              <div><dt>Evidence</dt><dd>{item.evidence.length} file{item.evidence.length === 1 ? "" : "s"}</dd></div>
              <div><dt>Message to the reporter</dt><dd>{item.applicantStatusMessage || "None yet"}</dd></div>
            </dl>
          </section>
          <div className="lf-admin-table-card">
            <h2>Evidence review</h2>
            <p className="lf-admin-table-card-note">Files open in a secure viewer through a short-lived link, and every view is recorded.</p>
            <AdminDataTable
              caption="Probate evidence review"
              columns={[
                { key: "file", header: "File", render: (evidence) => <><span className="lf-admin-cell-title">{evidence.fileName}</span><small>{labelise(evidence.evidenceType)} · {formatFileSize(evidence.sizeBytes ?? 0)}</small></> },
                { key: "status", header: "Status", render: (evidence) => <AdminStatusBadge status={evidence.reviewStatus ?? "submitted"} /> },
                { key: "created", header: "Added", render: (evidence) => formatDate(evidence.createdAt) },
                {
                  key: "open",
                  header: "",
                  render: (evidence) => canDecide ? (
                    <button type="button" className="lf-admin-row-button" onClick={() => void openEvidence(item.id, evidence.id)} disabled={evidenceLoading === `${item.id}:${evidence.id}`}>
                      {evidenceLoading === `${item.id}:${evidence.id}` ? "Opening…" : "Open evidence"}
                    </button>
                  ) : null,
                },
              ]}
              rows={item.evidence}
              getRowKey={(evidence) => evidence.id}
              emptyState={<AdminEmptyState icon="description" title="No evidence yet">Files the reporter adds appear here.</AdminEmptyState>}
            />
          </div>
          <details className="lf-admin-table-card lf-admin-history">
            <summary><h2>Case history</h2><span>{history.length} event{history.length === 1 ? "" : "s"}</span></summary>
            <ol>
              {history.map((entry) => (
                <li key={entry.key}>
                  <strong>{entry.label}</strong>
                  <span>{entry.detail}</span>
                  <small>{formatDate(entry.at)}</small>
                </li>
              ))}
            </ol>
          </details>
        </div>
        <aside className="lf-admin-detail-rail">
          {actions.terminal ? (
            <section className="lf-admin-table-card lf-admin-form-card" aria-label="Terminal state">
              <h2>Case closed</h2>
              <p className="lf-admin-muted">This case is {labelise(item.status).toLowerCase()}. It can’t be approved or rejected again; its evidence and history stay available.</p>
              {actions.canRevoke && canDecide ? (
                <>
                  <label style={labelStyle}>Reason for revoking access
                    <textarea value={notes} onChange={(event) => updateNotes(event.target.value)} placeholder="Why access is being revoked" rows={3} />
                  </label>
                  <button type="button" className="lf-admin-danger-button" onClick={() => void runAction(item.id, "revoke")} disabled={actionLoading === `${item.id}:revoke`}>
                    {actionLoading === `${item.id}:revoke` ? "Revoking…" : "Revoke access"}
                  </button>
                </>
              ) : null}
            </section>
          ) : (
            <section className="lf-admin-table-card lf-admin-form-card" aria-label="Decision">
              <h2>Decision</h2>
              {canDecide ? (
                <>
                  <label style={labelStyle}>Reason (required)
                    <textarea value={notes} onChange={(event) => updateNotes(event.target.value)} placeholder="What you checked and why you decided" rows={4} />
                  </label>
                  <div className="lf-admin-decision-actions">
                    {actions.canReview ? <button type="button" className="lf-admin-row-button" onClick={() => void runAction(item.id, "review")} disabled={actionLoading === `${item.id}:review`}>{actionLoading === `${item.id}:review` ? "Saving…" : "Mark under review"}</button> : null}
                    {actions.canRequestInformation ? <button type="button" className="lf-admin-row-button" onClick={() => void runAction(item.id, "request_information")} disabled={actionLoading === `${item.id}:request_information`}>{actionLoading === `${item.id}:request_information` ? "Saving…" : "Request more information"}</button> : null}
                  </div>
                  <div className="lf-admin-decision-footer">
                    {actions.canReject ? <button type="button" className="lf-admin-danger-button" onClick={() => void runAction(item.id, "reject")} disabled={actionLoading === `${item.id}:reject`}>{actionLoading === `${item.id}:reject` ? "Rejecting…" : "Reject"}</button> : <span />}
                    {actions.canApprove ? <button type="button" style={primaryButtonStyle} onClick={() => void runAction(item.id, "approve")} disabled={actionLoading === `${item.id}:approve`}>{actionLoading === `${item.id}:approve` ? "Accepting…" : "Accept evidence"}</button> : null}
                  </div>
                </>
              ) : <p className="lf-admin-muted">You can look at this case but your role can’t change it.</p>}
            </section>
          )}
          {item.status === "approved" ? <ProbateReleasePanel caseId={item.id} canDecide={canDecide} /> : null}
          <AdminNote icon="lock">Accepting evidence confirms the death and the executor’s authority. It never opens Vault records by itself; the owner’s release choices still apply.</AdminNote>
        </aside>
      </div>
    </div>
  );
}

function renderAudit(events: AuditEvent[], filter: string, setFilter: (value: string) => void) {
  const oneItem = typeof window !== "undefined" && Boolean(new URLSearchParams(window.location.search).get("resource"));
  return <>
    {oneItem ? <p className="lf-admin-segment" role="status"><span><strong>History for one item</strong> · {events.length} {events.length === 1 ? "event" : "events"}</span><a href="/admin/audit" className="lf-admin-row-button">Show all activity</a></p> : null}
    <AuditLog events={events} filter={filter} setFilter={setFilter} />
  </>;
}

const AUDIT_SOURCES: Array<{ key: "all" | "admin" | "commercial" | "probate" | "vaults" | "failed"; label: string; matches: (item: AuditEvent) => boolean }> = [
  { key: "all", label: "All sources", matches: () => true },
  // Connections, documents, people linked and approvals inside customer Vaults (ids and kinds only, never content).
  { key: "vaults", label: "Vaults", matches: (item) => /^vault/i.test(item.category) },
  { key: "admin", label: "Admin", matches: (item) => /admin|security|support|system/i.test(item.category) },
  { key: "commercial", label: "Commercial", matches: (item) => /enterprise|commercial|organisation|licence/i.test(item.category) },
  { key: "probate", label: "Probate", matches: (item) => /probate|verification|estate/i.test(item.category) },
  { key: "failed", label: "Failed only", matches: (item) => !/success|allowed|ok/i.test(item.result) },
];

function AuditLog({ events, filter, setFilter }: { events: AuditEvent[]; filter: string; setFilter: (value: string) => void }) {
  const [source, setSource] = useState<"all" | "admin" | "commercial" | "probate" | "vaults" | "failed">("all");
  const normalized = filter.trim().toLowerCase();
  const sourceFilter = AUDIT_SOURCES.find((option) => option.key === source) ?? AUDIT_SOURCES[0];
  const filtered = events
    .filter(sourceFilter.matches)
    .filter((item) => !normalized || JSON.stringify(item).toLowerCase().includes(normalized));
  return (
    <div style={stackStyle}>
      <div className="lf-admin-toolbar">
        <label className="lf-admin-search"><Icon name="search" size={18} /><span className="lf-visually-hidden">Search audit</span>
          <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search person, action or target" />
        </label>
        <AdminFilterChips label="Filter audit by source" value={source} onChange={setSource} options={AUDIT_SOURCES.map((option) => ({ key: option.key, label: option.label }))} />
      </div>
      <div className="lf-admin-table-card">
        <AdminDataTable
          caption="Audit"
          columns={[
            { key: "action", header: "Event", render: (item) => <><span className="lf-admin-cell-title">{sentenceCaseStatus(item.action)}</span><small>{sentenceCaseStatus(item.category)}</small></> },
            { key: "result", header: "Result", render: (item) => <AdminStatusBadge status={item.result} /> },
            { key: "actor", header: "Who", render: (item) => <>{item.actorEmail ?? (item.actorRole === "system" ? "System" : "Unknown")}<small>{item.actorRole ? sentenceCaseStatus(item.actorRole) : "–"}</small></> },
            { key: "target", header: "Target", render: (item) => <>{sentenceCaseStatus(item.resourceType)}<small>{item.resourceLabel ?? ""}</small></> },
            { key: "time", header: "Time", render: (item) => formatDate(item.createdAt) },
          ]}
          rows={filtered}
          getRowKey={(item) => item.id}
          emptyState={<AdminEmptyState icon="receipt_long" title="No audit events">No events match this search.</AdminEmptyState>}
        />
      </div>
    </div>
  );
}

function renderSystemHealth(health: HealthState, metrics: DashboardMetric[], support: SupportSnapshot | null) {
  const counts = {
    warning: health.checks.filter((check) => check.status === "warning").length,
    unavailable: health.checks.filter((check) => check.status === "unavailable").length,
  };
  return (
    <div style={stackStyle}>
      <AdminStatStrip label="System health summary" items={[
        { label: "Checks", value: health.checks.length || "–" },
        { label: "Warnings", value: counts.warning },
        { label: "Unavailable", value: counts.unavailable },
        { label: "Support backlog", value: support?.counts.invitationIssues ?? "–" },
      ]} />
      <section className="lf-admin-table-card" aria-labelledby="admin-environment-title">
        <h2 id="admin-environment-title">Environment</h2>
        <dl className="lf-admin-environment">
          <div><dt>Build</dt><dd><code>{health.deployment?.buildId ?? "–"}</code></dd></div>
          <div><dt>Commit</dt><dd><code>{health.deployment?.commitSha ?? "–"}</code></dd></div>
          <div><dt>Environment</dt><dd>{health.deployment?.environment ? sentenceCaseStatus(health.deployment.environment) : "–"}</dd></div>
          <div><dt>Last checked</dt><dd>{formatDate(health.generatedAt)}</dd></div>
        </dl>
      </section>
      <div className="lf-admin-table-card">
        <AdminDataTable
          caption="Parts of the platform"
          columns={[
            { key: "subsystem", header: "Part of the platform", render: (check) => <span className="lf-admin-cell-title">{check.label}</span> },
            { key: "status", header: "Status", render: (check) => <AdminStatusBadge status={check.status} label={MEASURE_STATUS_LABEL[check.status]} /> },
            { key: "count", header: "Records", render: (check) => typeof check.count === "number" ? check.count.toLocaleString() : "–" },
            { key: "detail", header: "What it covers", render: (check) => check.detail },
          ]}
          rows={health.checks}
          getRowKey={(check) => check.key}
          emptyState={<AdminEmptyState icon="monitor_heart" title="Health unavailable">Health checks didn’t respond. Try again shortly.</AdminEmptyState>}
        />
      </div>
      <p className="lf-visually-hidden">{metrics.length} summary measures loaded.</p>
    </div>
  );
}

function renderSettings(capabilities: string[]) {
  const settings = [
    ["General", "Environment name and how the admin console looks"],
    ["Security", "Role changes, protecting the last master admin, reasons for changes"],
    ["Invitations", "How long invitations last, resending and cancelling"],
    ["ID checks", "Rules reviewers follow when approving or rejecting"],
    ["Probate", "Which case decisions are allowed at each stage"],
    ["Documents", "Evidence opens through secure, time-limited links only"],
    ["Audit & retention", "How long audit history is kept; it can’t be edited"],
  ];
  return (
    <div style={stackStyle}>
      {/* This page intentionally avoids a generic key/value editor. */}
      <AdminNote icon="lock">Settings are read-only until each one has its own change screen with confirmation, a reason and an audit entry.</AdminNote>
      <div className="lf-admin-table-card">
        <AdminDataTable
          caption="Platform settings"
          columns={[
            { key: "area", header: "Area", render: (row) => <span className="lf-admin-cell-title">{row[0]}</span> },
            { key: "controls", header: "What it controls", render: (row) => row[1] },
            { key: "status", header: "Status", render: () => <span className="lf-admin-status-badge neutral"><Icon name="lock" size={14} />Read-only</span> },
          ]}
          rows={settings}
          getRowKey={(row) => row[0]}
          emptyState={null}
        />
      </div>
      <p className="lf-visually-hidden">Your role has {capabilities.length} permissions.</p>
    </div>
  );
}

function Metric({ label, value, suffix = "" }: { label: string; value: number | null; suffix?: string }) {
  return <AdminMetricCard label={label} value={value === null ? "Unavailable" : value.toLocaleString()} detail={suffix || undefined} />;
}

function isSyntheticAdmin(item: Pick<AdminUser, "email_normalized" | "display_name">) {
  return /\blf uat\b/i.test(String(item.display_name ?? "")) || /\.test$/i.test(item.email_normalized);
}

function formatRoleLabel(role: string | null, isMaster: boolean) {
  if (isMaster || role === "super_admin") return "Master admin";
  return String(role ?? "support_agent").replace(/_/g, " ");
}

// The Vault's words for the same things (UX review 2 glossary, 20 Nov 2026).
const GLOSSARY: Record<string, string> = { linked_access: "Shared records", vault_access: "Shared records", identity_verification: "ID check", identity_verified: "ID checked" };

function labelise(value: string) {
  // Sentence case everywhere (CONSISTENCY.md); the Vault's words where we have them.
  return GLOSSARY[value] ?? sentenceCaseStatus(value || "unknown");
}

function formatDate(value: string | null) {
  if (!value) return "Not available";
  try {
    // CONSISTENCY.md dates: "17 Oct 2026, 21:58" — never 17/10/2026.
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date);
    const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(date);
    return /T00:00(:00)?/.test(value) || /^\d{4}-\d{2}-\d{2}$/.test(value) ? day : `${day}, ${time}`;
  } catch {
    return value;
  }
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div style={detailItemStyle}>
      <span style={mutedInlineStyle}>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function formatEventPayload(payload: Record<string, unknown>) {
  const entries = Object.entries(payload)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .slice(0, 4)
    .map(([key, value]) => `${labelise(key)}: ${String(value)}`);
  return entries.length ? entries.join(" · ") : "No additional metadata";
}

function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Size not recorded";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildProbateHistory(item: ProbateCase) {
  const history = [
    {
      key: "submitted",
      label: "Case submitted",
      detail: `${item.contactName} submitted ${labelise(item.caseType)} evidence for ${item.ownerName}.`,
      at: item.submittedAt,
    },
  ];
  if (item.evidence.length) {
    history.push({
      key: "evidence",
      label: "Evidence attached",
      detail: `${item.evidence.length} evidence file${item.evidence.length === 1 ? "" : "s"} available for review.`,
      at: item.evidence[0]?.createdAt ?? item.submittedAt,
    });
  }
  if (item.decisionReason || item.decidedAt) {
    history.push({
      key: "decision",
      label: `Case ${labelise(item.status)}`,
      detail: item.decisionReason || item.applicantStatusMessage || "Decision recorded.",
      at: item.decidedAt ?? item.submittedAt,
    });
  }
  return history;
}

function getAllowedProbateActions(status: string) {
  const normalized = String(status ?? "").toLowerCase();
  const terminal = ["approved", "rejected", "revoked", "completed", "closed"].includes(normalized);
  return {
    terminal,
    canRequestInformation: !terminal && normalized !== "needs_information",
    canReview: !terminal && normalized !== "under_review",
    canApprove: !terminal,
    canReject: !terminal,
    canRevoke: normalized === "approved",
  };
}

const loadingPageStyle = {
  minHeight: "100dvh",
  display: "grid",
  placeItems: "center",
  background: "var(--lf-surface-page)",
  padding: 24,
} satisfies CSSProperties;

const panelStyle = { background: "var(--lf-surface-card)", border: "1px solid var(--lf-border)", borderRadius: 12, padding: 20, display: "grid", gap: 14 } satisfies CSSProperties;
const stackStyle = { display: "grid", gap: 16 } satisfies CSSProperties;
const gridStyle = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 154px), 1fr))", gap: 12 } satisfies CSSProperties;
const toolbarStyle = { ...panelStyle, display: "flex", alignItems: "end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } satisfies CSSProperties;
const fieldStackStyle = { display: "grid", gap: 6, minWidth: 0, flex: "1 1 260px" } satisfies CSSProperties;
const formGridStyle = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12 } satisfies CSSProperties;
const definitionGridStyle = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))", gap: 12 } satisfies CSSProperties;
const settingsCardStyle = { ...panelStyle, gap: 8 } satisfies CSSProperties;
const rowStyle = { border: "1px solid var(--lf-border)", borderRadius: 10, padding: 12, display: "grid", gap: 4 } satisfies CSSProperties;
const eyebrowStyle = { margin: 0, color: "var(--lf-text-secondary)", textTransform: "uppercase", letterSpacing: "0.08em", fontSize: 13, fontWeight: 800 } satisfies CSSProperties;
const h1Style = { margin: 0, fontSize: 28, lineHeight: 1.15 } satisfies CSSProperties;
const h2Style = { margin: 0, fontSize: 20 } satisfies CSSProperties;
const h3Style = { margin: 0, fontSize: 16 } satisfies CSSProperties;
const mutedStyle = { margin: 0, color: "var(--lf-text-secondary)", lineHeight: 1.45 } satisfies CSSProperties;
const mutedInlineStyle = { color: "var(--lf-text-secondary)", fontSize: 13 } satisfies CSSProperties;
const secondaryLinkStyle = { border: "1px solid var(--lf-border-input)", borderRadius: 8, padding: "10px 13px", color: "var(--lf-text)", textDecoration: "none", fontWeight: 700, background: "var(--lf-surface-card)", minHeight: 44 } satisfies CSSProperties;
const secondaryButtonStyle = { ...secondaryLinkStyle, cursor: "pointer" } satisfies CSSProperties;
const primaryButtonStyle = { border: 0, borderRadius: 8, padding: "10px 14px", color: "var(--lf-primary-text)", background: "var(--lf-primary-bg)", fontWeight: 700, cursor: "pointer", minHeight: 44 } satisfies CSSProperties;
const dangerButtonStyle = { ...primaryButtonStyle, background: "var(--lf-destructive)" } satisfies CSSProperties;
const checkboxLineStyle = { display: "flex", gap: 8, alignItems: "center", fontWeight: 700 } satisfies CSSProperties;
const permissionSummaryStyle = { border: "1px solid var(--lf-border)", borderRadius: 8, padding: 12, background: "var(--lf-surface-subtle)", color: "#1e3a8a", display: "grid", gap: 4 } satisfies CSSProperties;
const sectionHeaderStyle = { display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12, flexWrap: "wrap" } satisfies CSSProperties;
const caseHeaderStyle = { ...sectionHeaderStyle, padding: "4px 0 10px", borderBottom: "1px solid var(--lf-border)" } satisfies CSSProperties;
const caseActionBarStyle = { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "0 0 4px" } satisfies CSSProperties;
const twoColumnDetailStyle = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: 14 } satisfies CSSProperties;
const compactDetailGridStyle = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: 8 } satisfies CSSProperties;
const emptyCaseStyle = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap", border: "1px dashed var(--lf-border-input)", borderRadius: 8, padding: 14, background: "var(--lf-surface-page)" } satisfies CSSProperties;
const noteComposerStyle = { display: "grid", gap: 10, padding: 12, border: "1px solid var(--lf-border)", borderRadius: 8, background: "var(--lf-surface-subtle)" } satisfies CSSProperties;
const modalBackdropStyle = { position: "fixed", inset: 0, zIndex: 50, display: "grid", placeItems: "center", padding: 20, background: "rgba(15, 23, 42, 0.52)" } satisfies CSSProperties;
const modalStyle = { width: "min(100%, 520px)", maxHeight: "calc(100dvh - 40px)", overflowY: "auto", display: "grid", gap: 14, padding: 20, borderRadius: 10, background: "var(--lf-surface-card)", boxShadow: "0 20px 60px rgba(15, 23, 42, 0.25)" } satisfies CSSProperties;
const contextPanelStyle = { border: "1px solid var(--lf-border-input)", borderRadius: 8, padding: 14, display: "grid", gap: 12, background: "var(--lf-surface-page)" } satisfies CSSProperties;
const actionsCellStyle = { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" } satisfies CSSProperties;
const actionRowStyle = { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" } satisfies CSSProperties;
const detailGridStyle = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 } satisfies CSSProperties;
const detailItemStyle = { display: "grid", gap: 4, border: "1px solid var(--lf-border)", borderRadius: 8, padding: 10, background: "var(--lf-surface-card)", minWidth: 0 } satisfies CSSProperties;
const eventListStyle = { margin: 0, paddingLeft: 18, display: "grid", gap: 8 } satisfies CSSProperties;
const compactFilterStyle = { ...panelStyle, display: "grid", gap: 10, alignItems: "end" } satisfies CSSProperties;
const contextNavStyle = { display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 } satisfies CSSProperties;
const labelStyle = { display: "grid", gap: 5, color: "var(--lf-text)", fontSize: 13, fontWeight: 700 } satisfies CSSProperties;

/** Invited people are shown by role until they create an account (owner decision 16 Nov 2026). */
function inviteeHiddenFor(item: object) {
  return (item as { inviteeHidden?: unknown }).inviteeHidden === true;
}
