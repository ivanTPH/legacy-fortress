"use client";

import ShareSignupLink from "./ShareSignupLink";
import PartnerCampaigns from "@/components/enterprise/PartnerCampaigns";
import PartnerHelp from "@/components/enterprise/PartnerHelp";
import { invoiceLabel, weeklyJoins } from "@/lib/enterprise/partnerOverview";
import type { VaultMix } from "../../lib/enterprise/vaultMix";
import WorkspaceLoadingOutline from "./WorkspaceLoadingOutline";
import Link from "next/link";
import Icon from "@/components/ui/Icon";
import BrandMark from "@/components/ui/BrandMark";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode, useRef } from "react";
import { AdminEmptyState, AdminMetricCard, AdminNote, AdminStatStrip, AdminStatusBadge } from "@/components/admin/AdminPrimitives";
import AdminWorkspaceShell from "@/components/admin/AdminWorkspaceShell";
import { ENTERPRISE_ADMIN_NAVIGATION, filterAdminNavigation, labelPartnerNavigation } from "@/components/admin/adminNavigation";
import { waitForActiveUser } from "@/lib/auth/session";
import { supabase } from "@/lib/supabaseClient";

type EnterprisePortfolio = {
  vaultMix?: VaultMix | null;
  summary: {
    organisations: number;
    activeLicences: number;
    renewalsDue: number;
    pendingInvitations: number;
    atRiskOrganisations: number;
    consentRestricted: number;
    seats: {
      purchased: number;
      allocated: number;
      active: number;
      invited: number;
      suspended: number;
      available?: number;
    };
  };
  organisations: EnterpriseOrganisation[];
  licences: EnterpriseLicence[];
  invitations: EnterpriseInvitation[];
  memberships: EnterpriseMembership[];
  enrolmentLinks: EnterpriseEnrolmentLink[];
  consent: Record<string, EnterpriseConsent>;
  adoptionBands: Array<{
    organisationId: string;
    organisationName: string;
    band: "high" | "medium" | "low";
    acceptanceRate: number;
    seatUtilisation: number;
    consentRestricted: boolean;
  }>;
  savedViews: Array<{
    id: string;
    name: string;
    description: string | null;
    view_type: string;
    filters: Record<string, unknown>;
    shareScope: string;
    isDefault: boolean;
    lastUsedAt: string | null;
    created_at: string;
  }>;
  reports: Array<{ type: string; label: string; exportAllowed: boolean; minimumCohort: number; aggregation: string; privateVaultFieldsExcluded: boolean }>;
  reportRows: {
    portfolio: number;
    invitationStatus: Record<string, number>;
    membershipStatus: Record<string, number>;
    enrolmentLinkStatus: Record<string, number>;
    consentReadiness: Array<{ organisationId: string; organisationName: string; reportingEligible: boolean; exportEligible: boolean; minimumCohort: number }>;
  };
  risk: Array<{ organisationId: string; organisationName: string; band: string; reasons: string[] }>;
  privacyBoundary: {
    vaultContentExcluded: boolean;
    documentContentExcluded: boolean;
    financialValuesExcluded: boolean;
    reportingMinimumCohort: number;
  };
};

