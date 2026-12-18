import { getAssetsForBucket, latestTimestamp } from "../../../../lib/dashboard/summary";
import type { AssetRow, DocumentRow, AttachmentRow, SectionEntrySearchRow, ContactDiscoveryRow, ProfileReadinessRow, DashboardInviteOverride, VaultCompletenessStatus, VaultCompletenessItem, DashboardDocumentItem, DashboardDocumentCategoryKey, DashboardDocumentCoverage, ExecutorLegalReadinessModel, ExecutorLegalReadinessStatusLevel, ExecutorLegalReadinessItem, ExecutorLegalReadinessState } from "./dashboardTypes";
import { resolveDocumentSectionKey, resolveAttachmentSectionKey, resolveAttachmentCategoryKey, resolveParentLabel, resolveSearchParentLabel, getDiscoveryDocumentHref, getDiscoveryAttachmentHref } from "./dashboardDiscovery";
import { getContactInviteDisplay } from "./dashboardContacts";

export function buildVaultCompletenessItems({
  profileReadiness,
  possessionsRecordCount,
  legalRecordCount,
  willRecordCount,
  financeRecordCount,
  bankRecordCount,
  propertyRecordCount,
  businessRecordCount,
  storedDocumentCount,
  contactCount,
  executorContactCount,
  nextOfKinContactCount,
  assetRows,
  documentRows,
  attachmentRows,
}: {
  profileReadiness: ProfileReadinessRow;
  possessionsRecordCount: number;
  legalRecordCount: number;
  willRecordCount: number;
  financeRecordCount: number;
  bankRecordCount: number;
  propertyRecordCount: number;
  businessRecordCount: number;
  storedDocumentCount: number;
  contactCount: number;
  executorContactCount: number;
  nextOfKinContactCount: number;
  assetRows: AssetRow[];
  documentRows: DocumentRow[];
  attachmentRows: AttachmentRow[];
}): VaultCompletenessItem[] {
  const profileMissing = [
    profileReadiness.hasProfile ? "" : "Add your name",
    profileReadiness.hasContact ? "" : "Add contact details",
    profileReadiness.hasAddress ? "" : "Add address",
  ].filter(Boolean);
  const personalCount = possessionsRecordCount;
  const personalMissing = [
    personalCount > 0 ? "" : "Add a personal record",
    nextOfKinContactCount > 0 ? "" : "Confirm next of kin",
  ].filter(Boolean);
  const legalMissing = [
    willRecordCount > 0 ? "" : "Upload your will",
    executorContactCount > 0 ? "" : "Add your executor",
  ].filter(Boolean);
  const financeMissing = [
    bankRecordCount > 0 ? "" : "Add a bank account",
    hasFinanceCategory(assetRows, "pensions") ? "" : "Add pension details",
  ].filter(Boolean);
  const propertyMissing = propertyRecordCount > 0 ? [] : ["Review property details"];
  const businessMissing = businessRecordCount > 0 ? [] : ["Add business interests if relevant"];
  const documentMissing = storedDocumentCount > 0 ? [] : ["Upload key document"];
  const contactMissing = [
    contactCount > 0 ? "" : "Add trusted contact",
    executorContactCount > 0 ? "" : "Add executor",
  ].filter(Boolean);

  return [
    buildCompletenessItem({
      key: "profile",
      title: "Profile",
      href: "/profile",
      icon: "account_circle",
      hasStarted: profileReadiness.hasProfile || profileReadiness.hasContact || profileReadiness.hasAddress,
      missingItems: profileMissing,
      nextAction: profileMissing[0] ?? "Review profile",
      reviewDue: findReviewDueDate("profile", assetRows, documentRows, attachmentRows),
      detail: "Your profile helps trusted people confirm identity, address, and contact details.",
    }),
    buildCompletenessItem({
      key: "personal",
      title: "Personal",
      href: "/personal",
      icon: "inventory_2",
      hasStarted: personalCount > 0 || nextOfKinContactCount > 0,
      missingItems: personalMissing,
      nextAction: personalMissing[0] ?? "Review personal records",
      reviewDue: findReviewDueDate("personal", assetRows, documentRows, attachmentRows),
      detail: "Personal records and next-of-kin details give context for people helping you later.",
    }),
    buildCompletenessItem({
      key: "legal",
      title: "Legal",
      href: "/legal/wills",
      icon: "gavel",
      hasStarted: legalRecordCount > 0 || executorContactCount > 0,
      missingItems: legalMissing,
      nextAction: legalMissing[0] ?? "Review will information",
      reviewDue: findReviewDueDate("legal", assetRows, documentRows, attachmentRows),
      detail: "Legal progress checks whether will information and executor details are present. This is not legal advice.",
    }),
    buildCompletenessItem({
      key: "finances",
      title: "Finances",
      href: "/finances",
      icon: "account_balance",
      hasStarted: financeRecordCount > 0,
      missingItems: financeMissing,
      nextAction: financeMissing[0] ?? "Review financial records",
      reviewDue: findReviewDueDate("finances", assetRows, documentRows, attachmentRows),
      detail: "Financial progress checks for core account and pension information stored in your vault.",
    }),
    buildCompletenessItem({
      key: "property",
      title: "Property",
      href: "/property",
      icon: "home",
      hasStarted: propertyRecordCount > 0,
      missingItems: propertyMissing,
      nextAction: propertyMissing[0] ?? "Review property details",
      reviewDue: findReviewDueDate("property", assetRows, documentRows, attachmentRows),
      detail: "Property records help show what property information is available for review.",
    }),
    buildCompletenessItem({
      key: "business",
      title: "Business",
      href: "/business",
      icon: "business_center",
      hasStarted: businessRecordCount > 0,
      missingItems: businessMissing,
      nextAction: businessMissing[0] ?? "Review business details",
      reviewDue: findReviewDueDate("business", assetRows, documentRows, attachmentRows),
      detail: "Business records are optional for some users, but visible here when relevant.",
    }),
    buildCompletenessItem({
      key: "documents",
      title: "Documents",
      href: "/property/documents",
      icon: "folder_open",
      hasStarted: storedDocumentCount > 0,
      missingItems: documentMissing,
      nextAction: documentMissing[0] ?? "Review documents",
      reviewDue: findReviewDueDate("documents", assetRows, documentRows, attachmentRows),
      detail: "Document progress checks whether supporting files are stored alongside your records.",
    }),
    buildCompletenessItem({
      key: "contacts",
      title: "Contacts / Executors",
      href: "/contacts?group=executors",
      icon: "contacts",
      hasStarted: contactCount > 0 || executorContactCount > 0,
      missingItems: contactMissing,
      nextAction: contactMissing[0] ?? "Review contacts",
      reviewDue: findReviewDueDate("contacts", assetRows, documentRows, attachmentRows),
      detail: "Contacts progress checks whether trusted people and executor details are recorded.",
    }),
  ];
}

