import type { ActionCentreContext, ActionCentreTask } from "./ActionQueuePanel";
import type { AttachmentGalleryItem } from "../../../../components/documents/AttachmentGallery";
import type { CanonicalContactInviteStatus, CanonicalContactVerificationStatus } from "../../../../lib/contacts/canonicalContacts";
import type { BlockingItem } from "../../../../lib/workflow/blockingModel";

export type AssetRow = {
  id: string;
  source_kind?: "record";
  owner_user_id?: string | null;
  section_key?: string | null;
  title: string | null;
  category_key?: string | null;
  subtype_key?: string | null;
  provider_name?: string | null;
  provider_key?: string | null;
  value_minor?: number | null;
  estimated_value_minor?: number | null;
  currency_code?: string | null;
  status?: "active" | "archived" | null;
  metadata?: Record<string, unknown> | null;
  metadata_json?: Record<string, unknown> | null;
  archived_at?: string | null;
  deleted_at?: string | null;
  created_at: string | null;
  updated_at?: string | null;
};

export type DocumentRow = {
  id: string;
  asset_id?: string | null;
  wallet_id?: string | null;
  title?: string | null;
  category_key?: string | null;
  document_type?: string | null;
  file_name?: string | null;
  display_title?: string | null;
  document_kind?: string | null;
  storage_bucket?: string | null;
  storage_path?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  checksum?: string | null;
  owner_user_id?: string | null;
  user_id?: string | null;
  created_at: string | null;
};

export type AttachmentRow = {
  id: string;
  record_id?: string | null;
  owner_user_id?: string | null;
  storage_bucket?: string | null;
  storage_path?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  created_at?: string | null;
};

export type SectionEntrySearchRow = {
  id: string;
  title?: string | null;
  section_key?: string | null;
  category_key?: string | null;
};

export type ContactDiscoveryRow = {
  id: string;
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  contact_role?: string | null;
  relationship?: string | null;
  source_type?: string | null;
  invite_status?: CanonicalContactInviteStatus | null;
  verification_status?: CanonicalContactVerificationStatus | null;
  linked_context?: Array<{
    label?: string | null;
    role?: string | null;
    section_key?: string | null;
    category_key?: string | null;
  }> | null;
};

export type ProfileReadinessRow = {
  hasProfile: boolean;
  hasAddress: boolean;
  hasContact: boolean;
};

export type DashboardReviewPanel = {
  key: string;
  title: string;
  description: string;
  href: string;
  ctaLabel: string;
  icon: string;
  helperText?: string;
  tone?: "default" | "warning" | "success";
  readinessKey?: ExecutorLegalReadinessItemKey;
};

export type ContactInviteDisplay = {
  label: "Send invite" | "Sending" | "Sent" | "Pending" | "Accepted" | "Failed" | "Plan limit reached" | "Resend invite";
  detail: string;
  href: string;
  ctaLabel: string;
  tone: "default" | "warning" | "success" | "danger";
  action: "send" | "resend" | "open" | "billing" | "disabled" | "status";
  icon: string;
};

export type DashboardInviteOverride = "sending" | "sent" | "pending" | "failed" | "plan_limit";

export type DashboardQuickActionKind = "profile" | "executor" | "next_of_kin" | "finance";

export type QuickContactForm = {
  name: string;
  email: string;
  phone: string;
  relationship: string;
};

export type QuickProfileForm = {
  firstName: string;
  lastName: string;
  phone: string;
  addressLine: string;
  postCode: string;
};

export type QuickFinanceForm = {
  name: string;
  value: string;
};

export type VaultCompletenessStatus = "Complete" | "In progress" | "Not added yet";

export type VaultCompletenessItem = {
  key: string;
  title: string;
  href: string;
  icon: string;
  status: VaultCompletenessStatus;
  missingItems: string[];
  nextAction: string;
  reviewDue: string | null;
  detail: string;
};

export type DashboardDocumentItem = AttachmentGalleryItem & {
  source: "document" | "attachment";
  storageBucket: string;
  storagePath: string;
  linkedLabel: string;
  href: string;
  statusLabel: string;
};

export type DashboardSetupStep = {
  key: string;
  label: string;
  description: string;
  href: string;
  icon: string;
  completed: boolean;
};

export type DashboardInsightSignalType =
  | "missing_executor"
  | "missing_will"
  | "profile_incomplete"
  | "missing_financial_records"
  | "missing_documents"
  | "review_overdue";

export type DashboardInsightSeverity = "critical" | "high" | "medium" | "low";

export type DashboardInsightSignal = {
  type: DashboardInsightSignalType;
  severity: DashboardInsightSeverity;
  message: string;
  action: string;
  href: string;
};

export type DashboardContactRole = "executor" | "next_of_kin" | "adviser" | "contact";
export type DashboardContactStatus = "none" | "sent" | "pending" | "accepted" | "failed";
export type DashboardContactActionKey = "send_invite" | "resend_invite" | "review_contact" | "review_billing";

export type DashboardContactAction = {
  key: DashboardContactActionKey;
  label: string;
  kind: ContactInviteDisplay["action"];
  href: string;
  primary: boolean;
};