type EnterpriseOrganisation = {
  id: string;
  name: string;
  legalName: string;
  tradingName: string | null;
  type: string;
  typeOther: string | null;
  registrationNumber: string | null;
  country: string;
  registeredAddress: Record<string, unknown>;
  operatingAddress: Record<string, unknown>;
  sameOperatingAddress: boolean;
  status: string;
  risk: string;
  primaryContactName: string | null;
  primaryContactEmail: string | null;
  primaryContactTelephone: string | null;
  website: string | null;
  accountOwner: string | null;
  contractReference: string | null;
  customerReference: string | null;
  onboardingStatus: string;
  onboardingNotes: string | null;
  nominatedAdminName: string | null;
  nominatedAdminEmail: string | null;
  nominatedAdminRequireMfa: boolean;
  nominatedAdminExpiryDays: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type EnterpriseLicence = {
  id: string;
  organisationId: string;
  plan: string;
  customPlanName: string | null;
  contractReference: string | null;
  billingReference: string | null;
  startDate: string;
  renewalDate: string;
  endDate: string | null;
  renewalNoticeDays: number;
  autoRenew: boolean;
  renewalNotes: string | null;
  purchasedSeats: number;
  allocatedSeats: number;
  committedSeats: number;
  activeSeats: number;
  invitedSeats: number;
  suspendedSeats: number;
  availableSeats: number;
  unclaimedSeats: number;
  billingStatus: string;
  status: string;
  accountOwner: string | null;
  renewalRisk: string;
  createdAt: string;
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
  requireMfa: boolean;
  sentAt: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
  failureReason: string | null;
  seatId: string | null;
  resendCount: number;
  department: string | null;
  internalReference: string | null;
  stagingAcceptPath?: string;
  createdAt: string;
};

type EnterpriseMembership = {
  id: string;
  organisationId: string;
  licenceId: string | null;
  seatId: string | null;
  email: string;
  fullName: string | null;
  organisationRole: string;
  status: string;
  onboardingStatus: string;
  consentStatus: string;
  internalReference: string | null;
  department: string | null;
  joinedAt: string | null;
  lastActiveAt: string | null;
};

type EnterpriseEnrolmentLink = {
  id: string;
  organisationId: string;
  licenceId: string;
  displayName: string;
  status: string;
  expiresAt: string;
  maxClaims: number;
  claimsUsed: number;
  allowedEmailDomain: string | null;
  defaultRole: string;
  stagingClaimPath?: string;
};

type EnterpriseConsent = {
  adviserInsightConsent: boolean;
  marketingConsent: boolean;
  reportingConsent: boolean;
  exportPermission: boolean;
  minimumReportingCohort: number;
  retentionRule: string;
};

type EnterpriseFilters = {
  organisation: string;
  status: string;
  type: string;
  licence: string;
  licencePlan: string;
  billingStatus: string;
  renewal: string;
  utilisation: string;
  invitation: string;
  adoption: string;
  consent: string;
  risk: string;
  country: string;
  accountOwner: string;
  onboarding: string;
  membership: string;
  role: string;
  dateRange: string;
  synthetic: string;
};

type EnterpriseOrgForm = {
  legalName: string;
  tradingName: string;
  organisationType: string;
  organisationTypeOther: string;
  registrationNumber: string;
  country: string;
  website: string;
  primaryContactTelephone: string;
  registeredAddress: AddressForm;
  operatingAddress: AddressForm;
  sameOperatingAddress: boolean;
  primaryContactName: string;
  primaryContactEmail: string;
  internalAccountOwner: string;
  contractReference: string;
  customerReference: string;
  onboardingStatus: string;
  onboardingNotes: string;
  riskStatus: string;
  initialStatus: string;
  nominatedAdminName: string;
  nominatedAdminEmail: string;
  nominatedAdminRequireMfa: boolean;
  nominatedAdminExpiryDays: number;
  adviserInsightConsent: boolean;
  marketingConsent: boolean;
  reportingConsent: boolean;
  exportPermission: boolean;
  minimumReportingCohort: number;
};

type AddressForm = {
  line1: string;
  line2: string;
  city: string;
  region: string;
  postcode: string;
  country: string;
};

type EnterpriseLicenceForm = {
  organisationId: string;
  licencePlan: string;
  customPlanName: string;
  contractReference: string;
  billingReference: string;
  startDate: string;
  renewalDate: string;
  endDate: string;
  renewalNoticeDays: number;
  autoRenew: boolean;
  renewalNotes: string;
  purchasedSeats: number;
  allocatedSeats: number;
  billingStatus: string;
  licenceStatus: string;
  accountOwner: string;
};

type EnterpriseSettingsForm = {
  organisationId: string;
  expectedUpdatedAt: string;
  tradingName: string;
  website: string;
  primaryContactName: string;
  primaryContactEmail: string;
  primaryContactTelephone: string;
  onboardingNotes: string;
};

type EnterpriseInviteForm = {
  organisationId: string;
  licenceId: string;
  email: string;
  fullName: string;
  invitationType: string;
  roleTemplate: string;
  internalReference: string;
  department: string;
  expiryDays: number;
  requireMfa: boolean;
};

type EnterpriseInvitationLifecycleForm = {
  invitationId: string;
  status: string;
  reason: string;
};

type EnterpriseMembershipLifecycleForm = {
  membershipId: string;
  status: string;
  reason: string;
};

type EnterpriseTab = "overview" | "organisations" | "licences" | "users" | "invitations" | "registration-links" | "adoption" | "reports" | "consent" | "renewals" | "settings" | "help" | "campaigns";

const EMPTY_PORTFOLIO: EnterprisePortfolio = {
  summary: {
    organisations: 0,
    activeLicences: 0,
    renewalsDue: 0,
    pendingInvitations: 0,
    atRiskOrganisations: 0,
    consentRestricted: 0,
    seats: { purchased: 0, allocated: 0, active: 0, invited: 0, suspended: 0, available: 0 },
  },
  organisations: [],
  licences: [],
  invitations: [],
  memberships: [],
  enrolmentLinks: [],
  consent: {},
  adoptionBands: [],
  savedViews: [],
  reports: [],
  reportRows: {
    portfolio: 0,
    invitationStatus: {},
    membershipStatus: {},
    enrolmentLinkStatus: {},
    consentReadiness: [],
  },
  risk: [],
  privacyBoundary: {
    vaultContentExcluded: true,
    documentContentExcluded: true,
    financialValuesExcluded: true,
    reportingMinimumCohort: 5,
  },
};

export default function EnterpriseOperationsWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const viewAsParam = useRef(searchParams.get("viewAs"));
  const [state, setState] = useState<"checking" | "ready" | "denied" | "error">("checking");
  const [message, setMessage] = useState("");
  const [identity, setIdentity] = useState({ label: "Enterprise user", detail: "" });
  const [navigationCapabilities, setNavigationCapabilities] = useState<string[]>([]);
  const [partnerMode, setPartnerMode] = useState(false);
  const [viewAs, setViewAs] = useState<{ id: string; name: string } | null>(null);
  const [partnerInviteIntent, setPartnerInviteIntent] = useState(false);
  const [portfolio, setPortfolio] = useState<EnterprisePortfolio>(EMPTY_PORTFOLIO);
  const [activeTab, setActiveTab] = useState<EnterpriseTab>("overview");
  const [filters, setFilters] = useState({
    organisation: "",
    status: "",
    type: "",
    licence: "",
    licencePlan: "",
    billingStatus: "",
    renewal: "",
    utilisation: "",
    invitation: "",
    adoption: "",
    consent: "",
    risk: "",
    country: "",
    accountOwner: "",
    onboarding: "",
    membership: "",
    role: "",
    dateRange: "",
    synthetic: "",
  });
  const [orgForm, setOrgForm] = useState({
    legalName: "",
    tradingName: "",
    organisationType: "employer",
    organisationTypeOther: "",
    registrationNumber: "",
    country: "GB",
    website: "",
    primaryContactTelephone: "",
    registeredAddress: emptyAddress(),
    operatingAddress: emptyAddress(),
    sameOperatingAddress: true,
    primaryContactName: "",
    primaryContactEmail: "",
    internalAccountOwner: "",
    contractReference: "",
    customerReference: "",
    onboardingStatus: "not_started",
    onboardingNotes: "",
    riskStatus: "normal",
    initialStatus: "pending_setup",
    nominatedAdminName: "",
    nominatedAdminEmail: "",
    nominatedAdminRequireMfa: true,
    nominatedAdminExpiryDays: 14,
    adviserInsightConsent: false,
    marketingConsent: false,
    reportingConsent: true,
    exportPermission: false,
    minimumReportingCohort: 10,
  });
  const [licenceForm, setLicenceForm] = useState({
    organisationId: "",
    licencePlan: "starter",
    customPlanName: "",
    contractReference: "",
    billingReference: "",
    startDate: todayInput(),
    renewalDate: nextYearInput(),
    endDate: "",
    renewalNoticeDays: 90,
    autoRenew: false,
    renewalNotes: "",
    purchasedSeats: 25,
    allocatedSeats: 0,
    billingStatus: "not_configured",
    licenceStatus: "active",
    accountOwner: "",
  });
  const [inviteForm, setInviteForm] = useState({
    organisationId: "",
    licenceId: "",
    email: "",
    fullName: "",
    invitationType: "enterprise_user",
    roleTemplate: "organisation_member",
    internalReference: "",
    department: "",
    expiryDays: 14,
    requireMfa: false,
  });
  const [enrolmentForm, setEnrolmentForm] = useState({
    organisationId: "",
    licenceId: "",
    displayName: "",
    expiryDays: 14,
    maxClaims: 1,
    allowedEmailDomain: "",
    defaultRole: "organisation_member",
  });
  const [bulkRows, setBulkRows] = useState("first_name,last_name,email,department,internal_reference,organisation_role,licence_id,invitation_expiry\n");
  const [savedViewName, setSavedViewName] = useState("");
  const [reportType, setReportType] = useState("portfolio");
  const [organisationFormOpen, setOrganisationFormOpen] = useState(false);
  const [licenceFormOpen, setLicenceFormOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState<EnterpriseSettingsForm>({
    organisationId: "",
    expectedUpdatedAt: "",
    tradingName: "",
    website: "",
    primaryContactName: "",
    primaryContactEmail: "",
    primaryContactTelephone: "",
    onboardingNotes: "",
  });
  const [invitationLifecycleForm, setInvitationLifecycleForm] = useState<EnterpriseInvitationLifecycleForm>({ invitationId: "", status: "sent", reason: "" });
  const [membershipLifecycleForm, setMembershipLifecycleForm] = useState<EnterpriseMembershipLifecycleForm>({ membershipId: "", status: "suspended", reason: "" });
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  const authFetch = useCallback(async (input: string, init?: RequestInit) => {
    const sessionRes = await supabase.auth.getSession();
    const token = sessionRes.data.session?.access_token ?? "";
    const headers = new Headers(init?.headers ?? {});
    if (token) headers.set("authorization", `Bearer ${token}`);
    if (!headers.has("content-type") && init?.body) headers.set("content-type", "application/json");
    return fetch(input, { ...init, headers });
  }, []);

  const loadPortfolio = useCallback(async () => {
    setState("checking");
    const user = await waitForActiveUser(supabase, { attempts: 4, delayMs: 120 });
    if (!user) {
      router.replace("/enterprise/sign-in?next=%2Fenterprise");
      return;
    }
    setIdentity({
      label: String(user.user_metadata?.full_name ?? user.email ?? "Enterprise user"),
      detail: String(user.email ?? ""),
    });
    // View as partner (23 Nov 2026): staff arrive with ?viewAs=<organisation>; the choice stays for this tab.
    const viewAsId = readViewAs(viewAsParam.current);
    const res = await authFetch(viewAsId ? `/api/internal/admin/enterprise?viewAs=${encodeURIComponent(viewAsId)}` : "/api/internal/admin/enterprise");
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; portfolio?: EnterprisePortfolio; message?: string; uiAccess?: { organisationScoped: boolean; capabilities: string[]; viewAs?: { id: string; name: string } } };
    if (viewAsId && !res.ok) clearViewAs();
    setViewAs(json.uiAccess?.viewAs ?? null);
    if (res.status === 401) {
      // Signed out, or no recent two-step sign-in.
      router.replace("/enterprise/sign-in?next=%2Fenterprise");
      return;
    }
    if (!res.ok || !json.ok || !json.portfolio) {
      setMessage(json.message || "Enterprise Operations is available only to authorised administrators.");
      setState(res.status === 403 ? "denied" : "error");
      return;
    }
    setPortfolio(json.portfolio);
    setPartnerMode(Boolean(json.uiAccess?.organisationScoped));
    const scopedOrganisation = json.portfolio.organisations.length === 1 ? json.portfolio.organisations[0] : null;
    const scopeLabel = scopedOrganisation
      ? `Organisation: ${scopedOrganisation.name}`
      : json.portfolio.organisations.length > 1
        ? `${json.portfolio.organisations.length} authorised organisations`
        : "No organisation assigned";
    setIdentity((current) => ({ ...current, detail: `${user.email ?? current.detail} · ${scopeLabel}` }));
    if (scopedOrganisation) {
      setInviteForm((current) => ({ ...current, organisationId: current.organisationId || scopedOrganisation.id }));
      setEnrolmentForm((current) => ({ ...current, organisationId: current.organisationId || scopedOrganisation.id }));
      setLicenceForm((current) => ({ ...current, organisationId: current.organisationId || scopedOrganisation.id }));
      setSettingsForm({
        organisationId: scopedOrganisation.id,
        expectedUpdatedAt: scopedOrganisation.updatedAt,
        tradingName: scopedOrganisation.tradingName ?? "",
        website: scopedOrganisation.website ?? "",
        primaryContactName: scopedOrganisation.primaryContactName ?? "",
        primaryContactEmail: scopedOrganisation.primaryContactEmail ?? "",
        primaryContactTelephone: scopedOrganisation.primaryContactTelephone ?? "",
        onboardingNotes: scopedOrganisation.onboardingNotes ?? "",
      });
    }
    const sessionRes = await authFetch("/api/internal/admin/session");
    const sessionJson = await sessionRes.json().catch(() => ({})) as { admin?: { capabilities?: string[] } };
    const capabilities = json.uiAccess?.capabilities ?? (sessionRes.ok && sessionJson.admin?.capabilities?.length
      ? sessionJson.admin.capabilities
      : ["organisation:view", "licence:view", "enterprise.membership.read", "enterprise.report.read"]);
    // A successful portfolio read already proves workspace access; this only exposes its existing navigation link.
    setNavigationCapabilities([...new Set(["enterprise.workspace.access", ...capabilities])]);
    setState("ready");
  }, [authFetch, router]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPortfolio();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPortfolio]);

  useEffect(() => {
    const tab = normalizeEnterpriseTab(searchParams.get("tab"));
    if (!tab) return;
    const timer = window.setTimeout(() => setActiveTab(tab), 0);
    return () => window.clearTimeout(timer);
  }, [searchParams]);

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) {
      setMessage("Sign out could not be completed. Please try again.");
      return;
    }
    setPortfolio(EMPTY_PORTFOLIO);
    setMessage("");
    setNavigationCapabilities([]);
    router.replace("/enterprise/sign-in");
    router.refresh();
  }

  async function runAction(action: string, payload: Record<string, unknown>) {
    setMessage("");
    const res = await authFetch("/api/internal/admin/enterprise", {
      method: "POST",
      body: JSON.stringify({ action, ...payload }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; portfolio?: EnterprisePortfolio; message?: string; decision?: { message?: string } };
    if (!res.ok || !json.ok) {
      setMessage(json.decision?.message || json.message || "The enterprise action was blocked.");
      if (json.portfolio) setPortfolio(json.portfolio);
      return;
    }
    if (json.portfolio) {
      setPortfolio(json.portfolio);
      if (action === "update_organisation") {
        const updated = json.portfolio.organisations.find((item) => item.id === String(payload.organisationId ?? ""));
        if (updated) {
          setSettingsForm({
            organisationId: updated.id,
            expectedUpdatedAt: updated.updatedAt,
            tradingName: updated.tradingName ?? "",
            website: updated.website ?? "",
            primaryContactName: updated.primaryContactName ?? "",
            primaryContactEmail: updated.primaryContactEmail ?? "",
            primaryContactTelephone: updated.primaryContactTelephone ?? "",
            onboardingNotes: updated.onboardingNotes ?? "",
          });
        }
      }
    }
    if (action === "update_invitation") setInvitationLifecycleForm({ invitationId: "", status: "sent", reason: "" });
    if (action === "transition_membership") setMembershipLifecycleForm({ membershipId: "", status: "suspended", reason: "" });
    setMessage(action === "export_report"
      ? "Governed export job accepted."
      : action === "update_invitation"
        ? "Enterprise invitation lifecycle action completed, seat counters refreshed, and audit recorded."
        : action === "transition_membership"
          ? "Enterprise membership lifecycle action completed, seat counters refreshed, and audit recorded."
          : "Enterprise action completed.");
  }

  async function copyRegistrationLink(link: EnterpriseEnrolmentLink) {
    if (!link.stagingClaimPath || !navigator.clipboard) {
      setMessage("This registration link is not available to copy in the current environment.");
      return;
    }
    try {
      await navigator.clipboard.writeText(link.stagingClaimPath);
      setCopiedLinkId(link.id);
      setMessage("Registration link copied.");
    } catch {
      setMessage("The registration link could not be copied. Select the displayed link and copy it manually.");
    }
  }

  const filteredOrganisations = useMemo(() => {
    return portfolio.organisations.filter((org) => {
      if (filters.organisation && !`${org.name} ${org.legalName} ${org.tradingName ?? ""} ${org.registrationNumber ?? ""} ${org.primaryContactEmail ?? ""} ${org.accountOwner ?? ""}`.toLowerCase().includes(filters.organisation.toLowerCase())) return false;
      if (filters.status && org.status !== filters.status) return false;
      if (filters.type && org.type !== filters.type) return false;
      if (filters.risk && org.risk !== filters.risk) return false;
      if (filters.country && org.country.toLowerCase() !== filters.country.toLowerCase()) return false;
      if (filters.accountOwner && (org.accountOwner ?? "").toLowerCase() !== filters.accountOwner.toLowerCase()) return false;
      if (filters.onboarding && org.onboardingStatus !== filters.onboarding) return false;
      if (filters.consent) {
        const consent = portfolio.consent[org.id];
        const restricted = !consent?.reportingConsent || !consent?.adviserInsightConsent;
        if (filters.consent === "restricted" && !restricted) return false;
        if (filters.consent === "reportable" && restricted) return false;
      }
      if (filters.adoption) {
        const band = portfolio.adoptionBands.find((item) => item.organisationId === org.id);
        if (band?.band !== filters.adoption) return false;
      }
      return true;
    });
  }, [filters, portfolio.adoptionBands, portfolio.consent, portfolio.organisations]);

  const visibleOrganisationIds = new Set(filteredOrganisations.map((org) => org.id));
  const filteredLicences = portfolio.licences.filter((licence) => {
    const org = portfolio.organisations.find((item) => item.id === licence.organisationId);
    if (!visibleOrganisationIds.has(licence.organisationId)) return false;
    if (filters.licence && licence.status !== filters.licence) return false;
    if (filters.licencePlan && licence.plan !== filters.licencePlan) return false;
    if (filters.billingStatus && licence.billingStatus !== filters.billingStatus) return false;
    if (filters.organisation && !`${org?.name ?? ""} ${org?.legalName ?? ""} ${licence.contractReference ?? ""} ${licence.billingReference ?? ""} ${licence.plan} ${licence.accountOwner ?? ""}`.toLowerCase().includes(filters.organisation.toLowerCase())) return false;
    if (filters.renewal && licence.renewalRisk !== filters.renewal) return false;
    if (filters.utilisation && utilisationBand(licence) !== filters.utilisation) return false;
    return true;
  });
  const filteredInvitations = portfolio.invitations.filter((invitation) => visibleOrganisationIds.has(invitation.organisationId) && (!filters.invitation || invitation.status === filters.invitation));
  const filteredMemberships = portfolio.memberships.filter((membership) => {
    if (!visibleOrganisationIds.has(membership.organisationId)) return false;
    if (filters.membership && membership.status !== filters.membership) return false;
    if (filters.role && membership.organisationRole !== filters.role) return false;
    if (filters.onboarding && membership.onboardingStatus !== filters.onboarding) return false;
    if (filters.consent === "restricted" && membership.consentStatus === "accepted") return false;
    if (filters.consent === "reportable" && membership.consentStatus !== "accepted") return false;
    return true;
  });
  const currentPathname = `/enterprise${activeTab === "overview" ? "" : `?tab=${activeTab}`}`;
  const visibleNavigation = useMemo(() => {
    const allowed = filterAdminNavigation(ENTERPRISE_ADMIN_NAVIGATION, navigationCapabilities);
    return partnerMode ? labelPartnerNavigation(allowed) : allowed;
  }, [navigationCapabilities, partnerMode]);
  // Viewing as a partner is look-only: anything that changes something is switched off.
  const can = useCallback((capability: string) => navigationCapabilities.includes(capability) && (!viewAs || !/(manage|create|edit|seats|renew|lifecycle|request)/.test(capability)), [navigationCapabilities, viewAs]);
  const TAB_COPY: Record<string, { title: string; partnerTitle?: string; description: string; partnerDescription?: string }> = {
    campaigns: { title: "Campaigns", description: "Offers Legacy Fortress would send to your customers in your name. Approve or decline each one." },
    overview: { title: "Commercial overview", partnerTitle: "Home", description: "Organisations, licences and invitations across the platform.", partnerDescription: "What needs you today. Clients’ Vaults stay private unless they share records with you." },
    organisations: { title: "Organisations", description: "Partner organisations, their licences and administrators. Members’ Vaults are never shown." },
    licences: { title: "Licences", partnerTitle: "Licence", description: "Seats each organisation has bought, and when they renew.", partnerDescription: "Your plan and seats. Changes are made by your Legacy Fortress account manager." },
    users: { title: "Users & seats", partnerTitle: "Team & seats", description: "Everyone using an organisation seat. Removing someone frees the seat; it never deletes their own Vault.", partnerDescription: "People in your organisation and the seats they use." },
    invitations: { title: "Invitations", description: "Invitations to organisation admins, team members and clients.", partnerDescription: "Invitations sent to team members and clients." },
    "registration-links": { title: "Registration links", description: "Links that let people join an organisation and claim a seat. Each link is limited by its licence and settings.", partnerDescription: "Share a link so clients or staff can join and claim a seat." },
    reports: { title: "Reports", description: "Organisation-level reports you can export.", partnerDescription: "Reports about your organisation that you can export." },
    adoption: { title: "Adoption", description: "How many seats are in use, by organisation." },
    consent: { title: "Reporting consent", description: "Members who agreed to organisation reporting." },
    renewals: { title: "Renewals", description: "Licences renewing in the next 90 days." },
    settings: { title: "Organisation settings", partnerTitle: "Settings", description: "Contact details and preferences for the organisation." },
    help: { title: "Help", description: "Common questions, and Contact us. Messages reach the Legacy Fortress team." },
  };
  const tabCopy = TAB_COPY[activeTab] ?? { title: labelise(activeTab), description: "" };
  const partnerTitle = partnerMode ? (tabCopy.partnerTitle ?? tabCopy.title) : tabCopy.title;
  const pageDescription = partnerMode ? (tabCopy.partnerDescription ?? tabCopy.description) : tabCopy.description;
  const partnerScope = portfolio.organisations.length === 1 ? portfolio.organisations[0].name : `${portfolio.organisations.length} authorised organisations`;
  const openPartnerTab = (tab: EnterpriseTab) => {
    setActiveTab(tab);
    router.push(tab === "overview" ? "/enterprise" : `/enterprise?tab=${tab}`);
  };

  if (state === "checking") return <WorkspaceLoadingOutline label="Opening your portal" />;

  if (state === "denied" || state === "error") {
    return (
      <main style={pageStyle}>
        <section style={panelStyle}>
          <p style={eyebrowStyle}>Enterprise operations</p>
          <h1 style={h1Style}>{state === "denied" ? "Access denied" : "Enterprise workspace unavailable"}</h1>
          <p style={mutedStyle}>{message}</p>
          <div style={rowStyle}>
            <Link style={secondaryLinkStyle} href="/dashboard">Personal Vault</Link>
          <Link style={secondaryLinkStyle} href="/admin">Platform Administration</Link>
          </div>
        </section>
      </main>
    );
  }

  const filterPanel = renderFilterBar(
    filters,
    setFilters,
    () => setFilters({ organisation: "", status: "", type: "", licence: "", licencePlan: "", billingStatus: "", renewal: "", utilisation: "", invitation: "", adoption: "", consent: "", risk: "", country: "", accountOwner: "", onboarding: "", membership: "", role: "", dateRange: "", synthetic: "" }),
    () => runAction("save_view", { name: savedViewName || "Enterprise portfolio view", viewType: activeTab, filters }),
    savedViewName,
    setSavedViewName,
    portfolio.organisations,
    portfolio.savedViews,
    (view) => {
      setFilters({ organisation: "", status: "", type: "", licence: "", licencePlan: "", billingStatus: "", renewal: "", utilisation: "", invitation: "", adoption: "", consent: "", risk: "", country: "", accountOwner: "", onboarding: "", membership: "", role: "", dateRange: "", synthetic: "", ...coerceSavedFilters(view.filters) });
      setActiveTab((view.view_type === "portfolio" ? "overview" : view.view_type) as typeof activeTab);
      void runAction("update_view", { viewId: view.id, touch: true });
    },
    (view) => runAction("delete_view", { viewId: view.id }),
  );

  return (
    <AdminWorkspaceShell
      workspaceLabel={partnerMode ? "Partner Portal" : "Enterprise operations"}
      eyebrow="Legacy Fortress Enterprise"
      title={partnerTitle}
      description={pageDescription}
      contextLabel={partnerMode ? partnerScope : `All organisations · ${portfolio.organisations.length}`}
      currentPathname={currentPathname}
      navigation={visibleNavigation}
      onSignOut={signOut}
      identityLabel={identity.label}
      identityDetail={identity.detail}
      breadcrumbs={partnerMode ? [{ label: partnerScope }, { label: partnerTitle }] : [{ label: "Commercial" }, { label: partnerTitle }]}
      stagingLabel=""
    >

      {message ? <section style={alertStyle}>{message}</section> : null}

      {(!partnerMode || activeTab !== "overview") && portfolio.organisations.length > 1 ? <details className="lf-admin-more-filters" open={Object.values(filters).some(Boolean)}><summary>Filter by organisation, status and more</summary>{filterPanel}</details> : null}

      {viewAs ? <div className="lf-view-as-banner" role="status"><Icon name="visibility" size={20} /><span>You’re viewing <strong>{viewAs.name}</strong>’s Partner Portal as they see it. Look only: nothing can be changed here.</span><a href={`/admin/organisations/${viewAs.id}`} onClick={() => clearViewAs()}>Back to Admin</a></div> : !partnerMode ? <div className="lf-view-as-banner is-staff" role="note"><Icon name="info" size={20} /><span>This is the staff view of every partner. To see exactly what one partner sees, open it in Admin › Partners and choose View as partner.</span></div> : null}
      {activeTab === "campaigns" ? <PartnerCampaigns authFetch={authFetch} /> : null}
      {activeTab === "help" ? <PartnerHelp organisationId={portfolio.organisations.length === 1 ? portfolio.organisations[0].id : null} /> : null}
      {activeTab === "overview" ? partnerMode ? <PartnerHome portfolio={portfolio} setActiveTab={openPartnerTab} authFetch={authFetch} /> : renderOverview(portfolio, filteredOrganisations, filteredLicences, filteredInvitations, openPartnerTab, setFilters) : null}
      {activeTab === "organisations" ? renderOrganisations(filteredOrganisations, portfolio, orgForm, setOrgForm, runAction, async () => {
        await runAction("create_organisation", orgForm);
        setOrganisationFormOpen(false);
      }, organisationFormOpen, setOrganisationFormOpen, (organisationId) => {
        setLicenceForm({ ...licenceForm, organisationId });
        setLicenceFormOpen(true);
        setActiveTab("licences");
      }, can("organisation:manage")) : null}
      {activeTab === "licences" ? renderLicences(filteredLicences, portfolio, licenceForm, setLicenceForm, async () => {
        await runAction("create_licence", licenceForm);
        setLicenceFormOpen(false);
      }, licenceFormOpen, setLicenceFormOpen, can("licence:create")) : null}
      {activeTab === "users" ? partnerMode ? <PartnerTeam portfolio={{ ...portfolio, memberships: filteredMemberships }} canInvite={can("enterprise.invitation.manage")} onInvite={() => { setPartnerInviteIntent(true); openPartnerTab("invitations"); }} onOpenInvitations={() => { setPartnerInviteIntent(false); openPartnerTab("invitations"); }} advanced={renderUsersAndSeats({ ...portfolio, memberships: filteredMemberships }, runAction, membershipLifecycleForm, setMembershipLifecycleForm, can("enterprise.membership.manage"))} /> : renderUsersAndSeats({ ...portfolio, memberships: filteredMemberships }, runAction, membershipLifecycleForm, setMembershipLifecycleForm, can("enterprise.membership.manage")) : null}
      {activeTab === "invitations" ? partnerMode ? <PartnerInvitations invitations={filteredInvitations} source={renderInvitations(filteredInvitations, portfolio, inviteForm, setInviteForm, enrolmentForm, setEnrolmentForm, bulkRows, setBulkRows, runAction, invitationLifecycleForm, setInvitationLifecycleForm, false, can("enterprise.invitation.manage"))} canInvite={can("enterprise.invitation.manage")} openForm={partnerInviteIntent} /> : renderInvitations(filteredInvitations, portfolio, inviteForm, setInviteForm, enrolmentForm, setEnrolmentForm, bulkRows, setBulkRows, runAction, invitationLifecycleForm, setInvitationLifecycleForm, false, can("enterprise.invitation.manage")) : null}
      {activeTab === "registration-links" ? renderRegistrationLinks(portfolio, enrolmentForm, setEnrolmentForm, runAction, copiedLinkId, copyRegistrationLink) : null}
      {activeTab === "adoption" ? renderAdoption(portfolio, filteredOrganisations) : null}
      {activeTab === "reports" && partnerMode ? <><PartnerUptake memberships={portfolio.memberships} /><PartnerVaultMix mix={portfolio.vaultMix ?? null} /></> : null}
      {activeTab === "reports" ? renderReports(portfolio, reportType, setReportType, (type: string) => runAction("export_report", { reportType: type, filters })) : null}
      {activeTab === "consent" ? renderConsent(portfolio, filteredOrganisations) : null}
      {activeTab === "renewals" ? renderRenewals(filteredLicences, portfolio) : null}
      {activeTab === "settings" ? renderEnterpriseSettings(portfolio, settingsForm, setSettingsForm, runAction, can("organisation:manage")) : null}
    </AdminWorkspaceShell>
  );
}

/**
 * Partner Home (owner, 11 Dec 2026), in the Vault's pattern: a summary card saying what needs you, a short list to
 * act on (campaigns to approve, invitations and links expiring, free seats, renewal), four areas, and the next
 * set-up step. Figures (uptake, what members' Vaults hold) moved to Reports.
 */
function PartnerHome({ portfolio, setActiveTab, authFetch }: { portfolio: EnterprisePortfolio; setActiveTab: (tab: EnterpriseTab) => void; authFetch: (input: string, init?: RequestInit) => Promise<Response> }) {
  const [campaignsWaiting, setCampaignsWaiting] = useState(0);
  // The time is read once when Home opens (a component can't read the clock while drawing).
  const [now] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    void authFetch("/api/internal/enterprise/campaigns").then((res) => res.json()).then((json: { ok?: boolean; campaigns?: Array<{ partnerApproval: string; status: string }> }) => {
      if (active && json.ok) setCampaignsWaiting((json.campaigns ?? []).filter((item) => item.partnerApproval === "waiting" && item.status === "awaiting_approval").length);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [authFetch]);
  const activeLinks = portfolio.enrolmentLinks.filter((link) => link.status === "active");
  const expiresSoon = (value: string) => { const time = new Date(value).getTime(); return time >= now && time < now + 7 * 86400000; };
  const expiringInvitations = portfolio.invitations.filter((item) => ["sent", "delivered"].includes(item.status) && expiresSoon(item.expiresAt));
  const expiringLinks = activeLinks.filter((link) => expiresSoon(link.expiresAt));
  const seats = portfolio.summary.seats;
  const freeSeats = Math.max(seats.purchased - seats.active, 0);
  const renewal = portfolio.licences
    .filter((licence) => licence.status === "active" && (licence.renewalDate || licence.endDate))
    .map((licence) => String(licence.renewalDate || licence.endDate))
    .sort()[0];
  const renewsSoon = renewal && new Date(renewal).getTime() >= now && new Date(renewal).getTime() < now + 30 * 86400000;
  const attention = [
    campaignsWaiting ? { key: "campaigns", icon: "campaign", label: "Campaigns to approve", detail: "Offers Legacy Fortress would send in your name", count: campaignsWaiting, tab: "campaigns" as EnterpriseTab } : null,
    expiringInvitations.length ? { key: "invitations", icon: "forward_to_inbox", label: "Invitations expire this week", detail: "Remind or resend before they lapse", count: expiringInvitations.length, tab: "invitations" as EnterpriseTab } : null,
    expiringLinks.length ? { key: "links", icon: "link", label: "Sign-up links expire this week", detail: "Extend or replace the link", count: expiringLinks.length, tab: "registration-links" as EnterpriseTab } : null,
    // Renewal reminder 30 days ahead (UX review 2, 23 Nov 2026).
    renewsSoon ? { key: "renewal", icon: "event_repeat", label: `Licence renews on ${new Date(renewal!).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`, detail: "Your account manager will send the renewal invoice", count: Math.max(1, Math.ceil((new Date(renewal!).getTime() - now) / 86400000)), tab: "licences" as EnterpriseTab } : null,
  ].filter((item): item is { key: string; icon: string; label: string; detail: string; count: number; tab: EnterpriseTab } => item !== null);
  // UX review 2: no licence yet reads as that, not "0 of 0" and "Not set".
  const noLicence = portfolio.licences.length === 0;
  const used = seats.active + seats.invited;
  const share = seats.purchased ? Math.min(100, Math.round((used / seats.purchased) * 100)) : 0;
  const areas: Array<{ key: string; icon: string; label: string; line: string; tab: EnterpriseTab }> = [
    { key: "members", icon: "groups", label: "Members", line: noLicence ? "No licence yet" : `${seats.active.toLocaleString("en-GB")} of ${seats.purchased.toLocaleString("en-GB")} seats${freeSeats ? ` · ${freeSeats.toLocaleString("en-GB")} free` : ""}`, tab: "users" },
    { key: "links", icon: "link", label: "Sign-up link", line: activeLinks.length ? `${activeLinks.length} active` : "Create your link", tab: "registration-links" },
    { key: "campaigns", icon: "campaign", label: "Campaigns", line: campaignsWaiting ? `${campaignsWaiting} to approve` : "Nothing to approve", tab: "campaigns" },
    { key: "reports", icon: "analytics", label: "Reports", line: "Uptake and what Vaults hold", tab: "reports" },
  ];
  const waiting = attention.length;
  return <div className="lf-admin-home lf-partner-home">
    {noLicence ? <p className="lf-partner-no-licence">Your organisation doesn’t have a licence yet. Legacy Fortress sets this up once your agreement is in place; contact your account manager.</p> : null}
    <section className="lf-admin-home-summary" aria-live="polite">
      <strong>{waiting === 0 ? "All clear" : `${waiting} ${waiting === 1 ? "thing needs" : "things need"} you`}</strong>
      <small>{noLicence ? "Clients’ Vaults stay private unless they share records with you." : `${used.toLocaleString("en-GB")} of ${seats.purchased.toLocaleString("en-GB")} registrations used${renewal ? ` · renews ${new Date(renewal).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}. Clients’ Vaults stay private.`}</small>
      {/* Licence usage (owner decision 18 Nov 2026): warned at 80% and 95%. */}
      {!noLicence ? <span className={`lf-partner-usage-bar${share >= 95 ? " is-critical" : share >= 80 ? " is-warning" : ""}`} role="progressbar" aria-label="Registrations used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}><span style={{ width: `${share}%` }} /></span> : null}
      {!noLicence && share >= 80 ? <small>{share >= 95 ? "Nearly all used. When the licence is full, new people can still join but pay Legacy Fortress directly. Talk to your account manager to add more." : `${share}% used. Talk to your account manager if you expect more people to join.`}</small> : null}
    </section>
    {waiting ? <section className="lf-admin-home-list" aria-label="Needs you">
      {attention.map((item) => (
        <button key={item.key} type="button" className="lf-admin-home-row" onClick={() => setActiveTab(item.tab)}>
          <span className="lf-admin-home-row-icon" aria-hidden="true"><Icon name={item.icon} size={22} /></span>
          <span className="lf-admin-home-row-text"><strong>{item.label}</strong><small>{item.detail}</small></span>
          <span className="lf-admin-home-row-count" aria-label={`${item.count}`}>{item.count.toLocaleString("en-GB")}</span>
          <Icon name="chevron_right" size={20} />
        </button>
      ))}
    </section> : null}
    <nav className="lf-admin-home-areas" aria-label="Areas">
      {areas.map((area) => (
        <button key={area.key} type="button" className="lf-admin-home-area" onClick={() => setActiveTab(area.tab)}>
          <span className="lf-admin-home-area-icon" aria-hidden="true"><Icon name={area.icon} size={22} /></span>
          <strong>{area.label}</strong>
          <small>{area.line}</small>
        </button>
      ))}
    </nav>
    <PartnerGetStarted portfolio={portfolio} setActiveTab={setActiveTab} />
  </div>;
}

/** Get started (UX review 2): the four steps to members joining, shown until they're all done. */
function PartnerGetStarted({ portfolio, setActiveTab }: { portfolio: EnterprisePortfolio; setActiveTab: (tab: EnterpriseTab) => void }) {
  const licenceActive = portfolio.licences.some((licence) => licence.status === "active" || licence.status === "expiring");
  const hasLink = portfolio.enrolmentLinks.some((link) => link.status === "active");
  const shared = portfolio.enrolmentLinks.some((link) => link.claimsUsed > 0) || portfolio.invitations.length > 0;
  const joined = portfolio.summary.seats.active > 0;
  const steps: Array<{ done: boolean; label: string; detail: string; tab: EnterpriseTab | null }> = [
    { done: licenceActive, label: "Licence active", detail: licenceActive ? "Your licence is in place." : "Legacy Fortress turns this on once your agreement is in place.", tab: null },
    { done: hasLink, label: "Create a sign-up link", detail: "One link your members use to join.", tab: "registration-links" },
    { done: shared, label: "Share it", detail: "Copy the link, print the QR code or send the ready-made email.", tab: "registration-links" },
    { done: joined, label: "See who joined", detail: "New members show under Members as they join.", tab: "users" },
  ];
  if (steps.every((step) => step.done)) return null;
  // "What to do next" (owner decision 23 Nov 2026): ticks for what's done and one clear button for the next step.
  const next = steps.find((step) => !step.done);
  return <section className="lf-partner-start" aria-labelledby="partner-start-title">
    <h2 id="partner-start-title">What to do next</h2>
    <ol>{steps.map((step, index) => <li key={step.label} className={step.done ? "is-done" : step === next ? "is-next" : undefined}>
      <span className="lf-partner-start-mark" aria-hidden="true">{step.done ? <Icon name="check" size={18} /> : index + 1}</span>
      <span className="lf-partner-start-copy"><strong>{step.label}</strong><small>{step.detail}</small></span>
      {!step.done && step.tab ? <button type="button" className={step === next ? "lf-admin-primary-button" : "lf-admin-row-button"} onClick={() => setActiveTab(step.tab as EnterpriseTab)}>{step === next ? "Do this next" : "Open"}</button> : null}
      <span className="lf-visually-hidden">{step.done ? "Done" : "To do"}</span>
    </li>)}</ol>
  </section>;
}

/** What members' Vaults hold, as percentages only (owner decision 18 Nov 2026). Never names, values or contents. */
function PartnerVaultMix({ mix }: { mix: VaultMix | null | undefined }) {
  if (!mix) return null;
  return <section className="lf-partner-mix" aria-labelledby="partner-mix-title">
    <h2 id="partner-mix-title">What members’ Vaults hold</h2>
    {mix.status === "ready" ? <>
      <p>Share of the {mix.counted.toLocaleString("en-GB")} members who agreed to be counted. Percentages only: nobody’s details are ever shown.</p>
      <ul>{mix.items.map((item) => <li key={item.key}><span>{item.label}</span><span className="lf-partner-mix-bar" aria-hidden="true"><span style={{ width: `${item.percent}%` }} /></span><strong>{item.percent}%</strong></li>)}</ul>
      {mix.steps?.length ? <>
        <h3>Getting started</h3>
        <ul>{mix.steps.map((item) => <li key={item.key}><span>{item.label}</span><span className="lf-partner-mix-bar" aria-hidden="true"><span style={{ width: `${item.percent}%` }} /></span><strong>{item.percent}%</strong></li>)}</ul>
      </> : null}
      <h3>Estate values</h3>
      {mix.values ? <>
        <p>{mix.values.typicalBand ? `Typical: ${mix.values.typicalBand}. ` : ""}Bands only, counts rounded to the nearest 5; a band with fewer than 5 members isn&apos;t counted.</p>
        <ul>{mix.values.bands.map((band) => <li key={band.key}><span>{band.label}</span><span className="lf-partner-mix-bar" aria-hidden="true"><span style={{ width: `${band.count ? Math.round((band.count / Math.max(1, mix.values!.customers)) * 100) : 0}%` }} /></span><strong>{band.count === null ? "Fewer than 5" : `about ${band.count.toLocaleString("en-GB")}`}</strong></li>)}</ul>
      </> : <p>Shown once at least 10 counted members have recorded values.</p>}
    </> : <p>{mix.status === "too_few" ? `This appears once at least ${mix.minimum} members have agreed to be counted, so no one can be identified.` : "Your organisation hasn’t turned on reporting, so nothing is counted."}</p>}
  </section>;
}

function PartnerTeam({ portfolio, canInvite, onInvite, onOpenInvitations, advanced }: { portfolio: EnterprisePortfolio; canInvite: boolean; onInvite: () => void; onOpenInvitations: () => void; advanced: ReactNode }) {
  const [filter, setFilter] = useState("all");
  const invited = portfolio.invitations.filter((item) => ["sent", "delivered", "scheduled"].includes(item.status));
  const people = [
    ...portfolio.memberships.map((item) => ({ id: item.id, name: item.fullName || item.email, role: item.organisationRole, status: item.status, kind: "member" })),
    ...invited.map((item) => ({ id: item.id, name: item.fullName || item.email, role: item.roleTemplate, status: "invited", kind: "invitation" })),
  ];
  const filtered = people.filter((person) => filter === "all" || filter === "active" && person.status === "active" || filter === "invited" && person.status === "invited" || filter === "admins" && person.role.includes("admin"));
  const filters = [{ key: "all", label: "All" }, { key: "active", label: "Active" }, { key: "invited", label: "Invited" }, { key: "admins", label: "Admins" }];
  return <div className="lf-partner-team">
    {canInvite ? <button type="button" className="lf-partner-primary" onClick={onInvite}>Invite team member</button> : null}
    <section className="lf-partner-seat-card"><strong>{portfolio.licences.length ? `${portfolio.summary.seats.active} of ${portfolio.summary.seats.purchased} seats used` : "No licence yet"}</strong><span>Invitations hold a seat</span><progress max={Math.max(portfolio.summary.seats.purchased, 1)} value={portfolio.summary.seats.active} /></section>
    <div className="lf-partner-filter-chips" aria-label="Filter team">{filters.map((option) => <button key={option.key} type="button" aria-pressed={filter === option.key} onClick={() => setFilter(option.key)}>{option.label} {people.filter((person) => option.key === "all" || option.key === "active" && person.status === "active" || option.key === "invited" && person.status === "invited" || option.key === "admins" && person.role.includes("admin")).length}</button>)}</div>
    <section className="lf-partner-team-list" aria-label="Team members">{filtered.length ? filtered.map((person) => <div key={`${person.kind}-${person.id}`} className="lf-partner-person-row"><span className="lf-partner-person-avatar" aria-hidden="true">{person.name.trim().slice(0, 2).toUpperCase()}</span><span><strong>{person.name}</strong><small>{labelise(person.status)} · {labelise(person.role)}</small></span>{person.kind === "invitation" ? <button type="button" onClick={onOpenInvitations} aria-label={`View invitations for ${person.name}`}>View invitations</button> : null}</div>) : <p>No people match this filter.</p>}</section>
    <details className="lf-partner-advanced"><summary>Manage membership details</summary>{advanced}</details>
  </div>;
}

function PartnerInvitations({ invitations, source, canInvite, openForm }: { invitations: EnterpriseInvitation[]; source: ReactNode; canInvite: boolean; openForm: boolean }) {
  const [filter, setFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(openForm);
  const active = invitations.filter((item) => ["scheduled", "sent", "delivered"].includes(item.status));
  const filtered = invitations.filter((item) => filter === "all" || filter === "pending" && active.includes(item) || filter === "accepted" && item.status === "accepted" || filter === "expired" && item.status === "expired");
  const options = [{ key: "all", label: "All", count: invitations.length }, { key: "pending", label: "Pending", count: active.length }, { key: "accepted", label: "Accepted", count: invitations.filter((item) => item.status === "accepted").length }, { key: "expired", label: "Expired", count: invitations.filter((item) => item.status === "expired").length }];
  return <div className="lf-partner-invitations">
    <div className="lf-partner-desktop-invitations">{source}</div>
    <div className="lf-partner-mobile-invitations">
      <details className="lf-partner-invite-form" open={formOpen} onToggle={(event) => setFormOpen(event.currentTarget.open)}><summary>{canInvite ? "Invite or manage team members" : "View invitation details"}</summary>{source}</details>
      <div className="lf-partner-filter-chips" aria-label="Filter invitations">{options.map((option) => <button key={option.key} type="button" aria-pressed={filter === option.key} onClick={() => setFilter(option.key)}>{option.label} {option.count}</button>)}</div>
      <section className="lf-partner-team-list" aria-label="Organisation invitations">{filtered.length ? filtered.map((item) => <div key={item.id} className="lf-partner-person-row"><span className="lf-partner-person-avatar" aria-hidden="true">{(item.fullName || item.email).trim().slice(0, 2).toUpperCase()}</span><span><strong>{item.fullName || item.email}</strong><small>{labelise(item.status)} · {labelise(item.roleTemplate)}</small></span></div>) : <p>No invitations match this filter.</p>}</section>
    </div>
  </div>;
}

function renderOverview(
  portfolio: EnterprisePortfolio,
  organisations: EnterpriseOrganisation[],
  licences: EnterpriseLicence[],
  invitations: EnterpriseInvitation[],
  setActiveTab: (tab: EnterpriseTab) => void,
  setFilters: (filters: EnterpriseFilters) => void,
) {
  const baseFilters: EnterpriseFilters = { organisation: "", status: "", type: "", licence: "", licencePlan: "", billingStatus: "", renewal: "", utilisation: "", invitation: "", adoption: "", consent: "", risk: "", country: "", accountOwner: "", onboarding: "", membership: "", role: "", dateRange: "", synthetic: "" };
  const cards = [
    { label: "Licensed organisations", value: portfolio.summary.organisations, tab: "organisations" as const, filters: baseFilters },
    { label: "Active licences", value: portfolio.summary.activeLicences, tab: "licences" as const, filters: { ...baseFilters, licence: "active" } },
    { label: "Seats used", value: `${portfolio.summary.seats.active}/${portfolio.summary.seats.purchased}`, tab: "users" as const, filters: { ...baseFilters, membership: "active" } },
    { label: "Pending invitations", value: portfolio.summary.pendingInvitations, tab: "invitations" as const, filters: { ...baseFilters, invitation: "sent" } },
    { label: "Seats available", value: String(portfolio.summary.seats.available ?? Math.max(portfolio.summary.seats.purchased - portfolio.summary.seats.allocated, 0)), tab: "licences" as const, filters: { ...baseFilters, utilisation: "0_25" } },
    { label: "Renewals due", value: portfolio.summary.renewalsDue, tab: "renewals" as const, filters: { ...baseFilters, renewal: "due_90" } },
    { label: "Low adoption", value: portfolio.adoptionBands.filter((row) => row.band === "low").length, tab: "adoption" as const, filters: { ...baseFilters, adoption: "low" } },
    { label: "Consent restricted", value: portfolio.summary.consentRestricted, tab: "consent" as const, filters: { ...baseFilters, consent: "restricted" } },
    { label: "At-risk organisations", value: portfolio.risk.filter((row) => row.band === "at_risk" || row.band === "critical").length, tab: "organisations" as const, filters: { ...baseFilters, risk: "at_risk" } },
  ];
  const openCard = (card: typeof cards[number]) => {
    setFilters(card.filters);
    setActiveTab(card.tab);
  };
  const priorities = [cards[3], cards[5], cards[8]].filter((card) => Number(card.value) > 0);
  return (
    <div className="lf-enterprise-overview">
      <section className="lf-partner-overview-metrics" aria-label="Enterprise summary">
        {cards.slice(0, 4).map((card) => (
          <AdminMetricCard
            key={card.label}
            label={card.label}
            value={card.value}
            actionLabel={`Open ${card.label.toLowerCase()}`}
            onClick={() => openCard(card)}
          />
        ))}
      </section>
      {priorities.length ? <section className="lf-partner-attention" aria-label="Needs a decision"><h2>Needs a decision</h2>
        {priorities.map((card) => <button key={card.label} type="button" onClick={() => openCard(card)}>{card.label} · {card.value}<span aria-hidden="true">›</span></button>)}
      </section> : null}
      <details className="lf-enterprise-more"><summary>More commercial metrics</summary><div className="lf-partner-overview-metrics">
        {cards.slice(4).map((card) => <AdminMetricCard key={card.label} label={card.label} value={card.value} actionLabel={`Open ${card.label.toLowerCase()}`} onClick={() => openCard(card)} />)}
      </div></details>
      <p className="lf-enterprise-overview-note">{organisations.length} organisations, {licences.length} licences and {invitations.length} invitations match the current filters. Private Vault contents are never shown here.</p>
    </div>
  );
}

function coerceSavedFilters(value: Record<string, unknown>) {
  const allowed: Array<keyof EnterpriseFilters> = ["organisation", "status", "type", "licence", "licencePlan", "billingStatus", "renewal", "utilisation", "invitation", "adoption", "consent", "risk", "country", "accountOwner", "onboarding", "membership", "role", "dateRange", "synthetic"];
  return Object.fromEntries(allowed
    .map((key) => [key, typeof value[key] === "string" ? value[key] : ""])
    .filter(([, entry]) => entry)) as Partial<EnterpriseFilters>;
}

function renderOrganisations(
  organisations: EnterpriseOrganisation[],
  portfolio: EnterprisePortfolio,
  form: EnterpriseOrgForm,
  setForm: (value: EnterpriseOrgForm) => void,
  runAction: (action: string, payload: Record<string, unknown>) => void,
  submit: () => void | Promise<void>,
  formOpen: boolean,
  setFormOpen: (value: boolean) => void,
  configureLicence: (organisationId: string) => void,
  canManage: boolean,
) {
  return (
    <div style={stackStyle}>
      <section style={panelStyle}>
        <div style={sectionHeaderStyle}>
          <div>
            <h2 style={h2Style}>Organisations</h2>
            <p style={mutedStyle}>Create, inspect and manage real organisation records. No customer vault data is requested or shown.</p>
          </div>
          {canManage ? <button type="button" style={primaryButtonStyle} onClick={() => setFormOpen(true)}>
            Add organisation
          </button> : <span style={privacyStyle}>Organisation creation is restricted to platform administrators.</span>}
        </div>
        {renderOrganisationTable(organisations, portfolio, runAction, configureLicence)}
      </section>
      {formOpen && canManage ? (
      <section style={contextPanelStyle} aria-label="Add organisation form">
        <h2 id="add-organisation-form" style={h2Style}>Add organisation</h2>
        <h3 style={h3Style}>1. Organisation identity</h3>
        <FormInput label="Legal name" required value={String(form.legalName)} onChange={(value) => setForm({ ...form, legalName: value })} />
        <FormInput label="Trading name" value={String(form.tradingName)} onChange={(value) => setForm({ ...form, tradingName: value })} />
        <FormInput label="Registration number" value={String(form.registrationNumber)} onChange={(value) => setForm({ ...form, registrationNumber: value })} />
        <FormInput label="Website" type="url" value={String(form.website)} onChange={(value) => setForm({ ...form, website: value })} />
        <label style={labelStyle}>Organisation type
          <select value={String(form.organisationType)} onChange={(event) => setForm({ ...form, organisationType: event.target.value })}>
            <option value="employer">Employer</option>
            <option value="law_firm">Law firm</option>
            <option value="wealth_manager">Wealth manager</option>
            <option value="insurer">Insurer</option>
            <option value="funeral_provider">Funeral provider</option>
            <option value="employee_benefit_provider">Employee-benefit provider</option>
            <option value="enterprise_reseller">Enterprise reseller</option>
            <option value="other">Other</option>
          </select>
        </label>
        {form.organisationType === "other" ? <FormInput label="Other organisation type" required value={String(form.organisationTypeOther)} onChange={(value) => setForm({ ...form, organisationTypeOther: value })} /> : null}
        <FormInput label="Country" required value={String(form.country)} onChange={(value) => setForm({ ...form, country: value })} />
        <FormInput label="Primary contact" value={String(form.primaryContactName)} onChange={(value) => setForm({ ...form, primaryContactName: value })} />
        <FormInput label="Primary contact email" required value={String(form.primaryContactEmail)} onChange={(value) => setForm({ ...form, primaryContactEmail: value })} />
        <FormInput label="Primary contact telephone" value={String(form.primaryContactTelephone)} onChange={(value) => setForm({ ...form, primaryContactTelephone: value })} />
        <h3 style={h3Style}>2. Address</h3>
        {renderAddressFields("Registered address", form.registeredAddress, (address) => setForm({ ...form, registeredAddress: address }))}
        <label style={checkboxStyle}><input type="checkbox" checked={Boolean(form.sameOperatingAddress)} onChange={(event) => setForm({ ...form, sameOperatingAddress: event.target.checked })} /> Operating address is the same as registered address</label>
        {!form.sameOperatingAddress ? renderAddressFields("Operating address", form.operatingAddress, (address) => setForm({ ...form, operatingAddress: address })) : null}
        <h3 style={h3Style}>3. Operational details</h3>
        <FormInput label="Internal account owner" required value={String(form.internalAccountOwner)} onChange={(value) => setForm({ ...form, internalAccountOwner: value })} />
        <FormInput label="Contract reference" value={String(form.contractReference)} onChange={(value) => setForm({ ...form, contractReference: value })} />
        <FormInput label="Customer reference" value={String(form.customerReference)} onChange={(value) => setForm({ ...form, customerReference: value })} />
        <label style={labelStyle}>Initial status
          <select value={String(form.initialStatus)} onChange={(event) => setForm({ ...form, initialStatus: event.target.value })}>
            <option value="draft">Draft</option>
            <option value="pending_setup">Pending setup</option>
            <option value="pending_administrator_acceptance">Pending administrator acceptance</option>
          </select>
        </label>
        <label style={labelStyle}>Onboarding status
          <select value={String(form.onboardingStatus)} onChange={(event) => setForm({ ...form, onboardingStatus: event.target.value })}>
            <option value="not_started">Not started</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In progress</option>
            <option value="blocked">Blocked</option>
            <option value="complete">Complete</option>
          </select>
        </label>
        <label style={labelStyle}>Risk
          <select value={String(form.riskStatus)} onChange={(event) => setForm({ ...form, riskStatus: event.target.value })}>
            <option value="normal">Normal</option>
            <option value="watch">Watch</option>
            <option value="at_risk">At risk</option>
            <option value="critical">Critical</option>
          </select>
        </label>
        <label style={labelStyle}>Onboarding notes
          <textarea value={String(form.onboardingNotes)} onChange={(event) => setForm({ ...form, onboardingNotes: event.target.value })} />
        </label>
        <h3 style={h3Style}>4. Administrator preparation</h3>
        <FormInput label="Nominated administrator name" value={String(form.nominatedAdminName)} onChange={(value) => setForm({ ...form, nominatedAdminName: value })} />
        <FormInput label="Nominated administrator email" value={String(form.nominatedAdminEmail)} onChange={(value) => setForm({ ...form, nominatedAdminEmail: value })} />
        <label style={checkboxStyle}><input type="checkbox" checked={Boolean(form.nominatedAdminRequireMfa)} onChange={(event) => setForm({ ...form, nominatedAdminRequireMfa: event.target.checked })} /> Require MFA</label>
        <FormInput label="Invitation expiry days" type="number" value={String(form.nominatedAdminExpiryDays)} onChange={(value) => setForm({ ...form, nominatedAdminExpiryDays: Number(value) })} />
        <h3 style={h3Style}>5. Review and create</h3>
        <p style={privacyStyle}>{form.legalName || "New organisation"} will be created with status {labelise(form.initialStatus)} and risk {labelise(form.riskStatus)}. Administrator access is prepared only; nobody is activated automatically.</p>
        <label style={checkboxStyle}><input type="checkbox" checked={Boolean(form.reportingConsent)} onChange={(event) => setForm({ ...form, reportingConsent: event.target.checked })} /> Reporting consent</label>
        <label style={checkboxStyle}><input type="checkbox" checked={Boolean(form.adviserInsightConsent)} onChange={(event) => setForm({ ...form, adviserInsightConsent: event.target.checked })} /> Adviser insight consent</label>
        <label style={checkboxStyle}><input type="checkbox" checked={Boolean(form.exportPermission)} onChange={(event) => setForm({ ...form, exportPermission: event.target.checked })} /> Export permission</label>
        <div style={rowStyle}>
          <button type="button" style={primaryButtonStyle} onClick={() => void submit()}>Create organisation</button>
          <button type="button" style={secondaryButtonStyle} onClick={() => setFormOpen(false)}>Cancel</button>
        </div>
      </section>
      ) : null}
    </div>
  );
}

function renderLicences(
  licences: EnterpriseLicence[],
  portfolio: EnterprisePortfolio,
  form: EnterpriseLicenceForm,
  setForm: (value: EnterpriseLicenceForm) => void,
  submit: () => void | Promise<void>,
  formOpen: boolean,
  setFormOpen: (value: boolean) => void,
  canManage: boolean,
) {
  const committedSeats = Math.max(Number(form.allocatedSeats ?? 0), 0);
  const availableSeats = Math.max(Number(form.purchasedSeats ?? 0) - committedSeats, 0);
  return (
    <div style={stackStyle}>
      <section style={panelStyle}>
        <div style={sectionHeaderStyle}>
          <div>
            <h2 style={h2Style}>Licences</h2>
            <p style={mutedStyle}>Configure and inspect real licence entitlements. Committed seats are active + invited + suspended reservations.</p>
          </div>
          {canManage ? <button type="button" style={primaryButtonStyle} onClick={() => setFormOpen(true)}>
            Create licence
          </button> : <span style={privacyStyle}>Licence changes are restricted to authorised licence managers.</span>}
        </div>
        {renderLicenceTable(licences, portfolio)}
      </section>
      {formOpen && canManage ? (
      <section style={contextPanelStyle} aria-label="Create licence form">
        <h2 id="create-licence-form" style={h2Style}>Create licence</h2>
        <h3 style={h3Style}>1. Plan</h3>
        <label style={labelStyle}>Organisation
          <select value={String(form.organisationId)} onChange={(event) => setForm({ ...form, organisationId: event.target.value })}>
            <option value="">Select organisation</option>
            {portfolio.organisations.map((org) => <option key={org.id} value={org.id}>{organisationOptionLabel(org)}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Licence plan
          <select value={String(form.licencePlan)} onChange={(event) => setForm({ ...form, licencePlan: event.target.value })}>
            <option value="starter">Starter</option>
            <option value="professional">Professional</option>
            <option value="enterprise">Enterprise</option>
            <option value="custom">Custom</option>
          </select>
        </label>
        {form.licencePlan === "custom" ? <FormInput label="Custom plan name" required value={String(form.customPlanName)} onChange={(value) => setForm({ ...form, customPlanName: value })} /> : null}
        <FormInput label="Contract reference" value={String(form.contractReference)} onChange={(value) => setForm({ ...form, contractReference: value })} />
        <FormInput label="Billing reference" value={String(form.billingReference)} onChange={(value) => setForm({ ...form, billingReference: value })} />
        <FormInput label="Account owner" value={String(form.accountOwner)} onChange={(value) => setForm({ ...form, accountOwner: value })} />
        <h3 style={h3Style}>2. Entitlement</h3>
        <FormInput label="Purchased seats" type="number" required value={String(form.purchasedSeats)} onChange={(value) => setForm({ ...form, purchasedSeats: Number(value) })} />
        <FormInput label="Committed seats" type="number" value={String(form.allocatedSeats)} onChange={(value) => setForm({ ...form, allocatedSeats: Number(value) })} />
        <p style={privacyStyle}>Available seats: {availableSeats}. Minimum safe seat count: {committedSeats}. Pending invitations reserve seats in Phase 3.</p>
        <h3 style={h3Style}>3. Renewal and status</h3>
        <FormInput label="Start date" type="date" required value={String(form.startDate)} onChange={(value) => setForm({ ...form, startDate: value })} />
        <FormInput label="Renewal date" type="date" required value={String(form.renewalDate)} onChange={(value) => setForm({ ...form, renewalDate: value })} />
        <FormInput label="End date" type="date" value={String(form.endDate)} onChange={(value) => setForm({ ...form, endDate: value })} />
        <FormInput label="Renewal notice days" type="number" value={String(form.renewalNoticeDays)} onChange={(value) => setForm({ ...form, renewalNoticeDays: Number(value) })} />
        <label style={labelStyle}>Initial status
          <select value={String(form.licenceStatus)} onChange={(event) => setForm({ ...form, licenceStatus: event.target.value })}>
            <option value="draft">Draft</option>
            <option value="pending_approval">Pending approval</option>
            <option value="active">Active</option>
          </select>
        </label>
        <label style={labelStyle}>Billing status
          <select value={String(form.billingStatus)} onChange={(event) => setForm({ ...form, billingStatus: event.target.value })}>
            <option value="not_configured">Not configured</option>
            <option value="trial">Trial</option>
            <option value="active">Active</option>
            <option value="past_due">Past due</option>
          </select>
        </label>
        <label style={checkboxStyle}><input type="checkbox" checked={Boolean(form.autoRenew)} onChange={(event) => setForm({ ...form, autoRenew: event.target.checked })} /> Auto-renew</label>
        <label style={labelStyle}>Renewal notes
          <textarea value={String(form.renewalNotes)} onChange={(event) => setForm({ ...form, renewalNotes: event.target.value })} />
        </label>
        <h3 style={h3Style}>4. Review</h3>
        <p style={privacyStyle}>{labelise(form.licencePlan)} licence for {form.purchasedSeats} purchased seats, renewing on {form.renewalDate}. Seat limits are enforced server-side.</p>
        <div style={rowStyle}>
          <button type="button" style={primaryButtonStyle} onClick={() => void submit()}>Create licence</button>
          <button type="button" style={secondaryButtonStyle} onClick={() => setFormOpen(false)}>Cancel</button>
        </div>
      </section>
      ) : null}
    </div>
  );
}

function renderEnterpriseSettings(
  portfolio: EnterprisePortfolio,
  form: EnterpriseSettingsForm,
  setForm: (value: EnterpriseSettingsForm) => void,
  runAction: (action: string, payload: Record<string, unknown>) => void,
  canManage: boolean,
) {
  const organisation = portfolio.organisations.find((item) => item.id === form.organisationId) ?? portfolio.organisations[0];
  if (!organisation) {
    return (
      <section style={panelStyle}>
        <h2 style={h2Style}>Organisation settings</h2>
        <p style={mutedStyle}>No authorised organisation is available for settings.</p>
      </section>
    );
  }

  const save = () => runAction("update_organisation", {
    organisationId: organisation.id,
    expectedUpdatedAt: form.expectedUpdatedAt || organisation.updatedAt,
    tradingName: form.tradingName,
    website: form.website,
    primaryContactName: form.primaryContactName,
    primaryContactEmail: form.primaryContactEmail,
    primaryContactTelephone: form.primaryContactTelephone,
    onboardingNotes: form.onboardingNotes,
  });

  return (
    <div style={stackStyle}>
      <section style={contextPanelStyle} aria-label="Organisation settings context">
        <p style={eyebrowStyle}>Organisation settings</p>
        <h2 style={h2Style}>{organisation.name}</h2>
        <p style={mutedStyle}>These settings apply to this organisation only. Platform-owned licence, role and security controls remain governed by their dedicated capabilities.</p>
        <div style={definitionGridStyle}>
          <div><dt>Legal name</dt><dd>{organisation.legalName}</dd></div>
          <div><dt>Country</dt><dd>{organisation.country}</dd></div>
          <div><dt>Organisation status</dt><dd><AdminStatusBadge status={organisation.status} /></dd></div>
          <div><dt>Onboarding</dt><dd><AdminStatusBadge status={organisation.onboardingStatus} /></dd></div>
        </div>
      </section>
      <section style={panelStyle}>
        <h2 style={h2Style}>Organisation contact and onboarding</h2>
        <p style={mutedStyle}>Keep the organisation record current without exposing personal vault content or changing platform security policy.</p>
        <fieldset disabled={!canManage} style={fieldsetStyle}>
          <legend>Manageable organisation details</legend>
          <FormInput label="Trading name" value={form.tradingName} onChange={(tradingName) => setForm({ ...form, tradingName })} />
          <FormInput label="Website" type="url" value={form.website} onChange={(website) => setForm({ ...form, website })} />
          <FormInput label="Primary contact name" value={form.primaryContactName} onChange={(primaryContactName) => setForm({ ...form, primaryContactName })} />
          <FormInput label="Primary contact email" type="email" required value={form.primaryContactEmail} onChange={(primaryContactEmail) => setForm({ ...form, primaryContactEmail })} />
          <FormInput label="Primary contact telephone" value={form.primaryContactTelephone} onChange={(primaryContactTelephone) => setForm({ ...form, primaryContactTelephone })} />
          <label style={labelStyle}>Onboarding notes
            <textarea value={form.onboardingNotes} onChange={(event) => setForm({ ...form, onboardingNotes: event.target.value })} />
          </label>
        </fieldset>
        {canManage ? <button type="button" style={primaryButtonStyle} onClick={save}>Save organisation settings</button> : <p style={privacyStyle}>You have view-only access to this organisation. Settings changes are restricted to organisation administrators.</p>}
      </section>
    </div>
  );
}

function renderInvitations(
  invitations: EnterpriseInvitation[],
  portfolio: EnterprisePortfolio,
  form: EnterpriseInviteForm,
  setForm: (value: EnterpriseInviteForm) => void,
  enrolmentForm: { organisationId: string; licenceId: string; displayName: string; expiryDays: number; maxClaims: number; allowedEmailDomain: string; defaultRole: string },
  setEnrolmentForm: (value: { organisationId: string; licenceId: string; displayName: string; expiryDays: number; maxClaims: number; allowedEmailDomain: string; defaultRole: string }) => void,
  bulkRows: string,
  setBulkRows: (value: string) => void,
  runAction: (action: string, payload: Record<string, unknown>) => void,
  lifecycleForm: EnterpriseInvitationLifecycleForm,
  setLifecycleForm: (value: EnterpriseInvitationLifecycleForm) => void,
  showLinks = true,
  canManage = false,
) {
  const orgLicences = portfolio.licences.filter((licence) => licence.organisationId === form.organisationId);
  const linkLicences = portfolio.licences.filter((licence) => licence.organisationId === enrolmentForm.organisationId);
  const selectedInvitation = portfolio.invitations.find((item) => item.id === lifecycleForm.invitationId) ?? null;
  const requiresReason = ["revoked", "expired", "failed"].includes(lifecycleForm.status);
  return (
    <div style={twoColumnStyle}>
      <section style={panelStyle}>
        <h2 style={h2Style}>Invite organisation user</h2>
        {!canManage ? <p style={privacyStyle}>Invitation management is restricted to authorised organisation administrators.</p> : null}
        {canManage ? <>
        <label style={labelStyle}>Organisation
          <select value={String(form.organisationId)} onChange={(event) => setForm({ ...form, organisationId: event.target.value, licenceId: "" })}>
            <option value="">Select organisation</option>
            {portfolio.organisations.map((org) => <option key={org.id} value={org.id}>{organisationOptionLabel(org)}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Licence
          <select value={String(form.licenceId)} onChange={(event) => setForm({ ...form, licenceId: event.target.value })}>
            <option value="">No seat allocation</option>
            {orgLicences.map((licence) => <option key={licence.id} value={licence.id}>{licence.plan} · {licence.allocatedSeats}/{licence.purchasedSeats}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Invitation type
          <select value={String(form.invitationType)} onChange={(event) => setForm({ ...form, invitationType: event.target.value })}>
            <option value="enterprise_user">Enterprise user</option>
            <option value="organisation_admin">Organisation administrator</option>
          </select>
        </label>
        <label style={labelStyle}>Organisation role
          <select value={String(form.roleTemplate)} onChange={(event) => setForm({ ...form, roleTemplate: event.target.value })}>
            <option value="organisation_member">Organisation member</option>
            <option value="organisation_admin">Organisation administrator</option>
            <option value="organisation_licence_manager">Organisation licence manager</option>
            <option value="organisation_user_manager">Organisation user manager</option>
            <option value="organisation_reporting_viewer">Organisation reporting viewer</option>
            <option value="organisation_auditor">Organisation auditor/read-only</option>
          </select>
        </label>
        <FormInput label="Email" required value={String(form.email)} onChange={(value) => setForm({ ...form, email: value })} />
        <FormInput label="Full name" value={String(form.fullName)} onChange={(value) => setForm({ ...form, fullName: value })} />
        <FormInput label="Internal reference" value={String(form.internalReference)} onChange={(value) => setForm({ ...form, internalReference: value })} />
        <FormInput label="Department" value={String(form.department)} onChange={(value) => setForm({ ...form, department: value })} />
        <FormInput label="Expiry days" type="number" value={String(form.expiryDays)} onChange={(value) => setForm({ ...form, expiryDays: Number(value) })} />
        <label style={checkboxStyle}><input type="checkbox" checked={Boolean(form.requireMfa)} onChange={(event) => setForm({ ...form, requireMfa: event.target.checked })} /> Require MFA</label>
        <p style={privacyStyle}>Pending user invitations reserve one seat. Administrator invitations activate only after the recipient accepts the role.</p>
        <button type="button" style={primaryButtonStyle} onClick={() => runAction(form.invitationType === "organisation_admin" ? "invite_organisation_admin" : "invite_enterprise_user", form)}>Send invitation</button>
        <h2 style={h2Style}>Create enrolment link</h2>
        <label style={labelStyle}>Organisation
          <select value={enrolmentForm.organisationId} onChange={(event) => setEnrolmentForm({ ...enrolmentForm, organisationId: event.target.value, licenceId: "" })}>
            <option value="">Select organisation</option>
            {portfolio.organisations.map((org) => <option key={org.id} value={org.id}>{organisationOptionLabel(org)}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Licence
          <select value={enrolmentForm.licenceId} onChange={(event) => setEnrolmentForm({ ...enrolmentForm, licenceId: event.target.value })}>
            <option value="">Select licence</option>
            {linkLicences.map((licence) => <option key={licence.id} value={licence.id}>{licence.plan} · {licence.availableSeats} available</option>)}
          </select>
        </label>
        <FormInput label="Display name" required value={enrolmentForm.displayName} onChange={(displayName) => setEnrolmentForm({ ...enrolmentForm, displayName })} />
        <FormInput label="Claim limit" type="number" value={String(enrolmentForm.maxClaims)} onChange={(value) => setEnrolmentForm({ ...enrolmentForm, maxClaims: Number(value) })} />
        <FormInput label="Expiry days" type="number" value={String(enrolmentForm.expiryDays)} onChange={(value) => setEnrolmentForm({ ...enrolmentForm, expiryDays: Number(value) })} />
        <FormInput label="Allowed email domain" value={enrolmentForm.allowedEmailDomain} onChange={(allowedEmailDomain) => setEnrolmentForm({ ...enrolmentForm, allowedEmailDomain })} />
        <button type="button" style={primaryButtonStyle} onClick={() => runAction("create_enrolment_link", enrolmentForm)}>Create enrolment link</button>
        <h2 style={h2Style}>Bulk invitations</h2>
        <p style={privacyStyle}>Bulk dispatch is not available in this workflow yet. You can validate a CSV before a future governed send operation.</p>
        <textarea aria-label="Bulk invitation CSV" style={{ minHeight: 120 }} value={bulkRows} onChange={(event) => setBulkRows(event.target.value)} />
        <button type="button" style={secondaryButtonStyle} onClick={() => runAction("validate_bulk_invitations", { rows: parseBulkRows(bulkRows) })}>Validate CSV</button>
        </> : null}
      </section>
      <section style={panelStyle}>
        <h2 style={h2Style}>Invitations</h2>
        {selectedInvitation && canManage ? (
          <section style={contextPanelStyle} aria-label="Invitation lifecycle action">
            <h3 style={h3Style}>Invitation lifecycle action</h3>
            <dl style={definitionGridStyle}>
              <div><dt>Recipient</dt><dd>{selectedInvitation.fullName || selectedInvitation.email}</dd></div>
              <div><dt>Current status</dt><dd><AdminStatusBadge status={selectedInvitation.status} /></dd></div>
              <div><dt>Seat</dt><dd>{selectedInvitation.seatId ? "Reserved" : "Not reserved"}</dd></div>
              <div><dt>Resends</dt><dd>{selectedInvitation.resendCount}</dd></div>
            </dl>
            <label style={labelStyle}>Action
              <select value={lifecycleForm.status} onChange={(event) => setLifecycleForm({ ...lifecycleForm, status: event.target.value })}>
                {getInvitationLifecycleOptions(selectedInvitation.status).map((option) => <option key={option.status} value={option.status}>{option.label}</option>)}
              </select>
            </label>
            <label style={labelStyle}>Reason {requiresReason ? "*" : ""}
              <input value={lifecycleForm.reason} onChange={(event) => setLifecycleForm({ ...lifecycleForm, reason: event.target.value })} placeholder={requiresReason ? "Required for revoke, expire, or failure." : "Optional note for audit context."} />
            </label>
            <p style={privacyStyle}>{invitationLifecycleConsequence(lifecycleForm.status, selectedInvitation)}</p>
            <div style={actionsCellStyle}>
              <button
                type="button"
                style={primaryButtonStyle}
                disabled={requiresReason && !lifecycleForm.reason.trim()}
                onClick={() => runAction("update_invitation", {
                  invitationId: lifecycleForm.invitationId,
                  status: lifecycleForm.status,
                  reason: lifecycleForm.reason,
                })}
              >
                Confirm invitation action
              </button>
              <button type="button" style={secondaryButtonStyle} onClick={() => setLifecycleForm({ invitationId: "", status: "sent", reason: "" })}>Cancel</button>
            </div>
          </section>
        ) : null}
        <div style={tableWrapStyle}>
          <table style={tableStyle}>
            <thead><tr><th>Recipient</th><th>Role</th><th>Status</th><th>Seat</th><th>Expires</th><th>Actions</th></tr></thead>
            <tbody>
              {invitations.map((item) => (
                <tr key={item.id}>
                  <td>{item.fullName || item.email}<small>{item.email}</small></td>
                  <td>{labelise(item.roleTemplate)}</td>
                  <td><AdminStatusBadge status={item.status} /></td>
                  <td>{item.seatId ? "Reserved" : "Not reserved"}</td>
                  <td>{formatDate(item.expiresAt)}</td>
                  <td style={actionsCellStyle}>
                    {canManage && getInvitationLifecycleOptions(item.status).length ? (
                      <>
                        <button type="button" onClick={() => setLifecycleForm({ invitationId: item.id, status: "sent", reason: "" })}>Resend</button>
                        <button type="button" onClick={() => setLifecycleForm({ invitationId: item.id, status: "revoked", reason: "" })}>Revoke</button>
                        <button type="button" onClick={() => setLifecycleForm({ invitationId: item.id, status: "expired", reason: "" })}>Expire</button>
                      </>
                    ) : <span style={mutedInlineStyle}>Terminal state</span>}
                  </td>
                </tr>
              ))}
              {invitations.length === 0 ? <tr><td colSpan={6}>No enterprise invitations match this view.</td></tr> : null}
            </tbody>
          </table>
        </div>
        {showLinks ? <>
        <h2 style={h2Style}>Registration links</h2>
        <p style={privacyStyle}>Create and manage organisation enrolment links here. Sharing a link starts enterprise registration; it does not grant access to private vault content.</p>
        <table style={tableStyle}>
          <thead><tr><th>Name</th><th>Status</th><th>Claims</th><th>Domain</th><th>Actions</th></tr></thead>
          <tbody>
            {portfolio.enrolmentLinks.map((link) => (
              <tr key={link.id}><td>{link.displayName}</td><td><AdminStatusBadge status={link.status} /></td><td>{link.claimsUsed}/{link.maxClaims}</td><td>{link.allowedEmailDomain || "Any"}</td><td><button type="button" onClick={() => runAction("update_enrolment_link", { enrolmentLinkId: link.id, status: "revoked" })}>Revoke</button></td></tr>
            ))}
            {portfolio.enrolmentLinks.length === 0 ? <tr><td colSpan={5}>No enrolment links have been created.</td></tr> : null}
          </tbody>
        </table>
        </> : null}
      </section>
    </div>
  );
}

function renderRegistrationLinks(
  portfolio: EnterprisePortfolio,
  form: { organisationId: string; licenceId: string; displayName: string; expiryDays: number; maxClaims: number; allowedEmailDomain: string; defaultRole: string },
  setForm: (value: typeof form) => void,
  runAction: (action: string, payload: Record<string, unknown>) => void,
  copiedLinkId: string | null,
  copyLink: (link: EnterpriseEnrolmentLink) => void | Promise<void>,
) {
  const licences = portfolio.licences.filter((item) => item.organisationId === form.organisationId);
  return <div style={stackStyle}>
    <AdminStatStrip label="Registration links" items={[
      { label: "Links", value: portfolio.enrolmentLinks.length },
      { label: "Claims used", value: portfolio.enrolmentLinks.reduce((sum, item) => sum + item.claimsUsed, 0) },
      { label: "Active", value: portfolio.enrolmentLinks.filter((item) => item.status === "active").length },
    ]} />
    <details className="lf-admin-table-card lf-admin-form-card lf-enterprise-create-link">
      <summary className="lf-admin-row-button"><Icon name="add_link" size={18} />Create link</summary>
      <section aria-label="Create registration link" style={gridStyle}>
        <label style={labelStyle}>Organisation<select value={form.organisationId} onChange={(event) => setForm({ ...form, organisationId: event.target.value, licenceId: "" })}><option value="">Select organisation</option>{portfolio.organisations.map((org) => <option key={org.id} value={org.id}>{organisationOptionLabel(org)}</option>)}</select></label>
        <label style={labelStyle}>Licence<select value={form.licenceId} onChange={(event) => setForm({ ...form, licenceId: event.target.value })}><option value="">Select licence</option>{licences.map((licence) => <option key={licence.id} value={licence.id}>{labelise(licence.plan)} · {licence.availableSeats} available</option>)}</select></label>
        <FormInput label="Link name" required value={form.displayName} onChange={(displayName) => setForm({ ...form, displayName })} />
        <FormInput label="Maximum claims" type="number" value={String(form.maxClaims)} onChange={(value) => setForm({ ...form, maxClaims: Number(value) })} />
        <FormInput label="Expires after (days)" type="number" value={String(form.expiryDays)} onChange={(value) => setForm({ ...form, expiryDays: Number(value) })} />
        <FormInput label="Only for email domain (optional)" value={form.allowedEmailDomain} onChange={(allowedEmailDomain) => setForm({ ...form, allowedEmailDomain })} />
      </section>
      <div><button type="button" style={primaryButtonStyle} disabled={!form.organisationId || !form.licenceId || !form.displayName.trim()} onClick={() => runAction("create_enrolment_link", form)}>Create registration link</button></div>
    </details>
    {/* Share each active link: QR code for posters, ready-made email for newsletters (UX review 2). */}
    {portfolio.enrolmentLinks.filter((link) => link.status === "active" && link.stagingClaimPath).map((link) => (
      <ShareSignupLink key={`share-${link.id}`} name={link.displayName} organisationName={portfolio.organisations.find((org) => org.id === link.organisationId)?.name ?? "Your organisation"} path={String(link.stagingClaimPath)} />
    ))}
    <section className="lf-admin-table-card" style={{ overflowX: "auto" }}>
      <table className="lf-admin-data-table"><caption>Organisation registration links</caption><thead><tr><th>Link</th><th>Organisation</th><th>Claims</th><th>Expires</th><th>Status</th><th><span className="lf-visually-hidden">Actions</span></th></tr></thead><tbody>{portfolio.enrolmentLinks.map((link) => <tr key={link.id}><td><span className="lf-admin-cell-title">{link.displayName}</span><small>{link.allowedEmailDomain || "Any email domain"}</small>{link.stagingClaimPath ? <code style={linkCodeStyle}>{link.stagingClaimPath}</code> : null}</td><td>{portfolio.organisations.find((org) => org.id === link.organisationId)?.name || "–"}</td><td>{link.claimsUsed} of {link.maxClaims}</td><td>{formatDate(link.expiresAt)}</td><td><AdminStatusBadge status={link.status} /></td><td style={actionsCellStyle}>{link.stagingClaimPath ? <button type="button" className="lf-admin-row-button" onClick={() => void copyLink(link)}>{copiedLinkId === link.id ? "Copied" : "Copy link"}</button> : null}{["active", "paused"].includes(link.status) ? <button type="button" className="lf-admin-row-button" onClick={() => runAction("update_enrolment_link", { enrolmentLinkId: link.id, status: link.status === "active" ? "paused" : "active" })}>{link.status === "active" ? "Pause" : "Reactivate"}</button> : null}</td></tr>)}{portfolio.enrolmentLinks.length === 0 ? <tr><td colSpan={6}><AdminEmptyState icon="link" title="No registration links">Create a link to share with a group, for example an employer’s staff or a firm’s new clients.</AdminEmptyState></td></tr> : null}</tbody></table>
    </section>
    <p className="lf-admin-table-card-note">Registration shows who joined and claimed a seat. It never measures what people keep in their Vault.</p>
  </div>;
}

function renderUsersAndSeats(
  portfolio: EnterprisePortfolio,
  runAction: (action: string, payload: Record<string, unknown>) => void,
  lifecycleForm: EnterpriseMembershipLifecycleForm,
  setLifecycleForm: (value: EnterpriseMembershipLifecycleForm) => void,
  canManage: boolean,
) {
  const seats = portfolio.summary.seats;
  const selectedMember = portfolio.memberships.find((item) => item.id === lifecycleForm.membershipId) ?? null;
  return (
    <div style={stackStyle}>
      <section style={gridStyle}>
        <AdminMetricCard label="Purchased seats" value={String(seats.purchased)} detail="Total seats bought" />
        <AdminMetricCard label="Active seats" value={String(seats.active)} detail="Currently consuming entitlement" />
        <AdminMetricCard label="Invited/reserved seats" value={String(seats.invited)} detail="Pending invitation reservations" />
        <AdminMetricCard label="Suspended seats" value={String(seats.suspended)} detail="Temporarily unavailable" />
        <AdminMetricCard label="Available seats" value={String(seats.available ?? 0)} detail="Remaining capacity" />
        <AdminMetricCard label="Expired invitations" value={String(portfolio.invitations.filter((item) => item.status === "expired").length)} detail="No longer claimable" />
        <AdminMetricCard label="Revoked invitations" value={String(portfolio.invitations.filter((item) => item.status === "revoked").length)} detail="Cancelled invitations" />
      </section>
      <section style={panelStyle}>
        <h2 style={h2Style}>Users and seats</h2>
        {selectedMember && canManage ? (
          <section style={contextPanelStyle} aria-label="Membership lifecycle action">
            <h3 style={h3Style}>Membership lifecycle action</h3>
            <dl style={definitionGridStyle}>
              <div><dt>Member</dt><dd>{selectedMember.fullName || selectedMember.email}</dd></div>
              <div><dt>Current status</dt><dd><AdminStatusBadge status={selectedMember.status} /></dd></div>
              <div><dt>Role</dt><dd>{labelise(selectedMember.organisationRole)}</dd></div>
              <div><dt>Seat</dt><dd>{selectedMember.seatId ? "Assigned" : "No seat"}</dd></div>
            </dl>
            <label style={labelStyle}>Action
              <select value={lifecycleForm.status} onChange={(event) => setLifecycleForm({ ...lifecycleForm, status: event.target.value })}>
                {getMembershipLifecycleOptions(selectedMember.status).map((option) => <option key={option.status} value={option.status}>{option.label}</option>)}
              </select>
            </label>
            <label style={labelStyle}>Reason *
              <input value={lifecycleForm.reason} onChange={(event) => setLifecycleForm({ ...lifecycleForm, reason: event.target.value })} placeholder="Required before changing organisation access." />
            </label>
            <p style={privacyStyle}>{membershipLifecycleConsequence(lifecycleForm.status, selectedMember)}</p>
            <div style={actionsCellStyle}>
              <button
                type="button"
                style={primaryButtonStyle}
                disabled={!lifecycleForm.reason.trim() || getMembershipLifecycleOptions(selectedMember.status).length === 0}
                onClick={() => runAction("transition_membership", {
                  membershipId: lifecycleForm.membershipId,
                  status: lifecycleForm.status,
                  reason: lifecycleForm.reason,
                })}
              >
                Confirm membership action
              </button>
              <button type="button" style={secondaryButtonStyle} onClick={() => setLifecycleForm({ membershipId: "", status: "suspended", reason: "" })}>Cancel</button>
            </div>
          </section>
        ) : null}
        <div style={tableWrapStyle}>
          <table style={tableStyle}>
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Membership</th><th>Seat</th><th>Onboarding</th><th>Consent</th><th>Actions</th></tr></thead>
            <tbody>
              {portfolio.memberships.map((member) => (
                <tr key={member.id}>
                  <td>{member.fullName || "Not set"}<small>{member.department || member.internalReference || "No reference"}</small></td>
                  <td>{member.email}</td>
                  <td>{labelise(member.organisationRole)}</td>
                  <td><AdminStatusBadge status={member.status} /></td>
                  <td>{member.seatId ? <AdminStatusBadge status={member.status === "removed" ? "released" : member.status === "suspended" ? "suspended" : "active"} /> : "No seat"}</td>
                  <td>{labelise(member.onboardingStatus)}</td>
                  <td><AdminStatusBadge status={member.consentStatus} /></td>
                  <td style={actionsCellStyle}>
                    {canManage && getMembershipLifecycleOptions(member.status).length ? (
                      <>
                        <button type="button" onClick={() => setLifecycleForm({ membershipId: member.id, status: member.status === "suspended" ? "active" : "suspended", reason: "" })}>{member.status === "suspended" ? "Reactivate" : "Suspend"}</button>
                        <button type="button" onClick={() => setLifecycleForm({ membershipId: member.id, status: "removed", reason: "" })}>Remove</button>
                      </>
                    ) : <span style={mutedInlineStyle}>Terminal state</span>}
                  </td>
                </tr>
              ))}
              {portfolio.memberships.length === 0 ? <tr><td colSpan={8}>No organisation users have accepted access yet. Invite users from the Invitations workspace.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p style={privacyStyle}>Removing organisation access releases the seat but does not delete the person’s personal Legacy Fortress account or vault.</p>
      </section>
    </div>
  );
}

function renderAdoption(portfolio: EnterprisePortfolio, organisations: EnterpriseOrganisation[]) {
  const visible = new Set(organisations.map((org) => org.id));
  const rows = portfolio.adoptionBands.filter((item) => visible.has(item.organisationId));
  return (
    <section style={panelStyle}>
      <h2 style={h2Style}>Adoption and completeness bands</h2>
      <p style={mutedStyle}>Bands use invitation acceptance and seat-utilisation ratios only. They do not inspect vault contents or individual financial values.</p>
      <div style={tableWrapStyle}>
        <table style={tableStyle}>
          <thead><tr><th>Organisation</th><th>Band</th><th>Acceptance</th><th>Seat utilisation</th><th>Consent</th><th>Risk reasons</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.organisationId}>
                <td>{row.organisationName}</td>
                <td>{row.band}</td>
                <td>{row.acceptanceRate}%</td>
                <td>{row.seatUtilisation}%</td>
                <td>{row.consentRestricted ? "Restricted" : "Reportable"}</td>
                <td>{portfolio.risk.find((risk) => risk.organisationId === row.organisationId)?.reasons.join(" ") || "No current risk triggers."}</td>
                <td><Link href={`/enterprise/organisations/${row.organisationId}`}>View organisation</Link></td>
              </tr>
            ))}
            {rows.length === 0 ? <tr><td colSpan={7}>No adoption rows match this view.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function renderReports(
  portfolio: EnterprisePortfolio,
  reportType: string,
  setReportType: (value: string) => void,
  requestExport: (reportType: string) => void,
) {
  const hidden = portfolio.summary.consentRestricted;
  return (
    <div style={stackStyle}>
      <AdminNote icon="shield_lock">Reports use organisation totals only. Groups smaller than {portfolio.privacyBoundary.reportingMinimumCohort} people are hidden, and private Vault fields are never included.</AdminNote>
      <AdminStatStrip label="Report summary" items={[
        { label: "Seats in use", value: `${portfolio.summary.seats.allocated} / ${portfolio.summary.seats.purchased}` },
        { label: "Invitations accepted", value: `${portfolio.invitations.filter((item) => item.status === "accepted").length} / ${portfolio.invitations.length}` },
        { label: "Renewals due", value: portfolio.summary.renewalsDue },
        { label: "Chose not to be counted", value: hidden },
      ]} />
      {Number(hidden) > 0 ? <p className="lf-admin-measures-note">{Number(hidden) === 1 ? "1 person chose not to be counted" : `${hidden} people chose not to be counted`} in these reports.</p> : null}
      <section className="lf-admin-table-card" style={{ overflowX: "auto" }}>
        <table className="lf-admin-data-table">
          <caption>Reports you can export</caption>
          <thead><tr><th>Report</th><th>What it shows</th><th>Smallest group</th><th>Format</th><th><span className="lf-visually-hidden">Export</span></th></tr></thead>
          <tbody>
            {portfolio.reports.map((report) => (
              <tr key={report.type}>
                <td><span className="lf-admin-cell-title">{report.label.charAt(0) + report.label.slice(1).toLowerCase()}</span></td>
                <td>{REPORT_DESCRIPTIONS[report.type] ?? labelise(report.aggregation)}</td>
                <td>{report.minimumCohort} people</td>
                <td>{report.exportAllowed ? "CSV" : "View only"}</td>
                <td>{report.exportAllowed && report.privateVaultFieldsExcluded ? <button type="button" className="lf-admin-row-button" onClick={() => { setReportType(report.type); requestExport(report.type); }} aria-label={`Export ${report.label}`}>Export</button> : null}</td>
              </tr>
            ))}
            {portfolio.reports.length === 0 ? <tr><td colSpan={5}><AdminEmptyState icon="bar_chart" title="No reports available">Your role doesn’t include any reports.</AdminEmptyState></td></tr> : null}
          </tbody>
        </table>
      </section>
      <p className="lf-admin-table-card-note">Exports need permission and reporting consent, are recorded in the audit log and never include Vault values, documents, wishes, notes, account numbers or policy details.</p>
    </div>
  );
}

const REPORT_DESCRIPTIONS: Record<string, string> = {
  portfolio: "Organisations, licences and seats in one summary",
  licence_utilisation: "Seats used against seats bought",
  seat_availability: "Seats still available, by organisation",
  invitation_status: "Invitations sent and accepted",
  invitation_acceptance: "Invitations accepted, by organisation",
  membership_status: "Members by status",
  onboarding_completion: "Organisations that finished set-up",
  renewal_pipeline: "Licences renewing in the next 90 days",
  adoption_bands: "Organisations grouped by seat use",
  organisation_risk: "Low use or overdue renewal",
  consent_readiness: "Members who agreed to reporting",
};

function renderConsent(portfolio: EnterprisePortfolio, organisations: EnterpriseOrganisation[]) {
  return (
    <section style={panelStyle}>
      <h2 style={h2Style}>Consent and compliance</h2>
      <p style={mutedStyle}>Mandatory organisation terms are tracked separately from optional adviser, marketing and reporting/export consent.</p>
      <div style={tableWrapStyle}>
        <table style={tableStyle}>
          <thead><tr><th>Organisation</th><th>Reporting consent</th><th>Adviser insight</th><th>Marketing</th><th>Export</th><th>Minimum cohort</th><th>Eligibility</th><th>Actions</th></tr></thead>
          <tbody>
            {organisations.map((org) => {
              const consent = portfolio.consent[org.id];
              const readiness = portfolio.reportRows.consentReadiness.find((row) => row.organisationId === org.id);
              const eligible = Boolean(readiness?.reportingEligible && readiness.exportEligible);
              return (
                <tr key={org.id}>
                  <td>{org.name}</td>
                  <td>{consent?.reportingConsent ? "Accepted" : "Restricted"}</td>
                  <td>{consent?.adviserInsightConsent ? "Accepted" : "Declined or missing"}</td>
                  <td>{consent?.marketingConsent ? "Accepted" : "Declined or missing"}</td>
                  <td>{consent?.exportPermission ? "Permitted" : "Blocked"}</td>
                  <td>{consent?.minimumReportingCohort ?? portfolio.privacyBoundary.reportingMinimumCohort}</td>
                  <td>{eligible ? "Report/export eligible" : "Consent or threshold restricted"}</td>
                <td><Link href={`/enterprise/organisations/${org.id}#audit`}>View audit history</Link></td>
                </tr>
              );
            })}
            {organisations.length === 0 ? <tr><td colSpan={8}>No consent rows match this view.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <p style={privacyStyle}>Administrators cannot accept consent on behalf of users. Restricted cohorts are suppressed before report rendering and export.</p>
    </section>
  );
}