export function buildCompletenessItem({
  key,
  title,
  href,
  icon,
  hasStarted,
  missingItems,
  nextAction,
  reviewDue,
  detail,
}: Omit<VaultCompletenessItem, "status"> & { hasStarted: boolean }) {
  const status: VaultCompletenessStatus = missingItems.length === 0 ? "Complete" : hasStarted ? "In progress" : "Not added yet";
  return { key, title, href, icon, status, missingItems, nextAction, reviewDue, detail };
}

export function buildDashboardDocumentItems({
  documentRows,
  attachmentRows,
  assetRows,
  sectionEntryRows,
}: {
  documentRows: DocumentRow[];
  attachmentRows: AttachmentRow[];
  assetRows: AssetRow[];
  sectionEntryRows: SectionEntrySearchRow[];
}): DashboardDocumentItem[] {
  const documentItems = documentRows
    .filter((row) => String(row.storage_bucket ?? "").trim() && String(row.storage_path ?? "").trim())
    .map((row) => {
      const sectionKey = resolveDocumentSectionKey(row, assetRows);
      const categoryKey = row.category_key ?? null;
      const linkedLabel = resolveParentLabel(row.asset_id, assetRows, row.title ?? row.document_type ?? null) ?? "Vault record";
      return {
        id: `document-${row.id}`,
        source: "document" as const,
        fileName: row.display_title || row.file_name || row.title || row.document_type || "Untitled document",
        originalFileName: row.file_name || undefined,
        mimeType: row.mime_type || "application/octet-stream",
        createdAt: row.created_at ?? undefined,
        metaLabel: `${formatDocumentStatus(row)} · Linked to ${linkedLabel}`,
        storageBucket: String(row.storage_bucket ?? ""),
        storagePath: String(row.storage_path ?? ""),
        linkedLabel,
        href: getDiscoveryDocumentHref(sectionKey, categoryKey, linkedLabel),
        statusLabel: formatDocumentStatus(row),
      } satisfies DashboardDocumentItem;
    });

  const attachmentItems = attachmentRows
    .filter((row) => String(row.storage_bucket ?? "").trim() && String(row.storage_path ?? "").trim())
    .map((row) => {
      const sectionKey = resolveAttachmentSectionKey(row, assetRows, sectionEntryRows);
      const categoryKey = resolveAttachmentCategoryKey(row, assetRows, sectionEntryRows);
      const linkedLabel = resolveSearchParentLabel(row.record_id, assetRows, sectionEntryRows, "Vault record") ?? "Vault record";
      return {
        id: `attachment-${row.id}`,
        source: "attachment" as const,
        fileName: row.file_name || "Untitled attachment",
        mimeType: row.mime_type || "application/octet-stream",
        createdAt: row.created_at ?? undefined,
        metaLabel: `Stored · Linked to ${linkedLabel}`,
        storageBucket: String(row.storage_bucket ?? ""),
        storagePath: String(row.storage_path ?? ""),
        linkedLabel,
        href: getDiscoveryAttachmentHref(sectionKey, categoryKey),
        statusLabel: "Stored",
      } satisfies DashboardDocumentItem;
    });

  return [...documentItems, ...attachmentItems]
    .sort((left, right) => String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? "")))
    .slice(0, 6);
}

