"use client";

import { GIFT_CATEGORIES, NOT_POSSESSIONS_CATEGORIES, WISHES_CARE_CATEGORIES } from "../../../lib/vault/areas";
import EmergencyCard from "../../../components/vault/EmergencyCard";
import FamilyPackCard from "../../../components/vault/FamilyPackCard";
import MemoriesForYouCard from "../../../components/vault/MemoriesForYouCard";
import { familyPackItems } from "../../../lib/vault/familyPack";
import { buildEstateSummary } from "../../../lib/vault/estateSummary";
import SecurityNudge from "../../../components/auth/SecurityNudge";
import FreeAllowanceReminder from "../../../components/billing/FreeAllowanceReminder";
import PartnerWelcomeCard from "../../../components/partners/PartnerWelcomeCard";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import ActionQueuePanel, { getActionCentreToDoCount, type ActionCentreTask } from "../components/dashboard/ActionQueuePanel";
import V3DashboardOverview, { type VaultAreaSummary } from "../components/dashboard/V3DashboardOverview";
import WhoHelpsYouCard from "../../../components/people-access/WhoHelpsYouCard";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import AttachmentGallery from "../../../components/documents/AttachmentGallery";
import { FormField, NumberInput, TextInput } from "../../../components/forms/asset/AssetFormControls";
import { formatCurrency, formatCurrencyWhole, formatOwed } from "../../../lib/currency";
import { buildFinanceSummary, buildBucketSummary, getDashboardAssetValueMajor, getAssetsForBucket, getDashboardAssetBucket, getLegalDocuments, latestTimestamp } from "../../../lib/dashboard/summary";
import { canViewPath, filterAssetIdsForViewer, filterRecordIdsForViewer } from "../../../lib/access-control/viewerAccess";
import { buildProtectedSignInRedirect, waitForActiveUser } from "../../../lib/auth/session";
import { supabase } from "../../../lib/supabaseClient";
import { loadOpenEarlyAccessRequests } from "../../../lib/vaultAccess/vaultAccess";
import { isMissingColumnError, isMissingRelationError } from "../../../lib/supabaseErrors";
import { fetchCanonicalAssets } from "../../../lib/assets/fetchCanonicalAssets";
import { loadFinanceDashboardRows } from "../../../lib/dashboard/financeRows";
import { getStoredFileSignedUrl, isPrintableDocumentMimeType } from "../../../lib/assets/documentLinks";
import { createAsset } from "../../../lib/assets/createAsset";
import { loadCanonicalContactsForOwner, type CanonicalContactContext } from "../../../lib/contacts/canonicalContacts";
import { savePeopleContact } from "../../../lib/contacts/contactRepository";
import { getPlanLimitRedirectHref } from "../../../lib/accountPlan";
import { assetMatchesLegalCategory } from "../../../lib/legalCategories";
import { buildNextSteps, type VaultFacts } from "../../../lib/readiness/nextSteps";
import { computeReadiness, READINESS_ITEMS, readinessPreferenceKey, type ReadinessKey } from "../../../lib/readiness/score";
import ReadinessCard, { ReadinessHiddenLine, ReadinessPlaceholder } from "../components/dashboard/ReadinessCard";
import { hideReadinessCard, readinessCardMode, showReadinessCard } from "../../../lib/readiness/cardVisibility";
import { showPremiumSheet } from "../../../lib/billing/client";
import { sendContactInvite } from "../../../lib/contacts/sendContactInvite";
import { loadProfileWorkspace, saveProfileWorkspace } from "../../../lib/profile/workspace";
import { buildDashboardDiscoveryResults, buildDashboardSearchHref } from "../../../lib/records/discovery";
import { shouldRefreshDashboardForAssetMutation, subscribeToCanonicalAssetMutation } from "../../../lib/assets/liveSync";
import { resolveWalletContextForRead } from "../../../lib/canonicalPersistence";
import { appendDevBankTrace, getDevSmokeVariant, isDevBankTraceEnabled, isDevSmokeModeEnabled, readDevBankTrace, subscribeToDevBankTrace, type CanonicalBankTraceEntry } from "../../../lib/devSmoke";
import { useViewerAccess } from "../../../components/access/ViewerAccessContext";
import { loadPendingSuggestionsForOwner } from "../../../lib/suggestions/client";
import { buildLinkedContactRecordHref } from "../../../lib/contacts/contactRouting";
import { useVaultPreferences } from "../../../components/vault/VaultPreferencesContext";
import { applyGuidanceAction, describeGuidanceChoice, type GuidanceItem } from "../../../lib/readiness/guidance";
import { isVaultCategoryEnabled, isVaultSubsectionEnabled, saveVaultPreferences, setVaultApplicability } from "../../../lib/vaultPreferences";
import { deriveBlockingState, resolveWorkflowActionHref, type BlockingItem, type BlockingUserContext } from "../../../lib/workflow/blockingModel";
import type { AssetRow, DocumentRow, AttachmentRow, SectionEntrySearchRow, ContactDiscoveryRow, ProfileReadinessRow, DashboardReviewPanel, ContactInviteDisplay, DashboardInviteOverride, DashboardQuickActionKind, QuickContactForm, QuickProfileForm, QuickFinanceForm, VaultCompletenessItem, DashboardDocumentItem, DashboardSetupStep, DashboardInsightSeverity, DashboardInsightSignal, DashboardContactRole, DashboardContactStatus, DashboardContactAction, DashboardContactRow, DashboardStateInput, DashboardState } from "../components/dashboard/dashboardTypes";
import { getDiscoveryAssetHref, getDiscoveryAssetIcon, resolveDocumentSectionKey, resolveAttachmentSectionKey, resolveAttachmentCategoryKey, resolveParentLabel, resolveSearchParentLabel, getDiscoveryDocumentHref, getDiscoveryAttachmentHref, getFinanceWorkspaceHref } from "../components/dashboard/dashboardDiscovery";
import { getContactInviteDisplay, normalizeDashboardContactRole, resolveDashboardTaskType, isPlanLimitStatus, stripStatusPrefix } from "../components/dashboard/dashboardContacts";
import { buildVaultCompletenessItems, buildDashboardDocumentItems, buildDashboardDocumentCoverage, buildExecutorLegalReadinessState, isWillDocument, isExecutorAsset, isExecutorContact, isNextOfKinContact } from "../components/dashboard/dashboardReadiness";
import { planLimitStatusButtonStyle, commandCardHeaderStyle, commandIconStyle, commandEyebrowStyle, commandDescriptionStyle, trustCueStyle, quickFormStyle, quickFormGridStyle, quickFormActionWrapStyle, quickFormErrorStyle, primaryCommandButtonStyle, ghostCommandButtonStyle, miniStatusRowStyle, statusBadgeStyle, compactEmptyStateStyle, reviewPanelStyle, readinessSnapshotGridStyle, readinessSnapshotStyle, readinessActionPanelStyle, readinessPanelHeaderStyle, readinessUploadGridStyle, readinessUploadActionStyle, readinessGridStyle, readinessItemStyle, readinessItemIconStyle, DASHBOARD_SEARCH_LINKS } from "../components/dashboard/dashboardStyles";


// Only needed when searching or reviewing a suggestion (stage C, 18 Dec 2026).
const VaultSearchResults = dynamic(() => import("../../../components/search/VaultSearchResults"), { ssr: false });
const SuggestionReviewDialog = dynamic(() => import("../../../components/suggestions/SuggestionReviewDialog"), { ssr: false });