function renderRenewals(licences: EnterpriseLicence[], portfolio: EnterprisePortfolio) {
  const orgName = (id: string) => portfolio.organisations.find((org) => org.id === id)?.name ?? "Unknown organisation";
  const renewalRows = licences.filter((licence) => ["due_90", "due_60", "due_30", "overdue"].includes(licence.renewalRisk));
  return (
    <section style={panelStyle}>
      <h2 style={h2Style}>Renewals</h2>
      <p style={mutedStyle}>Upcoming and overdue renewals are calculated from real persisted licence renewal dates.</p>
      <div style={tableWrapStyle}>
        <table style={tableStyle}>
          <thead><tr><th>Organisation</th><th>Plan</th><th>Seats</th><th>Renewal date</th><th>Risk</th><th>Account owner</th><th>Action</th></tr></thead>
          <tbody>
            {renewalRows.map((licence) => (
              <tr key={licence.id}>
                <td>{orgName(licence.organisationId)}</td>
                <td>{licence.plan === "custom" ? licence.customPlanName || "Custom" : labelise(licence.plan)}</td>
                <td>{licence.purchasedSeats}</td>
                <td>{formatDate(licence.renewalDate)}</td>
                <td>{labelise(licence.renewalRisk)}</td>
                <td>{licence.accountOwner ?? "Unassigned"}</td>
                <td><Link href={`/enterprise/licences/${licence.id}#renewals`}>Start renewal</Link></td>
              </tr>
            ))}
            {renewalRows.length === 0 ? <tr><td colSpan={7}>No licences are currently due for renewal.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function renderFilterBar(
  filters: EnterpriseFilters,
  setFilters: (value: EnterpriseFilters) => void,
  clear: () => void,
  save: () => void,
  savedViewName: string,
  setSavedViewName: (value: string) => void,
  organisations: EnterpriseOrganisation[],
  savedViews: EnterprisePortfolio["savedViews"],
  openSavedView: (view: EnterprisePortfolio["savedViews"][number]) => void,
  deleteSavedView: (view: EnterprisePortfolio["savedViews"][number]) => void,
) {
  const accountOwners = Array.from(new Set(organisations.map((org) => org.accountOwner).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b));
  const activeFilters = [
    ["organisation", filters.organisation],
    ["status", filters.status],
    ["type", filters.type],
    ["licence", filters.licence],
    ["licencePlan", filters.licencePlan],
    ["billingStatus", filters.billingStatus],
    ["renewal", filters.renewal],
    ["utilisation", filters.utilisation],
    ["invitation", filters.invitation],
    ["adoption", filters.adoption],
    ["consent", filters.consent],
    ["risk", filters.risk],
    ["country", filters.country],
    ["accountOwner", filters.accountOwner],
    ["onboarding", filters.onboarding],
    ["membership", filters.membership],
    ["role", filters.role],
    ["dateRange", filters.dateRange],
    ["synthetic", filters.synthetic],
  ].filter(([, value]) => value);
  return (
    <section style={filterBarStyle} aria-label="Enterprise filters">
      <FormInput label="Organisation" value={filters.organisation} onChange={(value) => setFilters({ ...filters, organisation: value })} />
      <label style={labelStyle}>Status
        <select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}>
          <option value="">Any</option>
          <option value="draft">Draft</option>
          <option value="pending_setup">Pending setup</option>
          <option value="pending_administrator_acceptance">Pending administrator acceptance</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="expiring">Expiring</option>
          <option value="cancelled">Cancelled</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      <label style={labelStyle}>Organisation type
        <select value={filters.type} onChange={(event) => setFilters({ ...filters, type: event.target.value })}>
          <option value="">Any</option>
          <option value="employer">Employer</option>
          <option value="law_firm">Law firm</option>
          <option value="wealth_manager">Wealth manager</option>
          <option value="insurer">Insurer</option>
          <option value="funeral_provider">Funeral provider</option>
          <option value="employee_benefit_provider">Employee-benefit provider</option>
          <option value="enterprise_reseller">Enterprise reseller</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label style={labelStyle}>Licence
        <select value={filters.licence} onChange={(event) => setFilters({ ...filters, licence: event.target.value })}>
          <option value="">Any</option>
          <option value="draft">Draft</option>
          <option value="pending_approval">Pending approval</option>
          <option value="active">Active</option>
          <option value="expiring">Expiring</option>
          <option value="suspended">Suspended</option>
          <option value="cancelled">Cancelled</option>
          <option value="expired">Expired</option>
        </select>
      </label>
      <label style={labelStyle}>Plan
        <select value={filters.licencePlan} onChange={(event) => setFilters({ ...filters, licencePlan: event.target.value })}>
          <option value="">Any</option>
          <option value="starter">Starter</option>
          <option value="professional">Professional</option>
          <option value="enterprise">Enterprise</option>
          <option value="custom">Custom</option>
        </select>
      </label>
      <button type="button" style={secondaryButtonStyle} onClick={clear}>Reset</button>
      <details style={moreFiltersStyle}>
        <summary>More filters and saved views</summary>
      <label style={labelStyle}>Billing status
        <select value={filters.billingStatus} onChange={(event) => setFilters({ ...filters, billingStatus: event.target.value })}>
          <option value="">Any</option>
          <option value="not_configured">Not configured</option>
          <option value="trial">Trial</option>
          <option value="active">Active</option>
          <option value="past_due">Past due</option>
          <option value="suspended">Suspended</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </label>
      <label style={labelStyle}>Renewal period
        <select value={filters.renewal} onChange={(event) => setFilters({ ...filters, renewal: event.target.value })}>
          <option value="">Any</option>
          <option value="due_90">Due within 90 days</option>
          <option value="due_60">Due within 60 days</option>
          <option value="due_30">Due within 30 days</option>
          <option value="overdue">Overdue</option>
          <option value="normal">Not due</option>
        </select>
      </label>
      <label style={labelStyle}>Seat utilisation
        <select value={filters.utilisation} onChange={(event) => setFilters({ ...filters, utilisation: event.target.value })}>
          <option value="">Any</option>
          <option value="0_25">0-25%</option>
          <option value="26_50">26-50%</option>
          <option value="51_75">51-75%</option>
          <option value="76_90">76-90%</option>
          <option value="91_100">91-100%</option>
          <option value="over_capacity">Over capacity</option>
        </select>
      </label>
      <label style={labelStyle}>Invitation
        <select value={filters.invitation} onChange={(event) => setFilters({ ...filters, invitation: event.target.value })}>
          <option value="">Any</option>
          <option value="scheduled">Scheduled</option>
          <option value="sent">Sent</option>
          <option value="delivered">Delivered</option>
          <option value="accepted">Accepted</option>
          <option value="expired">Expired</option>
          <option value="revoked">Revoked</option>
          <option value="failed">Failed</option>
        </select>
      </label>
      <label style={labelStyle}>Membership
        <select value={filters.membership} onChange={(event) => setFilters({ ...filters, membership: event.target.value })}>
          <option value="">Any</option>
          <option value="invited">Invited</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="removed">Removed</option>
        </select>
      </label>
      <label style={labelStyle}>Organisation role
        <select value={filters.role} onChange={(event) => setFilters({ ...filters, role: event.target.value })}>
          <option value="">Any</option>
          <option value="organisation_admin">Organisation administrator</option>
          <option value="organisation_licence_manager">Licence manager</option>
          <option value="organisation_user_manager">User manager</option>
          <option value="organisation_reporting_viewer">Reporting viewer</option>
          <option value="organisation_auditor">Auditor/read-only</option>
          <option value="organisation_member">Organisation member</option>
        </select>
      </label>
      <label style={labelStyle}>Adoption
        <select value={filters.adoption} onChange={(event) => setFilters({ ...filters, adoption: event.target.value })}>
          <option value="">Any</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </label>
      <label style={labelStyle}>Consent
        <select value={filters.consent} onChange={(event) => setFilters({ ...filters, consent: event.target.value })}>
          <option value="">Any</option>
          <option value="reportable">Reportable</option>
          <option value="restricted">Restricted</option>
        </select>
      </label>
      <label style={labelStyle}>Risk
        <select value={filters.risk} onChange={(event) => setFilters({ ...filters, risk: event.target.value })}>
          <option value="">Any</option>
          <option value="normal">Normal</option>
          <option value="watch">Watch</option>
          <option value="at_risk">At risk</option>
          <option value="critical">Critical</option>
          <option value="restricted">Restricted</option>
        </select>
      </label>
      <FormInput label="Country" value={filters.country} onChange={(value) => setFilters({ ...filters, country: value })} />
      <label style={labelStyle}>Date range
        <select value={filters.dateRange} onChange={(event) => setFilters({ ...filters, dateRange: event.target.value })}>
          <option value="">Any</option>
          <option value="last_30">Last 30 days</option>
          <option value="last_90">Last 90 days</option>
          <option value="this_year">This year</option>
        </select>
      </label>
      <label style={labelStyle}>Synthetic/UAT
        <select value={filters.synthetic} onChange={(event) => setFilters({ ...filters, synthetic: event.target.value })}>
          <option value="">Any</option>
          <option value="synthetic">Synthetic/UAT only</option>
          <option value="non_synthetic">Non-synthetic only</option>
        </select>
      </label>
      <label style={labelStyle}>Account owner
        <select value={filters.accountOwner} onChange={(event) => setFilters({ ...filters, accountOwner: event.target.value })}>
          <option value="">Any</option>
          {accountOwners.map((owner) => <option key={owner} value={owner}>{owner}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Onboarding
        <select value={filters.onboarding} onChange={(event) => setFilters({ ...filters, onboarding: event.target.value })}>
          <option value="">Any</option>
          <option value="not_started">Not started</option>
          <option value="pending">Pending</option>
          <option value="in_progress">In progress</option>
          <option value="blocked">Blocked</option>
          <option value="complete">Complete</option>
        </select>
      </label>
      <FormInput label="Saved view name" value={savedViewName} onChange={setSavedViewName} />
      <button type="button" style={secondaryButtonStyle} onClick={save}>Save view</button>
      <div style={savedViewsStyle} aria-label="Saved enterprise views">
        {savedViews.map((view) => (
          <span key={view.id} style={savedViewChipStyle}>
            <button type="button" onClick={() => openSavedView(view)}>{view.name}{view.isDefault ? " (default)" : ""}</button>
            <small>{labelise(view.view_type)} · {labelise(view.shareScope)}</small>
            <button type="button" aria-label={`Delete ${view.name}`} onClick={() => deleteSavedView(view)}>Delete</button>
          </span>
        ))}
        {savedViews.length === 0 ? <span style={mutedInlineStyle}>No saved views yet.</span> : null}
      </div>
      </details>
      {activeFilters.length ? (
        <div style={filterChipsStyle}>
          {activeFilters.map(([key, value]) => (
            <button key={key} type="button" style={chipStyle} onClick={() => setFilters({ ...filters, [key]: "" })}>
              {labelise(key)}: {labelise(String(value))} x
            </button>
          ))}
          <button type="button" style={secondaryButtonStyle} onClick={clear}>Clear all</button>
        </div>
      ) : null}
    </section>
  );
}

function renderOrganisationTable(organisations: EnterpriseOrganisation[], portfolio: EnterprisePortfolio, runAction?: (action: string, payload: Record<string, unknown>) => void, configureLicence?: (organisationId: string) => void) {
  return (
    <div style={tableWrapStyle}>
      <table style={tableStyle}>
        <thead><tr><th>Organisation</th><th>Type</th><th>Status</th><th>Licence summary</th><th>Primary administrator</th><th>Account owner</th><th>Onboarding</th><th>Risk</th><th>Actions</th></tr></thead>
        <tbody>
          {organisations.map((org) => {
            const orgLicences = portfolio.licences.filter((licence) => licence.organisationId === org.id);
            const seats = orgLicences.reduce((sum, licence) => sum + licence.purchasedSeats, 0);
            const active = orgLicences.reduce((sum, licence) => sum + licence.activeSeats, 0);
            return (
              <tr key={org.id}>
                <td><div className="lf-v52-organisation-identity"><BrandMark name={org.name} /><span>{org.name}<small>{org.registrationNumber ?? org.legalName}</small></span></div></td>
                <td>{labelise(org.type)}</td>
                <td>{labelise(org.status)}</td>
                <td>
                  {orgLicences.length ? `${active}/${seats} seats` : "No licence configured"}
                  {orgLicences[0] ? <small>{labelise(orgLicences[0].plan)} · {labelise(orgLicences[0].status)} · {orgLicences[0].availableSeats} available · renews {formatDate(orgLicences[0].renewalDate)}</small> : null}
                </td>
                <td>{org.nominatedAdminEmail ?? org.primaryContactEmail ?? "No organisation administrator has accepted access."}<small>Prepare administrator invitation</small></td>
                <td>{org.accountOwner ?? "Unassigned"}</td>
                <td>{labelise(org.onboardingStatus ?? "not_started")}</td>
                <td>{labelise(org.risk)}</td>
                <td style={actionsCellStyle}>
                  <Link href={`/enterprise/organisations/${org.id}`}>View</Link>
                  <Link href={`/enterprise/organisations/${org.id}#settings`}>Edit</Link>
                  {orgLicences[0] ? <Link href={`/enterprise/licences/${orgLicences[0].id}`}>Manage licence</Link> : <button type="button" disabled={!configureLicence} onClick={() => configureLicence?.(org.id)}>Configure licence</button>}
                  <Link href={`/enterprise/organisations/${org.id}#users`}>Manage users</Link>
                  <Link href={`/enterprise/organisations/${org.id}#invitations`}>Invite administrator</Link>
                  <button type="button" disabled={!runAction} onClick={() => runAction?.("transition_organisation", { organisationId: org.id, status: org.status === "suspended" ? "active" : "suspended", reason: "Updated from organisation list" })}>{org.status === "suspended" ? "Reactivate" : "Suspend"}</button>
                  <button type="button" disabled={!runAction} onClick={() => runAction?.("delete_or_archive_organisation", { organisationId: org.id, reason: "Archived from organisation list" })}>Archive/delete</button>
                  <Link href={`/enterprise/organisations/${org.id}#audit`}>View audit history</Link>
                </td>
              </tr>
            );
          })}
          {organisations.length === 0 ? <tr><td colSpan={9}>No organisations have been created yet. Add organisation if your role permits it.</td></tr> : null}
        </tbody>
      </table>
    </div>
  );
}

function renderAddressFields(title: string, address: AddressForm, onChange: (address: AddressForm) => void) {
  return (
    <fieldset style={fieldsetStyle}>
      <legend>{title}</legend>
      <FormInput label="Address line 1" value={address.line1} onChange={(line1) => onChange({ ...address, line1 })} />
      <FormInput label="Address line 2" value={address.line2} onChange={(line2) => onChange({ ...address, line2 })} />
      <FormInput label="Town or city" value={address.city} onChange={(city) => onChange({ ...address, city })} />
      <FormInput label="Region" value={address.region} onChange={(region) => onChange({ ...address, region })} />
      <FormInput label="Postcode" value={address.postcode} onChange={(postcode) => onChange({ ...address, postcode })} />
      <label style={labelStyle}>Country
        <select value={address.country} onChange={(event) => onChange({ ...address, country: event.target.value })}>
          <option value="GB">United Kingdom</option>
          <option value="IE">Ireland</option>
          <option value="US">United States</option>
          <option value="CA">Canada</option>
          <option value="AU">Australia</option>
        </select>
      </label>
    </fieldset>
  );
}

function emptyAddress(): AddressForm {
  return { line1: "", line2: "", city: "", region: "", postcode: "", country: "GB" };
}

function renderLicenceTable(licences: EnterpriseLicence[], portfolio: EnterprisePortfolio) {
  const orgName = (id: string) => portfolio.organisations.find((org) => org.id === id)?.name ?? "Unknown organisation";
  return (
    <div style={tableWrapStyle}>
      <table style={tableStyle}>
        <thead><tr><th>Organisation</th><th>Plan</th><th>Licence status</th><th>Billing status</th><th>Purchased</th><th>Active</th><th>Invited</th><th>Available</th><th>Renewal</th><th>Account owner</th><th>Actions</th></tr></thead>
        <tbody>
          {licences.map((licence) => (
            <tr key={licence.id}>
              <td>{orgName(licence.organisationId)}</td>
              <td>{licence.plan === "custom" ? licence.customPlanName || "Custom" : labelise(licence.plan)}<small>{licence.contractReference ?? "No contract reference"}</small></td>
              <td>{labelise(licence.status)}</td>
              <td>{labelise(licence.billingStatus)}</td>
              <td>{licence.purchasedSeats}</td>
              <td>{licence.activeSeats}</td>
              <td>{licence.invitedSeats}</td>
              <td>{licence.availableSeats}</td>
              <td>{formatDate(licence.renewalDate)}<small>{labelise(licence.renewalRisk)}</small></td>
              <td>{licence.accountOwner ?? "Unassigned"}</td>
              <td style={actionsCellStyle}>
                <Link href={`/enterprise/licences/${licence.id}`}>View</Link>
                <Link href={`/enterprise/licences/${licence.id}#settings`}>Edit</Link>
                <Link href={`/enterprise/licences/${licence.id}#seats`}>Increase seats</Link>
                <Link href={`/enterprise/licences/${licence.id}#seats`}>Reduce seats</Link>
                <Link href={`/enterprise/licences/${licence.id}#renewals`}>Renew</Link>
                <Link href={`/enterprise/licences/${licence.id}#settings`}>{licence.status === "suspended" ? "Reactivate" : "Suspend"}</Link>
                <Link href={`/enterprise/licences/${licence.id}#settings`}>Cancel</Link>
                <Link href={`/enterprise/licences/${licence.id}#seats`}>View users and seats</Link>
                <Link href={`/enterprise/licences/${licence.id}#audit`}>View audit history</Link>
              </td>
            </tr>
          ))}
          {licences.length === 0 ? <tr><td colSpan={11}>No licences match this view.</td></tr> : null}
        </tbody>
      </table>
    </div>
  );
}

function utilisationBand(licence: EnterpriseLicence) {
  if (!licence.purchasedSeats && licence.committedSeats > 0) return "over_capacity";
  const percent = licence.purchasedSeats ? Math.round((licence.committedSeats / licence.purchasedSeats) * 100) : 0;
  if (percent > 100) return "over_capacity";
  if (percent <= 25) return "0_25";
  if (percent <= 50) return "26_50";
  if (percent <= 75) return "51_75";
  if (percent <= 90) return "76_90";
  return "91_100";
}

function getInvitationLifecycleOptions(status: string) {
  const normalized = String(status || "").toLowerCase();
  if (["accepted", "revoked", "expired"].includes(normalized)) return [];
  return [
    { status: "sent", label: "Resend invitation" },
    { status: "revoked", label: "Revoke invitation" },
    { status: "expired", label: "Expire invitation" },
  ];
}

function invitationLifecycleConsequence(status: string, invitation: EnterpriseInvitation) {
  if (status === "sent") return "Resending keeps any existing reserved seat and increments the resend count.";
  if (status === "revoked") return invitation.seatId
    ? "Revoking cancels the invitation and releases its reserved seat. It does not delete the recipient's personal account."
    : "Revoking cancels the invitation. No seat is currently reserved.";
  if (status === "expired") return invitation.seatId
    ? "Expiring makes the invitation unclaimable and releases its reserved seat."
    : "Expiring makes the invitation unclaimable. No seat is currently reserved.";
  return "This action updates invitation lifecycle state through the audited enterprise API.";
}

function getMembershipLifecycleOptions(status: string) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "active") return [
    { status: "suspended", label: "Suspend access" },
    { status: "removed", label: "Remove access" },
  ];
  if (normalized === "suspended") return [
    { status: "active", label: "Reactivate access" },
    { status: "removed", label: "Remove access" },
  ];
  if (normalized === "invited" || normalized === "pending") return [
    { status: "active", label: "Activate membership" },
    { status: "removed", label: "Remove access" },
  ];
  return [];
}

function membershipLifecycleConsequence(status: string, member: EnterpriseMembership) {
  if (status === "active") return member.seatId ? "Reactivation restores the assigned seat to active usage." : "Reactivation restores membership access without assigning a seat.";
  if (status === "suspended") return member.seatId ? "Suspension keeps the seat reserved but marks it unavailable." : "Suspension blocks organisation access without changing seat counts.";
  if (status === "removed") return member.seatId
    ? "Removal releases the organisation seat and does not delete the user's personal Legacy Fortress account or vault."
    : "Removal ends organisation access and does not delete the user's personal Legacy Fortress account or vault.";
  return "This action updates organisation access through the audited enterprise API.";
}

function FormInput({ label, value, onChange, required = false, type = "text" }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; type?: string }) {
  return (
    <label style={labelStyle}>{label}{required ? " *" : ""}
      <input type={type} value={value} required={required} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function todayInput() {
  return new Date().toISOString().slice(0, 10);
}

function nextYearInput() {
  const next = new Date();
  next.setFullYear(next.getFullYear() + 1);
  return next.toISOString().slice(0, 10);
}

function labelise(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function organisationOptionLabel(org: EnterpriseOrganisation) {
  const reference = org.customerReference || org.registrationNumber || org.contractReference;
  return reference ? `${org.name} · ${reference}` : `${org.name} · ${org.id.slice(0, 8)}`;
}

function normalizeEnterpriseTab(value: string | null): EnterpriseTab | null {
  if (value === "overview" || value === "organisations" || value === "licences" || value === "users" || value === "invitations" || value === "registration-links" || value === "adoption" || value === "reports" || value === "consent" || value === "renewals" || value === "settings" || value === "help" || value === "campaigns") return value;
  return null;
}

function formatDate(value: string | null) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

function parseBulkRows(value: string) {
  const [headerLine = "", ...lines] = value.split(/\r?\n/).filter((line) => line.trim());
  const headers = headerLine.split(",").map((item) => item.trim());
  return lines.map((line) => {
    const cells = line.split(",").map((item) => item.trim());
    return Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ""]));
  });
}

const pageStyle: CSSProperties = { minHeight: "100vh", padding: 24, background: "var(--lf-surface-page)" };
const panelStyle: CSSProperties = { background: "#fff", border: "1px solid var(--lf-border)", borderRadius: 8, padding: 18, boxShadow: "0 12px 30px rgba(15,23,42,.05)" };
const h1Style: CSSProperties = { margin: 0, fontSize: 28, lineHeight: 1.15 };
const h2Style: CSSProperties = { margin: "0 0 12px", fontSize: 18 };
const h3Style: CSSProperties = { margin: "18px 0 8px", fontSize: 15 };
const eyebrowStyle: CSSProperties = { margin: "0 0 8px", color: "var(--lf-text-secondary)", fontSize: 13, textTransform: "uppercase", fontWeight: 800, letterSpacing: 0 };
const mutedStyle: CSSProperties = { color: "var(--lf-text-secondary)", margin: "6px 0 0", lineHeight: 1.5 };
const privacyStyle: CSSProperties = { color: "var(--lf-text)", background: "var(--lf-surface-hover)", border: "1px solid var(--lf-border)", borderRadius: 6, padding: 10, margin: "12px 0 0" };
const rowStyle: CSSProperties = { display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 };
const sectionHeaderStyle: CSSProperties = { display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 12 };
const contextPanelStyle: CSSProperties = { border: "1px solid var(--lf-border-input)", borderRadius: 8, padding: 14, display: "grid", gap: 12, background: "var(--lf-surface-page)" };
const secondaryLinkStyle: CSSProperties = { display: "inline-flex", alignItems: "center", minHeight: 40, color: "var(--lf-ink)", border: "1px solid var(--lf-border-input)", borderRadius: 999, padding: "8px 16px", textDecoration: "none", background: "var(--lf-surface-card)", fontWeight: 600 };
const secondaryButtonStyle: CSSProperties = { minHeight: 40, color: "var(--lf-ink)", border: "1px solid var(--lf-border-input)", borderRadius: 999, padding: "8px 16px", background: "var(--lf-surface-card)", fontWeight: 600 };
const primaryButtonStyle: CSSProperties = { minHeight: 40, border: 0, borderRadius: 999, padding: "8px 18px", background: "var(--lf-ink)", color: "var(--lf-primary-text, #fff)", fontWeight: 600 };
const alertStyle: CSSProperties = { background: "#fffbeb", border: "1px solid #fcd34d", borderRadius: 8, padding: 12, marginBottom: 16 };
const filterBarStyle: CSSProperties = { ...panelStyle, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, alignItems: "end", marginBottom: 16 };
const moreFiltersStyle: CSSProperties = { gridColumn: "1 / -1", border: "1px solid var(--lf-border)", borderRadius: 8, padding: 12, display: "grid", gap: 10, background: "var(--lf-surface-page)" };
const filterChipsStyle: CSSProperties = { gridColumn: "1 / -1", display: "flex", gap: 8, flexWrap: "wrap" };
const chipStyle: CSSProperties = { border: "1px solid var(--lf-border)", background: "var(--lf-surface-sidebar)", borderRadius: 999, padding: "7px 10px", color: "var(--lf-text)", fontWeight: 800 };
const savedViewsStyle: CSSProperties = { gridColumn: "1 / -1", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" };
const savedViewChipStyle: CSSProperties = { display: "inline-flex", gap: 6, alignItems: "center", border: "1px solid var(--lf-border)", background: "var(--lf-surface-page)", borderRadius: 6, padding: "6px 8px" };
const mutedInlineStyle: CSSProperties = { color: "var(--lf-text-secondary)", fontSize: 13 };
const gridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 };
const stackStyle: CSSProperties = { display: "grid", gap: 16 };
// Side by side only when both fit; otherwise the form sits above the list (desktop check, 12 Dec 2026: the list was cut off at 1100px).
const twoColumnStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))", gap: 16, alignItems: "start" };
const definitionGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 };
const labelStyle: CSSProperties = { display: "grid", gap: 5, fontWeight: 700, color: "var(--lf-text)", fontSize: 13 };
const checkboxStyle: CSSProperties = { display: "flex", gap: 8, alignItems: "center", color: "var(--lf-text)", fontWeight: 700 };
const fieldsetStyle: CSSProperties = { border: "1px solid var(--lf-border)", borderRadius: 8, padding: 12, display: "grid", gap: 10 };
const tableWrapStyle: CSSProperties = { overflowX: "auto" };
const tableStyle: CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const actionsCellStyle: CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap" };
const linkCodeStyle: CSSProperties = { display: "block", maxWidth: 360, overflowWrap: "anywhere", color: "var(--lf-text-secondary)", fontSize: 13, marginTop: 5 };