export const DASHBOARD_KEY_DOCUMENT_CATEGORIES: Array<{ key: DashboardDocumentCategoryKey; label: string; needles: string[] }> = [
  { key: "will", label: "Will", needles: ["will", "wills", "testament"] },
  { key: "id", label: "ID", needles: ["identity", "passport", "driving licence", "driver licence", "id document", "proof of id"] },
  { key: "financial", label: "Financial", needles: ["finance", "financial", "bank", "pension", "investment", "insurance", "debt", "account"] },
  { key: "property", label: "Property", needles: ["property", "house", "home", "mortgage", "deed", "land registry"] },
];

export function buildDashboardDocumentCoverage(items: DashboardDocumentItem[]): DashboardDocumentCoverage {
  const categories = DASHBOARD_KEY_DOCUMENT_CATEGORIES.reduce(
    (result, category) => {
      result[category.key] = items.some((item) => dashboardDocumentMatchesCategory(item, category.needles));
      return result;
    },
    { will: false, id: false, financial: false, property: false } as Record<DashboardDocumentCategoryKey, boolean>,
  );
  const missingCategories = DASHBOARD_KEY_DOCUMENT_CATEGORIES
    .filter((category) => !categories[category.key])
    .map((category) => category.key);
  const quickActions = [
    { key: "upload" as const, label: items.length ? "Upload document" : "Upload first document", href: "/property/documents" },
    { key: "view_all" as const, label: "View all", href: "/property/documents" },
  ];

  if (items.length === 0) {
    return {
      categories,
      missingCategories,
      signalMessage: "No documents uploaded yet.",
      signalSeverity: "high",
      quickActions,
    };
  }

  if (items.length === 1) {
    return {
      categories,
      missingCategories,
      signalMessage: "Only 1 document uploaded. Add key documents when you are ready.",
      signalSeverity: "medium",
      quickActions,
    };
  }

  if (missingCategories.length > 0) {
    return {
      categories,
      missingCategories,
      signalMessage: `Key documents missing: ${formatDocumentCategoryList(missingCategories)}.`,
      signalSeverity: "medium",
      quickActions,
    };
  }

  return {
    categories,
    missingCategories,
    signalMessage: "Basic key document coverage is in place.",
    signalSeverity: "clear",
    quickActions,
  };
}