export default function DashboardPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const actionCentreOnly = pathname === "/action-centre" || pathname === "/actions";
  const { viewer, clearLinkedGrant } = useViewerAccess();
  const { preferences, setPreferences } = useVaultPreferences();

  useEffect(() => {
    if (actionCentreOnly && viewer.mode === "linked") clearLinkedGrant();
  }, [actionCentreOnly, clearLinkedGrant, viewer.mode]);

  const [loading, setLoading] = useState(true);
  // After the first load, refreshes keep the Inbox on screen (an open message stays open) instead of the skeleton.
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [status, setStatus] = useState("");
  const [currency, setCurrency] = useState("GBP");
  const [refreshToken, setRefreshToken] = useState(0);
  const [devBankTraceEntries, setDevBankTraceEntries] = useState<CanonicalBankTraceEntry[]>([]);
  const createdAssetId = searchParams.get("createdId") ?? "";
  const devSmokeMode = isDevSmokeModeEnabled(searchParams);
  const devSmokeVariant = getDevSmokeVariant(searchParams);
  const devBankTraceEnabled = isDevBankTraceEnabled(searchParams);

  const [assetRows, setAssetRows] = useState<AssetRow[]>([]);
  const [documentRows, setDocumentRows] = useState<DocumentRow[]>([]);
  const [attachmentRows, setAttachmentRows] = useState<AttachmentRow[]>([]);
  const [contactRows, setContactRows] = useState<ContactDiscoveryRow[]>([]);
  const [sectionEntryRows, setSectionEntryRows] = useState<SectionEntrySearchRow[]>([]);
  const [recordSearchRows, setRecordSearchRows] = useState<AssetRow[]>([]);
  const [reviewPanel, setReviewPanel] = useState<DashboardReviewPanel | null>(null);
  const [dashboardInviteState, setDashboardInviteState] = useState<Record<string, DashboardInviteOverride>>({});
  const [quickActionSaving, setQuickActionSaving] = useState(false);
  const [quickActionError, setQuickActionError] = useState("");
  const [quickContactForm, setQuickContactForm] = useState<QuickContactForm>({
    name: "",
    email: "",
    phone: "",
    relationship: "",
  });
  const [quickProfileForm, setQuickProfileForm] = useState<QuickProfileForm>({
    firstName: "",
    lastName: "",
    phone: "",
    addressLine: "",
    postCode: "",
  });
  const [quickFinanceForm, setQuickFinanceForm] = useState<QuickFinanceForm>({
    name: "",
    value: "",
  });
  const [profileReadiness, setProfileReadiness] = useState<ProfileReadinessRow>({
    hasProfile: false,
    hasAddress: false,
    hasContact: false,
  });
  const [guidanceBusyKey, setGuidanceBusyKey] = useState<string | null>(null);

  const canViewFinancial = canViewPath("/finances", viewer);
  const canViewLegal = canViewPath("/legal", viewer);
  const canViewProperty = canViewPath("/property", viewer);
  const canViewBusiness = canViewPath("/business", viewer);
  const canViewDigital = canViewPath("/vault/digital", viewer);
  const canViewPossessions = canViewPath("/vault/personal", viewer);
  const showFinancialCard = canViewFinancial && isVaultCategoryEnabled(preferences, "finances");
  const showLegalCard = canViewLegal && isVaultCategoryEnabled(preferences, "legal");
  const showPropertyCard = canViewProperty && isVaultCategoryEnabled(preferences, "property");
  const showBusinessCard = canViewBusiness && isVaultCategoryEnabled(preferences, "business");
  const showDigitalCard = canViewDigital && isVaultCategoryEnabled(preferences, "digital");
  const showPossessionsCard = canViewPossessions && isVaultSubsectionEnabled(preferences, "personal_possessions");
  const assetBuckets = useMemo(() => buildDashboardAssetBuckets(assetRows), [assetRows]);
  const legalDocuments = useMemo(() => getLegalDocuments(documentRows), [documentRows]);
  const legalAssets = useMemo(
    () => assetRows.filter((row) => row.deleted_at == null && row.archived_at == null && row.status !== "archived" && String(row.section_key ?? "") === "legal"),
    [assetRows],
  );
  const financeRecordCount = assetBuckets.finance.length;
  const bankRecordCount = useMemo(
    () => assetBuckets.finance.filter((row) => String(row.category_key ?? "").trim() === "bank").length,
    [assetBuckets.finance],
  );
  const propertyRecordCount = assetBuckets.property.length;
  const businessRecordCount = assetBuckets.business.length;
  const digitalRecordCount = assetBuckets.digital.length;
  const possessionsRows = assetBuckets.possessions;
  const possessionsRecordCount = possessionsRows.length;
  // Older legal records (e.g. Wills saved before the asset model) live in "records"; the Legal page
  // counts them, so the Dashboard must too (owner report 2 Nov 2026).
  const legacyLegalRecords = useMemo(
    () => recordSearchRows.filter((row) => String(row.section_key ?? "") === "legal" && row.status !== "archived"),
    [recordSearchRows],
  );
  const legalRecordCount = legalAssets.length + legalDocuments.length + legacyLegalRecords.length;
  // To-dos and prompts must agree with what the Legal page shows, including Wills saved as older
  // records (owner report 4 Nov 2026: two Wills recorded, still asked "Do you have a Will?").
  // Same rule as the Legal page (resolveLegalCategoryForAsset), across new and older records.
  const activeVaultRows = useMemo(
    () => [...assetRows, ...recordSearchRows].filter((row) => row.deleted_at == null && row.archived_at == null && row.status !== "archived"),
    [assetRows, recordSearchRows],
  );
  const willRecordCount = useMemo(
    () => activeVaultRows.filter((row) => assetMatchesLegalCategory(row, "wills")).length + legalDocuments.filter(isWillDocument).length,
    [activeVaultRows, legalDocuments],
  );
  const powerOfAttorneyCount = useMemo(
    () => activeVaultRows.filter((row) => assetMatchesLegalCategory(row, "power-of-attorney")).length,
    [activeVaultRows],
  );
  const wishesCount = useMemo(
    () => [...assetRows, ...recordSearchRows.filter((row) => row.status !== "archived")].filter((row) => {
      const value = `${row.section_key ?? ""} ${row.category_key ?? ""} ${row.subtype_key ?? ""} ${row.title ?? ""}`.toLowerCase();
      return value.includes("wish") || value.includes("funeral") || value.includes("instruction");
    }).length,
    [assetRows, recordSearchRows],
  );
  const executorContactCount = useMemo(
    () => contactRows.filter(isExecutorContact).length + assetRows.filter(isExecutorAsset).length
      + recordSearchRows.filter((row) => row.status !== "archived" && isExecutorAsset(row)).length,
    [assetRows, contactRows, recordSearchRows],
  );
  const nextOfKinContactCount = useMemo(
    () => contactRows.filter(isNextOfKinContact).length,
    [contactRows],
  );

  useEffect(() => {
    if (!devBankTraceEnabled) return;
    setDevBankTraceEntries(readDevBankTrace());
    return subscribeToDevBankTrace(() => {
      setDevBankTraceEntries(readDevBankTrace());
    });
  }, [devBankTraceEnabled]);

  useEffect(() => {
    return subscribeToCanonicalAssetMutation((detail) => {
      if (!shouldRefreshDashboardForAssetMutation(detail)) return;
      setRefreshToken((prev) => prev + 1);
    });
  }, []);

  useEffect(() => {
    let mounted = true;

    async function load() {
      setLoading(true);
      setStatus("");
      setRecordSearchRows([]);

      try {
        const user = await waitForActiveUser(supabase, { attempts: 6, delayMs: 130 });
        if (!user) {
          if (!devSmokeMode) {
            router.replace(buildProtectedSignInRedirect("/dashboard"));
            return;
          }
          applyDevSmokeDashboardState(devSmokeVariant, setAssetRows, setDocumentRows, setAttachmentRows, setCurrency, setContactRows);
          return;
        }
        const targetOwnerUserId = viewer.targetOwnerUserId || user.id;
        // Stage C (18 Dec 2026): everything that doesn't need the wallet starts at once, alongside the wallet lookup,
        // instead of waiting for it (and attachments no longer wait for the rest). Two fewer round trips on Home.
        const independent = Promise.all([
          loadCanonicalContactsForOwner(supabase, targetOwnerUserId),
          fetchSectionEntries(targetOwnerUserId),
          fetchProfileReadiness(targetOwnerUserId),
          fetchRecordSearchRows(targetOwnerUserId),
          fetchAttachments(targetOwnerUserId),
        ]);
        independent.catch(() => undefined); // if the wallet lookup fails first, this is still awaited below or dropped quietly
        const wallet = await resolveWalletContextForRead(supabase, targetOwnerUserId);
        const [[assetsRes, financeRowsRes, documentsRes], [contactsRes, sectionEntriesRes, profileReadinessRes, recordSearchRes, attachmentsRes]] = await Promise.all([
          Promise.all([
            fetchCanonicalAssets(supabase, { userId: targetOwnerUserId, walletId: wallet.walletId }),
            loadFinanceDashboardRows(supabase, { userId: targetOwnerUserId, walletId: wallet.walletId }),
            fetchDocuments(targetOwnerUserId, wallet.walletId),
          ]),
          independent,
        ]);
        if (!mounted) return;

        const warnings: string[] = [];
        if (wallet.warning && wallet.warning !== "organisations-table-unavailable" && wallet.warning !== "wallet-not-found") {
          warnings.push("Wallet context is partially unavailable; showing owner-level summaries where possible.");
        }
        if (assetsRes.error && !isMissingRelationError(assetsRes.error, "assets")) {
          warnings.push("Asset summary could not be fully loaded.");
        }
        if (financeRowsRes.error && !isMissingRelationError(financeRowsRes.error, "records")) {
          warnings.push("Finance summary could not be fully loaded.");
        }
        if (recordSearchRes.error && !isMissingRelationError(recordSearchRes.error, "records")) {
          warnings.push("Record search could not be fully loaded.");
        }
        if (documentsRes.error && !isMissingRelationError(documentsRes.error, "documents")) {
          warnings.push("Document summary could not be fully loaded.");
        }
        if (warnings.length > 0) {
          setStatus(`⚠️ ${warnings[0]}`);
        }

        const canonicalAssets = (((assetsRes.data ?? []) as unknown) as AssetRow[]);
        const nonFinanceAssets = canonicalAssets.filter((row) => getDashboardAssetBucket(row) !== "finance");
        const mergedAssets = [...nonFinanceAssets, ...(((financeRowsRes.data ?? []) as unknown) as AssetRow[])];
        const assets = filterAssetIdsForViewer(mergedAssets, viewer);
        const financeAssets = getAssetsForBucket(assets, "finance");
        setAssetRows(assets);
        setRecordSearchRows(recordSearchRes.error ? [] : filterRecordIdsForViewer(((recordSearchRes.data ?? []) as AssetRow[]).filter((row) => row.section_key !== "finances").map((row) => ({ ...row, source_kind: "record" as const })), viewer));
        appendDevBankTrace({
          kind: "dashboard-load",
          source: "DashboardPage.load",
          timestamp: new Date().toISOString(),
          userId: targetOwnerUserId,
          organisationId: wallet.organisationId,
          walletId: wallet.walletId,
          assetIds: financeAssets.map((row) => row.id),
          assetCategoryTokens: financeAssets.map((row) =>
            String((row.metadata_json ?? row.metadata ?? {})["asset_category_token"] ?? (row.metadata_json ?? row.metadata ?? {})["category_slug"] ?? ""),
          ),
          titles: financeAssets.map((row) =>
            String((row.metadata_json ?? row.metadata ?? {})["provider_name"] ?? row.provider_name ?? (row.metadata_json ?? row.metadata ?? {})["institution_name"] ?? row.title ?? "").trim(),
          ),
        });

        const firstCurrency =
          assets.find((row) => row.currency_code)?.currency_code ||
          inferFirstCurrencyFromMetadata(assets) ||
          "GBP";
        setCurrency(firstCurrency);

        if (attachmentsRes.error && !isMissingRelationError(attachmentsRes.error, "attachments")) {
          warnings.push("Attachment search results could not be fully loaded.");
        }
        if (sectionEntriesRes.error && !isMissingRelationError(sectionEntriesRes.error, "section_entries")) {
          warnings.push("Attachment parent records could not be fully resolved.");
        }

        const scopedSectionEntries = filterRecordIdsForViewer(((sectionEntriesRes.data ?? []) as SectionEntrySearchRow[]), viewer);
        const allowedAssetIds = new Set(assets.map((row) => row.id));
        const allowedRecordIds = new Set(scopedSectionEntries.map((row) => row.id));

        setDocumentRows(
          ((documentsRes.data ?? []) as DocumentRow[]).filter((row) => !row.asset_id || allowedAssetIds.has(String(row.asset_id))),
        );
        setAttachmentRows(
          filterRecordIdsForViewer(((attachmentsRes.data ?? []) as AttachmentRow[]), viewer),
        );
        setContactRows(viewer.mode === "linked" ? [] : ((contactsRes ?? []) as ContactDiscoveryRow[]));
        setSectionEntryRows(scopedSectionEntries.filter((row) => allowedRecordIds.has(String(row.id)) || allowedRecordIds.size === 0));
        setProfileReadiness(profileReadinessRes);

      } catch (error) {
        if (!mounted) return;
        setStatus(`⚠️ Could not load dashboard: ${error instanceof Error ? error.message : "Unknown error"}`);
      } finally {
        if (mounted) { setLoading(false); setLoadedOnce(true); }
      }
    }

    void load();

    return () => {
      mounted = false;
    };
  }, [devSmokeMode, devSmokeVariant, refreshToken, router, viewer]);

  useEffect(() => {
    if (searchParams.get("created") !== "1") return;
    const category = searchParams.get("category") ?? "asset";
    const label = category.replace(/-/g, " ");
    const id = searchParams.get("createdId");
    setStatus(`✅ Asset created successfully (${label})${id ? ` · ID ${id}` : ""}.`);
  }, [searchParams]);

  useEffect(() => {
    if (!reviewPanel) {
      setQuickActionError("");
      return;
    }
    setQuickActionError("");
    const kind = getDashboardQuickActionKind(reviewPanel);
    if (kind === "executor") {
      setQuickContactForm({ name: "", email: "", phone: "", relationship: "Executor" });
    } else if (kind === "next_of_kin") {
      setQuickContactForm({ name: "", email: "", phone: "", relationship: "Next of kin" });
    } else if (kind === "finance") {
      setQuickFinanceForm({ name: "", value: "" });
    } else if (kind === "profile") {
      setQuickProfileForm((current) => ({
        ...current,
        firstName: current.firstName,
        lastName: current.lastName,
        phone: current.phone,
        addressLine: current.addressLine,
        postCode: current.postCode,
      }));
    }
  }, [reviewPanel]);