// Brief access check: a small centred card on the page colour, the same on a laptop and a phone.

function PartnerUptake({ memberships }: { memberships: Array<{ joinedAt: string | null; status: string }> }) {
  const weeks = weeklyJoins(memberships);
  const total = weeks.reduce((sum, week) => sum + week.count, 0);
  const max = Math.max(1, ...weeks.map((week) => week.count));
  return <section className="lf-partner-uptake" aria-labelledby="partner-uptake-title">
    <div className="lf-partner-usage-head"><h2 id="partner-uptake-title">Sign-ups each week</h2><strong>{total.toLocaleString("en-GB")} in 12 weeks</strong></div>
    {total ? (
      <ol className="lf-partner-uptake-bars">
        {weeks.map((week) => {
          const label = new Date(week.start).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
          return <li key={week.start} aria-label={`Week of ${label}: ${week.count}`}><span className="lf-partner-uptake-bar" style={{ height: `${Math.round((week.count / max) * 100)}%` }} /><small>{label}</small></li>;
        })}
      </ol>
    ) : <p>No one has joined in the last 12 weeks. Share your sign-up link from Sign-up link.</p>}
  </section>;
}

const VIEW_AS_KEY = "lf-view-as-partner";
function readViewAs(fromUrl: string | null): string | null {
  if (typeof window === "undefined") return null;
  try {
    if (fromUrl && /^[0-9a-f-]{36}$/i.test(fromUrl)) { window.sessionStorage.setItem(VIEW_AS_KEY, fromUrl); return fromUrl; }
    const stored = window.sessionStorage.getItem(VIEW_AS_KEY);
    return stored && /^[0-9a-f-]{36}$/i.test(stored) ? stored : null;
  } catch { return null; }
}
function clearViewAs() { try { window.sessionStorage.removeItem(VIEW_AS_KEY); } catch { /* optional */ } }