export function buildExecutorLegalReadinessState({
  assetRows,
  documentRows,
  attachmentRows,
  contactRows,
  dashboardInviteState,
  profileReadiness,
  executorContactCount,
  nextOfKinContactCount,
  willRecordCount,
  documentItems,
  documentCoverage,
}: {
  assetRows: AssetRow[];
  documentRows: DocumentRow[];
  attachmentRows: AttachmentRow[];
  contactRows: ContactDiscoveryRow[];
  dashboardInviteState: Record<string, DashboardInviteOverride>;
  profileReadiness: ProfileReadinessRow;
  executorContactCount: number;
  nextOfKinContactCount: number;
  willRecordCount: number;
  documentItems: DashboardDocumentItem[];
  documentCoverage: DashboardDocumentCoverage;
}): ExecutorLegalReadinessState {
  const executorSummary = buildExecutorReadinessSummary(assetRows, contactRows, dashboardInviteState);
  const executorAssigned = executorContactCount > 0;
  const executorAccepted = contactRows
    .filter(isExecutorContact)
    .some((contact) => isAcceptedExecutorContact(contact, dashboardInviteState[contact.id]));
  const willPresent = willRecordCount > 0;
  const willUploadState = getWillUploadState(assetRows, documentRows, attachmentRows);
  const willUploaded = willUploadState.uploaded;
  const keyDocumentsPresent =
    documentCoverage.categories.will &&
    documentCoverage.categories.id &&
    (documentCoverage.categories.financial || documentCoverage.categories.property);
  const supportingLegalInfoPresent = hasSupportingLegalInfoRecord(assetRows, documentRows);
  const powerOfAttorneyPresent = hasPowerOfAttorneyRecord(assetRows, documentRows);
  const contactsComplete = executorAssigned && nextOfKinContactCount > 0;
  const identityVerified =
    profileReadiness.hasProfile &&
    profileReadiness.hasContact &&
    documentCoverage.categories.id;
  const lastReviewDate = formatDashboardLastReviewDate(latestTimestamp([
    ...assetRows.map((row) => row.updated_at ?? row.created_at),
    ...documentRows.map((row) => row.created_at),
    ...attachmentRows.map((row) => row.created_at ?? null),
  ]));
  const lastReviewTimestamp = latestTimestamp([
    ...assetRows.map((row) => row.updated_at ?? row.created_at),
    ...documentRows.map((row) => row.created_at),
    ...attachmentRows.map((row) => row.created_at ?? null),
  ]);

  const model: ExecutorLegalReadinessModel = {
    executorAssigned,
    executorAccepted,
    willPresent,
    willUploaded,
    willUploadReasonCode: willUploadState.reasonCode,
    keyDocumentsPresent,
    supportingLegalInfoPresent,
    powerOfAttorneyPresent,
    contactsComplete,
    identityVerified,
    ...(lastReviewDate ? { lastReviewDate } : {}),
  };
  const documentSummary: ExecutorLegalReadinessState["documentSummary"] = {
    will: willUploaded ? "Uploaded" : willPresent ? "Recorded" : "Missing",
    identityDocument: documentCoverage.categories.id ? "Uploaded" : "Missing",
    financialOrPropertyDocuments: documentCoverage.categories.financial && documentCoverage.categories.property
      ? "Uploaded"
      : documentCoverage.categories.financial || documentCoverage.categories.property
        ? "Partial"
        : "Missing",
    supportingLegalInfo: supportingLegalInfoPresent ? "Recorded" : "Not added",
    powerOfAttorney: powerOfAttorneyPresent ? "Recorded" : "Not added",
  };
  const statusLevel = getExecutorLegalReadinessStatusLevel(model);
  const reviewRecommended = isReviewOlderThanMonths(lastReviewTimestamp, 12);
  const explanation = getExecutorLegalReadinessExplanation(statusLevel, reviewRecommended);

  const items: ExecutorLegalReadinessItem[] = [
    {
      key: "executorAssigned",
      label: "Executor assigned",
      complete: model.executorAssigned,
      status: model.executorAssigned ? "Complete" : "Not yet added",
      whyItMatters: "A named executor helps your family understand who should act for your estate.",
      nextAction: "Add executor",
      href: "/contacts?group=executors",
    },
    {
      key: "executorAccepted",
      label: "Executor invite accepted",
      complete: model.executorAccepted,
      status: model.executorAccepted ? "Complete" : model.executorAssigned ? "Recommended" : "Not yet added",
      whyItMatters: "An accepted invite gives clearer confidence that the executor knows about their role.",
      nextAction: model.executorAssigned ? "Send or resend invite" : "Add executor first",
      href: model.executorAssigned ? "/contacts?group=executors" : "/contacts?group=executors",
    },
    {
      key: "willPresent",
      label: "Will information present",
      complete: model.willPresent,
      status: model.willPresent ? "Complete" : "Not yet added",
      whyItMatters: "Will information is a core readiness signal for estate planning. This is a record check, not legal validation.",
      nextAction: "Add will information",
      href: "/legal/wills",
    },
    {
      key: "willUploaded",
      label: "Will document uploaded",
      complete: model.willUploaded,
      status: model.willUploaded ? "Complete" : "Not yet added",
      whyItMatters: model.willPresent
        ? "A stored file linked to the will record helps trusted people find the supporting document when needed."
        : "Create the will record first, then attach the supporting file to that record.",
      nextAction: "Upload will",
      href: "/legal/wills",
    },
    {
      key: "keyDocumentsPresent",
      label: "Key documents present",
      complete: model.keyDocumentsPresent,
      status: model.keyDocumentsPresent ? "Complete" : documentItems.length ? "Recommended" : "Not yet added",
      whyItMatters: "Basic document coverage helps people find identity, legal, and asset evidence quickly.",
      nextAction: "Upload key documents",
      href: "/property/documents",
    },
    {
      key: "contactsComplete",
      label: "Executor and next of kin recorded",
      complete: model.contactsComplete,
      status: model.contactsComplete ? "Complete" : "Recommended",
      whyItMatters: "Executor and next-of-kin details make people and access decisions easier to understand.",
      nextAction: nextOfKinContactCount > 0 ? "Review contacts" : "Confirm next of kin",
      href: nextOfKinContactCount > 0 ? "/contacts?group=next-of-kin" : "/contacts?group=next-of-kin&add=1",
    },
    {
      key: "identityVerified",
      label: "Identity details available",
      complete: model.identityVerified,
      status: model.identityVerified ? "Complete" : "Recommended",
      whyItMatters: "Profile details and an identity document help others confirm the vault belongs to you.",
      nextAction: profileReadiness.hasProfile && profileReadiness.hasContact ? "Upload ID document" : "Complete profile",
      href: profileReadiness.hasProfile && profileReadiness.hasContact ? "/identity-documents" : "/profile",
    },
    {
      key: "reviewDetails",
      label: "Review details",
      complete: !reviewRecommended,
      status: reviewRecommended ? "Recommended" : "Complete",
      whyItMatters: "A periodic review keeps executor, will, document, and contact details current.",
      nextAction: "Review details",
      href: "/dashboard",
    },
  ];
  const completedCount = items.filter((item) => item.complete).length;
  const nextAction = items.find((item) => !item.complete) ?? null;

  return {
    model,
    statusLevel,
    explanation,
    checklistSummary: {
      executor: !model.executorAssigned ? "Missing" : model.executorAccepted ? "Accepted" : executorSummary.inviteStatus === "invited" ? "Invited" : "Not invited",
      will: documentSummary.will,
      documents: model.keyDocumentsPresent ? "Ready" : documentItems.length ? "Partial" : "Missing",
      contacts: model.contactsComplete ? "Complete" : "Incomplete",
    },
    executorSummary,
    documentSummary,
    items,
    completedCount,
    totalCount: items.length,
    statusSummary: `${statusLevel} · ${completedCount} of ${items.length} ready`,
    nextAction,
    reviewRecommended,
  };
}