export type DashboardContactRow = {
  id: string;
  name: string;
  role: DashboardContactRole;
  status: DashboardContactStatus;
  actions: DashboardContactAction[];
  invite: ContactInviteDisplay;
  source: ContactDiscoveryRow;
};

export type DashboardDocumentCategoryKey = "will" | "id" | "financial" | "property";
export type DashboardDocumentSignalSeverity = "high" | "medium" | "low" | "clear";

export type DashboardDocumentCoverage = {
  categories: Record<DashboardDocumentCategoryKey, boolean>;
  missingCategories: DashboardDocumentCategoryKey[];
  signalMessage: string;
  signalSeverity: DashboardDocumentSignalSeverity;
  quickActions: Array<{
    key: "upload" | "view_all";
    label: string;
    href: string;
  }>;
};

export type ExecutorLegalReadinessModel = {
  executorAssigned: boolean;
  executorAccepted: boolean;
  willPresent: boolean;
  willUploaded: boolean;
  willUploadReasonCode: "linked_current_will_file" | "legacy_will_file" | "will_record_without_file" | "no_will_record";
  keyDocumentsPresent: boolean;
  supportingLegalInfoPresent: boolean;
  powerOfAttorneyPresent: boolean;
  contactsComplete: boolean;
  identityVerified: boolean;
  lastReviewDate?: string;
};

export type ExecutorLegalReadinessStatusLevel = "Not started" | "Incomplete" | "At risk" | "Ready";
export type ExecutorLegalReadinessItemKey = keyof Omit<ExecutorLegalReadinessModel, "lastReviewDate"> | "reviewDetails";

export type ExecutorLegalReadinessItem = {
  key: ExecutorLegalReadinessItemKey;
  label: string;
  complete: boolean;
  status: "Complete" | "Not yet added" | "Recommended";
  whyItMatters: string;
  nextAction: string;
  href: string;
};

export type ExecutorLegalReadinessState = {
  model: ExecutorLegalReadinessModel;
  statusLevel: ExecutorLegalReadinessStatusLevel;
  explanation: string;
  checklistSummary: {
    executor: string;
    will: string;
    documents: string;
    contacts: string;
  };
  executorSummary: {
    name: string | null;
    inviteStatus: "not invited" | "invited" | "accepted";
    lastActivity: string | null;
  };
  documentSummary: {
    will: "Missing" | "Recorded" | "Uploaded";
    identityDocument: "Missing" | "Uploaded";
    financialOrPropertyDocuments: "Missing" | "Partial" | "Uploaded";
    supportingLegalInfo: "Not added" | "Recorded";
    powerOfAttorney: "Not added" | "Recorded";
  };
  items: ExecutorLegalReadinessItem[];
  completedCount: number;
  totalCount: number;
  statusSummary: string;
  nextAction: ExecutorLegalReadinessItem | null;
  reviewRecommended: boolean;
};

export type DashboardStateInput = {
  assetRows: AssetRow[];
  documentRows: DocumentRow[];
  attachmentRows: AttachmentRow[];
  contactRows: ContactDiscoveryRow[];
  sectionEntryRows: SectionEntrySearchRow[];
  profileReadiness: ProfileReadinessRow;
  dashboardInviteState: Record<string, DashboardInviteOverride>;
  legalRecordCount: number;
  /** Older legal records (the "records" table), counted like assets for Will and executor checks. */
  legacyLegalRecords?: AssetRow[];
  willRecordCount: number;
  bankRecordCount: number;
  financeRecordCount: number;
  propertyRecordCount: number;
  businessRecordCount: number;
  digitalRecordCount: number;
  possessionsRecordCount: number;
  tasks: ActionCentreTask[];
  executorContactCount: number;
  nextOfKinContactCount: number;
  loading: boolean;
  viewerMode: string;
};

export type DashboardState = {
  contacts: {
    rows: DashboardContactRow[];
    inviteStatusCounts: { send: number; sent: number; pending: number; accepted: number; failed: number; planLimit: number };
    total: number;
  };
  documents: {
    items: DashboardDocumentItem[];
    storedCount: number;
    coverage: DashboardDocumentCoverage;
  };
  legalReadiness: ExecutorLegalReadinessState;
  completeness: {
    items: VaultCompletenessItem[];
    completedCategoryCount: number;
    attentionCategoryCount: number;
    statusSummary: string;
  };
  actions: {
    items: BlockingItem[];
    ownerBlockingActions: BlockingItem[];
    firstOwnerAction: BlockingItem | null;
    setupSteps: DashboardSetupStep[];
    completedSetupSteps: number;
    nextSetupStep: DashboardSetupStep | null;
    isFirstTimeOrNearEmpty: boolean;
    showSetupGuide: boolean;
    commandStatusSummary: string;
    primaryAction: DashboardReviewPanel;
    context: ActionCentreContext;
  };
  blockers: {
    items: BlockingItem[];
    critical: BlockingItem[];
  };
  priorities: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  signals: DashboardInsightSignal[];
};