const financialSummary = useMemo(() => {
  return buildFinanceSummary(assetBuckets.finance, {
    createdId: createdAssetId,
    currency,
    getHref: getFinanceWorkspaceHref,
  });
}, [assetBuckets.finance, currency, createdAssetId]);
const legalSummary = useMemo(() => {
    const legalItems = [
      ...legalAssets.map((row) => ({
        id: `asset-${row.id}`,
        label: row.title || "Legal record",
        href: "/legal",
        meta: row.category_key || "Asset",
      })),
      ...legalDocuments.map((row) => ({
        id: row.id,
        label: row.title || row.document_type || "Legal document",
        href: "/legal",
        meta: row.document_type || "Document",
      })),
    ];
    return {
      addedAt: latestTimestamp([
        ...legalAssets.map((row) => row.updated_at ?? row.created_at),
        ...legalDocuments.map((row) => row.created_at),
      ]),
      valueText: legalItems.length ? `${legalItems.length}` : "No records yet",
      detailText: legalItems.length ? `${legalItems.length} legal record(s)` : "No records yet",
      items: legalItems.slice(0, 3),
    };
  }, [legalAssets, legalDocuments]);

  const propertySummary = useMemo(() => {
    return buildBucketSummary(assetBuckets.property, {
      createdId: createdAssetId,
      detailLabel: "property asset(s)",
      valueTextBuilder: (rows) => {
        const totalMajor = rows.reduce((sum, row) => sum + getAssetValueMajor(row), 0);
        return totalMajor > 0 ? formatCurrencyWhole(totalMajor, currency) : `${rows.length}`;
      },
      itemBuilder: (row) => ({
        id: row.id,
        label: row.title || "Property asset",
        href: "/property",
        meta: formatCurrency(getAssetValueMajor(row), row.currency_code || currency),
      }),
    });
  }, [assetBuckets.property, currency, createdAssetId]);

  const businessSummary = useMemo(() => {
    return buildBucketSummary(assetBuckets.business, {
      createdId: createdAssetId,
      detailLabel: "business interest(s)",
      valueTextBuilder: (rows) => {
        const totalMajor = rows.reduce((sum, row) => sum + getAssetValueMajor(row), 0);
        return totalMajor > 0 ? formatCurrencyWhole(totalMajor, currency) : `${rows.length}`;
      },
      itemBuilder: (row) => ({
        id: row.id,
        label: row.title || "Business interest",
        href: "/business",
        meta: formatCurrency(getAssetValueMajor(row), row.currency_code || currency),
      }),
    });
  }, [assetBuckets.business, currency, createdAssetId]);

  const digitalSummary = useMemo(() => {
    return buildBucketSummary(assetBuckets.digital, {
      createdId: createdAssetId,
      detailLabel: "digital asset(s)",
      itemBuilder: (row) => ({
        id: row.id,
        label: row.title || "Digital asset",
        href: "/vault/digital",
        meta: "Digital",
      }),
    });
  }, [assetBuckets.digital, createdAssetId]);

  const possessionsSummary = useMemo(() => {
    return buildBucketSummary(possessionsRows, {
      createdId: createdAssetId,
      detailLabel: "possession record(s)",
      itemBuilder: (row) => ({
        id: row.id,
        label: row.title || "Possession",
        href: "/vault/personal",
        meta: String((row.metadata_json ?? row.metadata ?? {})["category"] ?? "Personal"),
      }),
    });
  }, [createdAssetId, possessionsRows]);

  const actionCentreTasks = useMemo<ActionCentreTask[]>(
    () =>
      assetBuckets.tasks.map((row) => {
        const metadata = row.metadata_json ?? row.metadata ?? {};
        const taskStatus = String(metadata["task_status"] ?? metadata["status"] ?? "not_started");
        return {
          id: row.id,
          title: row.title || String(metadata["task_title"] ?? "Untitled task"),
          status: taskStatus,
          type: resolveDashboardTaskType(metadata),
          href: "/personal/tasks",
          relatedEntity: String(metadata["related_asset_label"] ?? metadata["related_record_label"] ?? metadata["instruction_reference"] ?? "").trim() || undefined,
          createdAt: row.created_at,
          dueDate: String(metadata["due_date"] ?? "") || null,
          description: String(metadata["description"] ?? metadata["notes"] ?? ""),
        };
      }),
    [assetBuckets.tasks],
  );

  const latestCreateTrace = devBankTraceEntries.filter((entry) => entry.kind === "create").at(-1) ?? null;
  const latestDashboardTrace = devBankTraceEntries.filter((entry) => entry.kind === "dashboard-load").at(-1) ?? null;
  const latestBankLoadTrace = devBankTraceEntries.filter((entry) => entry.kind === "bank-load").at(-1) ?? null;
  const searchQuery = String(searchParams.get("search") ?? "").trim();
  const discoveryResults = useMemo(
    () => {
      if (!searchQuery) return [];
      return buildDashboardDiscoveryResults({
        query: searchQuery,
        assets: [...assetRows.filter((row) => row.metadata_json?.finance_record_source !== "records" || ["pensions", "insurance", "debts", "cards"].includes(String(row.category_key ?? ""))), ...recordSearchRows],
        contacts: contactRows.map((row) => ({
          id: row.id,
          fullName: row.full_name ?? null,
          email: row.email ?? null,
          phone: row.phone ?? null,
          contactRole: row.contact_role ?? null,
          relationship: row.relationship ?? null,
          linkedContext: row.linked_context ?? null,
        })),
        documents: documentRows.map((row) => ({
          id: row.id,
          title: row.display_title ?? row.title ?? null,
          fileName: row.file_name ?? row.title ?? null,
          parentLabel: resolveParentLabel(row.asset_id, assetRows, row.display_title ?? row.title ?? row.document_type ?? null),
          sectionKey: resolveDocumentSectionKey(row, assetRows),
          categoryKey: row.category_key ?? null,
          documentKind: row.document_kind ?? row.document_type ?? null,
        })),
        attachments: attachmentRows.map((row) => ({
          id: row.id,
          fileName: row.file_name ?? null,
          parentLabel: resolveSearchParentLabel(row.record_id, assetRows, sectionEntryRows, null),
          sectionKey: resolveAttachmentSectionKey(row, assetRows, sectionEntryRows),
          categoryKey: resolveAttachmentCategoryKey(row, assetRows, sectionEntryRows),
          mimeType: row.mime_type ?? null,
          metaLabel: resolveSearchParentLabel(row.record_id, assetRows, sectionEntryRows, null),
        })),
        assetHref: (asset) => getDiscoveryAssetHref(asset),
        assetIcon: (asset) => getDiscoveryAssetIcon(asset),
        contactHref: (contact) => `/contacts?contact=${contact.id}`,
        documentHref: (document) => getDiscoveryDocumentHref(document.sectionKey, document.categoryKey, document.parentLabel),
        attachmentHref: (attachment) => getDiscoveryAttachmentHref(attachment.sectionKey, attachment.categoryKey),
        extraLinks: DASHBOARD_SEARCH_LINKS,
      });
    },
    [assetRows, attachmentRows, contactRows, documentRows, recordSearchRows, searchQuery, sectionEntryRows],
  );
  const dashboardState = useDashboardState({
    assetRows,
    documentRows,
    attachmentRows,
    contactRows,
    sectionEntryRows,
    profileReadiness,
    dashboardInviteState,
    legalRecordCount,
    legacyLegalRecords,
    willRecordCount,
    bankRecordCount,
    financeRecordCount,
    propertyRecordCount,
    businessRecordCount,
    digitalRecordCount,
    possessionsRecordCount,
    tasks: actionCentreTasks,
    executorContactCount,
    nextOfKinContactCount,
    loading,
    viewerMode: viewer.mode,
  });
  // Next steps come from the one shared rule (lib/readiness/nextSteps.ts) that the notifications bell and
  // the summary email use too, built from the server's view of the Vault (4 Nov 2026).
  const [vaultFacts, setVaultFacts] = useState<VaultFacts | null>(null);
  // True once the first attempt to load the facts has finished, so a failed load never leaves a placeholder behind.
  const [vaultFactsSettled, setVaultFactsSettled] = useState(false);
  useEffect(() => {
    let active = true;
    if (viewer.mode !== "owner" || !viewer.sessionUserId) return;
    void (async () => {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      if (!token) { if (active) setVaultFactsSettled(true); return; }
      const response = await fetch("/api/next-steps", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
      const json = (await response?.json().catch(() => null)) as { facts?: VaultFacts } | null;
      if (active && json?.facts) setVaultFacts(json.facts);
      if (active) setVaultFactsSettled(true);
    })();
    return () => { active = false; };
  }, [viewer.mode, viewer.sessionUserId, assetRows.length, contactRows.length, documentRows.length, recordSearchRows.length]);
  const guidanceItems = useMemo(
    () => (vaultFacts ? buildNextSteps(vaultFacts, preferences) : []),
    [preferences, vaultFacts],
  );
  // Readiness score (owner decision 18 Nov 2026): owner only, from the same facts as the next steps.
  const readiness = useMemo(() => (vaultFacts && viewer.mode === "owner" ? computeReadiness(vaultFacts, preferences) : null), [preferences, vaultFacts, viewer.mode]);
  const [readinessBusyKey, setReadinessBusyKey] = useState<ReadinessKey | null>(null);
  const setReadinessApplies = useCallback(async (key: ReadinessKey, notApplicable: boolean) => {
    if (viewer.mode !== "owner") return;
    setReadinessBusyKey(key);
    try {
      const user = await waitForActiveUser(supabase, { attempts: 4, delayMs: 120 });
      if (!user) return;
      const item = READINESS_ITEMS.find((candidate) => candidate.key === key);
      // "It applies" also undoes an earlier "I don't have one" on the matching next step.
      const keys = notApplicable ? [readinessPreferenceKey(key)] : [readinessPreferenceKey(key), ...(item?.dismissKeys ?? [])];
      const next = keys.reduce((prefs, prefKey) => setVaultApplicability(prefs, prefKey, notApplicable ? "not_relevant" : "unknown"), preferences);
      setPreferences(await saveVaultPreferences(supabase, user.id, next));
    } catch (error) {
      setStatus(`⚠️ Could not save that choice: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setReadinessBusyKey(null);
    }
  }, [preferences, setPreferences, viewer.mode]);
  // Slim readiness card (owner, 27 Nov 2026): hidden by choice until a new next step appears; gone at 100%.
  const readinessMode = readiness ? readinessCardMode(readiness.percent, readiness.nextSteps.map((item) => item.key), preferences) : null;
  const setReadinessHidden = useCallback(async (hidden: boolean) => {
    if (viewer.mode !== "owner" || !readiness) return;
    const next = hidden ? hideReadinessCard(preferences, readiness.nextSteps.map((item) => item.key)) : showReadinessCard(preferences);
    setPreferences(next);
    try {
      const user = await waitForActiveUser(supabase, { attempts: 4, delayMs: 120 });
      if (user) setPreferences(await saveVaultPreferences(supabase, user.id, next));
    } catch (error) {
      setStatus(`⚠️ Could not save that choice: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }, [preferences, readiness, setPreferences, viewer.mode]);
  // Early-access requests from nominees are Needs you items (va-v7). Asking never shares anything.
  const [earlyAccessRequests, setEarlyAccessRequests] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    let active = true;
    if (viewer.mode !== "owner" || !viewer.sessionUserId) return;
    void (async () => {
      const requests = await loadOpenEarlyAccessRequests(supabase, viewer.sessionUserId);
      if (!requests.length) { if (active) setEarlyAccessRequests([]); return; }
      const people = await supabase.from("contacts").select("id,full_name").eq("owner_user_id", viewer.sessionUserId).in("id", requests.map((item) => item.personId));
      const names = new Map((people.data ?? []).map((row) => [row.id, String(row.full_name ?? "").trim()]));
      if (active) setEarlyAccessRequests(requests.map((item) => ({ id: item.id, name: names.get(item.personId) || "Someone you nominated" })));
    })();
    return () => { active = false; };
  }, [viewer.mode, viewer.sessionUserId]);
  // Suggested documents waiting for the owner's decision (V5.2 7b): Needs you items, sorted first.
  const [pendingSuggestions, setPendingSuggestions] = useState<Array<{ id: string; proposerName: string; recordTitle: string }>>([]);
  const [suggestionsVersion, setSuggestionsVersion] = useState(0);
  useEffect(() => {
    let active = true;
    if (viewer.mode !== "owner" || !viewer.sessionUserId) return;
    void loadPendingSuggestionsForOwner(supabase, viewer.sessionUserId).then((rows) => {
      if (active) setPendingSuggestions(rows.map((row) => ({ id: row.id, proposerName: row.proposer_name || "Someone", recordTitle: row.record_title || "a record" })));
    });
    return () => { active = false; };
  }, [viewer.mode, viewer.sessionUserId, suggestionsVersion]);
  const reviewSuggestionId = actionCentreOnly && viewer.mode === "owner" ? searchParams.get("review") : null;
  const closeSuggestionReview = useCallback(() => router.replace("/actions"), [router]);
  const finishSuggestionReview = useCallback(async (message: string, assetId: string | null) => {
    setSuggestionsVersion((value) => value + 1);
    setStatus(message);
    if (assetId) {
      const asset = await supabase.from("assets").select("id,section_key,category_key").eq("id", assetId).maybeSingle();
      const href = asset.data ? buildLinkedContactRecordHref({ source_kind: "asset", source_id: asset.data.id, section_key: asset.data.section_key, category_key: asset.data.category_key } as unknown as CanonicalContactContext) : "";
      if (href) { router.push(href); return; }
    }
    router.replace("/actions");
  }, [router]);
  const actionContext = useMemo(
    () => (dashboardState.actions.context ? { ...dashboardState.actions.context, earlyAccessRequests, pendingSuggestions } : dashboardState.actions.context),
    [dashboardState.actions.context, earlyAccessRequests, pendingSuggestions],
  );
  const actionCentreNeedsYouCount = useMemo(
    () => getActionCentreToDoCount(dashboardState.actions.items, actionContext, guidanceItems),
    [actionContext, dashboardState.actions.items, guidanceItems],
  );

  useEffect(() => {
    // On the Inbox page the Inbox itself sets the badge from what it shows.
    if (typeof window === "undefined" || loading || actionCentreOnly || viewer.mode !== "owner" || !viewer.sessionUserId) return;
    const detail = { userId: viewer.sessionUserId, count: actionCentreNeedsYouCount };
    window.sessionStorage.setItem(`lf:needs-you-count:${detail.userId}`, JSON.stringify({ count: detail.count, at: Date.now() }));
    window.dispatchEvent(new CustomEvent("lf-needs-you-count", { detail }));
  }, [actionCentreNeedsYouCount, actionCentreOnly, loading, viewer.mode, viewer.sessionUserId]);

  const markDashboardTaskComplete = useCallback(async (taskId: string) => {
    const task = assetRows.find((row) => row.id === taskId && String(row.category_key ?? "") === "tasks");
    if (!task) {
      setStatus("⚠️ Could not find that task.");
      return;
    }

    try {
      const metadata = { ...(task.metadata_json ?? task.metadata ?? {}) };
      metadata["task_status"] = "completed";
      metadata["completion_date"] = new Date().toISOString().slice(0, 10);
      const updateRes = await supabase
        .from("assets")
        .update({ metadata_json: metadata, updated_at: new Date().toISOString() })
        .eq("id", taskId);
      if (updateRes.error) {
        setStatus(`⚠️ Could not complete task: ${updateRes.error.message}`);
        return;
      }
      setAssetRows((current) =>
        current.map((row) =>
          row.id === taskId
            ? { ...row, metadata_json: metadata, metadata, updated_at: new Date().toISOString() }
            : row,
        ),
      );
      setStatus("✅ Task marked complete.");
    } catch (error) {
      setStatus(`⚠️ Could not complete task: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }, [assetRows]);

  // Delete one of the person's own reminders from the Inbox (owner, 12 Nov 2026). A soft delete, as elsewhere in the
  // Vault, limited to their own reminders; the Inbox only calls this after its Undo window has passed.
  const deleteDashboardTask = useCallback(async (taskId: string) => {
    const ownerId = viewer.sessionUserId;
    if (!ownerId || viewer.mode !== "owner") return false;
    const now = new Date().toISOString();
    const result = await supabase
      .from("assets")
      .update({ deleted_at: now, updated_at: now })
      .eq("id", taskId)
      .eq("owner_user_id", ownerId)
      .eq("category_key", "tasks")
      .is("deleted_at", null);
    if (result.error) {
      setStatus("⚠️ Could not delete that reminder. Please try again.");
      return false;
    }
    setAssetRows((current) => current.filter((row) => row.id !== taskId));
    return true;
  }, [viewer.mode, viewer.sessionUserId]);

  const handleAction = useCallback((actionKey: string, destination?: string) => {
    if (destination) {
      router.push(destination);
      return;
    }
    if (actionKey.startsWith("guidance:")) {
      const guidanceKey = actionKey.slice("guidance:".length);
      const item = guidanceItems.find((candidate) => candidate.key === guidanceKey);
      if (item) router.push(item.href);
      return;
    }
    if (actionCentreOnly) {
      const action = dashboardState.actions.items.find((candidate) => candidate.actionKey === actionKey);
      if (action?.href) {
        router.push(action.href);
        return;
      }
    }
    if (actionKey.startsWith("early-access:")) {
      router.push(`/people-access?view=vault-access&request=${encodeURIComponent(actionKey.slice("early-access:".length))}`);
      return;
    }
    if (actionKey.startsWith("task:complete:")) {
      void markDashboardTaskComplete(actionKey.replace("task:complete:", ""));
      return;
    }
    if (actionKey.startsWith("task:open:")) {
      router.push("/personal/tasks");
      return;
    }
    if (actionKey === "dashboard:add-executor") {
      setReviewPanel({
        key: actionKey,
        title: "Add executor",
        description: "Add the person who should be recognised as executor for your estate records.",
        href: "/contacts?group=executors",
        ctaLabel: "Open Contacts",
        icon: "supervisor_account",
        helperText: "This creates a basic executor record. You can add detailed permissions and invite status from Contacts.",
        tone: "warning",
      });
      return;
    }
    if (actionKey === "dashboard:upload-document") {
      setReviewPanel({
        key: actionKey,
        title: "Upload key document",
        description: "Document uploads stay in the document workspace so files use the shared preview and attachment controls.",
        href: "/property/documents",
        ctaLabel: "Upload document",
        icon: "upload_file",
        helperText: "Upload documents from the document area so each file can be linked to the right record.",
        tone: "warning",
      });
      return;
    }
    if (actionKey === "dashboard:review-will") {
      setReviewPanel({
        key: actionKey,
        title: "Review will information",
        description: "Add will information or upload the will document so trusted people can find the record when needed.",
        href: "/legal/wills",
        ctaLabel: "Open Legal",
        icon: "gavel",
        helperText: "Legacy Fortress records whether will information exists. It does not validate legal authenticity.",
        tone: "warning",
        readinessKey: "willUploaded",
      });
      return;
    }
    const item = dashboardState.actions.items.find((candidate) => candidate.actionKey === actionKey);
    if (!item) {
      setReviewPanel(buildReviewPanelFromAction(actionKey, "Review action", "Open the relevant section to continue."));
      return;
    }
    setReviewPanel(buildReviewPanelFromAction(item.actionKey, item.stageName, item.blockerLabel));
  }, [actionCentreOnly, dashboardState.actions.items, guidanceItems, markDashboardTaskComplete, router]);

  const handleGuidanceDecision = useCallback(async (
    item: GuidanceItem,
    action: "already_done" | "not_relevant" | "remind_later",
  ) => {
    if (viewer.mode === "linked") return;
    setGuidanceBusyKey(item.key);
    try {
      const user = await waitForActiveUser(supabase, { attempts: 4, delayMs: 120 });
      if (!user) {
        setStatus("⚠️ Sign in again to update your guidance choices.");
        return;
      }
      const nextPreferences = applyGuidanceAction(preferences, item.key, action);
      const savedPreferences = await saveVaultPreferences(supabase, user.id, nextPreferences);
      setPreferences(savedPreferences);
      setStatus(`✅ ${describeGuidanceChoice(item.key, action)}`);
      setRefreshToken((current) => current + 1);
    } catch (error) {
      setStatus(`⚠️ Could not save that choice: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setGuidanceBusyKey(null);
    }
  }, [preferences, setPreferences, viewer.mode]);

  const handleGuidanceApplicability = useCallback(async (
    item: GuidanceItem,
    state: "yes" | "no" | "unsure",
  ) => {
    if (viewer.mode === "linked") return false;
    setGuidanceBusyKey(item.key);
    try {
      const user = await waitForActiveUser(supabase, { attempts: 4, delayMs: 120 });
      if (!user) {
        setStatus("⚠️ Sign in again to save that choice.");
        return false;
      }
      const savedPreferences = await saveVaultPreferences(supabase, user.id, setVaultApplicability(preferences, item.key, state));
      setPreferences(savedPreferences);
      setStatus("✅ Thanks. We will tailor the next step to your answer.");
      setRefreshToken((current) => current + 1);
      return true;
    } catch (error) {
      setStatus(`⚠️ Could not save that choice: ${error instanceof Error ? error.message : "Unknown error"}`);
      return false;
    } finally {
      setGuidanceBusyKey(null);
    }
  }, [preferences, setPreferences, viewer.mode]);

  async function handleDashboardInviteAction(contact: ContactDiscoveryRow, invite: ContactInviteDisplay) {
    if (invite.action === "disabled" || invite.action === "status") {
      return;
    }
    if (invite.action === "billing") {
      router.push(invite.href);
      return;
    }
    if (invite.action === "open") {
      router.push(invite.href);
      return;
    }
    await sendDashboardContactInvite(contact, invite.action === "resend");
  }

  async function sendDashboardContactInvite(contact: ContactDiscoveryRow, resend = false) {
    const contactName = contact.full_name || contact.email || "this contact";
    if (!contact.email) {
      router.push(`/contacts?contact=${contact.id}`);
      return;
    }

    setDashboardInviteState((current) => ({ ...current, [contact.id]: "sending" }));
    setStatus("");

    try {
      const user = await waitForActiveUser(supabase);
      if (!user) {
        router.replace(buildProtectedSignInRedirect("/dashboard"));
        return;
      }

      const assignedRole = normalizeDashboardContactRole(contact.contact_role);
      await sendContactInvite(supabase, {
        ownerUserId: user.id,
        ownerEmail: user.email ?? null,
        contactId: contact.id,
        contactName: contact.full_name || contact.email,
        contactEmail: contact.email,
        contactPhone: contact.phone ?? null,
        contactRelationship: contact.relationship ?? null,
        assignedRole,
        activationStatus: "invited",
        resend,
        origin: typeof window !== "undefined" ? window.location.origin : null,
      });

      setDashboardInviteState((current) => ({ ...current, [contact.id]: "sent" }));
      setContactRows((current) =>
        current.map((row) =>
          row.id === contact.id
            ? { ...row, invite_status: "invite_sent", verification_status: row.verification_status === "not_verified" ? "invited" : row.verification_status }
            : row,
        ),
      );
      setStatus(`✅ Invitation request ${resend ? "resubmitted" : "submitted"} for ${contactName}.`);
      window.setTimeout(() => {
        setDashboardInviteState((current) => ({ ...current, [contact.id]: "pending" }));
      }, 1800);
    } catch (error) {
      const planHref = getPlanLimitRedirectHref(error);
      if (planHref) {
        showPremiumSheet("people");
        setDashboardInviteState((current) => ({ ...current, [contact.id]: "plan_limit" }));
        setStatus(`⚠️ ${error instanceof Error ? error.message : "Starter plan limit reached."}`);
        return;
      }
      setDashboardInviteState((current) => ({ ...current, [contact.id]: "failed" }));
      setStatus(`⚠️ Could not ${resend ? "resend" : "send"} invitation to ${contactName}: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }

  async function saveQuickProfile() {
    const firstName = quickProfileForm.firstName.trim();
    const lastName = quickProfileForm.lastName.trim();
    if (!firstName || !lastName) {
      setQuickActionError("First name and last name are required.");
      return;
    }

    setQuickActionSaving(true);
    setQuickActionError("");
    try {
      const user = await waitForActiveUser(supabase);
      if (!user) {
        router.replace(buildProtectedSignInRedirect("/dashboard"));
        return;
      }
      const loaded = await loadProfileWorkspace(supabase, {
        userId: user.id,
        baseEmail: user.email ?? "",
      });
      const nextForm = {
        ...loaded.form,
        first_name: firstName,
        last_name: lastName,
        display_name: loaded.form.display_name || [firstName, lastName].filter(Boolean).join(" "),
        telephone: quickProfileForm.phone.trim() || loaded.form.telephone,
        mobile_number: quickProfileForm.phone.trim() || loaded.form.mobile_number,
        house_name_or_number: quickProfileForm.addressLine.trim() || loaded.form.house_name_or_number,
        post_code: quickProfileForm.postCode.trim() || loaded.form.post_code,
      };
      await saveProfileWorkspace(supabase, {
        userId: user.id,
        form: nextForm,
        support: loaded.support,
      });
      window.dispatchEvent(new CustomEvent("lf-profile-updated"));
      setProfileReadiness({
        hasProfile: true,
        hasContact: Boolean(nextForm.telephone.trim() || nextForm.mobile_number.trim()),
        hasAddress: Boolean(nextForm.house_name_or_number.trim() || nextForm.post_code.trim()),
      });
      setStatus("✅ Profile basics saved.");
      setReviewPanel(null);
      setRefreshToken((current) => current + 1);
    } catch (error) {
      setQuickActionError(error instanceof Error ? error.message : "Profile could not be saved.");
    } finally {
      setQuickActionSaving(false);
    }
  }

  async function saveQuickExecutor() {
    await saveQuickContact("executor");
  }

  async function saveQuickNextOfKin() {
    await saveQuickContact("next_of_kin");
  }

  async function saveQuickContact(kind: "executor" | "next_of_kin") {
    const name = quickContactForm.name.trim();
    const email = quickContactForm.email.trim().toLowerCase();
    const phone = quickContactForm.phone.trim();
    const relationship = quickContactForm.relationship.trim() || (kind === "executor" ? "Executor" : "Next of kin");
    if (!name) {
      setQuickActionError("Name is required.");
      return;
    }

    setQuickActionSaving(true);
    setQuickActionError("");
    try {
      const user = await waitForActiveUser(supabase);
      if (!user) {
        router.replace(buildProtectedSignInRedirect("/dashboard"));
        return;
      }

      if (kind === "executor") {
        await savePeopleContact(supabase, {
          ownerUserId: user.id,
          fullName: name,
          email: email || null,
          phone: phone || null,
          relationship,
          contactRole: "executor",
          sourceType: "manual",
          inviteStatus: "not_invited",
          verificationStatus: "not_verified",
        });
      } else {
        await savePeopleContact(supabase, {
          ownerUserId: user.id,
          fullName: name,
          email: email || null,
          phone: phone || null,
          relationship,
          contactRole: "friend_or_family",
          sourceType: "next_of_kin",
          inviteStatus: "not_invited",
          verificationStatus: "not_verified",
        });
      }

      setStatus(`✅ ${kind === "executor" ? "Executor" : "Next of kin"} saved.`);
      setReviewPanel(null);
      setRefreshToken((current) => current + 1);
    } catch (error) {
      setQuickActionError(error instanceof Error ? error.message : "Contact could not be saved.");
    } finally {
      setQuickActionSaving(false);
    }
  }

  async function saveQuickFinanceRecord() {
    const name = quickFinanceForm.name.trim();
    const value = quickFinanceForm.value.trim();
    if (!name) {
      setQuickActionError("Record name is required.");
      return;
    }
    const numericValue = value ? Number(value) : 0;
    if (value && !Number.isFinite(numericValue)) {
      setQuickActionError("Value must be a valid number.");
      return;
    }

    setQuickActionSaving(true);
    setQuickActionError("");
    try {
      const user = await waitForActiveUser(supabase);
      if (!user) {
        router.replace(buildProtectedSignInRedirect("/dashboard"));
        return;
      }
      await createAsset(supabase, {
        userId: user.id,
        categorySlug: "bank-accounts",
        title: name,
        metadata: {
          title: name,
          provider_name: name,
          institution_name: name,
          dashboard_quick_record: true,
          account_type: "Account",
          country: "GB",
          country_code: "GB",
          currency: currency || "GBP",
          currency_code: currency || "GBP",
          current_balance: numericValue,
          value_major: numericValue,
          notes: "Added from the dashboard quick action. Add account details from Finances when ready.",
        },
        visibility: "private",
      });
      setStatus("✅ Financial record saved.");
      setReviewPanel(null);
      setRefreshToken((current) => current + 1);
    } catch (error) {
      setQuickActionError(error instanceof Error ? error.message : "Financial record could not be saved.");
    } finally {
      setQuickActionSaving(false);
    }
  }

  async function resolveDashboardDocumentUrl(item: DashboardDocumentItem) {
    return getStoredFileSignedUrl(supabase, {
      storageBucket: item.storageBucket,
      storagePath: item.storagePath,
      expiresInSeconds: 120,
    });
  }

  async function downloadDashboardDocument(item: DashboardDocumentItem) {
    const signedUrl = await resolveDashboardDocumentUrl(item);
    if (!signedUrl) {
      setStatus(`⚠️ Could not download ${item.fileName || "this file"}.`);
      return;
    }

    try {
      const response = await fetch(signedUrl);
      if (!response.ok) {
        setStatus(`⚠️ Could not download file: ${response.status} ${response.statusText}`);
        return;
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = item.originalFileName || item.fileName || "document";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    } catch (error) {
      setStatus(`⚠️ Could not download file: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }

  async function printDashboardDocument(item: DashboardDocumentItem) {
    if (!isPrintableDocumentMimeType(item.mimeType)) {
      setStatus("Print is available for PDF and image files only.");
      return;
    }

    const signedUrl = await resolveDashboardDocumentUrl(item);
    if (!signedUrl) {
      setStatus(`⚠️ Could not print ${item.fileName || "this file"}.`);
      return;
    }

    try {
      const response = await fetch(signedUrl);
      if (!response.ok) {
        setStatus(`⚠️ Could not prepare file for print: ${response.status} ${response.statusText}`);
        return;
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const printFrame = document.createElement("iframe");
      printFrame.style.position = "fixed";
      printFrame.style.right = "0";
      printFrame.style.bottom = "0";
      printFrame.style.width = "0";
      printFrame.style.height = "0";
      printFrame.style.border = "0";
      document.body.appendChild(printFrame);
      printFrame.onload = () => {
        try {
          printFrame.contentWindow?.focus();
          printFrame.contentWindow?.print();
        } finally {
          setTimeout(() => {
            URL.revokeObjectURL(objectUrl);
            printFrame.remove();
          }, 10_000);
        }
      };
      printFrame.src = objectUrl;
    } catch (error) {
      setStatus(`⚠️ Could not print file: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }

  function renderQuickActionForm(panel: DashboardReviewPanel) {
    const readinessPanel = renderReadinessActionPanel(panel);
    if (readinessPanel) return readinessPanel;

    const kind = getDashboardQuickActionKind(panel);
    if (!kind || viewer.mode === "linked") return null;

    if (kind === "profile") {
      return (
        <form style={quickFormStyle} onSubmit={(event) => { event.preventDefault(); void saveQuickProfile(); }}>
          <div style={quickFormGridStyle}>
            <FormField label="First name" iconName="badge" required error={quickActionError && !quickProfileForm.firstName.trim() ? "Required" : ""}>
              <TextInput value={quickProfileForm.firstName} onChange={(value) => setQuickProfileForm((current) => ({ ...current, firstName: value }))} placeholder="e.g. Ivan" disabled={quickActionSaving} />
            </FormField>
            <FormField label="Last name" iconName="badge" required error={quickActionError && !quickProfileForm.lastName.trim() ? "Required" : ""}>
              <TextInput value={quickProfileForm.lastName} onChange={(value) => setQuickProfileForm((current) => ({ ...current, lastName: value }))} placeholder="e.g. Smith" disabled={quickActionSaving} />
            </FormField>
            <FormField label="Phone" iconName="call" helpText="Optional, but useful for trusted people.">
              <TextInput value={quickProfileForm.phone} onChange={(value) => setQuickProfileForm((current) => ({ ...current, phone: value }))} placeholder="e.g. +44 7700 900123" disabled={quickActionSaving} />
            </FormField>
            <FormField label="Address line" iconName="home" helpText="A short address line is enough here.">
              <TextInput value={quickProfileForm.addressLine} onChange={(value) => setQuickProfileForm((current) => ({ ...current, addressLine: value }))} placeholder="House name or number" disabled={quickActionSaving} />
            </FormField>
            <FormField label="Postcode" iconName="location_on">
              <TextInput value={quickProfileForm.postCode} onChange={(value) => setQuickProfileForm((current) => ({ ...current, postCode: value }))} placeholder="e.g. SW1A 1AA" disabled={quickActionSaving} />
            </FormField>
          </div>
          <QuickFormActions saving={quickActionSaving} error={quickActionError} primaryLabel="Save profile basics" secondaryLabel={panel.ctaLabel} onSecondary={() => router.push(panel.href)} />
        </form>
      );
    }

    if (kind === "executor" || kind === "next_of_kin") {
      return (
        <form style={quickFormStyle} onSubmit={(event) => { event.preventDefault(); void (kind === "executor" ? saveQuickExecutor() : saveQuickNextOfKin()); }}>
          <div style={quickFormGridStyle}>
            <FormField label={kind === "executor" ? "Executor name" : "Next of kin name"} iconName="person" required error={quickActionError && !quickContactForm.name.trim() ? "Required" : ""}>
              <TextInput value={quickContactForm.name} onChange={(value) => setQuickContactForm((current) => ({ ...current, name: value }))} placeholder="Full name" disabled={quickActionSaving} />
            </FormField>
            <FormField label="Email" iconName="mail" helpText="Optional here. You can send the invite later from Contacts.">
              <TextInput value={quickContactForm.email} onChange={(value) => setQuickContactForm((current) => ({ ...current, email: value }))} placeholder="name@example.com" disabled={quickActionSaving} />
            </FormField>
            <FormField label="Phone" iconName="call">
              <TextInput value={quickContactForm.phone} onChange={(value) => setQuickContactForm((current) => ({ ...current, phone: value }))} placeholder="Optional phone number" disabled={quickActionSaving} />
            </FormField>
            <FormField label="Relationship" iconName="diversity_3" helpText={kind === "executor" ? "Used to identify the person, not to grant access automatically." : "This helps your family recognise the contact."}>
              <TextInput value={quickContactForm.relationship} onChange={(value) => setQuickContactForm((current) => ({ ...current, relationship: value }))} placeholder={kind === "executor" ? "Executor" : "Next of kin"} disabled={quickActionSaving} />
            </FormField>
          </div>
          <QuickFormActions saving={quickActionSaving} error={quickActionError} primaryLabel={kind === "executor" ? "Save executor" : "Save next of kin"} secondaryLabel="Open Contacts" onSecondary={() => router.push("/contacts")} />
        </form>
      );
    }

    return (
      <form style={quickFormStyle} onSubmit={(event) => { event.preventDefault(); void saveQuickFinanceRecord(); }}>
        <div style={quickFormGridStyle}>
          <FormField label="Record name" iconName="account_balance" required error={quickActionError && !quickFinanceForm.name.trim() ? "Required" : ""} helpText="Add a basic record now, then complete the full details in Finances when ready.">
            <TextInput value={quickFinanceForm.name} onChange={(value) => setQuickFinanceForm((current) => ({ ...current, name: value }))} placeholder="e.g. Main current account" disabled={quickActionSaving} />
          </FormField>
          <FormField label={`Estimated value (${currency || "GBP"})`} iconName="payments">
            <NumberInput value={quickFinanceForm.value} onChange={(value) => setQuickFinanceForm((current) => ({ ...current, value }))} placeholder="0" disabled={quickActionSaving} />
          </FormField>
        </div>
        <QuickFormActions saving={quickActionSaving} error={quickActionError} primaryLabel="Save financial record" secondaryLabel="Open Finances" onSecondary={() => router.push("/finances")} />
      </form>
    );
  }

  function renderReadinessActionPanel(panel: DashboardReviewPanel) {
    if (!panel.readinessKey) return null;

    if (panel.readinessKey === "executorAssigned" || panel.readinessKey === "executorAccepted") {
      const executorRows = dashboardState.contacts.rows.filter((row) => row.role === "executor");
      return (
        <div style={readinessActionPanelStyle}>
          <div style={readinessPanelHeaderStyle}>
            <span style={readinessItemIconStyle(Boolean(dashboardState.legalReadiness.executorSummary.name))}>
              <Icon name="supervisor_account" size={16} />
            </span>
            <span style={{ display: "grid", gap: 3, minWidth: 0 }}>
              <strong style={{ color: "var(--lf-text)" }}>Executor details</strong>
              <span style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                {dashboardState.legalReadiness.executorSummary.name ?? "No executor added yet"} · Invite {dashboardState.legalReadiness.executorSummary.inviteStatus}
              </span>
            </span>
          </div>

          {executorRows.length ? (
            <div style={{ display: "grid", gap: 8 }}>
              {executorRows.map((contactRow) => (
                <div key={contactRow.id} style={miniStatusRowStyle}>
                  <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
                    <strong style={{ fontSize: 13, color: "var(--lf-text)" }}>{contactRow.name}</strong>
                    <span style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                      {formatDashboardContactStatus(contactRow.status)} · {contactRow.invite.detail}
                    </span>
                  </span>
                  {contactRow.actions.length ? (
                    <button
                      type="button"
                      style={statusBadgeStyle(contactRow.invite.tone, contactRow.actions[0]?.kind === "disabled" ? "disabled" : "button")}
                      disabled={contactRow.actions[0]?.kind === "disabled"}
                      onClick={() => void handleDashboardInviteAction(contactRow.source, contactRow.invite)}
                      aria-label={`${contactRow.actions[0]?.label ?? contactRow.invite.ctaLabel} for ${contactRow.name}`}
                    >
                      <Icon name={contactRow.invite.icon} size={13} />
                      {contactRow.actions[0]?.label ?? contactRow.invite.label}
                    </button>
                  ) : (
                    <span style={statusBadgeStyle(contactRow.invite.tone, "status")}>
                      <Icon name={contactRow.invite.icon} size={13} />
                      {formatDashboardContactStatus(contactRow.status)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : renderQuickActionForm({ ...panel, readinessKey: undefined, title: "Add executor", description: "Add the person who should be recognised as executor for your estate records." })}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" style={ghostCommandButtonStyle} onClick={() => router.push("/contacts?group=executors")}>
              Full contact management
              <Icon name="arrow_forward" size={16} />
            </button>
          </div>
        </div>
      );
    }

    if (["willPresent", "willUploaded", "keyDocumentsPresent", "identityVerified"].includes(panel.readinessKey)) {
      return (
        <div style={readinessActionPanelStyle}>
          <div style={readinessPanelHeaderStyle}>
            <span style={readinessItemIconStyle(dashboardState.documents.storedCount > 0)}>
              <Icon name="folder_open" size={16} />
            </span>
            <span style={{ display: "grid", gap: 3, minWidth: 0 }}>
              <strong style={{ color: "var(--lf-text)" }}>Document readiness</strong>
              <span style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                Will: {dashboardState.legalReadiness.documentSummary.will} · ID: {dashboardState.legalReadiness.documentSummary.identityDocument} · Financial/property: {dashboardState.legalReadiness.documentSummary.financialOrPropertyDocuments} · Wishes: {dashboardState.legalReadiness.documentSummary.supportingLegalInfo}
              </span>
            </span>
          </div>
          <div style={readinessUploadGridStyle}>
            <ReadinessUploadAction label="Upload will" detail="Store the will document or add will information." href="/legal/wills" />
            <ReadinessUploadAction label="Upload identity document" detail="Add an ID document in the identity document workspace." href="/identity-documents" />
            <ReadinessUploadAction label="Upload financial/property document" detail="Attach supporting files from the document workspace. Multiple files are supported there." href="/property/documents" />
          </div>
          {dashboardState.documents.items.length ? (
            <AttachmentGallery
              items={dashboardState.documents.items}
              emptyText="No documents are available from your current vault access."
              onResolvePreviewUrl={(item) => resolveDashboardDocumentUrl(item)}
              onDownload={(item) => void downloadDashboardDocument(item)}
              onPrint={(item) => void printDashboardDocument(item)}
              onOpenRelated={(item) => router.push(item.href)}
              openRelatedLabel="Go to linked record"
            />
          ) : (
            <div style={compactEmptyStateStyle}>No supporting documents uploaded yet. Open the document workspace to add one or more files without forcing structured entry.</div>
          )}
        </div>
      );
    }

    if (panel.readinessKey === "contactsComplete") {
      return (
        <div style={readinessActionPanelStyle}>
          <div style={trustCueStyle}>Complete contacts by recording both an executor and next of kin. Invitations and permissions stay in the full Contacts workspace.</div>
          {renderQuickActionForm({ ...panel, readinessKey: undefined, title: "Add next of kin", description: "Add one trusted person so family and access decisions are easier to review later." })}
        </div>
      );
    }

    return (
      <div style={readinessActionPanelStyle}>
        <div style={readinessSnapshotGridStyle}>
          <ReadinessSnapshot label="Status" value={dashboardState.legalReadiness.statusLevel} />
          <ReadinessSnapshot label="Last reviewed" value={dashboardState.legalReadiness.model.lastReviewDate ?? "Not reviewed yet"} />
          <ReadinessSnapshot label="Review" value={dashboardState.legalReadiness.reviewRecommended ? "Review recommended" : "Up to date"} />
        </div>
        <div style={readinessGridStyle}>
          {dashboardState.legalReadiness.items.map((item) => (
            <div key={item.key} style={readinessItemStyle(item.complete)}>
              <span style={readinessItemIconStyle(item.complete)}>
                <Icon name={item.complete ? "check" : "add"} size={16} />
              </span>
              <span style={{ display: "grid", gap: 3, minWidth: 0 }}>
                <strong style={{ color: "var(--lf-text)" }}>{item.label}</strong>
                <span style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>{item.status}</span>
              </span>
            </div>
          ))}
        </div>
        <div style={trustCueStyle}>Mark reviewed is not stored separately yet. This panel uses the latest saved record or document update as the review date.</div>
      </div>
    );
  }

  // 8 areas (owner, 18 Dec 2026): Wishes & care (funeral, personal wishes, pets) and Gifts & legacies (people, charity).
  const liveCategory = (row: AssetRow) => !row.deleted_at && !row.archived_at && row.status !== "archived" ? String(row.category_key ?? "").trim().toLowerCase() : "";
  const wishesRecordCount = sectionEntryRows.filter((row) => /funeral|wish/.test(String(row.category_key ?? ""))).length
    + assetRows.filter((row) => WISHES_CARE_CATEGORIES.has(liveCategory(row))).length;
  const giftsRecordCount = assetRows.filter((row) => GIFT_CATEGORIES.has(liveCategory(row))).length;
  const v3Areas: VaultAreaSummary[] = ([
    { title: "Finances", icon: "account_balance_wallet", href: "/finances", count: financeRecordCount, value: financialSummary.valueText, owed: financialSummary.owedText, updatedAt: financialSummary.addedAt, visible: showFinancialCard },
    { title: "Legal", icon: "gavel", href: "/legal", count: legalRecordCount, updatedAt: legalSummary.addedAt, visible: showLegalCard },
    { title: "Property", icon: "home", href: "/property", count: propertyRecordCount, updatedAt: propertySummary.addedAt, visible: showPropertyCard },
    { title: "Business", icon: "work", href: "/business", count: businessRecordCount, updatedAt: businessSummary.addedAt, visible: showBusinessCard },
    { title: "Digital", icon: "devices", href: "/vault/digital", count: digitalRecordCount, updatedAt: digitalSummary.addedAt, visible: showDigitalCard },
    { title: "Possessions", icon: "inventory_2", href: "/vault/personal", count: possessionsRecordCount, updatedAt: possessionsSummary.addedAt, visible: showPossessionsCard },
    // Their own cards on Home (accountant feedback, 15 Dec 2026; 8 areas, owner 18 Dec 2026).
    { title: "Wishes & care", icon: "local_florist", href: "/funeral-wishes", count: wishesRecordCount, visible: canViewPath("/funeral-wishes", viewer) },
    { title: "Gifts & legacies", icon: "redeem", href: "/gifts", count: giftsRecordCount, visible: canViewPath("/gifts", viewer) },
  ] as (VaultAreaSummary & { visible: boolean })[]).filter((area) => area.visible && (viewer.mode !== "linked" || area.count > 0));
  const recordIds = new Set([
    ...assetRows.filter((row) => !row.deleted_at && !row.archived_at && row.status !== "archived" && getDashboardAssetBucket(row) !== "tasks").map((row) => `asset:${row.id}`),
    ...sectionEntryRows.map((row) => `record:${row.id}`),
    ...legacyLegalRecords.map((row) => `legacy-record:${row.id}`),
    ...documentRows.filter((row) => !row.asset_id).map((row) => `document:${row.id}`),
  ]);
  const valuedRows = new Map(assetRows.filter((row) => !row.deleted_at && !row.archived_at && row.status !== "archived" && getDashboardAssetBucket(row) !== "tasks" && getDashboardAssetValueMajor(row) !== 0)
    .map((row) => [row.id, row]));
  const valuedCurrencies = new Set([...valuedRows.values()].map((row) => row.currency_code || currency));
  // Estimated value leaves out life cover and takes off debts; life cover is shown on its own line (10 Nov 2026).
  // The same figures as the Estate summary page (17 Dec 2026): your share of joint things, mortgages taken off.
  const estate = buildEstateSummary([...valuedRows.values()], { currency });
  const lifeCoverMajor = estate.totals.lifeCover;
  const recordedValue = valuedRows.size === 0 ? "Not recorded" : valuedCurrencies.size > 1 ? "Multiple currencies"
    : formatCurrencyWhole(estate.totals.net, currency);
  const lifeCoverText = valuedCurrencies.size > 1 || lifeCoverMajor <= 0 ? null : formatCurrencyWhole(lifeCoverMajor, currency);
  // When anything is owed, the headline is a net figure and says so, with assets and owed underneath (27 Nov 2026).
  const assetsMajor = estate.totals.assets;
  const owedMajor = estate.totals.owed;
  const valueBreakdown = valuedCurrencies.size === 1 && owedMajor > 0 ? { assets: formatCurrencyWhole(assetsMajor, currency), owed: formatOwed(owedMajor, currency) } : null;

  if (actionCentreOnly) {
    if (viewer.mode === "linked") {
      return <div className="lf-action-centre-page" role="status">Returning you to My Vault before opening your Inbox...</div>;
    }
    return (
      <div className="lf-action-centre-page lf-v3-area-page">
        {/* Tighter top, like Mail (owner, 11 Dec 2026): the title, then one line of counts and actions. */}
        <PageHeader title="Inbox" />
        {/* Until tasks load, a placeholder of similar size: no "Nothing needs your attention" flash, no jump. */}
        {loading && !loadedOnce ? <div className="lf-todo-loading" role="status" aria-busy="true"><span className="lf-visually-hidden">Loading your Inbox…</span><span className="lf-skeleton is-chips" /><span className="lf-skeleton is-row" /><span className="lf-skeleton is-row" /><span className="lf-skeleton is-row" /></div> : <ActionQueuePanel
          items={dashboardState.actions.items}
          context={actionContext}
          guidanceItems={guidanceItems}
          guidanceBusyKey={guidanceBusyKey}
          onAction={handleAction}
          onGuidanceDecision={(item, action) => void handleGuidanceDecision(item, action)}
          onGuidanceApplicability={handleGuidanceApplicability}
          onDeleteOwnTask={viewer.mode === "owner" ? deleteDashboardTask : undefined}
        />}
        {status ? <p role="status" className="lf-action-centre-save-status">{stripStatusPrefix(status)}</p> : null}
        {reviewSuggestionId && viewer.sessionUserId ? <SuggestionReviewDialog suggestionId={reviewSuggestionId} ownerUserId={viewer.sessionUserId} onClose={closeSuggestionReview} onDecided={(message, assetId) => void finishSuggestionReview(message, assetId)} /> : null}
        {reviewPanel ? <section className="lf-action-centre-follow-up" role="status"><strong>{reviewPanel.title}</strong><p>{reviewPanel.description}</p><button type="button" onClick={() => router.push(reviewPanel.href)}>{reviewPanel.ctaLabel}</button></section> : null}
      </div>
    );
  }

  if (searchParams.has("search")) {
    return <VaultSearchResults
      query={searchQuery}
      results={discoveryResults}
      loading={loading}
      canAddRecords={viewer.mode !== "linked"}
      onSearch={(value) => router.push(value.trim() ? buildDashboardSearchHref(value) : "/dashboard?search=")}
    />;
  }

  return (
    <div className="lf-dashboard-shell">
      {/* Memories delivered to this person after someone's death (17 Dec 2026): only shows when there are some. */}
      {viewer.mode === "owner" && viewer.sessionUserId ? <MemoriesForYouCard userId={viewer.sessionUserId} /> : null}
      {/* An executor after a death starts here (owner, 17 Dec 2026). */}
      {viewer.mode === "linked" && viewer.grantSource === "estate_release" ? <FamilyPackCard items={familyPackItems(viewer)} forExecutor holderName={viewer.accountHolderName} /> : null}
      <V3DashboardOverview loading={loading} areas={v3Areas} recordCount={recordIds.size} lifeCover={lifeCoverText}
        peopleCount={viewer.mode === "linked" ? undefined : contactRows.length} recordedValue={recordedValue} valueBreakdown={valueBreakdown} valueHref={viewer.mode === "owner" && valuedRows.size ? "/estate-summary" : undefined}
        actionCount={viewer.mode === "linked" ? undefined : getActionCentreToDoCount(dashboardState.actions.items, actionContext, guidanceItems)}
        canAddRecords={viewer.mode !== "linked"}
        readiness={viewer.mode !== "owner" ? null
          : loading || (!readiness && !vaultFactsSettled) ? <ReadinessPlaceholder />
          : !readiness ? null
          : readinessMode === "shown" ? <ReadinessCard readiness={readiness} busyKey={readinessBusyKey} onNotApplicable={(key, notApplicable) => void setReadinessApplies(key, notApplicable)} onHide={() => void setReadinessHidden(true)} />
          : null}
        whoHelps={viewer.mode === "owner" && viewer.sessionUserId && !loading ? <WhoHelpsYouCard ownerId={viewer.sessionUserId} /> : null}
        readinessFooter={readiness && !loading && readinessMode === "hidden" ? <ReadinessHiddenLine percent={readiness.percent} onShow={() => void setReadinessHidden(false)} /> : null} />
      {viewer.mode === "owner" && !loading ? <PartnerWelcomeCard /> : null}
      {viewer.mode === "owner" && !loading ? <FreeAllowanceReminder /> : null}
      {viewer.mode === "owner" && !loading ? <SecurityNudge variant="owner" /> : null}
      {viewer.mode === "owner" && !loading ? <FamilyPackCard items={familyPackItems(viewer)} /> : null}
      {viewer.mode === "owner" && !loading ? <EmergencyCard /> : null}
      {status ? (
        isPlanLimitStatus(status) ? (
          <button
            type="button"
            style={planLimitStatusButtonStyle}
            onClick={() => showPremiumSheet("people")}
            aria-label={`${stripStatusPrefix(status)} Open subscription and billing.`}
          >
            <Icon name="credit_card" size={16} />
            <span>{stripStatusPrefix(status)}</span>
            <strong>Review subscription</strong>
          </button>
        ) : (
          <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>{status}</div>
        )
      ) : null}
      {loading ? <div style={{ color: "var(--lf-text-secondary)" }}>Loading dashboard summary...</div> : null}
      {devBankTraceEnabled ? (
        <section
          style={{
            border: "1px dashed #f59e0b",
            borderRadius: 12,
            background: "var(--lf-status-pending-bg)",
            padding: 12,
            display: "grid",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Icon name="bug_report" size={16} />
            <strong style={{ fontSize: 14 }}>DEV bank flow trace</strong>
          </div>
          <div style={{ fontSize: 13, color: "#7c2d12", display: "grid", gap: 6 }}>
            <div>
              Dashboard context: user <code>{latestDashboardTrace?.userId ?? "n/a"}</code> · organisation <code>{latestDashboardTrace?.organisationId ?? "n/a"}</code> · wallet <code>{latestDashboardTrace?.walletId ?? "n/a"}</code>
            </div>
            <div>
              Latest create: asset <code>{latestCreateTrace?.createdAssetId ?? "n/a"}</code> · wallet <code>{latestCreateTrace?.walletId ?? "n/a"}</code> · category <code>{latestCreateTrace?.categorySlug ?? latestCreateTrace?.assetCategoryToken ?? "n/a"}</code>
            </div>
            <div>
              Latest bank page load: wallet <code>{latestBankLoadTrace?.walletId ?? "n/a"}</code> · ids <code>{(latestBankLoadTrace?.assetIds ?? []).join(", ") || "none"}</code>
            </div>
            <div>
              Dashboard asset ids: <code>{(latestDashboardTrace?.assetIds ?? []).join(", ") || "none"}</code>
            </div>
          </div>
        </section>
      ) : null}
      {viewer.mode !== "linked" && reviewPanel ? (
        <section className="lf-dashboard-review-panel" style={reviewPanelStyle(reviewPanel.tone)} aria-live="polite" aria-label="Dashboard review panel">
          <div style={commandCardHeaderStyle}>
            <span style={commandIconStyle(reviewPanel.tone)}>
              <Icon name={reviewPanel.icon} size={18} />
            </span>
            <span style={{ display: "grid", gap: 3, minWidth: 0 }}>
              <span style={commandEyebrowStyle}>Why this matters</span>
              <strong style={{ color: "var(--lf-text)" }}>{reviewPanel.title}</strong>
            </span>
          </div>
          <p style={commandDescriptionStyle}>{reviewPanel.description}</p>
          {reviewPanel.helperText ? <div style={trustCueStyle}>{reviewPanel.helperText}</div> : null}
          {renderQuickActionForm(reviewPanel) ?? (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button type="button" style={primaryCommandButtonStyle} onClick={() => router.push(reviewPanel.href)}>
                {reviewPanel.ctaLabel}
                <Icon name="arrow_forward" size={16} />
              </button>
              <button type="button" style={ghostCommandButtonStyle} onClick={() => setReviewPanel(null)}>
                Close
              </button>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}

function ReadinessSnapshot({ label, value }: { label: string; value: string }) {
  return (
    <div style={readinessSnapshotStyle}>
      <span style={commandEyebrowStyle}>{label}</span>
      <strong style={{ color: "var(--lf-text)", fontSize: 14 }}>{value}</strong>
    </div>
  );
}

function ReadinessUploadAction({ label, detail, href }: { label: string; detail: string; href: string }) {
  return (
    <a href={href} style={readinessUploadActionStyle}>
      <span style={readinessItemIconStyle(false)}>
        <Icon name="upload_file" size={16} />
      </span>
      <span style={{ display: "grid", gap: 3, minWidth: 0 }}>
        <strong style={{ color: "var(--lf-text)" }}>{label}</strong>
        <span style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>{detail}</span>
      </span>
      <Icon name="arrow_forward" size={15} />
    </a>
  );
}

function useDashboardState(input: DashboardStateInput): DashboardState {
  const storedDocumentCount = useMemo(
    () => countStoredDashboardDocuments(input.documentRows, input.attachmentRows),
    [input.attachmentRows, input.documentRows],
  );

  const blockingState = useMemo(
    () =>
      filterConsumerDashboardBlockers(deriveBlockingState(
        {
          profile: input.profileReadiness,
        } satisfies BlockingUserContext,
        {
          personal: { total: input.possessionsRecordCount + input.contactRows.length },
          financial: { total: input.financeRecordCount },
          legal: { total: input.legalRecordCount },
          property: { total: input.propertyRecordCount },
          business: { total: input.businessRecordCount },
          digital: { total: input.digitalRecordCount },
          contacts: input.contactRows.map((contact) => ({
            id: contact.id,
            fullName: contact.full_name ?? null,
            email: contact.email ?? null,
            inviteStatus: contact.invite_status ?? null,
            verificationStatus: contact.verification_status ?? null,
          })),
        },
      )),
    [
      input.businessRecordCount,
      input.contactRows,
      input.digitalRecordCount,
      input.financeRecordCount,
      input.legalRecordCount,
      input.possessionsRecordCount,
      input.profileReadiness,
      input.propertyRecordCount,
    ],
  );

  const dashboardDocumentItems = useMemo<DashboardDocumentItem[]>(
    () => buildDashboardDocumentItems({
      documentRows: input.documentRows,
      attachmentRows: input.attachmentRows,
      assetRows: input.assetRows,
      sectionEntryRows: input.sectionEntryRows,
    }),
    [input.assetRows, input.attachmentRows, input.documentRows, input.sectionEntryRows],
  );

  const normalizedContactRows = useMemo(
    () => normalizeDashboardContactRows(input.contactRows, input.dashboardInviteState),
    [input.contactRows, input.dashboardInviteState],
  );

  const inviteStatusCounts = useMemo(
    () => createInviteStatusCounts(input.contactRows, input.dashboardInviteState),
    [input.contactRows, input.dashboardInviteState],
  );

  const documentCoverage = useMemo(
    () => buildDashboardDocumentCoverage(dashboardDocumentItems),
    [dashboardDocumentItems],
  );

  const legalReadiness = useMemo(
    () => buildExecutorLegalReadinessState({
      assetRows: [...input.assetRows, ...(input.legacyLegalRecords ?? [])],
      documentRows: input.documentRows,
      attachmentRows: input.attachmentRows,
      contactRows: input.contactRows,
      dashboardInviteState: input.dashboardInviteState,
      profileReadiness: input.profileReadiness,
      executorContactCount: input.executorContactCount,
      nextOfKinContactCount: input.nextOfKinContactCount,
      willRecordCount: input.willRecordCount,
      documentItems: dashboardDocumentItems,
      documentCoverage,
    }),
    [
      dashboardDocumentItems,
      documentCoverage,
      input.assetRows,
      input.legacyLegalRecords,
      input.attachmentRows,
      input.contactRows,
      input.dashboardInviteState,
      input.documentRows,
      input.executorContactCount,
      input.nextOfKinContactCount,
      input.profileReadiness,
      input.willRecordCount,
    ],
  );

  const setupSteps = useMemo<DashboardSetupStep[]>(
    () => [
      {
        key: "profile",
        label: "Complete your profile",
        description: "Help trusted people confirm who you are and how to reach you.",
        href: "/profile",
        icon: "account_circle",
        completed: input.profileReadiness.hasProfile && input.profileReadiness.hasContact && input.profileReadiness.hasAddress,
      },
      {
        key: "bank",
        label: "Add a bank account",
        description: "Start your financial record with the account people are most likely to need first.",
        href: "/finances/bank",
        icon: "account_balance",
        completed: input.bankRecordCount > 0,
      },
      {
        key: "contact",
        label: "Add a personal contact",
        description: "Name someone important so roles and access stay clear.",
        href: "/contacts",
        icon: "contacts",
        completed: input.contactRows.length > 0,
      },
      {
        key: "document",
        label: "Upload an important document",
        description: "Attach a key file so supporting evidence is easy to find later.",
        href: "/property/documents",
        icon: "upload_file",
        completed: storedDocumentCount > 0,
      },
    ],
    [input.bankRecordCount, input.contactRows.length, input.profileReadiness, storedDocumentCount],
  );

  const vaultCompletenessItems = useMemo(
    () =>
      buildVaultCompletenessItems({
        profileReadiness: input.profileReadiness,
        possessionsRecordCount: input.possessionsRecordCount,
        legalRecordCount: input.legalRecordCount,
        willRecordCount: input.willRecordCount,
        financeRecordCount: input.financeRecordCount,
        bankRecordCount: input.bankRecordCount,
        propertyRecordCount: input.propertyRecordCount,
        businessRecordCount: input.businessRecordCount,
        storedDocumentCount,
        contactCount: input.contactRows.length,
        executorContactCount: input.executorContactCount,
        nextOfKinContactCount: input.nextOfKinContactCount,
        assetRows: input.assetRows,
        documentRows: input.documentRows,
        attachmentRows: input.attachmentRows,
      }),
    [
      input.assetRows,
      input.attachmentRows,
      input.bankRecordCount,
      input.businessRecordCount,
      input.contactRows.length,
      input.documentRows,
      input.executorContactCount,
      input.financeRecordCount,
      input.legalRecordCount,
      input.nextOfKinContactCount,
      input.possessionsRecordCount,
      input.profileReadiness,
      input.propertyRecordCount,
      input.willRecordCount,
      storedDocumentCount,
    ],
  );

  return useMemo(() => {
    const completedSetupSteps = setupSteps.filter((step) => step.completed).length;
    const nextSetupStep = setupSteps.find((step) => !step.completed) ?? null;
    const hasPersonalRecords = input.possessionsRecordCount > 0 || input.contactRows.length > 0;
    const isFirstTimeOrNearEmpty =
      !input.profileReadiness.hasProfile &&
      !input.profileReadiness.hasContact &&
      !input.profileReadiness.hasAddress &&
      !hasPersonalRecords &&
      input.financeRecordCount === 0;
    const showSetupGuide = input.viewerMode !== "linked" && !input.loading && completedSetupSteps < setupSteps.length;
    const ownerBlockingActions = blockingState.filter((item) => item.isBlocking && item.requiredRole === "owner");
    const firstOwnerAction = ownerBlockingActions[0] ?? null;
    const completedVaultCategoryCount = vaultCompletenessItems.filter((item) => item.status === "Complete").length;
    const attentionVaultCategoryCount = vaultCompletenessItems.filter((item) => item.status === "Not added yet").length;
    const vaultStatusSummary = attentionVaultCategoryCount > 0
      ? `${attentionVaultCategoryCount} category${attentionVaultCategoryCount === 1 ? "" : "ies"} not added yet`
      : `${completedVaultCategoryCount} of ${vaultCompletenessItems.length} categories complete`;
    const criticalBlockers = blockingState.filter((item) => item.isBlocking && getDashboardPriorityBand(item.priority) === "critical");
    const priorities = blockingState.reduce(
      (counts, item) => {
        if (!item.isBlocking) return counts;
        const band = getDashboardPriorityBand(item.priority);
        counts[band] += 1;
        return counts;
      },
      { critical: 0, high: 0, medium: 0, low: 0 },
    );
    const signals = buildDashboardInsightSignals({
      profileReadiness: input.profileReadiness,
      financeRecordCount: input.financeRecordCount,
      executorContactCount: input.executorContactCount,
      willRecordCount: input.willRecordCount,
      storedDocumentCount,
      completenessItems: vaultCompletenessItems,
    });
    const primaryAction = nextSetupStep
      ? {
          key: `setup-${nextSetupStep.key}`,
          title: nextSetupStep.label,
          description: nextSetupStep.description,
          href: nextSetupStep.href,
          ctaLabel: nextSetupStep.label,
          icon: nextSetupStep.icon,
          helperText: "This is the quickest way to make your vault more complete.",
        }
      : firstOwnerAction
        ? buildReviewPanelFromAction(firstOwnerAction.actionKey, firstOwnerAction.stageName, firstOwnerAction.blockerLabel)
        : {
            key: "review-vault",
            title: "Review your vault",
            description: "Everything essential looks up to date. Open a section to review details or add more records.",
            href: "/profile",
            ctaLabel: "Review profile",
            icon: "verified_user",
            helperText: "You can update your records anytime.",
            tone: "success" as const,
          };

    return {
      contacts: {
        rows: normalizedContactRows,
        inviteStatusCounts,
        total: normalizedContactRows.length,
      },
      documents: {
        items: dashboardDocumentItems,
        storedCount: storedDocumentCount,
        coverage: documentCoverage,
      },
      legalReadiness: {
        ...legalReadiness,
      },
      completeness: {
        items: vaultCompletenessItems,
        completedCategoryCount: completedVaultCategoryCount,
        attentionCategoryCount: attentionVaultCategoryCount,
        statusSummary: vaultStatusSummary,
      },
      actions: {
        items: blockingState,
        ownerBlockingActions,
        firstOwnerAction,
        setupSteps,
        completedSetupSteps,
        nextSetupStep,
        isFirstTimeOrNearEmpty,
        showSetupGuide,
        commandStatusSummary: `${completedSetupSteps} of ${setupSteps.length} setup steps complete`,
        primaryAction,
        context: {
          hasExecutor: input.executorContactCount > 0,
          contactCount: input.contactRows.length,
          documentCount: storedDocumentCount,
          profileIncomplete: !(input.profileReadiness.hasProfile && input.profileReadiness.hasContact && input.profileReadiness.hasAddress),
          tasks: input.tasks,
          estateReadiness: {
            executorAssigned: legalReadiness.model.executorAssigned,
            willUploaded: legalReadiness.model.willUploaded,
            keyDocumentsPresent: legalReadiness.model.keyDocumentsPresent,
          },
        },
      },
      blockers: {
        items: blockingState.filter((item) => item.isBlocking),
        critical: criticalBlockers,
      },
      priorities,
      signals,
    };
  }, [
    blockingState,
    dashboardDocumentItems,
    documentCoverage,
    input.contactRows,
    input.executorContactCount,
    input.financeRecordCount,
    input.loading,
    input.possessionsRecordCount,
    input.profileReadiness,
    input.tasks,
    input.viewerMode,
    input.willRecordCount,
    inviteStatusCounts,
    legalReadiness,
    normalizedContactRows,
    setupSteps,
    storedDocumentCount,
    vaultCompletenessItems,
  ]);
}

function createInviteStatusCounts(
  contacts: ContactDiscoveryRow[],
  dashboardInviteState: Record<string, DashboardInviteOverride>,
) {
  const counts = { send: 0, sent: 0, pending: 0, accepted: 0, failed: 0, planLimit: 0 };
  contacts.forEach((contact) => {
    const invite = getContactInviteDisplay(contact, dashboardInviteState[contact.id]);
    if (invite.label === "Send invite") counts.send += 1;
    if (invite.label === "Sent") counts.sent += 1;
    if (invite.label === "Pending") counts.pending += 1;
    if (invite.label === "Accepted") counts.accepted += 1;
    if (invite.label === "Failed") counts.failed += 1;
    if (invite.label === "Plan limit reached") counts.planLimit += 1;
  });
  return counts;
}

function filterConsumerDashboardBlockers(items: BlockingItem[]) {
  return items.filter((item) => item.requiredRole !== "admin" && !item.href.startsWith("/internal/"));
}

function normalizeDashboardContactRows(
  contacts: ContactDiscoveryRow[],
  dashboardInviteState: Record<string, DashboardInviteOverride>,
): DashboardContactRow[] {
  return contacts.map((contact) => {
    const invite = getContactInviteDisplay(contact, dashboardInviteState[contact.id]);
    return {
      id: contact.id,
      name: contact.full_name || contact.email || contact.phone || "Trusted contact",
      role: normalizeDashboardContactRowRole(contact),
      status: normalizeDashboardContactRowStatus(invite),
      actions: buildDashboardContactActions(invite),
      invite,
      source: contact,
    };
  });
}

function normalizeDashboardContactRowRole(contact: ContactDiscoveryRow): DashboardContactRole {
  const roleText = [
    contact.contact_role,
    contact.relationship,
    contact.source_type,
    ...(contact.linked_context ?? []).flatMap((context) => [context.role, context.category_key, context.label]),
  ].map((value) => String(value ?? "").toLowerCase().replace(/[_-]+/g, " ")).join(" ");
  if (roleText.includes("executor")) return "executor";
  if (roleText.includes("next of kin")) return "next_of_kin";
  if (roleText.includes("adviser") || roleText.includes("advisor") || roleText.includes("accountant") || roleText.includes("lawyer") || roleText.includes("solicitor")) return "adviser";
  return "contact";
}

function normalizeDashboardContactRowStatus(invite: ContactInviteDisplay): DashboardContactStatus {
  if (invite.label === "Accepted") return "accepted";
  if (invite.label === "Pending" || invite.action === "resend") return "pending";
  if (invite.label === "Sent") return "sent";
  if (invite.label === "Failed" || invite.label === "Plan limit reached") return "failed";
  return "none";
}

function buildDashboardContactActions(invite: ContactInviteDisplay): DashboardContactAction[] {
  if (invite.action === "status" || invite.action === "disabled") return [];
  if (invite.action === "send") {
    return [{ key: "send_invite", label: "Send invite", kind: invite.action, href: invite.href, primary: true }];
  }
  if (invite.action === "resend") {
    return [{ key: "resend_invite", label: "Resend invite", kind: invite.action, href: invite.href, primary: true }];
  }
  if (invite.action === "billing") {
    return [{ key: "review_billing", label: "Review billing", kind: invite.action, href: invite.href, primary: true }];
  }
  return [{ key: "review_contact", label: invite.ctaLabel || "Review contact", kind: invite.action, href: invite.href, primary: true }];
}

function formatDashboardContactStatus(status: DashboardContactStatus) {
  if (status === "none") return "Not invited";
  if (status === "sent") return "Sent";
  if (status === "pending") return "Pending";
  if (status === "accepted") return "Accepted";
  return "Failed";
}

function getDashboardPriorityBand(priority: number): keyof DashboardState["priorities"] {
  if (priority <= 25) return "critical";
  if (priority <= 45) return "high";
  if (priority <= 70) return "medium";
  return "low";
}

function buildDashboardInsightSignals({
  profileReadiness,
  financeRecordCount,
  executorContactCount,
  willRecordCount,
  storedDocumentCount,
  completenessItems,
}: {
  profileReadiness: ProfileReadinessRow;
  financeRecordCount: number;
  executorContactCount: number;
  willRecordCount: number;
  storedDocumentCount: number;
  completenessItems: VaultCompletenessItem[];
}): DashboardInsightSignal[] {
  const signals: DashboardInsightSignal[] = [];
  const profileIncomplete = !(profileReadiness.hasProfile && profileReadiness.hasContact && profileReadiness.hasAddress);

  if (executorContactCount === 0) {
    signals.push({
      type: "missing_executor",
      severity: "critical",
      message: "You have not added an executor",
      action: "add_executor",
      href: "/contacts?group=executors",
    });
  }

  if (willRecordCount === 0) {
    signals.push({
      type: "missing_will",
      severity: "critical",
      message: "No will has been uploaded",
      action: "upload_will",
      href: "/legal/wills",
    });
  }

  if (profileIncomplete) {
    signals.push({
      type: "profile_incomplete",
      severity: "medium",
      message: "Your profile is incomplete",
      action: "complete_profile",
      href: "/profile",
    });
  }

  if (financeRecordCount === 0) {
    signals.push({
      type: "missing_financial_records",
      severity: "high",
      message: "No financial records have been added",
      action: "add_financial_record",
      href: "/finances",
    });
  }

  if (storedDocumentCount === 0) {
    signals.push({
      type: "missing_documents",
      severity: "high",
      message: "No documents have been uploaded",
      action: "upload_document",
      href: "/property/documents",
    });
  }

  const overdueReview = completenessItems.find((item) => isDashboardReviewOverdue(item.reviewDue));
  if (overdueReview) {
    signals.push({
      type: "review_overdue",
      severity: "medium",
      message: `${overdueReview.title} review is overdue`,
      action: "review_section",
      href: overdueReview.href,
    });
  }

  return signals.sort((left, right) => getDashboardSignalSeverityRank(left.severity) - getDashboardSignalSeverityRank(right.severity));
}

function getDashboardSignalSeverityRank(severity: DashboardInsightSeverity) {
  if (severity === "critical") return 0;
  if (severity === "high") return 1;
  if (severity === "medium") return 2;
  return 3;
}

function isDashboardReviewOverdue(reviewDue: string | null) {
  if (!reviewDue) return false;
  const timestamp = Date.parse(reviewDue);
  return Number.isFinite(timestamp) && timestamp < Date.now();
}

async function fetchProfileReadiness(userId: string): Promise<ProfileReadinessRow> {
  const [profileRes, contactRes, addressRes] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("first_name,last_name,display_name")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("contact_details")
      .select("secondary_email,telephone,mobile_number")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("addresses")
      .select("house_name_or_number,street_name,town,city,country,post_code")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  const profile = ((profileRes.data ?? {}) as Record<string, unknown>);
  const contact = ((contactRes.data ?? {}) as Record<string, unknown>);
  const address = ((addressRes.data ?? {}) as Record<string, unknown>);

  return {
    hasProfile: Boolean(
      String(profile.first_name ?? "").trim() ||
      String(profile.last_name ?? "").trim() ||
      String(profile.display_name ?? "").trim(),
    ),
    hasContact: Boolean(
      String(contact.secondary_email ?? "").trim() ||
      String(contact.telephone ?? "").trim() ||
      String(contact.mobile_number ?? "").trim(),
    ),
    hasAddress: Boolean(
      String(address.house_name_or_number ?? "").trim() ||
      String(address.street_name ?? "").trim() ||
      String(address.town ?? "").trim() ||
      String(address.city ?? "").trim() ||
      String(address.country ?? "").trim() ||
      String(address.post_code ?? "").trim(),
    ),
  };
}

async function fetchDocuments(userId: string, walletId: string | null) {
  let query = supabase
    .from("documents")
    .select("*")
    .eq("owner_user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (walletId) query = query.eq("wallet_id", walletId);

  let response = await query;
  if (response.error && isMissingColumnError(response.error, "owner_user_id")) {
    response = await supabase
      .from("documents")
      .select("*")
      .eq("created_by", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (!response.error && walletId) {
      response = await supabase
        .from("documents")
        .select("*")
        .eq("created_by", userId)
        .eq("wallet_id", walletId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });
    }
  }

  return response;
}

async function fetchAttachments(userId: string) {
  return supabase
    .from("attachments")
    .select("id,record_id,owner_user_id,storage_bucket,storage_path,file_name,mime_type,created_at")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: false });
}

async function fetchSectionEntries(userId: string) {
  return supabase
    .from("section_entries")
    .select("id,title,section_key,category_key")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
}

async function fetchRecordSearchRows(userId: string) {
  // The caller uses the signed-in Supabase client. RLS remains the primary
  // boundary; only non-sensitive display labels are selected for search.
  return supabase
    .from("records")
    .select("id,title,provider_name,section_key,category_key,status,created_at")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: false });
}


function getAssetValueMajor(row: AssetRow) {
  return getDashboardAssetValueMajor(row);
}

function inferFirstCurrencyFromMetadata(rows: AssetRow[]) {
  for (const row of rows) {
    const metadata = row.metadata_json ?? row.metadata ?? {};
    const candidate = `${metadata["currency"] ?? metadata["currency_code"] ?? ""}`.trim().toUpperCase();
    if (candidate) return candidate;
  }
  return "";
}

function buildDashboardAssetBuckets(rows: AssetRow[]) {
  const activeRows = rows.filter((row) => row.deleted_at == null && row.archived_at == null && row.status !== "archived");
  const finance = getAssetsForBucket(activeRows, "finance");
  const property = getAssetsForBucket(activeRows, "property");
  const business = getAssetsForBucket(activeRows, "business");
  const digital = getAssetsForBucket(activeRows, "digital");
  const tasks = getAssetsForBucket(activeRows, "tasks");
  const possessions = activeRows.filter((row) => {
    const sectionKey = String(row.section_key ?? "").trim().toLowerCase();
    const categoryKey = String(row.category_key ?? "").trim().toLowerCase();
    return sectionKey === "personal" && !NOT_POSSESSIONS_CATEGORIES.has(categoryKey);
  });

  return {
    finance,
    property,
    business,
    digital,
    tasks,
    possessions,
  };
}

function countStoredDashboardDocuments(documentRows: DocumentRow[], attachmentRows: AttachmentRow[]) {
  return (
    documentRows.filter((row) => String(row.storage_bucket ?? "").trim() && String(row.storage_path ?? "").trim()).length
    + attachmentRows.filter((row) => String(row.storage_bucket ?? "").trim() && String(row.storage_path ?? "").trim()).length
  );
}

function applyDevSmokeDashboardState(
  variant: "empty" | "fixture",
  setAssetRows: (rows: AssetRow[]) => void,
  setDocumentRows: (rows: DocumentRow[]) => void,
  setAttachmentRows: (rows: AttachmentRow[]) => void,
  setCurrency: (value: string) => void,
  setContactRows: (rows: ContactDiscoveryRow[]) => void,
) {
  const now = new Date().toISOString();
  const fixtureAssets: AssetRow[] =
    variant === "fixture"
      ? [
          {
            id: "smoke-asset-bank-1",
            owner_user_id: "dev-smoke-user",
            section_key: "finances",
            category_key: "bank",
            title: "Smoke HSBC Current Account",
            provider_name: "HSBC",
            value_minor: 125000,
            currency_code: "GBP",
            status: "active",
            metadata_json: {
              institution_name: "HSBC",
              account_type: "Current Account",
              account_number: "12345678",
              sort_code: "10-20-30",
              country: "GB",
              currency: "GBP",
            },
            created_at: now,
            updated_at: now,
            archived_at: null,
            deleted_at: null,
          },
        ]
      : [];

  setAssetRows(fixtureAssets);
  setDocumentRows([]);
  setAttachmentRows([]);
  setCurrency("GBP");
  setContactRows([]);
}

function buildReviewPanelFromAction(actionKey: string, stageName: string, blockerLabel: string): DashboardReviewPanel {
  const href = resolveWorkflowActionHref(actionKey);
  const lowerLabel = blockerLabel.toLowerCase();
  const isInviteIssue = lowerLabel.includes("invite") || lowerLabel.includes("invitation");
  const needsBilling = lowerLabel.includes("plan") || lowerLabel.includes("limit") || lowerLabel.includes("failed");

  if (needsBilling) {
    return {
      key: actionKey,
      title: stageName,
      description: blockerLabel,
      href: "/account/billing?reason=invite-status",
      ctaLabel: "Review subscription",
      icon: "credit_card",
      helperText: "Plan-limited or failed invitation states are handled in billing so access stays controlled.",
      tone: "warning",
    };
  }

  if (isInviteIssue) {
    return {
      key: actionKey,
      title: stageName,
      description: blockerLabel,
      href,
      ctaLabel: "Open contacts",
      icon: "contacts",
      helperText: "You can review the contact first, then send or resend the invite from Contacts.",
      tone: "default",
    };
  }

  return {
    key: actionKey,
    title: stageName,
    description: blockerLabel,
    href,
    ctaLabel: "Open section",
    icon: "assignment",
    helperText: "Review the context here, then continue only if it looks right.",
    tone: "default",
  };
}

function getDashboardQuickActionKind(panel: DashboardReviewPanel): DashboardQuickActionKind | null {
  if (panel.readinessKey && ["willPresent", "willUploaded", "keyDocumentsPresent", "identityVerified", "reviewDetails"].includes(panel.readinessKey)) return null;
  const text = [panel.key, panel.title, panel.description, panel.ctaLabel, panel.href, panel.helperText]
    .join(" ")
    .toLowerCase();
  if (text.includes("executor")) return "executor";
  if (text.includes("next of kin") || text.includes("next_of_kin") || text.includes("next-of-kin")) return "next_of_kin";
  if (panel.href.startsWith("/profile") || text.includes("profile")) return "profile";
  if (panel.href.startsWith("/finances") || text.includes("financial record") || text.includes("finances")) return "finance";
  return null;
}

function QuickFormActions({
  saving,
  error,
  primaryLabel,
  secondaryLabel,
  onSecondary,
}: {
  saving: boolean;
  error: string;
  primaryLabel: string;
  secondaryLabel: string;
  onSecondary: () => void;
}) {
  return (
    <div style={quickFormActionWrapStyle}>
      {error ? <div style={quickFormErrorStyle} role="alert">{error}</div> : null}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="submit" style={primaryCommandButtonStyle} disabled={saving}>
          {saving ? "Saving..." : primaryLabel}
          <Icon name="check" size={16} />
        </button>
        <button type="button" style={ghostCommandButtonStyle} onClick={onSecondary} disabled={saving}>
          {secondaryLabel}
          <Icon name="arrow_forward" size={16} />
        </button>
      </div>
    </div>
  );
}