export function buildExecutorReadinessSummary(
  assetRows: AssetRow[],
  contactRows: ContactDiscoveryRow[],
  dashboardInviteState: Record<string, DashboardInviteOverride>,
): ExecutorLegalReadinessState["executorSummary"] {
  const executorContact = contactRows.find(isExecutorContact) ?? null;
  const executorAsset = assetRows.find(isExecutorAsset) ?? null;
  const metadata = executorAsset?.metadata_json ?? executorAsset?.metadata ?? {};
  const name =
    executorContact?.full_name ||
    executorContact?.email ||
    executorAsset?.title ||
    String(metadata["executor_name"] ?? "").trim() ||
    null;
  const inviteStatus: ExecutorLegalReadinessState["executorSummary"]["inviteStatus"] = executorContact
    ? isAcceptedExecutorContact(executorContact, dashboardInviteState[executorContact.id])
      ? "accepted"
      : getContactInviteDisplay(executorContact, dashboardInviteState[executorContact.id]).label === "Send invite"
        ? "not invited"
        : "invited"
    : "not invited";
  const lastActivity = formatDashboardLastReviewDate(latestTimestamp([
    executorAsset?.updated_at ?? executorAsset?.created_at ?? null,
  ]));

  return { name, inviteStatus, lastActivity: lastActivity ?? null };
}

export function getExecutorLegalReadinessStatusLevel(model: ExecutorLegalReadinessModel): ExecutorLegalReadinessStatusLevel {
  if (!model.executorAssigned) return "Not started";
  if (!model.willPresent && !model.willUploaded) return "Incomplete";
  if (!model.keyDocumentsPresent || !model.contactsComplete || !model.identityVerified || !model.executorAccepted) return "At risk";
  return "Ready";
}

export function getExecutorLegalReadinessExplanation(statusLevel: ExecutorLegalReadinessStatusLevel, reviewRecommended: boolean) {
  const reviewText = reviewRecommended ? " Review recommended because the latest saved update is over 12 months old." : "";
  if (statusLevel === "Not started") {
    return `Add an executor first so your estate has a named person who can act when needed.${reviewText}`;
  }
  if (statusLevel === "Incomplete") {
    return `Executor details are started. Add will information next so the legal record is easier to find.${reviewText}`;
  }
  if (statusLevel === "At risk") {
    return `Executor and will details exist, but supporting documents or contact details are still incomplete.${reviewText}`;
  }
  return `Core executor, will, document, contact, and identity readiness checks are complete.${reviewText}`;
}

export function isReviewOlderThanMonths(timestamp: string | null | undefined, months: number) {
  if (!timestamp) return false;
  const parsed = new Date(timestamp);
  if (!Number.isFinite(parsed.getTime())) return false;
  return addMonths(parsed, months).getTime() < Date.now();
}

export function isAcceptedExecutorContact(contact: ContactDiscoveryRow, override: DashboardInviteOverride | undefined) {
  const invite = getContactInviteDisplay(contact, override);
  return invite.label === "Accepted" || includesAny([contact.invite_status, contact.verification_status], ["accepted", "verified"]);
}

export function formatDashboardLastReviewDate(timestamp: string | null | undefined) {
  if (!timestamp) return undefined;
  const parsed = new Date(timestamp);
  if (!Number.isFinite(parsed.getTime())) return undefined;
  return formatReviewDueDate(parsed) ?? undefined;
}

export function dashboardDocumentMatchesCategory(item: DashboardDocumentItem, needles: string[]) {
  const haystack = [
    item.fileName,
    item.mimeType,
    item.metaLabel,
    item.linkedLabel,
    item.href,
    item.statusLabel,
    item.source,
  ].map((value) => String(value ?? "").toLowerCase().replace(/[_-]+/g, " ")).join(" ");
  return needles.some((needle) => haystack.includes(needle));
}

export function formatDocumentCategoryList(categories: DashboardDocumentCategoryKey[]) {
  return categories
    .map((category) => DASHBOARD_KEY_DOCUMENT_CATEGORIES.find((entry) => entry.key === category)?.label ?? category)
    .join(", ");
}

export function formatDocumentStatus(row: DocumentRow) {
  const hasStoredFile = String(row.storage_bucket ?? "").trim() && String(row.storage_path ?? "").trim();
  return hasStoredFile ? "Stored" : "Record only";
}

export function isWillAsset(row: AssetRow) {
  const metadata = row.metadata_json ?? row.metadata ?? {};
  return includesAny([row.title, row.category_key, row.subtype_key, metadata["document_type"], metadata["document_title"], metadata["category_slug"]], ["will", "wills"]);
}

export function isWillDocument(row: DocumentRow) {
  return includesAny([row.title, row.file_name, row.category_key, row.document_type, row.document_kind], ["will", "wills"]);
}

export function getWillUploadState(assetRows: AssetRow[], documentRows: DocumentRow[], attachmentRows: AttachmentRow[]) {
  const willAssetIds = new Set(
    assetRows
      .filter((row) => row.deleted_at == null && row.archived_at == null && row.status !== "archived" && isWillAsset(row))
      .map((row) => row.id),
  );
  const linkedCurrentWillFile =
    documentRows.some((row) => Boolean(row.asset_id && willAssetIds.has(row.asset_id) && hasStoredDocumentFile(row))) ||
    attachmentRows.some((row) => Boolean(row.record_id && willAssetIds.has(row.record_id) && hasStoredAttachmentFile(row)));

  if (linkedCurrentWillFile) {
    return { uploaded: true, reasonCode: "linked_current_will_file" as const };
  }

  const legacyWillFile = willAssetIds.size === 0 && documentRows.some((row) => isWillDocument(row) && hasStoredDocumentFile(row));
  if (legacyWillFile) {
    return { uploaded: true, reasonCode: "legacy_will_file" as const };
  }

  return {
    uploaded: false,
    reasonCode: willAssetIds.size > 0 ? "will_record_without_file" as const : "no_will_record" as const,
  };
}

export function hasStoredDocumentFile(row: DocumentRow) {
  return Boolean(String(row.storage_bucket ?? "").trim() && String(row.storage_path ?? "").trim());
}

export function hasStoredAttachmentFile(row: AttachmentRow) {
  return Boolean(String(row.storage_bucket ?? "").trim() && String(row.storage_path ?? "").trim());
}

export function hasSupportingLegalInfoRecord(assetRows: AssetRow[], documentRows: DocumentRow[]) {
  const assetMatch = assetRows.some((row) => {
    const metadata = row.metadata_json ?? row.metadata ?? {};
    return includesAny(
      [row.title, row.category_key, row.subtype_key, metadata["document_type"], metadata["document_title"], metadata["category_slug"]],
      ["expression of wishes", "wishes", "funeral wishes", "funeral_wishes"],
    );
  });
  const documentMatch = documentRows.some((row) =>
    includesAny([row.title, row.file_name, row.category_key, row.document_type, row.document_kind], ["expression of wishes", "wishes", "funeral wishes", "funeral_wishes"]),
  );
  return assetMatch || documentMatch;
}

export function hasPowerOfAttorneyRecord(assetRows: AssetRow[], documentRows: DocumentRow[]) {
  const assetMatch = assetRows.some((row) => {
    const metadata = row.metadata_json ?? row.metadata ?? {};
    return includesAny(
      [row.title, row.category_key, row.subtype_key, metadata["document_type"], metadata["document_title"], metadata["category_slug"], metadata["poa_type"]],
      ["power of attorney", "power_of_attorney", "power-of-attorney", "lasting power", "lpa"],
    );
  });
  const documentMatch = documentRows.some((row) =>
    includesAny([row.title, row.file_name, row.category_key, row.document_type, row.document_kind], ["power of attorney", "power_of_attorney", "power-of-attorney", "lasting power", "lpa"]),
  );
  return assetMatch || documentMatch;
}

export function isExecutorAsset(row: AssetRow) {
  const metadata = row.metadata_json ?? row.metadata ?? {};
  return includesAny([row.title, row.category_key, metadata["executor_type"], metadata["role_type"]], ["executor", "co executor", "co_executor", "executors"]);
}

export function isExecutorContact(contact: ContactDiscoveryRow) {
  return includesAny([
    contact.contact_role,
    contact.relationship,
    contact.source_type,
    ...(contact.linked_context ?? []).flatMap((context) => [context.role, context.category_key, context.label]),
  ], ["executor", "co executor", "co_executor", "executors"]);
}

export function isNextOfKinContact(contact: ContactDiscoveryRow) {
  return includesAny([
    contact.contact_role,
    contact.relationship,
    contact.source_type,
    ...(contact.linked_context ?? []).flatMap((context) => [context.role, context.category_key, context.label]),
  ], ["next of kin", "next_of_kin", "next-of-kin"]);
}

export function hasFinanceCategory(rows: AssetRow[], category: string) {
  return getAssetsForBucket(rows, "finance").some((row) => String(row.category_key ?? "").toLowerCase().includes(category));
}

export function includesAny(values: unknown[], needles: string[]) {
  const haystack = values.map((value) => String(value ?? "").toLowerCase().replace(/[_-]+/g, " ")).join(" ");
  return needles.some((needle) => haystack.includes(needle.replace(/[_-]+/g, " ")));
}

export function findReviewDueDate(
  section: string,
  assetRows: AssetRow[],
  documentRows: DocumentRow[],
  attachmentRows: AttachmentRow[],
) {
  const candidates: string[] = [];
  for (const row of assetRows) {
    if (!recordMatchesCompletenessSection(section, row.section_key, row.category_key)) continue;
    const metadata = row.metadata_json ?? row.metadata ?? {};
    candidates.push(...extractDateCandidates(metadata), row.updated_at ?? "", row.created_at ?? "");
  }
  for (const row of documentRows) {
    if (section !== "documents" && !recordMatchesCompletenessSection(section, resolveDocumentSectionKey(row, assetRows), row.category_key)) continue;
    candidates.push(row.created_at ?? "");
  }
  if (section === "documents") {
    for (const row of attachmentRows) candidates.push(row.created_at ?? "");
  }

  const dueDates = candidates
    .map((value) => new Date(value))
    .filter((date) => Number.isFinite(date.getTime()))
    .sort((left, right) => right.getTime() - left.getTime());
  const explicitDue = dueDates.find((date) => date.getTime() > Date.now());
  const fallback = dueDates[0] ? addMonths(dueDates[0], 12) : null;
  return formatReviewDueDate(explicitDue ?? fallback);
}

export function recordMatchesCompletenessSection(section: string, sectionKey: string | null | undefined, categoryKey: string | null | undefined) {
  const normalizedSection = String(sectionKey ?? "").toLowerCase();
  const normalizedCategory = String(categoryKey ?? "").toLowerCase();
  if (section === "finances") return normalizedSection === "finances";
  if (section === "documents") return true;
  if (section === "contacts") return normalizedCategory.includes("executor") || normalizedSection === "contacts";
  return normalizedSection === section || normalizedCategory === section;
}

export function extractDateCandidates(metadata: Record<string, unknown>) {
  return [
    metadata["review_due_at"],
    metadata["review_due"],
    metadata["next_review_due"],
    metadata["next_review_at"],
    metadata["due_date"],
    metadata["remind_at"],
    metadata["scheduled_for"],
  ].map((value) => String(value ?? "").trim()).filter(Boolean);
}

export function addMonths(date: Date, months: number) {
  const copy = new Date(date);
  copy.setMonth(copy.getMonth() + months);
  return copy;
}

export function formatReviewDueDate(date: Date | null) {
  if (!date) return null;
  try {
    return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
  } catch {
    return null;
  }
}
