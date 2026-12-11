"use client";

import { confirmDialog } from "../ui/confirmDialog";
import { binRecord } from "../../lib/records/recentlyDeleted";
import RecordHistoryPanel from "./RecordHistoryPanel";
import BankNumbers from "./BankNumbers";
import { startDocumentExtraction, takeBankPrefill } from "../../lib/documents/extraction/client";
import DocumentFindings from "../documents/DocumentFindings";
import WillDateLine from "../documents/WillDateLine";
import { expiredOnSaveMessage, IDENTITY_STATUS_LABEL, identityDocumentStatuses, type IdentityDocumentStatus } from "../../lib/records/identityDocuments";
import Image from "next/image";
import Link from "next/link";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  optionLabel,
  personalPossessionCategories,
  personalPossessionSubcategories,
} from "../../lib/categoryConfig";
import MaskedField, { maskAllButLast } from "../ui/MaskedField";
import ConfigDrivenAssetFields from "../forms/asset/ConfigDrivenAssetFields";
import { FormField, GroupedAssetFormContext, NumberInput, RequiredIndicator, SelectInput, TextAreaInput, TextInput } from "../forms/asset/AssetFormControls";
import Icon from "../ui/Icon";
import InfoTip from "../ui/InfoTip";
import { AddDocumentControl } from "../ui/LFDesignSystem";
import AttachmentGallery, { AttachmentGallerySummary } from "../documents/AttachmentGallery";
import LinkedPeopleSection from "./LinkedPeopleSection";
import { linkedPeopleConfig, loadRecordLinkedPeople, saveRecordLinkedPerson, unlinkRecordLinkedPerson } from "../../lib/linkedPeople/recordLinkedPeople";
import { linkedPeopleDeleteDialog } from "../ui/linkedPeopleDeleteDialog";
import { waitForActiveUser } from "../../lib/auth/session";
import { formatCurrency, formatOwed } from "../../lib/currency";
import {
  CURRENCY_OPTIONS,
  COUNTRY_OPTIONS,
  COUNTRY_TO_CURRENCY_DEFAULT,
  DIGITAL_ASSET_TYPE_OPTIONS,
  PROPERTY_OCCUPANCY_OPTIONS,
  PROPERTY_OWNERSHIP_OPTIONS,
  PROPERTY_TYPE_OPTIONS,
  getAssetCategoryFormConfig,
  resolveConfiguredFieldValue,
  validateAssetFormValues,
  type AssetCategoryFormConfig,
} from "../../lib/assets/fieldDictionary";
import {
  canonicalizeCategoryTypeValue,
  getCategoryTypeLabel,
  getCategoryTypeSelectOptions,
  validateCategoryTypeSelection,
} from "../../lib/assets/categoryTypeIntegrity.mjs";
import { getLegalLinkedContactDefinition } from "../../lib/legalCategories";
import {
  buildCanonicalBankEditSeed,
  buildBankDisplayName,
  formatBankAccountType,
  normalizeCanonicalBankMetadata,
  normalizeBankAssetRow,
} from "../../lib/assets/bankAsset";
import { mergeWorkspaceSaveMetadata } from "../../lib/assets/workspaceSaveMetadata";
import {
  buildCanonicalBusinessEditSeed,
  normalizeCanonicalBusinessMetadata,
  readCanonicalBusinessAsset,
} from "../../lib/assets/businessAsset";
import {
  buildCanonicalBeneficiaryEditSeed,
  normalizeCanonicalBeneficiaryMetadata,
  readCanonicalBeneficiaryAsset,
} from "../../lib/assets/beneficiaryAsset";
import {
  buildCanonicalExecutorEditSeed,
  normalizeCanonicalExecutorMetadata,
  readCanonicalExecutorAsset,
} from "../../lib/assets/executorAsset";
import {
  buildCanonicalTaskEditSeed,
  normalizeCanonicalTaskMetadata,
  readCanonicalTaskAsset,
} from "../../lib/assets/taskAsset";
import {
  buildCanonicalDigitalEditSeed,
  normalizeCanonicalDigitalMetadata,
  readCanonicalDigitalAsset,
} from "../../lib/assets/digitalAsset";
import {
  buildCanonicalPropertyEditSeed,
  normalizeCanonicalPropertyMetadata,
  readCanonicalPropertyAsset,
} from "../../lib/assets/propertyAsset";
import { createAsset, updateAsset } from "../../lib/assets/createAsset";
import type { CanonicalAssetCategorySlug } from "../../lib/assets/createAsset";
import { fetchCanonicalAssets } from "../../lib/assets/fetchCanonicalAssets";
import { notifyCanonicalAssetMutation } from "../../lib/assets/liveSync";
import {
  assertWorkspaceRowsMatchCategory,
  getManagedAssetWorkspaceConfig,
  validateManagedAssetWorkspaceConfig,
} from "../../lib/assets/workspaceCategoryConfig";
import { loadSensitiveAssetPayloads, resolveWalletContextForRead } from "../../lib/canonicalPersistence";
import {
  createCanonicalAssetDocument,
  renameCanonicalAssetDocument,
  getCanonicalAssetDocumentParentLabel,
  moveDocumentToAsset,
  getStoredFileSignedUrl,
  isPrintableDocumentMimeType,
  resolveCanonicalAssetDocumentContext,
} from "../../lib/assets/documentLinks";
import { mergeWorkspaceAttachments } from "../../lib/assets/mergeWorkspaceAttachments";
import {
  filterDiscoveryRecords,
} from "../../lib/records/discovery";
import { summarizeScopedAssetRows } from "../../lib/dashboard/summary";
import { supabase } from "../../lib/supabaseClient";
import { lastFour, moveTile, orderTiles, togglePin } from "../../lib/records/tileOrder";
import { loadVaultPreferences, saveVaultPreferences, type VaultPreferences } from "../../lib/vaultPreferences";
import {
  DOCUMENT_UPLOAD_ACCEPT,
  DOCUMENT_UPLOAD_MIME_TYPES,
  IMAGE_UPLOAD_MIME_TYPES,
  sanitizeFileName,
  validateUploadFile,
} from "../../lib/validation/upload";
import {
  hydratePeopleProjectionRows,
  removePeopleContact,
  replacePeopleRecordContactProjection,
  savePeopleContact,
  unlinkPeopleContactSource,
  type CanonicalContactContext,
} from "../../lib/contacts/contactRepository";
import { sendContactInvite } from "../../lib/contacts/sendContactInvite";
import type { CollaboratorRole } from "../../lib/access-control/roles";
import {
  resolveLatestSavedContactIdentityReference,
  resolveSavedCanonicalContactIdForSource,
} from "../../lib/contacts/contactIdentity";
import { buildContactsWorkspaceHref } from "../../lib/contacts/contactRouting";
import {
  appendDevBankTrace,
  mergeDevBankContextTrace,
  readDevBankContextTrace,
  clearDevBankRequestTrace,
  readDevBankRequestTrace,
  isDevBankTraceEnabled,
  readDevBankTrace,
  subscribeToDevBankTrace,
  type CanonicalBankContextTrace,
  type CanonicalBankTraceEntry,
} from "../../lib/devSmoke";
import { useViewerAccess } from "../access/ViewerAccessContext";
import { canEditAssetForViewer, canEditRecordForViewer, filterAssetIdsForViewer, filterRecordIdsForViewer } from "../../lib/access-control/viewerAccess";
import { getPlanLimitRedirectHref } from "../../lib/accountPlan";
import { FAIR_USE_MESSAGE, isFairUseLimit, isPlanLimitError, isTypeLimitError, planLimitReason, showPremiumSheet } from "../../lib/billing/client";
import { getWorkspaceHelpMessage } from "../../lib/workspaceHelp";
import { resolveProviderLogoPath } from "../../lib/assets/providerLogoPath.mjs";
import { brandChangeNote, findProviderBrand, tileColourFor } from "../../lib/assets/providerBrands.mjs";
import { findDigitalBrand, findServiceBrand } from "../../lib/assets/digitalBrands.mjs";
import {
  AFTER_DEATH_OPTIONS,
  DIRECT_DEBIT_CATEGORY,
  KEEP_PAYING_HINT,
  PAYMENT_FREQUENCY_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
  findPayeeBrand,
  linkRef,
  monthlyEquivalent,
  optionLabel as paymentOptionLabel,
  parseLinkRef,
  payeeAddHref,
} from "../../lib/vault/directDebits";
import {
  CARD_AFTER_DEATH_OPTIONS,
  CARD_TYPE_OPTIONS,
  CARDS_CATEGORY,
  POINTS_HINT,
  cardAfterDeathLabel,
  cardTypeLabel,
  cleanExpiry,
  cleanLast4,
  findCardBrand,
  isLegacyCreditCard,
  looksLikeFullCardNumber,
  resolveCardType,
} from "../../lib/vault/cards";
import BrandMark from "../ui/BrandMark";
import LogoPicker from "../ui/LogoPicker";
import AddPhotoPrompt from "../profile/AddPhotoPrompt";

type RecordStatus = "active" | "archived";
type WorkspaceVariant = "default" | "possessions" | "trusted_contacts";
type AssetFormFamily = "document" | "financial" | "asset";
const DEV_BANK_BUILD_MARKER = "LF_TRACE_BUILD_MARKER: ec9c21b+banktrace-20260320-2038";

type UniversalRecordRow = {
  id: string;
  owner_user_id: string;
  section_key: string;
  category_key: string;
  title: string | null;
  provider_name: string | null;
  provider_key: string | null;
  summary: string | null;
  value_minor: number | null;
  currency_code: string | null;
  status: RecordStatus;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};

type RecordAttachment = {
  id: string;
  record_id: string;
  owner_user_id: string;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  display_title?: string | null;
  mime_type: string;
  size_bytes: number;
  checksum: string | null;
  created_at: string;
  source_table: "documents" | "attachments";
  document_kind: "document" | "photo";
  parent_label?: string;
};

type RecordContact = {
  id: string;
  record_id: string;
  owner_user_id: string;
  contact_id: string | null;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  contact_role: string | null;
  relationship: string | null;
  invite_status: string | null;
  verification_status: string | null;
  linked_context: CanonicalContactContext[];
  notes: string | null;
  created_at: string;
};

type RecordContactInviteState = "accepted" | "read" | "sent" | "failed" | "not_sent";

type LinkedContactEditDraft = {
  fullName: string;
  email: string;
  phone: string;
  role: string;
};

type ProviderCatalogRow = {
  provider_key: string;
  display_name: string;
  provider_type: "social" | "bank" | "subscription" | "vehicle" | "other";
  match_terms: string[] | null;
  logo_path: string | null;
  icon_text: string | null;
  active: boolean;
};

type WorkspaceProps = {
  sectionKey: string;
  categoryKey: string;
  title: string;
  subtitle: string;
  showPageHeading?: boolean;
  variant?: WorkspaceVariant;
  sectionId?: string;
  forceCanonicalRead?: boolean;
  recordFilter?: (row: UniversalRecordRow) => boolean;
  /** Insurance only: new policies start with this type (Funeral & wishes → Funeral plan, 8 Dec 2026). */
  defaultPolicyType?: string;
};

type EditForm = {
  title: string;
  provider_name: string;
  summary: string;
  value_major: string;
  currency_code: string;
  notes: string;
  contact_name: string;
  contact_email: string;
  contact_role: string;
  legal_contacts: LegalContactFormRow[];
  trust_document_type: string;
  trust_document_type_other: string;
  trust_date_created: string;
  will_signed_on: string;
  trust_jurisdiction: string;
  trust_jurisdiction_other: string;
  trust_reference: string;
  possession_category: string;
  possession_subtype: string;
  description: string;
  acquired_date: string;
  serial_number: string;
  location: string;
  secondary_phone: string;
  address: string;
  preferred_contact_method: string;
  contact_label: string;
  bank_name: string;
  bank_provider_key: string;
  bank_account_type: string;
  bank_account_type_other: string;
  account_nickname: string;
  account_holder_name: string;
  sort_code: string;
  account_number: string;
  country: string;
  country_other: string;
  currency_other: string;
  last_updated_on: string;
  iban: string;
  swift_bic: string;
  branch_name: string;
  branch_address: string;
  bank_contact_phone: string;
  bank_contact_email: string;
  online_banking_url: string;
  property_type: string;
  property_type_other: string;
  property_ownership_type: string;
  property_ownership_type_other: string;
  property_address: string;
  property_country: string;
  property_country_other: string;
  occupancy_status: string;
  occupancy_status_other: string;
  tenant_name: string;
  tenancy_type: string;
  tenancy_type_other: string;
  managing_agent: string;
  managing_agent_contact: string;
  monthly_rent: string;
  tenancy_end_date: string;
  deposit_scheme_reference: string;
  lease_or_tenant_summary: string;
  property_valuation_date: string;
  mortgage_status: string;
  mortgage_status_other: string;
  mortgage_lender: string;
  mortgage_balance: string;
  business_type: string;
  business_type_other: string;
  business_registration_number: string;
  business_jurisdiction: string;
  business_jurisdiction_other: string;
  business_ownership_percentage: string;
  business_valuation_date: string;
  business_role_title: string;
  business_status: string;
  business_status_other: string;
  digital_asset_type: string;
  digital_asset_type_other: string;
  digital_platform_provider: string;
  digital_wallet_reference: string;
  digital_jurisdiction: string;
  digital_jurisdiction_other: string;
  digital_valuation_date: string;
  digital_access_contact: string;
  digital_status: string;
  digital_status_other: string;
  social_profile_url: string;
  social_username: string;
  social_login_email: string;
  social_credential_hint: string;
  social_recovery_notes: string;
  beneficiary_preferred_name: string;
  beneficiary_relationship_to_user: string;
  beneficiary_relationship_to_user_other: string;
  beneficiary_date_of_birth: string;
  beneficiary_contact_email: string;
  beneficiary_contact_phone: string;
  beneficiary_address: string;
  beneficiary_country_code: string;
  beneficiary_country_code_other: string;
  beneficiary_type: string;
  beneficiary_type_other: string;
  beneficiary_status: string;
  beneficiary_status_other: string;
  beneficiary_share_percentage: string;
  beneficiary_identification_reference: string;
  executor_type: string;
  executor_type_other: string;
  executor_relationship_to_user: string;
  executor_relationship_to_user_other: string;
  executor_contact_email: string;
  executor_contact_phone: string;
  executor_authority_level: string;
  executor_authority_level_other: string;
  executor_jurisdiction: string;
  executor_jurisdiction_other: string;
  executor_status: string;
  executor_status_other: string;
  executor_appointed_on: string;
  executor_address: string;
  executor_identity_reference: string;
  executor_beneficiary_reference: string;
  executor_instruction_reference: string;
  task_description: string;
  task_related_asset_id: string;
  task_assigned_executor_asset_id: string;
  task_assigned_beneficiary_asset_id: string;
  task_priority: string;
  task_priority_other: string;
  task_status: string;
  task_status_other: string;
  task_due_date: string;
  task_completion_date: string;
  task_instruction_reference: string;
  investment_provider: string;
  investment_type: string;
  investment_reference: string;
  adviser_name: string;
  adviser_company: string;
  adviser_phone: string;
  adviser_email: string;
  investment_portal_url: string;
  ownership_type: string;
  beneficiary_notes: string;
  pension_provider: string;
  pension_type: string;
  pension_member_number: string;
  employer_name: string;
  scheme_name: string;
  provider_phone: string;
  provider_email: string;
  provider_address: string;
  pension_portal_url: string;
  pension_beneficiary: string;
  insurer_name: string;
  policy_type: string;
  policy_number: string;
  insured_item: string;
  cover_amount: string;
  renewal_date: string;
  insurer_phone: string;
  insurer_email: string;
  broker_name: string;
  broker_contact: string;
  identity_document_type: string;
  identity_document_type_other: string;
  identity_document_number: string;
  identity_document_country: string;
  identity_document_country_other: string;
  identity_issue_date: string;
  creditor_name: string;
  debt_type: string;
  debt_reference: string;
  outstanding_balance: string;
  debtor_name: string;
  repayment_amount: string;
  repayment_frequency: string;
  interest_rate: string;
  creditor_phone: string;
  creditor_email: string;
  creditor_address: string;
  payment_payee: string;
  payment_link_id: string;
  payment_from_id: string;
  payment_method: string;
  payment_amount: string;
  payment_frequency: string;
  payment_day: string;
  payment_reference: string;
  /** Name on the account with the company being paid (28/29 Nov 2026). */
  payment_account_name: string;
  payment_after_death: string;
  card_type: string;
  card_provider: string;
  card_name: string;
  card_last4: string;
  card_expiry: string;
  card_bank_id: string;
  card_balance: string;
  card_member_number: string;
  card_points: string;
  card_points_checked: string;
  card_points_value: string;
  card_renewal: string;
  card_after_death: string;
  debt_property_id: string;
  /** A mortgage can add the property it is on, if it isn't in the vault yet (28 Nov 2026). */
  debt_new_property_address: string;
  debt_new_property_type: string;
  debt_new_property_ownership: string;
  debt_new_property_occupancy: string;
  debt_new_property_country: string;
  debt_new_property_value: string;
};

type LegalContactFormRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
};

const EMPTY_FORM: EditForm = {
  title: "",
  provider_name: "",
  summary: "",
  value_major: "",
  currency_code: "GBP",
  notes: "",
  contact_name: "",
  contact_email: "",
  contact_role: "",
  legal_contacts: [],
  trust_document_type: "",
  trust_document_type_other: "",
  trust_date_created: "",
  will_signed_on: "",
  trust_jurisdiction: "",
  trust_jurisdiction_other: "",
  trust_reference: "",
  possession_category: "watches",
  possession_subtype: "",
  description: "",
  acquired_date: "",
  serial_number: "",
  location: "",
  secondary_phone: "",
  address: "",
  preferred_contact_method: "",
  contact_label: "",
  bank_name: "",
  bank_provider_key: "",
  bank_account_type: "",
  bank_account_type_other: "",
  account_nickname: "",
  account_holder_name: "",
  sort_code: "",
  account_number: "",
  country: "",
  country_other: "",
  currency_other: "",
  last_updated_on: "",
  iban: "",
  swift_bic: "",
  branch_name: "",
  branch_address: "",
  bank_contact_phone: "",
  bank_contact_email: "",
  online_banking_url: "",
  property_type: "",
  property_type_other: "",
  property_ownership_type: "",
  property_ownership_type_other: "",
  property_address: "",
  property_country: "UK",
  property_country_other: "",
  occupancy_status: "",
  occupancy_status_other: "",
  tenant_name: "",
  tenancy_type: "",
  tenancy_type_other: "",
  managing_agent: "",
  managing_agent_contact: "",
  monthly_rent: "",
  tenancy_end_date: "",
  deposit_scheme_reference: "",
  lease_or_tenant_summary: "",
  property_valuation_date: "",
  mortgage_status: "",
  mortgage_status_other: "",
  mortgage_lender: "",
  mortgage_balance: "",
  business_type: "",
  business_type_other: "",
  business_registration_number: "",
  business_jurisdiction: "",
  business_jurisdiction_other: "",
  business_ownership_percentage: "",
  business_valuation_date: "",
  business_role_title: "",
  business_status: "",
  business_status_other: "",
  digital_asset_type: "",
  digital_asset_type_other: "",
  digital_platform_provider: "",
  digital_wallet_reference: "",
  digital_jurisdiction: "",
  digital_jurisdiction_other: "",
  digital_valuation_date: "",
  digital_access_contact: "",
  digital_status: "",
  digital_status_other: "",
  social_profile_url: "",
  social_username: "",
  social_login_email: "",
  social_credential_hint: "",
  social_recovery_notes: "",
  beneficiary_preferred_name: "",
  beneficiary_relationship_to_user: "",
  beneficiary_relationship_to_user_other: "",
  beneficiary_date_of_birth: "",
  beneficiary_contact_email: "",
  beneficiary_contact_phone: "",
  beneficiary_address: "",
  beneficiary_country_code: "",
  beneficiary_country_code_other: "",
  beneficiary_type: "",
  beneficiary_type_other: "",
  beneficiary_status: "",
  beneficiary_status_other: "",
  beneficiary_share_percentage: "",
  beneficiary_identification_reference: "",
  executor_type: "",
  executor_type_other: "",
  executor_relationship_to_user: "",
  executor_relationship_to_user_other: "",
  executor_contact_email: "",
  executor_contact_phone: "",
  executor_authority_level: "",
  executor_authority_level_other: "",
  executor_jurisdiction: "",
  executor_jurisdiction_other: "",
  executor_status: "",
  executor_status_other: "",
  executor_appointed_on: "",
  executor_address: "",
  executor_identity_reference: "",
  executor_beneficiary_reference: "",
  executor_instruction_reference: "",
  task_description: "",
  task_related_asset_id: "",
  task_assigned_executor_asset_id: "",
  task_assigned_beneficiary_asset_id: "",
  task_priority: "",
  task_priority_other: "",
  task_status: "",
  task_status_other: "",
  task_due_date: "",
  task_completion_date: "",
  task_instruction_reference: "",
  investment_provider: "",
  investment_type: "",
  investment_reference: "",
  adviser_name: "",
  adviser_company: "",
  adviser_phone: "",
  adviser_email: "",
  investment_portal_url: "",
  ownership_type: "",
  beneficiary_notes: "",
  pension_provider: "",
  pension_type: "",
  pension_member_number: "",
  employer_name: "",
  scheme_name: "",
  provider_phone: "",
  provider_email: "",
  provider_address: "",
  pension_portal_url: "",
  pension_beneficiary: "",
  insurer_name: "",
  policy_type: "",
  policy_number: "",
  insured_item: "",
  cover_amount: "",
  renewal_date: "",
  insurer_phone: "",
  insurer_email: "",
  broker_name: "",
  broker_contact: "",
  identity_document_type: "",
  identity_document_type_other: "",
  identity_document_number: "",
  identity_document_country: "",
  identity_document_country_other: "",
  identity_issue_date: "",
  creditor_name: "",
  debt_type: "",
  debt_reference: "",
  outstanding_balance: "",
  debtor_name: "",
  repayment_amount: "",
  repayment_frequency: "",
  interest_rate: "",
  creditor_phone: "",
  creditor_email: "",
  creditor_address: "",
  payment_payee: "",
  payment_link_id: "",
  payment_from_id: "",
  payment_method: "",
  payment_amount: "",
  payment_frequency: "",
  payment_day: "",
  payment_reference: "",
  payment_account_name: "",
  payment_after_death: "",
  card_type: "",
  card_provider: "",
  card_name: "",
  card_last4: "",
  card_expiry: "",
  card_bank_id: "",
  card_balance: "",
  card_member_number: "",
  card_points: "",
  card_points_checked: "",
  card_points_value: "",
  card_renewal: "",
  card_after_death: "",
  debt_property_id: "",
  debt_new_property_address: "",
  debt_new_property_type: "",
  debt_new_property_ownership: "",
  debt_new_property_occupancy: "",
  debt_new_property_country: "UK",
  debt_new_property_value: "",
};

const DEFAULT_PROVIDER_CATALOG: ProviderCatalogRow[] = [
  { provider_key: "facebook", display_name: "Facebook", provider_type: "social", match_terms: ["facebook", "meta"], logo_path: "/logos/social/facebook.svg", icon_text: null, active: true },
  { provider_key: "instagram", display_name: "Instagram", provider_type: "social", match_terms: ["instagram", "insta"], logo_path: "/logos/social/instagram.svg", icon_text: null, active: true },
  { provider_key: "x", display_name: "X", provider_type: "social", match_terms: ["twitter", "x.com", "x"], logo_path: "/logos/social/x.svg", icon_text: null, active: true },
  { provider_key: "linkedin", display_name: "LinkedIn", provider_type: "social", match_terms: ["linkedin"], logo_path: "/logos/social/linkedin.svg", icon_text: null, active: true },
  { provider_key: "tiktok", display_name: "TikTok", provider_type: "social", match_terms: ["tiktok", "tik tok"], logo_path: "/logos/social/tiktok.svg", icon_text: null, active: true },
  { provider_key: "youtube", display_name: "YouTube", provider_type: "social", match_terms: ["youtube"], logo_path: "/logos/social/youtube.svg", icon_text: null, active: true },

  { provider_key: "barclays", display_name: "Barclays", provider_type: "bank", match_terms: ["barclays"], logo_path: null, icon_text: null, active: true },
  { provider_key: "hsbc", display_name: "HSBC", provider_type: "bank", match_terms: ["hsbc"], logo_path: null, icon_text: null, active: true },
  { provider_key: "lloyds", display_name: "Lloyds", provider_type: "bank", match_terms: ["lloyds", "lloyds bank"], logo_path: null, icon_text: null, active: true },
  { provider_key: "natwest", display_name: "NatWest", provider_type: "bank", match_terms: ["natwest", "nat west"], logo_path: null, icon_text: null, active: true },
  { provider_key: "santander", display_name: "Santander", provider_type: "bank", match_terms: ["santander"], logo_path: null, icon_text: null, active: true },
  { provider_key: "nationwide", display_name: "Nationwide", provider_type: "bank", match_terms: ["nationwide"], logo_path: null, icon_text: null, active: true },
  { provider_key: "rbs", display_name: "RBS", provider_type: "bank", match_terms: ["rbs", "royal bank of scotland"], logo_path: null, icon_text: null, active: true },
  { provider_key: "co-operative", display_name: "Co-operative Bank", provider_type: "bank", match_terms: ["co-operative", "co operative", "co-op", "coop"], logo_path: null, icon_text: null, active: true },
  { provider_key: "virgin-money", display_name: "Virgin Money", provider_type: "bank", match_terms: ["virgin", "virgin money"], logo_path: null, icon_text: null, active: true },
  { provider_key: "deutsche-bank", display_name: "Deutsche Bank", provider_type: "bank", match_terms: ["deutsche"], logo_path: null, icon_text: null, active: true },
  { provider_key: "citibank", display_name: "Citibank", provider_type: "bank", match_terms: ["citi", "citibank"], logo_path: null, icon_text: null, active: true },
  { provider_key: "revolut", display_name: "Revolut", provider_type: "bank", match_terms: ["revolut"], logo_path: null, icon_text: null, active: true },
  { provider_key: "monzo", display_name: "Monzo", provider_type: "bank", match_terms: ["monzo"], logo_path: null, icon_text: null, active: true },
  { provider_key: "starling", display_name: "Starling", provider_type: "bank", match_terms: ["starling", "starling bank"], logo_path: null, icon_text: null, active: true },

  { provider_key: "netflix", display_name: "Netflix", provider_type: "subscription", match_terms: ["netflix"], logo_path: "/logos/subscriptions/netflix.svg", icon_text: null, active: true },
  { provider_key: "spotify", display_name: "Spotify", provider_type: "subscription", match_terms: ["spotify"], logo_path: "/logos/subscriptions/spotify.svg", icon_text: null, active: true },
  { provider_key: "amazon-prime", display_name: "Amazon Prime", provider_type: "subscription", match_terms: ["amazon prime", "prime video"], logo_path: "/logos/subscriptions/amazon-prime.svg", icon_text: null, active: true },
  { provider_key: "disney-plus", display_name: "Disney+", provider_type: "subscription", match_terms: ["disney+", "disney plus"], logo_path: "/logos/subscriptions/disney-plus.svg", icon_text: null, active: true },
  { provider_key: "apple-music", display_name: "Apple Music", provider_type: "subscription", match_terms: ["apple music"], logo_path: "/logos/subscriptions/apple-music.svg", icon_text: null, active: true },

  { provider_key: "bmw", display_name: "BMW", provider_type: "vehicle", match_terms: ["bmw"], logo_path: null, icon_text: "bmw", active: true },
  { provider_key: "ford", display_name: "Ford", provider_type: "vehicle", match_terms: ["ford"], logo_path: null, icon_text: "fd", active: true },
  { provider_key: "mercedes", display_name: "Mercedes-Benz", provider_type: "vehicle", match_terms: ["mercedes", "mercedes-benz"], logo_path: null, icon_text: "mb", active: true },
  { provider_key: "tesla", display_name: "Tesla", provider_type: "vehicle", match_terms: ["tesla"], logo_path: null, icon_text: "t", active: true },
];

// Digital accounts and subscriptions match every digital and service name; Property, Business and "records" (Cars &
// Transport, Employment) match everyday services only, so "Sales ledger" never shows a crypto wallet.
const DIGITAL_BRAND_CATEGORIES = new Set(["digital", "social-media", "subscriptions"]);
const SERVICE_BRAND_CATEGORIES = new Set(["property", "business", "records"]);
const FINANCE_BRAND_CATEGORIES = new Set(["bank", "bank-accounts", "savings", "investments", "pensions", "insurance", "debts", "mortgages", "credit-cards"]);

const POSSESSION_CATEGORY_ICONS: Record<string, string> = {
  jewellery: "diamond",
  art: "palette",
  electronics: "devices",
  household_contents: "chair",
  collectibles: "token",
  cars_vehicles: "directions_car",
  documents_memorabilia: "description",
  watches: "watch",
  pets: "pets",
  other: "inventory_2",
};
const RECORD_CATEGORY_ICONS: Record<string, string> = {
  bank: "account_balance", investments: "trending_up", pensions: "savings", insurance: "shield", debts: "credit_card",
  property: "home", business: "business_center", "business-interests": "business_center",
  digital: "devices", "digital-assets": "devices", wills: "gavel", trusts: "gavel",
  "identity-documents": "badge", "power-of-attorney": "gavel",
};

const EXCLUDED_POSSESSION_CATEGORIES = new Set(["cars_vehicles", "vehicles", "transport"]);
const LEGAL_CONTACT_FALLBACK_ID = "legal-contact-primary";
const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createLegalContactRow(seed: Partial<LegalContactFormRow> = {}): LegalContactFormRow {
  return {
    id: seed.id ?? `legal-contact-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: seed.name ?? "",
    email: seed.email ?? "",
    phone: seed.phone ?? "",
    role: seed.role ?? "",
  };
}

function normalizeLegalContactRows(rows: LegalContactFormRow[], fallbackRole: string) {
  return rows
    .map((row) => {
      const name = row.name.trim();
      const email = row.email.trim();
      const phone = row.phone.trim();
      const rawRole = row.role.trim();
      if (!name && !email && !phone) return null;
      return {
        ...row,
        name,
        email,
        phone,
        role: rawRole || fallbackRole,
      };
    })
    .filter((row): row is LegalContactFormRow => Boolean(row));
}

function findInvalidLegalContactEmail(rows: LegalContactFormRow[]) {
  return rows.find((row) => row.email.trim() && !SIMPLE_EMAIL_PATTERN.test(row.email.trim()));
}

function resolveTrustDocumentType(form: Pick<EditForm, "trust_document_type" | "trust_document_type_other">) {
  if (form.trust_document_type === "Other") {
    return form.trust_document_type_other.trim();
  }
  return form.trust_document_type.trim();
}

function resolveTrustDocumentTypeForEdit(value: unknown) {
  const rawValue = String(value ?? "").trim();
  if (!rawValue) return { selected: "", other: "" };
  if (TRUST_DOCUMENT_TYPE_OPTIONS.some((option) => option.value === rawValue)) {
    return { selected: rawValue, other: "" };
  }
  return { selected: "Other", other: rawValue };
}

function resolveTrustJurisdiction(form: Pick<EditForm, "trust_jurisdiction" | "trust_jurisdiction_other">) {
  if (form.trust_jurisdiction === "Other") {
    return form.trust_jurisdiction_other.trim();
  }
  return form.trust_jurisdiction.trim();
}

function resolveTrustJurisdictionForEdit(value: unknown) {
  const rawValue = String(value ?? "").trim();
  if (!rawValue) return { selected: "", other: "" };
  if (TRUST_JURISDICTION_OPTIONS.some((option) => option.value === rawValue)) {
    return { selected: rawValue, other: "" };
  }
  return { selected: "Other", other: rawValue };
}

const TRUST_DOCUMENT_TYPE_OPTIONS = [
  { value: "", label: "Select document type" },
  { value: "Trust deed", label: "Trust deed" },
  { value: "Declaration of trust", label: "Declaration of trust" },
  { value: "Deed of variation", label: "Deed of variation" },
  { value: "Deed of appointment", label: "Deed of appointment" },
  { value: "Deed of retirement", label: "Deed of retirement" },
  { value: "Deed of assignment", label: "Deed of assignment" },
  { value: "Trust amendment", label: "Trust amendment" },
  { value: "Letter of wishes", label: "Letter of wishes" },
  { value: "Trustee resolution", label: "Trustee resolution" },
  { value: "Other", label: "Other" },
];
const TRUST_JURISDICTION_OPTIONS = [
  { value: "", label: "Select jurisdiction / country" },
  { value: "United Kingdom", label: "United Kingdom" },
  { value: "United States", label: "United States" },
  { value: "Austria", label: "Austria" },
  { value: "Belgium", label: "Belgium" },
  { value: "Bulgaria", label: "Bulgaria" },
  { value: "Croatia", label: "Croatia" },
  { value: "Cyprus", label: "Cyprus" },
  { value: "Czechia", label: "Czechia" },
  { value: "Denmark", label: "Denmark" },
  { value: "Estonia", label: "Estonia" },
  { value: "Finland", label: "Finland" },
  { value: "France", label: "France" },
  { value: "Germany", label: "Germany" },
  { value: "Greece", label: "Greece" },
  { value: "Hungary", label: "Hungary" },
  { value: "Ireland", label: "Ireland" },
  { value: "Italy", label: "Italy" },
  { value: "Latvia", label: "Latvia" },
  { value: "Lithuania", label: "Lithuania" },
  { value: "Luxembourg", label: "Luxembourg" },
  { value: "Malta", label: "Malta" },
  { value: "Netherlands", label: "Netherlands" },
  { value: "Poland", label: "Poland" },
  { value: "Portugal", label: "Portugal" },
  { value: "Romania", label: "Romania" },
  { value: "Slovakia", label: "Slovakia" },
  { value: "Slovenia", label: "Slovenia" },
  { value: "Spain", label: "Spain" },
  { value: "Sweden", label: "Sweden" },
  { value: "Other", label: "Other" },
];
const TRUST_DOCUMENT_UPLOAD_ACCEPT = ".pdf,.docx,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png";
const TRUST_DOCUMENT_UPLOAD_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
];
const CURRENCY_SELECT_OPTIONS = withSelectPlaceholder(
  CURRENCY_OPTIONS.filter((option) => option.value !== "__other"),
  "Select currency",
);
const INSURANCE_SELECT_OPTIONS = getCategoryTypeSelectOptions("finances", "insurance", "Select policy type");
// Credit cards moved to Cards (27 Nov 2026), so Debts no longer offers them.
const DEBT_SELECT_OPTIONS = getCategoryTypeSelectOptions("finances", "debts", "Select debt type").filter((option: { value: string }) => option.value !== "credit_card");
const OWNERSHIP_TYPE_OPTIONS = [
  { value: "", label: "Select ownership type" },
  { value: "Sole owner", label: "Sole owner" },
  { value: "Joint owner", label: "Joint owner" },
  { value: "Trust", label: "Trust" },
  { value: "Company", label: "Company" },
  { value: "Other", label: "Other" },
];
const INVESTMENT_SELECT_OPTIONS = getCategoryTypeSelectOptions("finances", "investments", "Select investment type");
const PENSION_SELECT_OPTIONS = getCategoryTypeSelectOptions("finances", "pensions", "Select pension type");
const BANK_FORM_CONFIG = getAssetCategoryFormConfig("bank-accounts");
const BENEFICIARY_FORM_CONFIG = getAssetCategoryFormConfig("beneficiaries");
const EXECUTOR_FORM_CONFIG = getAssetCategoryFormConfig("executors");
const TASK_FORM_CONFIG = getAssetCategoryFormConfig("tasks");
const BUSINESS_FORM_CONFIG = getAssetCategoryFormConfig("business-interests");
const DIGITAL_FORM_CONFIG = getAssetCategoryFormConfig("digital-assets");
const PROPERTY_FORM_CONFIG = getAssetCategoryFormConfig("property");
const IDENTITY_DOCUMENT_FORM_CONFIG = getAssetCategoryFormConfig("identity-documents");
const SOCIAL_MEDIA_FORM_CONFIG = getAssetCategoryFormConfig("social-media");
export default function UniversalRecordWorkspace({
  sectionKey,
  categoryKey,
  title,
  subtitle,
  showPageHeading = false,
  variant = "default",
  sectionId,
  forceCanonicalRead = false,
  recordFilter,
  defaultPolicyType,
}: WorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { viewer } = useViewerAccess();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [records, setRecords] = useState<UniversalRecordRow[]>([]);
  // Wills and powers of attorney: who is named on each, from the live Executors/Attorney list (owner, 29 Nov 2026:
  // the saved "executor · Bob Smith" line disagreed with the people actually named).
  const [namedPeople, setNamedPeople] = useState<Record<string, string>>({});
  const [attachments, setAttachments] = useState<RecordAttachment[]>([]);
  const [contacts, setContacts] = useState<RecordContact[]>([]);
  const [editingLinkedContactId, setEditingLinkedContactId] = useState<string | null>(null);
  const [linkedContactDrafts, setLinkedContactDrafts] = useState<Record<string, LinkedContactEditDraft>>({});
  const [linkedContactErrors, setLinkedContactErrors] = useState<Record<string, string>>({});
  const [catalog, setCatalog] = useState<ProviderCatalogRow[]>(DEFAULT_PROVIDER_CATALOG);
  const [taskRelationOptions, setTaskRelationOptions] = useState<Array<{ value: string; label: string }>>([]);
  // Direct debits: the owner's accounts a payment can come from, and the records it can be paid to.
  const [paymentLinkOptions, setPaymentLinkOptions] = useState<PaymentLinkOptions>({ from: [], to: [] });
  // Bank account pages list the payments that come out of that account.
  const [accountPayments, setAccountPayments] = useState<Array<Record<string, unknown>>>([]);
  // Bank account pages also list the debit cards linked to that account.
  const [accountCards, setAccountCards] = useState<Array<Record<string, unknown>>>([]);
  // Property pages list the mortgages and loans secured on that property.
  const [propertyLoans, setPropertyLoans] = useState<Array<Record<string, unknown>>>([]);
  const [taskExecutorOptions, setTaskExecutorOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [taskBeneficiaryOptions, setTaskBeneficiaryOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const [archivingFor, setArchivingFor] = useState<string | null>(null);
  const [formVisible, setFormVisible] = useState(false);
  const [form, setForm] = useState<EditForm>(EMPTY_FORM);
  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null);
  const [pendingDocumentFiles, setPendingDocumentFiles] = useState<File[]>([]);
  const [assetReviewConfirmed, setAssetReviewConfirmed] = useState(false);
  const [showNarrativeNotes, setShowNarrativeNotes] = useState(false);
  const [savedConfirmation, setSavedConfirmation] = useState("");
  const [savedRecordId, setSavedRecordId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [recordStatusFilter, setRecordStatusFilter] = useState<"all" | "active" | "archived">("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"updated_desc" | "updated_asc" | "value_desc" | "value_asc">("updated_desc");
  const [photoPreviews, setPhotoPreviews] = useState<Record<string, string>>({});
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [devBankTraceEntries, setDevBankTraceEntries] = useState<CanonicalBankTraceEntry[]>([]);
  const [devBankContextTrace, setDevBankContextTrace] = useState<CanonicalBankContextTrace | null>(null);
  const [devBankRequestTrace, setDevBankRequestTrace] = useState<string[]>([]);
  // Set when the form was filled from a statement: shows the check-before-saving banner and moves the statement on save.
  const [statementPrefill, setStatementPrefill] = useState<{ documentId: string | null } | null>(null);

  const [submitError, setSubmitError] = useState("");
  const [devBankSubmitTrace, setDevBankSubmitTrace] = useState<string[]>([]);
  const formSectionRef = useRef<HTMLElement | null>(null);
  const submitErrorRef = useRef<HTMLDivElement | null>(null);
  const addRecordButtonRef = useRef<HTMLButtonElement | null>(null);
  const existingRecordsHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const shouldFocusFormOnOpenRef = useRef(false);
  const handledAddQueryRef = useRef(false);

  const isPossessions = variant === "possessions";
  const isTrustedContacts = variant === "trusted_contacts";
  const isFinanceSection = sectionKey === "finances";
  const isBankCategory = isFinanceSection && categoryKey === "bank";
  const isDirectDebits = isFinanceSection && categoryKey === DIRECT_DEBIT_CATEGORY;
  const isCards = isFinanceSection && categoryKey === CARDS_CATEGORY;
  const devBankTraceEnabled = isBankCategory && isDevBankTraceEnabled();
  useMemo(() => validateManagedAssetWorkspaceConfig(sectionKey, categoryKey), [sectionKey, categoryKey]);
  const managedAssetWorkspaceConfig = getManagedAssetWorkspaceConfig(sectionKey, categoryKey);
  const canonicalCategorySlug = resolveCanonicalCategorySlug(sectionKey, categoryKey);
  const usesCanonicalAssets = Boolean(canonicalCategorySlug);
  const usesCanonicalAssetReadPath = forceCanonicalRead || Boolean(managedAssetWorkspaceConfig?.readsCanonicalAssets) || usesCanonicalAssets;
  const canonicalLegalDocumentCategorySlug =
    !usesCanonicalAssets && usesCanonicalAssetReadPath && sectionKey === "legal"
      ? resolveCanonicalLegalDocumentCategorySlug(categoryKey)
      : null;
  const writesCanonicalAsset = usesCanonicalAssets || Boolean(canonicalLegalDocumentCategorySlug);
  const isCanonicalBeneficiary = canonicalCategorySlug === "beneficiaries";
  const isCanonicalExecutor = canonicalCategorySlug === "executors";
  const isCanonicalTask = canonicalCategorySlug === "tasks";
  const isCanonicalBusiness = canonicalCategorySlug === "business-interests";
  const isCanonicalDigital = canonicalCategorySlug === "digital-assets";
  const isSocialMedia = sectionKey === "personal" && categoryKey === "social-media";
  const isCanonicalProperty = canonicalCategorySlug === "property";
  const isIdentityDocuments = sectionKey === "legal" && categoryKey === "identity-documents";
  const isWillsWorkspace = sectionKey === "legal" && categoryKey === "wills";
  const isTrustsWorkspace = sectionKey === "legal" && categoryKey === "trusts";
  const isNarrativeDocumentWorkspace =
    !usesCanonicalAssets &&
    !isIdentityDocuments &&
    !isTrustedContacts &&
    (sectionKey === "legal" || (sectionKey === "personal" && categoryKey === "wishes"));
  const assetFormFamily: AssetFormFamily = isNarrativeDocumentWorkspace || isIdentityDocuments || Boolean(canonicalLegalDocumentCategorySlug)
    ? "document"
    : isFinanceSection
      ? "financial"
      : "asset";
  const displaySubtitle = isWillsWorkspace
    ? "Add your will documents and contacts here."
    : isTrustsWorkspace
      ? "Store trust deeds, trustees and supporting legal documents securely. You can update this anytime."
      : subtitle;
  const legalLinkedContactDefinition = sectionKey === "legal" ? getLegalLinkedContactDefinition(categoryKey) : null;
  const showsNamedPeople = sectionKey === "legal" && (categoryKey === "wills" || categoryKey === "power-of-attorney");
  const recordIdsKey = records.map((row) => row.id).join(",");
  useEffect(() => {
    if (!showsNamedPeople || !recordIdsKey) return;
    let active = true;
    void (async () => {
      const ids = recordIdsKey.split(",");
      const links = await supabase.from("record_links").select("record_id,person_id,role,role_other_text,created_at")
        .eq("record_type", "record").in("record_id", ids).is("removed_at", null).order("created_at", { ascending: true });
      if (!active || links.error) return;
      const personIds = [...new Set((links.data ?? []).map((link) => String(link.person_id)))];
      const people = personIds.length ? await supabase.from("contacts").select("id,full_name").in("id", personIds) : { data: [] as Array<{ id: string; full_name: string | null }> };
      if (!active) return;
      const names = new Map(((people.data ?? []) as Array<{ id: string; full_name: string | null }>).map((person) => [person.id, String(person.full_name ?? "").trim()]));
      const byRecord: Record<string, Array<{ name: string; role: string }>> = {};
      for (const link of (links.data ?? []) as Array<{ record_id: string; person_id: string; role: string; role_other_text?: string | null }>) {
        const name = names.get(String(link.person_id));
        if (!name) continue;
        (byRecord[link.record_id] ??= []).push({ name, role: link.role === "Other" ? String(link.role_other_text ?? "Other") : link.role });
      }
      setNamedPeople(Object.fromEntries(ids.map((id) => [id, namedPeopleLine(byRecord[id] ?? [], categoryKey)])));
    })();
    return () => { active = false; };
  }, [showsNamedPeople, recordIdsKey, categoryKey]);
  const narrativeTitleLabel =
    sectionKey === "personal" && categoryKey === "wishes"
      ? "Expression of wishes title"
      : categoryKey === "wills"
        ? "Will title"
        : categoryKey === "funeral-wishes"
          ? "Funeral wishes title"
          : "Document name";
  const narrativeTypeLabel =
    sectionKey === "personal" && categoryKey === "wishes"
      ? "Instruction type"
      : "Document or note type";
  const narrativeSummaryLabel =
    sectionKey === "personal" && categoryKey === "wishes"
      ? "Optional beneficiaries or people mentioned"
      : "Short description";
  const narrativeNotesLabel =
    sectionKey === "personal" && categoryKey === "wishes"
      ? "Narrative instructions"
      : "Notes or instructions";
  const defaultLegalContactRole = legalLinkedContactDefinition?.defaultRole ?? "";
  const usesStructuredWorkspaceForm = isFinanceSection || usesCanonicalAssets || isIdentityDocuments || isSocialMedia;
  const canCreateRecords = viewer.mode !== "linked";
  const canShowLinkedPeople = process.env.NEXT_PUBLIC_LINKED_PEOPLE_V52 === "true"
    && viewer.mode !== "linked" && !isTrustedContacts && !isCanonicalTask
    && !isCanonicalExecutor && !isCanonicalBeneficiary && !isIdentityDocuments
    && Boolean(linkedPeopleConfig(sectionKey, categoryKey));
  const savesThenChoosesPeople = !editingId && canShowLinkedPeople && canCreateRecords && (categoryKey === "wills" || categoryKey === "power-of-attorney");
  const canEditWorkspaceRow = (recordId: string) =>
    usesCanonicalAssets || canonicalLegalDocumentCategorySlug ? canEditAssetForViewer(recordId, viewer) : canEditRecordForViewer(recordId, viewer);
  const helpMessage = getWorkspaceHelpMessage(sectionKey, categoryKey);
  const selectedWorkspaceRecordId = String(
    searchParams.get(usesCanonicalAssetReadPath ? "asset" : "record")
    || searchParams.get("asset")
    || searchParams.get("record")
    || "",
  ).trim();
  const recordHref = (recordId: string) => `${pathname}?${usesCanonicalAssetReadPath ? "asset" : "record"}=${encodeURIComponent(recordId)}`;
  const hasStagedExtractionInput = Boolean(pendingDocumentFiles.length || pendingPhotoFile);
  const showInlineDocumentUpload =
    formVisible &&
    !editingId &&
    !isTrustedContacts &&
    !isWillsWorkspace &&
    !isTrustsWorkspace;
  const financeTypeName = ({ bank: "bank account", pensions: "pension", investments: "investment", insurance: "insurance policy", debts: "loan or mortgage", cards: "card", "direct-debits": "direct debit" } as Record<string, string>)[categoryKey];
  const addLabel = isPossessions
    ? "Add possession"
    : isWillsWorkspace
      ? "Add a Will"
    : isTrustedContacts
      ? "Add contact"
      : isBankCategory
        ? "Add bank account"
        : isCanonicalBeneficiary
          ? "Add beneficiary"
        : isCanonicalExecutor
          ? "Add executor"
        : isCanonicalTask
          ? "Add task"
        : isCanonicalBusiness
          ? "Add business interest"
          : isCanonicalDigital
            ? "Add digital asset"
        : isCanonicalProperty
          ? "Add property record"
          : isFinanceSection
            ? `Add ${financeTypeName || "record"}`
            : "Add record";
  const saveLabel = isPossessions
    ? "Save possession"
    : isTrustedContacts
      ? "Save contact"
      : isBankCategory
        ? "Save bank record"
        : isCanonicalBeneficiary
          ? "Save beneficiary"
        : isCanonicalExecutor
          ? "Save executor"
        : isCanonicalTask
          ? "Save task"
        : isCanonicalBusiness
          ? "Save business interest"
          : isCanonicalDigital
            ? "Save digital asset"
        : isCanonicalProperty
          ? "Save property asset"
          : isFinanceSection
            ? "Save record"
            : "Save record";

  useEffect(() => {
    if (!devBankTraceEnabled) return;
    setDevBankTraceEntries(readDevBankTrace());
    setDevBankContextTrace(readDevBankContextTrace());
    setDevBankRequestTrace(readDevBankRequestTrace());
    return subscribeToDevBankTrace(() => {
      setDevBankTraceEntries(readDevBankTrace());
      setDevBankContextTrace(readDevBankContextTrace());
      setDevBankRequestTrace(readDevBankRequestTrace());
    });
  }, [devBankTraceEnabled]);

  function resetBankSubmitTrace() {
    setSubmitError("");
    setDevBankSubmitTrace([]);
    clearDevBankRequestTrace();
  }

  function pushBankSubmitTrace(step: string) {
    if (!devBankTraceEnabled) return;
    setDevBankSubmitTrace((prev) => [...prev, `${new Date().toISOString()} ${step}`].slice(-12));
  }

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setStatus("");
      mergeDevBankContextTrace({
        source: "UniversalRecordWorkspace.load",
        stage: "bank.page-load.start",
        error: null,
      });
      if (!isCanonicalTask) {
        setTaskRelationOptions([]);
        setTaskExecutorOptions([]);
        setTaskBeneficiaryOptions([]);
      }
      const user = await requireUser(router);
      if (!user || !mounted) {
        if (mounted) {
          setStatus("Could not load records: no active signed-in session.");
          setLoading(false);
        }
        return;
      }
      const targetOwnerUserId = viewer.targetOwnerUserId || user.id;
      mergeDevBankContextTrace({
        source: "UniversalRecordWorkspace.load",
        stage: "bank.page-load.user-ready",
        sessionPresent: true,
        userId: user.id,
        error: null,
      });

      const [recordsResult, catalogResult] = await Promise.all([
        loadWorkspaceRows({
          userId: targetOwnerUserId,
          sectionKey,
          categoryKey,
          usesCanonicalAssets: usesCanonicalAssetReadPath,
          recordFilter,
        }),
        supabase
          .from("provider_catalog")
          .select("provider_key,display_name,provider_type,match_terms,logo_path,icon_text,active")
          .eq("active", true),
      ]);

      if (isDirectDebits || isBankCategory || isCards || (isFinanceSection && categoryKey === "debts") || isCanonicalProperty) {
        const links = await loadPaymentLinkOptions(targetOwnerUserId);
        if (mounted) {
          setPaymentLinkOptions(links.options);
          setAccountPayments(links.payments);
          setAccountCards(links.cards);
          setPropertyLoans(links.loans);
        }
      }

      if (isCanonicalTask) {
        const walletContext = await resolveWalletContextForRead(supabase, targetOwnerUserId);
        const taskLinkResult = await fetchCanonicalAssets(supabase, {
          userId: targetOwnerUserId,
          walletId: walletContext.walletId,
          select: "id,title,section_key,category_key",
        });

        if (!taskLinkResult.error) {
          const rows = ((taskLinkResult.data ?? []) as unknown) as Array<Record<string, unknown>>;
          const filteredRows = rows.filter((row) => String(row.category_key ?? "") !== "tasks");
          setTaskRelationOptions(
            filteredRows.map((row) => ({
              value: String(row.id ?? ""),
              label: buildTaskRelatedAssetLabel(row),
            })),
          );
          setTaskExecutorOptions(
            filteredRows
              .filter((row) => String(row.category_key ?? "") === "executors")
              .map((row) => ({
                value: String(row.id ?? ""),
                label: String(row.title ?? "Executor").trim() || "Executor",
              })),
          );
          setTaskBeneficiaryOptions(
            filteredRows
              .filter((row) => String(row.category_key ?? "") === "beneficiaries")
              .map((row) => ({
                value: String(row.id ?? ""),
                label: String(row.title ?? "Beneficiary").trim() || "Beneficiary",
              })),
          );
        }
      }

      if (!mounted) return;
      if (!recordsResult.ok) {
        setStatus(`Could not load records: ${recordsResult.error}`);
        mergeDevBankContextTrace({
          source: "UniversalRecordWorkspace.load",
          stage: "bank.page-load.error",
          userId: user.id,
          error: recordsResult.error,
        });
        setRecords([]);
        setAttachments([]);
        setContacts([]);
        setLoading(false);
        return;
      }

      const nextRecords = usesCanonicalAssetReadPath
        ? filterAssetIdsForViewer(recordsResult.rows, viewer)
        : filterRecordIdsForViewer(recordsResult.rows, viewer);
      mergeDevBankContextTrace({
        source: "UniversalRecordWorkspace.load",
        stage: "bank.page-load.records-ready",
        userId: user.id,
        error: null,
      });
      if (recordsResult.warning) {
        setStatus(`Your records loaded, but some protected details could not be shown: ${recordsResult.warning}`);
      }
      setRecords(nextRecords);
      if (catalogResult.data && !catalogResult.error) {
        setCatalog(mergeCatalogRows(catalogResult.data as ProviderCatalogRow[]));
      }

      const ids = nextRecords.map((item) => item.id);
      if (ids.length === 0) {
        setAttachments([]);
        setContacts([]);
        setLoading(false);
        return;
      }

      const [documentsResult, attachmentsResult, contactsResult] = await Promise.all([
        supabase
          .from("documents")
          .select("id,asset_id,owner_user_id,storage_bucket,storage_path,file_name,display_title,mime_type,size_bytes,checksum,created_at,document_kind")
          .eq("owner_user_id", targetOwnerUserId)
          .in("asset_id", ids)
          .is("deleted_at", null)
          .order("created_at", { ascending: false }),
        supabase
          .from("attachments")
          .select("id,record_id,owner_user_id,storage_bucket,storage_path,file_name,mime_type,size_bytes,checksum,created_at")
          .eq("owner_user_id", targetOwnerUserId)
          .in("record_id", ids)
          .order("created_at", { ascending: false }),
        loadWorkspaceContacts({
          userId: targetOwnerUserId,
          ids,
          usesCanonicalAssetReadPath,
        }),
      ]);

      if (!mounted) return;
      if (documentsResult.error && attachmentsResult.error) {
        setStatus(`Could not load attachments: ${documentsResult.error.message}`);
        setAttachments([]);
      } else {
        setAttachments(
          mergeWorkspaceAttachments({
            documents: !documentsResult.error
              ? mapDocumentRowsToAttachments((documentsResult.data ?? []) as Array<Record<string, unknown>>)
              : [],
            legacyAttachments: !attachmentsResult.error
              ? mapLegacyAttachmentRowsToAttachments((attachmentsResult.data ?? []) as Array<Record<string, unknown>>)
              : [],
          }),
        );
      }
      if (contactsResult.ok) {
        setContacts(contactsResult.rows);
      } else {
        setContacts([]);
        setStatus((prev) => prev || `Could not load contacts: ${contactsResult.error}`);
      }
      setLoading(false);
    }

    void load();
    return () => {
      mounted = false;
    };
  }, [categoryKey, forceCanonicalRead, isBankCategory, isCanonicalProperty, isCanonicalTask, isCards, isDirectDebits, isFinanceSection, recordFilter, router, sectionKey, usesCanonicalAssetReadPath, viewer]);

  // Identity documents: "Expires soon", "Expired" or "Expired, replaced" (owner decision 5 Nov 2026).
  const identityStatuses = useMemo(
    () => (isIdentityDocuments ? identityDocumentStatuses(records.map((row) => ({ id: row.id, title: row.title, metadata: row.metadata as Record<string, unknown> | null }))) : new Map<string, IdentityDocumentStatus>()),
    [isIdentityDocuments, records],
  );
  function applySavedMetadata(rowId: string, metadata: Record<string, unknown>) {
    setRecords((prev) => prev.map((row) => (row.id === rowId ? { ...row, metadata: { ...(row.metadata ?? {}), ...metadata } } : row)));
  }

  const totals = useMemo(() => {
    const summary = summarizeScopedAssetRows(records);
    return {
      active: summary.activeValueMajor,
      archived: summary.archivedValueMajor,
      missingValue: summary.missingValueCount,
    };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const items = filterDiscoveryRecords(records, {
      query: search,
      statusFilter: recordStatusFilter,
      categoryFilter: isPossessions ? categoryFilter : "all",
      excludedCategories: isPossessions ? Array.from(EXCLUDED_POSSESSION_CATEGORIES) : [],
    });
    items.sort((a, b) => {
      if (sortBy === "updated_desc") return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      if (sortBy === "updated_asc") return new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
      if (sortBy === "value_desc") return toMajorUnits(b.value_minor) - toMajorUnits(a.value_minor);
      return toMajorUnits(a.value_minor) - toMajorUnits(b.value_minor);
    });
    return items;
  }, [categoryFilter, isPossessions, recordStatusFilter, records, search, sortBy]);
  const selectedRecord = selectedWorkspaceRecordId ? records.find((row) => row.id === selectedWorkspaceRecordId) ?? null : null;
  // Someone viewing your Vault (attorney, adviser, released nominee): log the record they opened (2 Dec 2026).
  // The database logs only records their active access covers; the owner sees the log in Vault access.
  const viewedOwnerId = viewer.mode === "linked" ? (viewer as { targetOwnerUserId?: string | null }).targetOwnerUserId ?? null : null;
  useEffect(() => {
    if (!viewedOwnerId || !selectedRecord?.id) return;
    void supabase.rpc("lf_log_linked_view", { p_owner_user_id: viewedOwnerId, p_kind: usesCanonicalAssets ? "asset" : "record", p_record_id: selectedRecord.id }).then(() => undefined, () => undefined);
  }, [viewedOwnerId, selectedRecord?.id, usesCanonicalAssets]);
  const selectedBankNickname = isBankCategory && selectedRecord
    ? normalizeBankAssetRow({
        title: selectedRecord.title,
        provider_name: selectedRecord.provider_name,
        provider_key: selectedRecord.provider_key,
        currency_code: selectedRecord.currency_code,
        value_minor: selectedRecord.value_minor,
        metadata: selectedRecord.metadata,
      }).account_nickname
    : "";

  const unorderedActiveRecords = filteredRecords.filter((row) => row.status === "active");
  // Asset tiles (owner, 9 Dec 2026): banks first; separate cards, star to pin, owner's own order.
  // All asset lists use the cards and the one-page summary (owner, 9 Dec 2026: "apply to all assets").
  // Every record list and record page works the same way (owner, 9 Dec 2026), Wills and legal documents included.
  const useTiles = !isTrustedContacts;
  const tileNoun = (({ bank: ["account", "accounts"], pensions: ["pension", "pensions"], investments: ["investment", "investments"], insurance: ["policy", "policies"], debts: ["loan or mortgage", "loans and mortgages"], cards: ["card", "cards"], "direct-debits": ["payment", "payments"] } as Record<string, [string, string]>)[categoryKey])
    ?? (isWillsWorkspace ? ["Will", "Wills"] : sectionKey === "legal" ? ["document", "documents"] : isCanonicalProperty ? ["property", "properties"] : isCanonicalBusiness ? ["business interest", "business interests"] : isCanonicalDigital ? ["digital asset", "digital assets"] : isPossessions ? ["item", "items"] : ["record", "records"]);
  const tileKey = `${sectionKey}/${categoryKey}`;
  const [tilePrefs, setTilePrefs] = useState<VaultPreferences | null>(null);
  const [tileMenuFor, setTileMenuFor] = useState<string | null>(null);
  // Bank account page sections that open in place, one at a time (owner, 9 Dec 2026).
  const [bankOpen, setBankOpen] = useState<string | null>(null);
  // "Save, then add a person": open the People section and keep it open after the address is tidied (release check, 9 Dec 2026).
  const addPersonRequested = searchParams.get("addPerson") === "1";
  useEffect(() => { if (addPersonRequested) setBankOpen("people"); }, [addPersonRequested]);
  useEffect(() => {
    if (!useTiles || viewer.mode === "linked") return;
    let active = true;
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const prefs = await loadVaultPreferences(supabase, data.user.id).catch(() => null);
      if (active && prefs) setTilePrefs(prefs);
    });
    return () => { active = false; };
  }, [useTiles, viewer.mode]);
  const activeRecords = useTiles ? orderTiles(unorderedActiveRecords, tilePrefs?.recordOrder?.[tileKey], tilePrefs?.pinnedRecords?.[tileKey]) : unorderedActiveRecords;
  async function saveTileChange(change: { order?: string[]; pinned?: string[] }) {
    if (!tilePrefs || viewer.mode === "linked") return;
    const next: VaultPreferences = {
      ...tilePrefs,
      recordOrder: change.order ? { ...(tilePrefs.recordOrder ?? {}), [tileKey]: change.order } : tilePrefs.recordOrder,
      pinnedRecords: change.pinned ? { ...(tilePrefs.pinnedRecords ?? {}), [tileKey]: change.pinned } : tilePrefs.pinnedRecords,
    };
    setTilePrefs(next);
    const { data } = await supabase.auth.getUser();
    if (data.user) await saveVaultPreferences(supabase, data.user.id, next).catch(() => setStatus("Your order couldn’t be saved just now. Try again."));
  }
  useEffect(() => {
    if (!useTiles || !/^(Changes saved securely|Record added securely)/.test(status)) return;
    const timer = window.setTimeout(() => setStatus(""), 4000);
    return () => window.clearTimeout(timer);
  }, [status, useTiles]);
  function moveTileBy(id: string, delta: number) {
    const ids = activeRecords.map((row) => row.id);
    void saveTileChange({ order: moveTile(ids, id, ids.indexOf(id) + delta) });
  }
  const archivedRecords = filteredRecords.filter((row) => row.status === "archived");
  const hasAnyRecords = records.length > 0;
  const hasDiscoveryFilters = Boolean(search.trim()) || recordStatusFilter !== "all" || (isPossessions && categoryFilter !== "all");
  const recordProgressText = `${filteredRecords.length} matching record${filteredRecords.length === 1 ? "" : "s"}`;
  const categoryParentHref = sectionKey === "finances" ? "/finances" : sectionKey === "legal" ? "/legal" : sectionKey === "personal" ? "/personal" : "/dashboard";
  const categoryActiveCount = records.filter((row) => row.status === "active").length;
  const createFormRegionId = `${sectionId ?? `${sectionKey}-${categoryKey}`}-create-record-form`;
  const isCreatingRecord = formVisible && !editingId;
  const shouldShowExistingRecords = !loading && !isCreatingRecord;

  useEffect(() => {
    let cancelled = false;
    async function loadPhotoPreviews() {
      const imageAttachments = attachments.filter((item) => isImageAttachment(item));
      if (!imageAttachments.length) {
        setPhotoPreviews({});
        setFailedThumbs({});
        return;
      }
      const entries = await Promise.all(
        imageAttachments.map(async (item) => {
          const signed = await supabase.storage.from(item.storage_bucket).createSignedUrl(item.storage_path, 900);
          if (signed.error || !signed.data?.signedUrl) return [item.record_id, ""] as const;
          return [item.record_id, signed.data.signedUrl] as const;
        }),
      );
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const [recordId, url] of entries) {
        if (!next[recordId] && url) next[recordId] = url;
      }
      setPhotoPreviews(next);
      setFailedThumbs({});
    }
    void loadPhotoPreviews();
    return () => {
      cancelled = true;
    };
  }, [attachments]);


  useEffect(() => {
    if (!formVisible || !shouldFocusFormOnOpenRef.current) return;
    shouldFocusFormOnOpenRef.current = false;
    requestAnimationFrame(() => {
      focusFirstFormControl(formSectionRef.current);
    });
  }, [formVisible]);

  useEffect(() => {
    if (!formVisible) return;
    const form = formSectionRef.current;
    const viewport = window.visualViewport;
    if (!form || !viewport) return;
    const resizeForm = () => {
      form.style.setProperty("--lf-form-visual-height", `${viewport.height}px`);
      form.style.setProperty("--lf-form-visual-top", `${viewport.offsetTop}px`);
    };
    resizeForm();
    viewport.addEventListener("resize", resizeForm);
    viewport.addEventListener("scroll", resizeForm);
    return () => {
      viewport.removeEventListener("resize", resizeForm);
      viewport.removeEventListener("scroll", resizeForm);
      form.style.removeProperty("--lf-form-visual-height");
      form.style.removeProperty("--lf-form-visual-top");
    };
  }, [formVisible]);

  useEffect(() => {
    if (searchParams.get("add") !== "1") {
      handledAddQueryRef.current = false;
      return;
    }
    if (handledAddQueryRef.current || !canCreateRecords || formVisible || editingId) return;
    handledAddQueryRef.current = true;
    const nextForm = { ...EMPTY_FORM, policy_type: defaultPolicyType ?? "" };
    if (legalLinkedContactDefinition) {
      nextForm.legal_contacts = [createLegalContactRow({ role: defaultLegalContactRole })];
      nextForm.contact_role = defaultLegalContactRole;
    }
    if (isPossessions) {
      const possessionCategory = searchParams.get("possessionCategory") ?? "";
      const possessionSubtype = searchParams.get("possessionSubtype") ?? "";
      const hasCategory = personalPossessionCategories.some((item) => item.value === possessionCategory);
      const hasSubtype = possessionCategory
        ? (personalPossessionSubcategories[possessionCategory] ?? []).some((item) => item.value === possessionSubtype)
        : false;
      if (hasCategory) nextForm.possession_category = possessionCategory;
      if (hasSubtype) nextForm.possession_subtype = possessionSubtype;
    }
    // "Add Netflix as an account too?" from a direct debit opens the right form with the name filled in.
    const prefillName = (searchParams.get("name") ?? "").trim().slice(0, 80);
    if (prefillName) {
      nextForm.title = prefillName;
      nextForm.provider_name = prefillName;
      nextForm.insurer_name = prefillName;
      nextForm.creditor_name = prefillName;
    }
    if (sectionKey === "finances" && categoryKey === "bank" && searchParams.get("prefill") === "document") {
      const prefill = takeBankPrefill();
      setStatementPrefill(prefill ? { documentId: prefill.source_document_id ?? null } : null);
      if (prefill) {
        nextForm.bank_name = prefill.bank_name ?? "";
        nextForm.account_holder_name = prefill.account_holder_name ?? "";
        nextForm.account_number = prefill.account_number ?? "";
        nextForm.sort_code = prefill.sort_code ?? "";
        nextForm.iban = prefill.iban ?? "";
        nextForm.bank_account_type = prefill.bank_account_type ?? "";
        nextForm.bank_account_type_other = prefill.bank_account_type_other ?? "";
        nextForm.value_major = prefill.value_major ?? "";
        nextForm.last_updated_on = prefill.last_updated_on ?? "";
        if (prefill.currency) nextForm.currency_code = prefill.currency;
        // A UK sort code means a UK account; the owner can still change it.
        if (prefill.sort_code) nextForm.country = "UK";
      }
    }
    // "Add a funeral plan" from Funeral & wishes opens Insurance with the policy type chosen.
    if (sectionKey === "finances" && categoryKey === "insurance") {
      const policyType = canonicalizeCategoryTypeValue("finances", "insurance", searchParams.get("policyType") ?? "");
      if (policyType && INSURANCE_SELECT_OPTIONS.some((option) => option.value === policyType)) nextForm.policy_type = policyType;
    }
    if (isCanonicalDigital) {
      const digitalType = searchParams.get("digitalType") ?? "";
      const hasDigitalType = DIGITAL_FORM_CONFIG?.fields
        .find((field) => field.key === "digital_asset_type")
        ?.options?.some((item) => item.value === digitalType);
      if (hasDigitalType) nextForm.digital_asset_type = digitalType;
    }
    setEditingId(null);
    setForm(nextForm);
    setPendingPhotoFile(null);
    setPendingDocumentFiles([]);
    setAssetReviewConfirmed(false);
    setShowNarrativeNotes(false);
    setShowNarrativeNotes(false);
    resetBankSubmitTrace();
    setFormVisible(true);
    requestAnimationFrame(() => {
      formSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [canCreateRecords, categoryKey, defaultLegalContactRole, defaultPolicyType, editingId, formVisible, isCanonicalDigital, isPossessions, legalLinkedContactDefinition, searchParams, sectionKey]);

  function createEmptyForm() {
    // A new Will starts with its usual title, so it can be saved straight away (UX review 2).
    const base = isWillsWorkspace ? { ...EMPTY_FORM, title: "Last Will and Testament" } : { ...EMPTY_FORM, policy_type: defaultPolicyType ?? "" };
    if (!legalLinkedContactDefinition) return base;
    return {
      ...base,
      contact_role: defaultLegalContactRole,
      legal_contacts: [createLegalContactRow({ role: defaultLegalContactRole })],
    };
  }

  function startCreate() {
    if (formVisible) return;
    setEditingId(null);
    setForm(createEmptyForm());
    setPendingPhotoFile(null);
    setPendingDocumentFiles([]);
    setAssetReviewConfirmed(false);
    resetBankSubmitTrace();
    showFormSection({ focusFirstField: true });
  }

  function showFormSection({ focusFirstField = false }: { focusFirstField?: boolean } = {}) {
    shouldFocusFormOnOpenRef.current = focusFirstField;
    setFormVisible(true);
    requestAnimationFrame(() => {
      formSectionRef.current?.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start",
      });
    });
  }

  function startEdit(row: UniversalRecordRow) {
    const rowContactReference = resolveLatestSavedContactIdentityReference(
      contacts.map((item) => ({
        ...item,
        sourceId: item.record_id,
        contactId: item.contact_id,
        createdAt: item.created_at,
      })),
      row.id,
    );
    const rowContact = rowContactReference ?? null;
    const canonicalBankSeed = buildCanonicalBankEditSeed({
      title: row.title,
      provider_name: row.provider_name,
      provider_key: row.provider_key,
      currency_code: row.currency_code,
      value_minor: row.value_minor,
      metadata: row.metadata,
    });
    const canonicalPropertySeed = buildCanonicalPropertyEditSeed({
      title: row.title,
      currency_code: row.currency_code,
      value_minor: row.value_minor,
      metadata: row.metadata,
    });
    const canonicalBusinessSeed = buildCanonicalBusinessEditSeed({
      title: row.title,
      currency_code: row.currency_code,
      value_minor: row.value_minor,
      metadata: row.metadata,
    });
    const canonicalBeneficiarySeed = buildCanonicalBeneficiaryEditSeed({
      title: row.title,
      metadata: row.metadata,
    });
    const canonicalExecutorSeed = buildCanonicalExecutorEditSeed({
      title: row.title,
      metadata: row.metadata,
    });
    const canonicalTaskSeed = buildCanonicalTaskEditSeed({
      title: row.title,
      metadata: row.metadata,
    });
    const canonicalDigitalSeed = buildCanonicalDigitalEditSeed({
      title: row.title,
      currency_code: row.currency_code,
      value_minor: row.value_minor,
      metadata: row.metadata,
    });
    const bankName = canonicalBankSeed.provider_name || canonicalBankSeed.institution_name;
    const investmentProvider = String(row.metadata?.investment_provider ?? row.provider_name ?? "");
    const pensionProvider = String(row.metadata?.pension_provider ?? row.provider_name ?? "");
    const insurerName = String(row.metadata?.insurer_name ?? row.provider_name ?? "");
    const creditorName = String(row.metadata?.creditor_name ?? row.provider_name ?? "");
    const bankAccountType = toSelectableValue(
      BANK_FORM_CONFIG,
      "account_type",
      canonicalBankSeed.account_type,
      canonicalBankSeed.account_type_other,
    );
    const country = toSelectableValue(BANK_FORM_CONFIG, "country", canonicalBankSeed.country_code);
    const currency = toSelectableValue(BANK_FORM_CONFIG, "currency", canonicalBankSeed.currency_code);
    const trustDocumentType = resolveTrustDocumentTypeForEdit(row.metadata?.trust_document_type ?? row.metadata?.document_type ?? row.provider_name);
    const trustJurisdiction = resolveTrustJurisdictionForEdit(row.metadata?.trust_jurisdiction);
    const rowContactsForEdit = contacts.filter((item) => item.record_id === row.id);
    const legalContactsForEdit = legalLinkedContactDefinition
      ? rowContactsForEdit.length
        ? rowContactsForEdit.map((item) => createLegalContactRow({
            id: item.id,
            name: item.contact_name ?? "",
            email: item.contact_email ?? "",
            phone: item.contact_phone ?? "",
            role: item.relationship ?? item.contact_role ?? defaultLegalContactRole,
          }))
        : [createLegalContactRow({
            name: usesCanonicalAssets ? "" : rowContact?.contact_name ?? String(row.metadata?.contact_name ?? ""),
            email: usesCanonicalAssets ? "" : rowContact?.contact_email ?? String(row.metadata?.contact_email ?? ""),
            phone: usesCanonicalAssets ? "" : rowContact?.contact_phone ?? String(row.metadata?.contact_phone ?? ""),
            role: usesCanonicalAssets ? defaultLegalContactRole : rowContact?.relationship ?? rowContact?.contact_role ?? String(row.metadata?.contact_role ?? defaultLegalContactRole),
          })]
      : [];
    setEditingId(row.id);
    setForm({
      title: isCanonicalExecutor && rowContact?.contact_name ? rowContact.contact_name : row.title ?? "",
      provider_name: row.provider_name ?? "",
      summary: row.summary ?? "",
      value_major: canonicalBankSeed.value_major,
      currency_code: currency.selected || (row.currency_code ?? "GBP").toUpperCase(),
      notes: canonicalBankSeed.notes || String(rowContact?.notes ?? ""),
      contact_name: usesCanonicalAssets ? "" : rowContact?.contact_name ?? "",
      contact_email: usesCanonicalAssets ? "" : rowContact?.contact_email ?? "",
      contact_role: usesCanonicalAssets ? "" : rowContact?.relationship ?? rowContact?.contact_role ?? String(row.metadata?.relationship ?? ""),
      legal_contacts: legalContactsForEdit,
      trust_document_type: trustDocumentType.selected,
      trust_document_type_other: String(row.metadata?.trust_document_type_other ?? trustDocumentType.other),
      trust_date_created: String(row.metadata?.trust_date_created ?? ""),
      will_signed_on: String(row.metadata?.will_signed_on ?? ""),
      trust_jurisdiction: trustJurisdiction.selected,
      trust_jurisdiction_other: String(row.metadata?.trust_jurisdiction_other ?? trustJurisdiction.other),
      trust_reference: String(row.metadata?.trust_reference ?? ""),
      possession_category: String(row.metadata?.category ?? "watches"),
      possession_subtype: String(row.metadata?.subtype ?? ""),
      description: String(row.metadata?.description ?? ""),
      acquired_date: String(row.metadata?.acquired_date ?? ""),
      serial_number: String(row.metadata?.serial_number ?? ""),
      location: String(row.metadata?.location ?? ""),
      secondary_phone: String(row.metadata?.secondary_phone ?? ""),
      address: String(row.metadata?.address ?? ""),
      preferred_contact_method: String(row.metadata?.preferred_contact_method ?? ""),
      contact_label: String(row.metadata?.contact_label ?? ""),
      bank_name: bankName,
      bank_provider_key: canonicalBankSeed.provider_key,
      bank_account_type: bankAccountType.selected,
      bank_account_type_other: bankAccountType.other,
      account_nickname: canonicalBankSeed.account_nickname,
      account_holder_name: canonicalBankSeed.account_holder,
      sort_code: canonicalBankSeed.sort_code,
      account_number: canonicalBankSeed.account_number,
      country: country.selected,
      country_other: country.other,
      currency_other: currency.other,
      last_updated_on: canonicalBankSeed.last_updated_on,
      iban: canonicalBankSeed.iban,
      swift_bic: String(row.metadata?.swift_bic ?? ""),
      branch_name: String(row.metadata?.branch_name ?? ""),
      branch_address: String(row.metadata?.branch_address ?? ""),
      bank_contact_phone: String(row.metadata?.bank_contact_phone ?? ""),
      bank_contact_email: String(row.metadata?.bank_contact_email ?? ""),
      online_banking_url: String(row.metadata?.online_banking_url ?? ""),
      property_type: canonicalPropertySeed.property_type,
      property_type_other: canonicalPropertySeed.property_type_other,
      property_ownership_type: canonicalPropertySeed.ownership_type,
      property_ownership_type_other: canonicalPropertySeed.ownership_type_other,
      property_address: canonicalPropertySeed.property_address,
      property_country: canonicalPropertySeed.property_country,
      property_country_other: canonicalPropertySeed.property_country_other,
      occupancy_status: canonicalPropertySeed.occupancy_status,
      occupancy_status_other: canonicalPropertySeed.occupancy_status_other,
      tenant_name: canonicalPropertySeed.tenant_name,
      tenancy_type: canonicalPropertySeed.tenancy_type,
      tenancy_type_other: canonicalPropertySeed.tenancy_type_other,
      managing_agent: canonicalPropertySeed.managing_agent,
      managing_agent_contact: canonicalPropertySeed.managing_agent_contact,
      monthly_rent: canonicalPropertySeed.monthly_rent_major,
      tenancy_end_date: canonicalPropertySeed.tenancy_end_date,
      deposit_scheme_reference: canonicalPropertySeed.deposit_scheme_reference,
      lease_or_tenant_summary: canonicalPropertySeed.lease_or_tenant_summary,
      property_valuation_date: canonicalPropertySeed.valuation_date,
      mortgage_status: canonicalPropertySeed.mortgage_status,
      mortgage_status_other: canonicalPropertySeed.mortgage_status_other,
      mortgage_lender: canonicalPropertySeed.mortgage_lender,
      mortgage_balance: canonicalPropertySeed.mortgage_balance_major,
      business_type: canonicalBusinessSeed.business_type,
      business_type_other: canonicalBusinessSeed.business_type_other,
      business_registration_number: canonicalBusinessSeed.registration_number,
      business_jurisdiction: canonicalBusinessSeed.jurisdiction,
      business_jurisdiction_other: canonicalBusinessSeed.jurisdiction_other,
      business_ownership_percentage: canonicalBusinessSeed.ownership_percentage,
      business_valuation_date: canonicalBusinessSeed.valuation_date,
      business_role_title: canonicalBusinessSeed.role_title,
      business_status: canonicalBusinessSeed.business_status,
      business_status_other: canonicalBusinessSeed.business_status_other,
      digital_asset_type: canonicalDigitalSeed.digital_asset_type,
      digital_asset_type_other: canonicalDigitalSeed.digital_asset_type_other,
      digital_platform_provider: canonicalDigitalSeed.platform_provider,
      digital_wallet_reference: canonicalDigitalSeed.wallet_reference,
      digital_jurisdiction: canonicalDigitalSeed.jurisdiction,
      digital_jurisdiction_other: canonicalDigitalSeed.jurisdiction_other,
      digital_valuation_date: canonicalDigitalSeed.valuation_date,
      digital_access_contact: canonicalDigitalSeed.access_contact,
      digital_status: canonicalDigitalSeed.digital_status,
      digital_status_other: canonicalDigitalSeed.digital_status_other,
      social_profile_url: String(row.metadata?.social_profile_url ?? ""),
      social_username: String(row.metadata?.social_username ?? ""),
      social_login_email: String(row.metadata?.social_login_email ?? ""),
      social_credential_hint: String(row.metadata?.social_credential_hint ?? ""),
      social_recovery_notes: String(row.metadata?.social_recovery_notes ?? ""),
      beneficiary_preferred_name: canonicalBeneficiarySeed.preferred_name,
      beneficiary_relationship_to_user: canonicalBeneficiarySeed.relationship_to_user,
      beneficiary_relationship_to_user_other: canonicalBeneficiarySeed.relationship_to_user_other,
      beneficiary_date_of_birth: canonicalBeneficiarySeed.date_of_birth,
      beneficiary_contact_email: canonicalBeneficiarySeed.contact_email,
      beneficiary_contact_phone: canonicalBeneficiarySeed.contact_phone,
      beneficiary_address: canonicalBeneficiarySeed.beneficiary_address,
      beneficiary_country_code: canonicalBeneficiarySeed.country_code,
      beneficiary_country_code_other: canonicalBeneficiarySeed.country_code_other,
      beneficiary_type: canonicalBeneficiarySeed.beneficiary_type,
      beneficiary_type_other: canonicalBeneficiarySeed.beneficiary_type_other,
      beneficiary_status: canonicalBeneficiarySeed.beneficiary_status,
      beneficiary_status_other: canonicalBeneficiarySeed.beneficiary_status_other,
      beneficiary_share_percentage: canonicalBeneficiarySeed.share_percentage,
      beneficiary_identification_reference: canonicalBeneficiarySeed.identification_reference,
      executor_type: canonicalExecutorSeed.executor_type,
      executor_type_other: canonicalExecutorSeed.executor_type_other,
      executor_relationship_to_user: canonicalExecutorSeed.relationship_to_user,
      executor_relationship_to_user_other: canonicalExecutorSeed.relationship_to_user_other,
      executor_contact_email: rowContact?.contact_email ?? canonicalExecutorSeed.contact_email,
      executor_contact_phone: rowContact?.contact_phone ?? canonicalExecutorSeed.contact_phone,
      executor_authority_level: canonicalExecutorSeed.authority_level,
      executor_authority_level_other: canonicalExecutorSeed.authority_level_other,
      executor_jurisdiction: canonicalExecutorSeed.jurisdiction,
      executor_jurisdiction_other: canonicalExecutorSeed.jurisdiction_other,
      executor_status: canonicalExecutorSeed.executor_status,
      executor_status_other: canonicalExecutorSeed.executor_status_other,
      executor_appointed_on: canonicalExecutorSeed.appointed_on,
      executor_address: canonicalExecutorSeed.executor_address,
      executor_identity_reference: canonicalExecutorSeed.identity_reference,
      executor_beneficiary_reference: canonicalExecutorSeed.beneficiary_reference,
      executor_instruction_reference: canonicalExecutorSeed.instruction_reference,
      task_description: canonicalTaskSeed.description,
      task_related_asset_id: canonicalTaskSeed.related_asset_id,
      task_assigned_executor_asset_id: canonicalTaskSeed.assigned_executor_asset_id,
      task_assigned_beneficiary_asset_id: canonicalTaskSeed.assigned_beneficiary_asset_id,
      task_priority: canonicalTaskSeed.priority,
      task_priority_other: canonicalTaskSeed.priority_other,
      task_status: canonicalTaskSeed.task_status,
      task_status_other: canonicalTaskSeed.task_status_other,
      task_due_date: canonicalTaskSeed.due_date,
      task_completion_date: canonicalTaskSeed.completion_date,
      task_instruction_reference: canonicalTaskSeed.instruction_reference,
      investment_provider: investmentProvider,
      investment_type: canonicalizeCategoryTypeValue("finances", "investments", row.metadata?.investment_type ?? ""),
      investment_reference: String(row.metadata?.investment_reference ?? ""),
      adviser_name: String(row.metadata?.adviser_name ?? ""),
      adviser_company: String(row.metadata?.adviser_company ?? ""),
      adviser_phone: String(row.metadata?.adviser_phone ?? ""),
      adviser_email: String(row.metadata?.adviser_email ?? ""),
      investment_portal_url: String(row.metadata?.investment_portal_url ?? ""),
      ownership_type: String(row.metadata?.ownership_type ?? ""),
      beneficiary_notes: String(row.metadata?.beneficiary_notes ?? ""),
      pension_provider: pensionProvider,
      pension_type: canonicalizeCategoryTypeValue("finances", "pensions", row.metadata?.pension_type ?? ""),
      pension_member_number: String(row.metadata?.pension_member_number ?? ""),
      employer_name: String(row.metadata?.employer_name ?? ""),
      scheme_name: String(row.metadata?.scheme_name ?? ""),
      provider_phone: String(row.metadata?.provider_phone ?? ""),
      provider_email: String(row.metadata?.provider_email ?? ""),
      provider_address: String(row.metadata?.provider_address ?? ""),
      pension_portal_url: String(row.metadata?.pension_portal_url ?? ""),
      pension_beneficiary: String(row.metadata?.pension_beneficiary ?? ""),
      insurer_name: insurerName,
      policy_type: canonicalizeCategoryTypeValue("finances", "insurance", row.metadata?.policy_type ?? ""),
      policy_number: String(row.metadata?.policy_number ?? ""),
      insured_item: String(row.metadata?.insured_item ?? ""),
      cover_amount: row.metadata?.cover_amount != null ? String(row.metadata?.cover_amount) : (row.value_minor != null ? String(toMajorUnits(row.value_minor)) : ""),
      renewal_date: String(row.metadata?.renewal_date ?? ""),
      insurer_phone: String(row.metadata?.insurer_phone ?? ""),
      insurer_email: String(row.metadata?.insurer_email ?? ""),
      broker_name: String(row.metadata?.broker_name ?? ""),
      broker_contact: String(row.metadata?.broker_contact ?? ""),
      identity_document_type: String(row.metadata?.identity_document_type ?? ""),
      identity_document_type_other: String(row.metadata?.identity_document_type_other ?? ""),
      identity_document_number: String(row.metadata?.identity_document_number ?? ""),
      identity_document_country: String(row.metadata?.identity_document_country ?? ""),
      identity_document_country_other: String(row.metadata?.identity_document_country_other ?? ""),
      identity_issue_date: String(row.metadata?.identity_issue_date ?? ""),
      creditor_name: creditorName,
      debt_type: canonicalizeCategoryTypeValue("finances", "debts", row.metadata?.debt_type ?? ""),
      debt_reference: String(row.metadata?.debt_reference ?? ""),
      outstanding_balance: row.metadata?.outstanding_balance != null ? String(row.metadata?.outstanding_balance) : (row.value_minor != null ? String(toMajorUnits(row.value_minor)) : ""),
      debtor_name: String(row.metadata?.debtor_name ?? ""),
      repayment_amount: String(row.metadata?.repayment_amount ?? ""),
      repayment_frequency: String(row.metadata?.repayment_frequency ?? ""),
      interest_rate: String(row.metadata?.interest_rate ?? ""),
      creditor_phone: String(row.metadata?.creditor_phone ?? ""),
      creditor_email: String(row.metadata?.creditor_email ?? ""),
      creditor_address: String(row.metadata?.creditor_address ?? ""),
      payment_payee: String(row.metadata?.payment_payee ?? ""),
      payment_link_id: String(row.metadata?.payment_link_id ?? ""),
      payment_from_id: String(row.metadata?.payment_from_id ?? ""),
      payment_method: String(row.metadata?.payment_method ?? ""),
      payment_amount: String(row.metadata?.payment_amount ?? ""),
      payment_frequency: String(row.metadata?.payment_frequency ?? ""),
      payment_day: String(row.metadata?.payment_day ?? ""),
      payment_reference: String(row.metadata?.payment_reference ?? ""),
      payment_account_name: String(row.metadata?.payment_account_name ?? ""),
      payment_after_death: String(row.metadata?.payment_after_death ?? ""),
      card_type: resolveCardType(row),
      card_provider: String(row.metadata?.card_provider ?? (isLegacyCreditCard(row) ? row.metadata?.creditor_name ?? row.provider_name ?? "" : "")),
      card_name: String(row.metadata?.card_name ?? ""),
      card_last4: String(row.metadata?.card_last4 ?? ""),
      card_expiry: String(row.metadata?.card_expiry ?? ""),
      card_bank_id: String(row.metadata?.card_bank_id ?? ""),
      card_balance: String(row.metadata?.card_balance ?? (isLegacyCreditCard(row) ? row.metadata?.outstanding_balance ?? "" : "")),
      card_member_number: String(row.metadata?.card_member_number ?? ""),
      card_points: String(row.metadata?.card_points ?? ""),
      card_points_checked: String(row.metadata?.card_points_checked ?? ""),
      card_points_value: String(row.metadata?.card_points_value ?? ""),
      card_renewal: String(row.metadata?.card_renewal ?? ""),
      card_after_death: String(row.metadata?.card_after_death ?? ""),
      debt_property_id: String(row.metadata?.debt_property_id ?? ""),
      debt_new_property_address: "",
      debt_new_property_type: "",
      debt_new_property_ownership: "",
      debt_new_property_occupancy: "",
      debt_new_property_country: "UK",
      debt_new_property_value: "",
    });
    setPendingPhotoFile(null);
    setPendingDocumentFiles([]);
    setAssetReviewConfirmed(false);
    setShowNarrativeNotes(Boolean(row.metadata?.notes));
    resetBankSubmitTrace();
    showFormSection();
  }

  function resetFormState({ focusAddButton = false, focusExistingRecords = false }: { focusAddButton?: boolean; focusExistingRecords?: boolean } = {}) {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setPendingPhotoFile(null);
    setPendingDocumentFiles([]);
    setAssetReviewConfirmed(false);
    setFormVisible(false);
    setShowNarrativeNotes(false);
    requestAnimationFrame(() => {
      if (focusExistingRecords) {
        existingRecordsHeadingRef.current?.focus();
        return;
      }
      if (focusAddButton) {
        addRecordButtonRef.current?.focus();
      }
    });
  }

  async function cancelForm() {
    setStatementPrefill(null);
    if (hasUnsavedFormChanges() && !(await confirmDialog({ title: "Leave without saving?", body: getDiscardPrompt(), confirmLabel: "Leave", cancelLabel: "Keep editing" }))) {
      return;
    }
    clearAddRecordQueryFlag();
    resetFormState({ focusAddButton: true });
    if (isWillsWorkspace && !isTrustsWorkspace) {
      router.push("/legal");
    }
  }

  function hasUnsavedFormChanges() {
    if (editingId) return true;
    return hasFormData(form)
      || pendingDocumentFiles.length > 0
      || Boolean(pendingPhotoFile)
      || assetReviewConfirmed
      || showNarrativeNotes;
  }

  function getDiscardPrompt() {
    if (isTrustsWorkspace) return "Discard this unsaved trust record?";
    if (isWillsWorkspace) return "Discard this unsaved will record?";
    return "Discard this unsaved record?";
  }

  function stopSaveForValidation(message: string) {
    setSubmitError(message);
    setStatus(message);
    setSaving(false);
    // On a phone the Save buttons are far below the first field: show the message instead of
    // jumping back to the top (owner report, 1 Nov 2026).
    requestAnimationFrame(() => {
      const notice = submitErrorRef.current;
      if (notice) {
        notice.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
        notice.focus({ preventScroll: true });
      } else {
        focusFirstFormControl(formSectionRef.current);
      }
    });
  }

  function updateLegalContactRow(id: string, field: keyof Omit<LegalContactFormRow, "id">, value: string) {
    setForm((prev) => {
      const nextRows = (prev.legal_contacts.length
        ? prev.legal_contacts
        : [createLegalContactRow({
            id: LEGAL_CONTACT_FALLBACK_ID,
            name: prev.contact_name,
            email: prev.contact_email,
            phone: "",
            role: prev.contact_role || defaultLegalContactRole,
          })])
        .map((row) => (row.id === id ? { ...row, [field]: value } : row));
      const first = nextRows[0];
      return {
        ...prev,
        legal_contacts: nextRows,
        contact_name: first?.name ?? "",
        contact_email: first?.email ?? "",
        contact_role: first?.role ?? "",
      };
    });
  }

  function stageDocumentFiles(
    files: File[] | FileList,
    allowedMimeTypes = DOCUMENT_UPLOAD_MIME_TYPES,
    allowedDescription = "Allowed: PDF, DOCX, XLSX, CSV, JPG, PNG up to 15MB.",
  ) {
    const nextFiles = Array.from(files);
    if (!nextFiles.length) return;
    const acceptedFiles: File[] = [];
    for (const file of nextFiles) {
      const validation = validateUploadFile(file, {
        allowedMimeTypes,
        maxBytes: 15 * 1024 * 1024,
      });
      if (!validation.ok) {
        setStatus(`${validation.error}. ${allowedDescription}`);
        return;
      }
      acceptedFiles.push(file);
    }
    setPendingDocumentFiles((prev) => [...prev, ...acceptedFiles]);
    if (!pendingPhotoFile) {
      const firstImage = acceptedFiles.find((file) => IMAGE_UPLOAD_MIME_TYPES.includes(file.type));
      if (firstImage) setPendingPhotoFile(firstImage);
    }
  }

  function removePendingDocumentFile(index: number) {
    if (pendingDocumentFiles[index] === pendingPhotoFile) setPendingPhotoFile(null);
    setPendingDocumentFiles((prev) => prev.filter((_, itemIndex) => itemIndex !== index));
  }

  function addLegalContactRow() {
    setForm((prev) => {
      const rows = prev.legal_contacts.length ? prev.legal_contacts : [createLegalContactRow({
        id: LEGAL_CONTACT_FALLBACK_ID,
        name: prev.contact_name,
        email: prev.contact_email,
        phone: "",
        role: prev.contact_role || defaultLegalContactRole,
      })];
      return {
        ...prev,
        legal_contacts: [...rows, createLegalContactRow({ role: defaultLegalContactRole })],
      };
    });
  }

  function removeLegalContactRow(id: string) {
    setForm((prev) => {
      const nextRows = prev.legal_contacts.filter((row) => row.id !== id);
      const rows = nextRows.length ? nextRows : [createLegalContactRow({ id: LEGAL_CONTACT_FALLBACK_ID, role: defaultLegalContactRole })];
      const first = rows[0];
      return {
        ...prev,
        legal_contacts: rows,
        contact_name: first?.name ?? "",
        contact_email: first?.email ?? "",
        contact_role: first?.role ?? defaultLegalContactRole,
      };
    });
  }

  function startLinkedContactEdit(contact: RecordContact) {
    const draft = buildLinkedContactEditDraft(contact, defaultLegalContactRole);
    setLinkedContactDrafts((prev) => ({ ...prev, [contact.id]: draft }));
    setLinkedContactErrors((prev) => ({ ...prev, [contact.id]: "" }));
    setEditingLinkedContactId(contact.id);
  }

  function cancelLinkedContactEdit(contactId: string) {
    setEditingLinkedContactId((current) => (current === contactId ? null : current));
    setLinkedContactErrors((prev) => ({ ...prev, [contactId]: "" }));
  }

  function updateLinkedContactDraft(contactId: string, field: keyof LinkedContactEditDraft, value: string) {
    setLinkedContactDrafts((prev) => ({
      ...prev,
      [contactId]: {
        ...(prev[contactId] ?? { fullName: "", email: "", phone: "", role: defaultLegalContactRole }),
        [field]: value,
      },
    }));
    setLinkedContactErrors((prev) => ({ ...prev, [contactId]: "" }));
  }

  async function saveLinkedContactDetails(contact: RecordContact) {
    if (viewer.mode === "linked") {
      setLinkedContactErrors((prev) => ({ ...prev, [contact.id]: "This shared view is read-only." }));
      return;
    }
    const draft = linkedContactDrafts[contact.id] ?? buildLinkedContactEditDraft(contact, defaultLegalContactRole);
    const normalized = normalizeLinkedContactEditDraft(draft);
    const validationError = validateLinkedContactEditDraft(normalized);
    if (validationError) {
      setLinkedContactErrors((prev) => ({ ...prev, [contact.id]: validationError }));
      return;
    }

    const user = await requireUser(router);
    if (!user) return;
    const targetOwnerUserId = viewer.targetOwnerUserId || contact.owner_user_id || user.id;
    setSaving(true);
    setStatus("");
    try {
      const canonicalContact = await savePeopleContact(supabase, {
        ownerUserId: targetOwnerUserId,
        existingContactId: contact.contact_id,
        fullName: normalized.fullName,
        email: normalized.email || null,
        phone: normalized.phone || null,
        contactRole: normalized.role,
        relationship: normalized.role,
        sourceType: "record_contact",
        link: {
          sourceKind: usesCanonicalAssetReadPath ? "asset" : "record",
          sourceId: contact.record_id,
          sectionKey,
          categoryKey,
          label: title,
          role: normalized.role,
        },
      });

      if (usesCanonicalAssetReadPath) {
        await supabase
          .from("contact_links")
          .update({
            role_label: normalized.role,
            context_label: title,
          })
          .eq("owner_user_id", targetOwnerUserId)
          .eq("source_kind", "asset")
          .eq("source_id", contact.record_id)
          .eq("contact_id", canonicalContact.id);
      } else {
        const projectionRes = await supabase
          .from("record_contacts")
          .update({
            contact_id: canonicalContact.id,
            contact_name: canonicalContact.full_name,
            contact_email: canonicalContact.email ? canonicalContact.email.toLowerCase() : null,
            contact_role: normalized.role,
          })
          .eq("id", contact.id)
          .eq("owner_user_id", targetOwnerUserId);
        if (projectionRes.error) throw new Error(projectionRes.error.message);
      }

      setEditingLinkedContactId(null);
      setLinkedContactErrors((prev) => ({ ...prev, [contact.id]: "" }));
      setStatus(`${canonicalContact.full_name} updated. Invitation status has been preserved.`);
      await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
        targetOwnerUserId,
        forceCanonicalRead,
        recordFilter,
        viewer,
      });
    } catch (error) {
      setLinkedContactErrors((prev) => ({
        ...prev,
        [contact.id]: error instanceof Error ? error.message : "Could not update this contact.",
      }));
    } finally {
      setSaving(false);
    }
  }

  async function removeLinkedContactFromRecord(contact: RecordContact) {
    if (!(await confirmDialog({ title: `Remove ${contact.contact_name || "this person"} from this record?`, body: "They stay in People, and their invitation history is kept.", confirmLabel: "Remove", tone: "danger" }))) {
      return;
    }
    const user = await requireUser(router);
    if (!user) return;
    const targetOwnerUserId = viewer.targetOwnerUserId || contact.owner_user_id || user.id;
    setSaving(true);
    setStatus("");
    try {
      if (usesCanonicalAssetReadPath && contact.contact_id) {
        await unlinkPeopleContactSource(supabase, {
          ownerUserId: targetOwnerUserId,
          sourceKind: "asset",
          sourceId: contact.record_id,
        });
      } else {
        const deleteRes = await supabase
          .from("record_contacts")
          .delete()
          .eq("id", contact.id)
          .eq("owner_user_id", targetOwnerUserId);
        if (deleteRes.error) throw new Error(deleteRes.error.message);
      }
      setStatus(`${contact.contact_name || "Contact"} removed from this Trust record. Contact history is preserved.`);
      await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
        targetOwnerUserId,
        forceCanonicalRead,
        recordFilter,
        viewer,
      });
    } catch (error) {
      setStatus(error instanceof Error ? `Could not remove contact: ${error.message}` : "Could not remove contact.");
    } finally {
      setSaving(false);
    }
  }

  async function saveRecord(addPersonAfterSave = false) {
    if (saving) return;
    if (!editingId && !canCreateRecords) {
      setStatus("This shared view is read-only. The vault owner controls who can add records.");
      return;
    }
    if (editingId && !canEditWorkspaceRow(editingId)) {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    setSaving(true);
    setStatus("");
    setSubmitError("");
    setSavedConfirmation("");
    pushBankSubmitTrace("submit clicked");
    mergeDevBankContextTrace({
      source: "UniversalRecordWorkspace.saveRecord",
      stage: "bank.save.submit-clicked",
      error: null,
      createdAssetId: null,
      assetInsertReached: false,
    });
    const user = await requireUser(router);
    if (!user) {
      const message = "Save blocked: no active signed-in session.";
      setSubmitError(message);
      setStatus(message);
      pushBankSubmitTrace("submit blocked: no signed-in user");
      mergeDevBankContextTrace({
        source: "UniversalRecordWorkspace.saveRecord",
        stage: "bank.save.auth-missing",
        sessionPresent: false,
        userId: null,
        error: message,
        assetInsertReached: false,
      });
      setSaving(false);
      return;
    }
    mergeDevBankContextTrace({
      source: "UniversalRecordWorkspace.saveRecord",
      stage: "bank.save.user-ready",
      sessionPresent: true,
      userId: user.id,
      error: null,
      assetInsertReached: false,
    });

    const financeDraft = getFinanceDraft(categoryKey, form);
    const canonicalAssetDraft = canonicalCategorySlug
      ? getCanonicalAssetDraft(canonicalCategorySlug, form, {
          taskRelationOptions,
          taskExecutorOptions,
          taskBeneficiaryOptions,
        })
      : null;
    if (isBankCategory && BANK_FORM_CONFIG) {
      const bankErrors = validateAssetFormValues(BANK_FORM_CONFIG, bankFormToConfigValues(form));
      if (!String(financeDraft.metadata.account_holder ?? "").trim()) {
        bankErrors.account_holder = "Account holder is required.";
      }
      const firstBankError = Object.entries(bankErrors).find((entry) => Boolean(entry[1]));
      if (firstBankError) {
        const [fieldKey, message] = firstBankError;
        const fieldLabel =
          fieldKey === "account_holder"
            ? "Account holder"
            : BANK_FORM_CONFIG.fields.find((field) => field.key === fieldKey)?.label ?? fieldKey;
        const fullMessage = `${fieldLabel}: ${message}`;
        setSubmitError(fullMessage);
        setStatus(fullMessage);
        pushBankSubmitTrace(`validation failed: ${fieldKey} -> ${message}`);
        mergeDevBankContextTrace({
          source: "UniversalRecordWorkspace.saveRecord",
          stage: "bank.save.validation-failed",
          userId: user.id,
          error: fullMessage,
          assetInsertReached: false,
        });
        setSaving(false);
        return;
      }
    }
    if (isCanonicalProperty && PROPERTY_FORM_CONFIG) {
      // Every required property field, named, before saving (owner report 28 Nov 2026: Save did nothing on a phone
      // and gave no reason).
      const missing = Object.keys(validateAssetFormValues(PROPERTY_FORM_CONFIG, propertyFormToConfigValues(form)))
        .map((key) => PROPERTY_FORM_CONFIG?.fields.find((field) => field.key === key)?.label ?? key);
      if (missing.length) {
        stopSaveForValidation(`Please fill in: ${missing.join(", ")}.`);
        return;
      }
    }
    if (isCanonicalProperty) {
      const propertyMetadata = (canonicalAssetDraft?.metadata ?? {}) as Record<string, unknown>;
      if (!canonicalAssetDraft?.title) {
        stopSaveForValidation("Property name is required.");
        return;
      }
      if (!String(propertyMetadata.property_type ?? "").trim()) {
        stopSaveForValidation("Property Type is required.");
        return;
      }
      if (!String(propertyMetadata.ownership_type ?? "").trim()) {
        stopSaveForValidation("Ownership Type is required.");
        return;
      }
      if (!String(propertyMetadata.property_address ?? "").trim()) {
        stopSaveForValidation("Address is required.");
        return;
      }
      if (!String(propertyMetadata.property_country ?? "").trim()) {
        stopSaveForValidation("Country is required.");
        return;
      }
    }
    if (isCanonicalBusiness) {
      const businessMetadata = (canonicalAssetDraft?.metadata ?? {}) as Record<string, unknown>;
      if (!canonicalAssetDraft?.title) {
        stopSaveForValidation("Business name is required.");
        return;
      }
      if (!String(businessMetadata.business_type ?? "").trim()) {
        stopSaveForValidation("Business Type is required.");
        return;
      }
      if (!String(businessMetadata.jurisdiction ?? "").trim()) {
        stopSaveForValidation("Jurisdiction is required.");
        return;
      }
      if (!String(businessMetadata.business_status ?? "").trim()) {
        stopSaveForValidation("Status is required.");
        return;
      }
    }
    if (isCanonicalDigital) {
      const digitalMetadata = (canonicalAssetDraft?.metadata ?? {}) as Record<string, unknown>;
      if (!canonicalAssetDraft?.title) {
        stopSaveForValidation("Asset name is required.");
        return;
      }
      if (!String(digitalMetadata.digital_asset_type ?? "").trim()) {
        stopSaveForValidation("Asset Type is required.");
        return;
      }
      if (!String(digitalMetadata.platform_provider ?? "").trim()) {
        stopSaveForValidation("Platform / Provider is required.");
        return;
      }
      if (!String(digitalMetadata.jurisdiction ?? "").trim() && digitalMetadata.digital_asset_type !== "social_media") {
        stopSaveForValidation("Jurisdiction is required.");
        return;
      }
      if (!String(digitalMetadata.digital_status ?? "").trim()) {
        stopSaveForValidation("Status is required.");
        return;
      }
    }
    if (isCanonicalBeneficiary) {
      const beneficiaryMetadata = (canonicalAssetDraft?.metadata ?? {}) as Record<string, unknown>;
      if (!canonicalAssetDraft?.title) {
        stopSaveForValidation("Full name is required.");
        return;
      }
      if (!String(beneficiaryMetadata.relationship_to_user ?? "").trim()) {
        stopSaveForValidation("Relationship is required.");
        return;
      }
      if (!String(beneficiaryMetadata.beneficiary_type ?? "").trim()) {
        stopSaveForValidation("Beneficiary Type is required.");
        return;
      }
      if (!String(beneficiaryMetadata.beneficiary_status ?? "").trim()) {
        stopSaveForValidation("Status is required.");
        return;
      }
    }
    if (isCanonicalExecutor) {
      const executorMetadata = (canonicalAssetDraft?.metadata ?? {}) as Record<string, unknown>;
      if (!canonicalAssetDraft?.title) {
        stopSaveForValidation("Full name is required.");
        return;
      }
      if (!String(executorMetadata.executor_type ?? "").trim()) {
        stopSaveForValidation("Role / Type is required.");
        return;
      }
      if (!String(executorMetadata.relationship_to_user ?? "").trim()) {
        stopSaveForValidation("Relationship is required.");
        return;
      }
      if (!String(executorMetadata.authority_level ?? "").trim()) {
        stopSaveForValidation("Authority Level is required.");
        return;
      }
      if (!String(executorMetadata.jurisdiction ?? "").trim()) {
        stopSaveForValidation("Jurisdiction is required.");
        return;
      }
      if (!String(executorMetadata.executor_status ?? "").trim()) {
        stopSaveForValidation("Status is required.");
        return;
      }
    }
    if (isCanonicalTask) {
      const taskMetadata = (canonicalAssetDraft?.metadata ?? {}) as Record<string, unknown>;
      if (!canonicalAssetDraft?.title) {
        stopSaveForValidation("Task title is required.");
        return;
      }
      if (!String(taskMetadata.priority ?? "").trim()) {
        stopSaveForValidation("Priority is required.");
        return;
      }
      if (!String(taskMetadata.task_status ?? "").trim()) {
        stopSaveForValidation("Status is required.");
        return;
      }
    }
    if (isIdentityDocuments && IDENTITY_DOCUMENT_FORM_CONFIG) {
      const identityErrors = validateAssetFormValues(IDENTITY_DOCUMENT_FORM_CONFIG, identityDocumentFormToConfigValues(form));
      const firstIdentityError = Object.entries(identityErrors).find((entry) => Boolean(entry[1]));
      if (firstIdentityError) {
        const [fieldKey, message] = firstIdentityError;
        const fieldLabel = IDENTITY_DOCUMENT_FORM_CONFIG.fields.find((field) => field.key === fieldKey)?.label ?? fieldKey;
        const fullMessage = `${fieldLabel}: ${message}`;
        setSubmitError(fullMessage);
        setStatus(fullMessage);
        setSaving(false);
        return;
      }
    }
    if (isFinanceSection) {
      const financeTypeValue =
        categoryKey === "investments"
          ? form.investment_type
          : categoryKey === "pensions"
            ? form.pension_type
            : categoryKey === "insurance"
              ? form.policy_type
              : categoryKey === "debts"
                ? form.debt_type
                : "";
      const financeTypeValidation = validateCategoryTypeSelection({
        sectionKey,
        categoryKey,
        typeValue: financeTypeValue,
        descriptionText: `${form.investment_provider} ${form.pension_provider} ${form.insurer_name} ${form.creditor_name} ${form.summary} ${form.notes}`,
      });
      if (!financeTypeValidation.ok && categoryKey !== "bank" && categoryKey !== DIRECT_DEBIT_CATEGORY && categoryKey !== CARDS_CATEGORY) {
        const validationMessage =
          financeTypeValidation.message ?? "Choose a valid record type for this section before saving.";
        setSubmitError(validationMessage);
        setStatus(validationMessage);
        setSaving(false);
        return;
      }
    }
    // A mortgage or secured loan on a property that isn't in the vault yet: add the property first, then link it.
    if (isFinanceSection && categoryKey === "debts" && !editingId && isSecuredDebt(form.debt_type) && wantsNewProperty(form, paymentLinkOptions)) {
      const missing = [
        [form.debt_new_property_address, "Property address"],
        [form.debt_new_property_type, "Property type"],
        [form.debt_new_property_ownership, "Ownership type"],
        [form.debt_new_property_occupancy, "Occupancy"],
        [form.debt_new_property_country, "Country"],
      ].filter(([value]) => !String(value).trim()).map(([, label]) => label);
      if (missing.length) {
        stopSaveForValidation(`Please fill in: ${missing.join(", ")}.`);
        return;
      }
      try {
        const address = form.debt_new_property_address.trim();
        const value = Number(form.debt_new_property_value);
        const created = await createAsset(supabase, {
          userId: user.id,
          categorySlug: "property",
          title: address.split(/[,\n]/)[0].trim() || address,
          metadata: {
            property_name: address.split(/[,\n]/)[0].trim() || address,
            property_type: form.debt_new_property_type,
            ownership_type: form.debt_new_property_ownership,
            property_address: address,
            property_country: form.debt_new_property_country,
            occupancy_status: form.debt_new_property_occupancy,
            currency_code: form.currency_code || "GBP",
            estimated_value: Number.isFinite(value) && value > 0 ? value : null,
            mortgage_status: canonicalizeCategoryTypeValue("finances", "debts", form.debt_type) === "mortgage" ? "repayment" : null,
          },
          visibility: "private",
        });
        const ref = linkRef("asset", created.id);
        (financeDraft.metadata as Record<string, unknown>).debt_property_id = ref;
        // If the loan itself then fails to save, a second try links this property rather than adding another.
        setForm((prev) => ({ ...prev, debt_property_id: ref }));
      } catch (error) {
        stopSaveForValidation(`The property couldn't be added: ${error instanceof Error ? error.message.replace(/\.$/, "") : "please try again"}.`);
        return;
      }
    }
    if (isCards) {
      if ([form.card_last4, form.card_member_number, form.card_name, form.notes].some(looksLikeFullCardNumber)) {
        stopSaveForValidation("Please don't enter a full card number. Only the last four digits are kept.");
        return;
      }
      const missing = [[form.card_type, "Card type"], [form.card_provider.trim(), "Card provider or scheme"]].find(([value]) => !String(value ?? "").trim());
      if (missing) {
        stopSaveForValidation(`${missing[1]} is required before saving.`);
        return;
      }
      if (form.card_type === "debit_card" && !form.card_bank_id) {
        stopSaveForValidation("Choose the bank account this debit card belongs to.");
        return;
      }
      if (form.card_last4 && !cleanLast4(form.card_last4)) {
        stopSaveForValidation("Last four digits must be exactly four numbers.");
        return;
      }
    }
    if (isDirectDebits) {
      const missing = [
        [form.payment_from_id, "Paid from"],
        [form.payment_payee.trim(), "Paid to"],
        [form.payment_method, "Payment type"],
        [form.payment_amount, "Amount"],
      ].find(([value]) => !String(value ?? "").trim());
      if (missing) {
        stopSaveForValidation(`${missing[1]} is required before saving.`);
        return;
      }
    }
    if (legalLinkedContactDefinition) {
      const legalContactRowsForValidation = form.legal_contacts.length
        ? form.legal_contacts
            : [createLegalContactRow({
                name: form.contact_name,
                email: form.contact_email,
                phone: "",
                role: form.contact_role || defaultLegalContactRole,
              })];
      if (isWillsWorkspace && normalizeLegalContactRows(legalContactRowsForValidation, defaultLegalContactRole).length > 1) {
        stopSaveForValidation("This Will has multiple executors. Save is unavailable until each executor can be linked to the Will separately.");
        return;
      }
      const invalidEmailRow = findInvalidLegalContactEmail(legalContactRowsForValidation);
      if (invalidEmailRow) {
        const message = `${legalLinkedContactDefinition.contactEmailLabel} must be a valid email address.`;
        stopSaveForValidation(message);
        return;
      }
    }
    if (isTrustsWorkspace) {
      if (!form.title.trim()) {
        const message = `${narrativeTitleLabel} is required before saving.`;
        pushBankSubmitTrace("validation failed: trust title");
        stopSaveForValidation(message);
        return;
      }
      if (!form.trust_document_type.trim()) {
        const message = "Choose a document type before saving this trust record.";
        stopSaveForValidation(message);
        return;
      }
      if (form.trust_document_type === "Other" && !form.trust_document_type_other.trim()) {
        const message = "Enter the document type before saving this trust record.";
        stopSaveForValidation(message);
        return;
      }
      if (form.trust_jurisdiction === "Other" && !form.trust_jurisdiction_other.trim()) {
        const message = "Enter the jurisdiction or country before saving this trust record.";
        stopSaveForValidation(message);
        return;
      }
    }
    if (!form.title.trim() && !(isFinanceSection && financeDraft.title) && !(usesCanonicalAssets && canonicalAssetDraft?.title)) {
      const message = isTrustedContacts
        ? "Please enter the contact's full name before saving."
        : isNarrativeDocumentWorkspace
          ? `${narrativeTitleLabel} is required before saving.`
          : "Please enter an item title before saving.";
      pushBankSubmitTrace("validation failed: title");
      mergeDevBankContextTrace({
        source: "UniversalRecordWorkspace.saveRecord",
        stage: "bank.save.validation-failed",
        userId: user.id,
        error: message,
        assetInsertReached: false,
      });
      stopSaveForValidation(message);
      return;
    }
    if (isNarrativeDocumentWorkspace && !String(form.notes ?? "").trim() && !String(form.summary ?? "").trim() && !pendingDocumentFiles.length && !editingId) {
      const message = isTrustsWorkspace
        ? "Upload a trust document or add notes before saving this trust record."
        : "Add a short description or note, or upload the document, before saving.";
      setShowNarrativeNotes(true);
      stopSaveForValidation(message);
      return;
    }
    if (Number(form.value_major || 0) < 0) {
      setSubmitError("Estimated value cannot be negative.");
      setStatus("Estimated value cannot be negative.");
      pushBankSubmitTrace("validation failed: negative value");
      mergeDevBankContextTrace({
        source: "UniversalRecordWorkspace.saveRecord",
        stage: "bank.save.validation-failed",
        userId: user.id,
        error: "Estimated value cannot be negative.",
        assetInsertReached: false,
      });
      setSaving(false);
      return;
    }
    if (usesCanonicalAssets && hasStagedExtractionInput && !assetReviewConfirmed) {
      const message = isCanonicalProperty
          ? "Review and confirm the property details before saving."
          : isCanonicalBusiness
            ? "Review and confirm the business details before saving."
            : isCanonicalDigital
              ? "Review and confirm the digital asset details before saving."
              : isCanonicalBeneficiary
                ? "Review and confirm the beneficiary details before saving."
                : isCanonicalExecutor
                  ? "Review and confirm the executor details before saving."
                  : isCanonicalTask
                ? "Review and confirm the task details before saving."
            : "Review and confirm the bank account details before saving.";
      setSubmitError(message);
      setStatus(message);
      pushBankSubmitTrace("validation failed: extraction confirmation not checked");
      mergeDevBankContextTrace({
        source: "UniversalRecordWorkspace.saveRecord",
        stage: "bank.save.validation-failed",
        userId: user.id,
        error: message,
        assetInsertReached: false,
      });
      setSaving(false);
      return;
    }
    pushBankSubmitTrace("validation passed");

    const providerInput = (usesCanonicalAssets ? canonicalAssetDraft?.providerName : isFinanceSection ? financeDraft.providerName : form.provider_name) ?? "";
    const providerMatch = detectProvider(providerInput, catalog);
    const resolvedBankProviderKey = providerMatch?.provider_key ?? null;
    const resolvedLegacyContactRole = form.contact_role.trim() || defaultLegalContactRole || null;
    const resolvedTrustDocumentType = isTrustsWorkspace ? resolveTrustDocumentType(form) : "";
    const resolvedTrustJurisdiction = isTrustsWorkspace ? resolveTrustJurisdiction(form) : "";
    const metadata = mergeWorkspaceSaveMetadata({
      baseMetadata: {
      notes: form.notes.trim() || null,
      category: isPossessions ? form.possession_category : null,
      subtype: isPossessions ? form.possession_subtype || null : null,
      description: isPossessions ? form.description.trim() || null : null,
      acquired_date: isPossessions ? form.acquired_date || null : null,
      serial_number: isPossessions ? form.serial_number.trim() || null : null,
      location: isPossessions ? form.location.trim() || null : null,
      relationship: isTrustedContacts ? form.contact_role.trim() || null : null,
      mobile_phone: isTrustedContacts ? form.provider_name.trim() || null : null,
      secondary_phone: isTrustedContacts ? form.secondary_phone.trim() || null : null,
      address: isTrustedContacts ? form.address.trim() || null : null,
      preferred_contact_method: isTrustedContacts ? form.preferred_contact_method.trim() || null : null,
      contact_label: isTrustedContacts ? form.contact_label.trim() || null : null,
      identity_document_type: isIdentityDocuments ? form.identity_document_type.trim() || null : null,
      identity_document_type_other: isIdentityDocuments ? form.identity_document_type_other.trim() || null : null,
      identity_document_number: isIdentityDocuments ? form.identity_document_number.trim() || null : null,
      identity_document_country: isIdentityDocuments ? form.identity_document_country.trim() || null : null,
      identity_document_country_other: isIdentityDocuments ? form.identity_document_country_other.trim() || null : null,
      identity_issue_date: isIdentityDocuments ? form.identity_issue_date || null : null,
      renewal_date: isIdentityDocuments ? form.renewal_date || null : null,
      social_profile_url: isSocialMedia ? form.social_profile_url.trim() || null : null,
      social_username: isSocialMedia ? form.social_username.trim() || null : null,
      social_login_email: isSocialMedia ? form.social_login_email.trim() || null : null,
      social_credential_hint: isSocialMedia ? form.social_credential_hint.trim() || null : null,
      social_recovery_notes: isSocialMedia ? form.social_recovery_notes.trim() || null : null,
      trust_document_type: isTrustsWorkspace ? resolvedTrustDocumentType || null : null,
      trust_document_type_other: isTrustsWorkspace && form.trust_document_type === "Other" ? form.trust_document_type_other.trim() || null : null,
      document_type: isTrustsWorkspace ? resolvedTrustDocumentType || null : null,
      trust_date_created: isTrustsWorkspace ? form.trust_date_created || null : null,
      trust_jurisdiction: isTrustsWorkspace ? resolvedTrustJurisdiction || null : null,
      trust_jurisdiction_other: isTrustsWorkspace && form.trust_jurisdiction === "Other" ? form.trust_jurisdiction_other.trim() || null : null,
      trust_reference: isTrustsWorkspace ? form.trust_reference.trim() || null : null,
      // Keep a Will's confirmed signing date when the record is edited.
      // The date the Will was signed, asked in the form itself (the 3-yearly check counts from it).
      will_signed_on: isWillsWorkspace ? (form.will_signed_on || (editingId ? (records.find((item) => item.id === editingId)?.metadata?.will_signed_on as string | undefined) : undefined) || null) : null,
      finance_category: isFinanceSection ? categoryKey : null,
      },
      financeMetadata: financeDraft.metadata,
      canonicalMetadata: (canonicalAssetDraft?.metadata ?? {}) as Record<string, unknown>,
      usesCanonicalAssets,
    });
    const normalizedMetadata =
      isBankCategory && usesCanonicalAssets
        ? normalizeCanonicalBankMetadata(metadata, {
            provider_name: canonicalAssetDraft?.providerName,
            provider_key: resolvedBankProviderKey,
            currency_code: canonicalAssetDraft?.currencyCode,
            value_major: canonicalAssetDraft?.valueMajor,
          })
        : isCanonicalBeneficiary
          ? normalizeCanonicalBeneficiaryMetadata(metadata)
          : isCanonicalExecutor
            ? normalizeCanonicalExecutorMetadata(metadata)
            : isCanonicalTask
              ? normalizeCanonicalTaskMetadata(metadata)
        : isCanonicalProperty
          ? normalizeCanonicalPropertyMetadata(metadata, {
              currency_code: canonicalAssetDraft?.currencyCode,
              value_major: canonicalAssetDraft?.valueMajor,
            })
          : isCanonicalDigital
            ? normalizeCanonicalDigitalMetadata(metadata, {
                currency_code: canonicalAssetDraft?.currencyCode,
                value_major: canonicalAssetDraft?.valueMajor,
              })
          : isCanonicalBusiness
            ? normalizeCanonicalBusinessMetadata(metadata, {
                currency_code: canonicalAssetDraft?.currencyCode,
                value_major: canonicalAssetDraft?.valueMajor,
              })
          : metadata;
    const legalContactRows = legalLinkedContactDefinition
      ? normalizeLegalContactRows(
          form.legal_contacts.length
            ? form.legal_contacts
            : [createLegalContactRow({
                name: form.contact_name,
                email: form.contact_email,
                phone: "",
                role: form.contact_role || defaultLegalContactRole,
              })],
          defaultLegalContactRole,
        )
      : [];
    const primaryLegalContact = legalContactRows[0] ?? null;

    const canonicalCurrencyCode = usesCanonicalAssets
      ? String(canonicalAssetDraft?.currencyCode ?? "GBP").toUpperCase()
      : isFinanceSection
        ? financeDraft.currencyCode.toUpperCase()
        : (form.currency_code || "GBP").toUpperCase();

    const payload = {
      owner_user_id: user.id,
      section_key: sectionKey,
      category_key: categoryKey,
      title: usesCanonicalAssets ? canonicalAssetDraft?.title ?? null : isFinanceSection ? financeDraft.title : form.title.trim() || null,
      provider_name: usesCanonicalAssets
        ? canonicalAssetDraft?.providerName ?? null
        : isFinanceSection
          ? financeDraft.providerName
          : isSocialMedia
            ? form.title.trim() || null
            : isTrustsWorkspace
              ? resolvedTrustDocumentType || null
              : form.provider_name.trim() || null,
      provider_key: resolvedBankProviderKey,
      summary: usesCanonicalAssets
        ? canonicalAssetDraft?.summary ?? null
        : isFinanceSection
        ? financeDraft.summary
        : isSocialMedia
        ? [form.social_username.trim(), form.social_profile_url.trim()].filter(Boolean).join(" · ") || null
        : isTrustedContacts
        ? [form.contact_role.trim(), form.contact_email.trim()].filter(Boolean).join(" · ") || null
        : isTrustsWorkspace
        ? [resolvedTrustJurisdiction, form.trust_reference.trim()].filter(Boolean).join(" · ") || null
        : legalLinkedContactDefinition
        ? [primaryLegalContact?.role || resolvedLegacyContactRole, primaryLegalContact?.name || primaryLegalContact?.email].filter(Boolean).join(" · ") || null
        : form.summary.trim() || null,
      value_minor: isTrustedContacts || isNarrativeDocumentWorkspace ? 0 : usesCanonicalAssets ? toMinorUnits(canonicalAssetDraft?.valueMajor ?? "0") : isFinanceSection ? toMinorUnits(financeDraft.valueMajor) : toMinorUnits(form.value_major),
      currency_code: isTrustedContacts || isNarrativeDocumentWorkspace ? "GBP" : canonicalCurrencyCode,
      metadata: normalizedMetadata,
      updated_at: new Date().toISOString(),
    };
    pushBankSubmitTrace(
      `payload prepared: title="${String(payload.title ?? "").trim() || "n/a"}" provider="${String(payload.provider_name ?? "").trim() || "n/a"}" category="${canonicalCategorySlug ?? categoryKey}"`,
    );

    let recordId = editingId;
    let trustInvitationSuccessCount = 0;
    let trustInvitationWarning = "";
    let statementMoveNote = "";
    try {
      if (writesCanonicalAsset) {
        const assetCategorySlug = (canonicalCategorySlug ?? canonicalLegalDocumentCategorySlug) as CanonicalAssetCategorySlug;
        const assetTitle = usesCanonicalAssets
          ? String(payload.title ?? "").trim()
          : form.title.trim();
        const assetMetadata = usesCanonicalAssets
          ? normalizedMetadata
          : {
              ...normalizedMetadata,
              document_title: form.title.trim() || null,
              document_type: form.provider_name.trim() || categoryKey,
              provider_name: form.provider_name.trim() || null,
              short_description: form.summary.trim() || null,
              notes: form.notes.trim() || null,
              contact_name: primaryLegalContact?.name || null,
              contact_email: primaryLegalContact?.email || null,
              contact_phone: primaryLegalContact?.phone || null,
              contact_role: primaryLegalContact?.role || resolvedLegacyContactRole,
              linked_contacts: legalContactRows.map((item) => ({
                name: item.name || null,
                email: item.email || null,
                phone: item.phone || null,
                role: item.role || null,
              })),
            };
        const assetInput = {
          userId: user.id,
          categorySlug: assetCategorySlug,
          title: assetTitle,
          metadata: assetMetadata,
          visibility: "private" as const,
        };
        pushBankSubmitTrace(
          `createAsset started: slug="${assetInput.categorySlug}" title="${assetInput.title || "n/a"}" provider_key="${resolvedBankProviderKey ?? "n/a"}"`,
        );
        mergeDevBankContextTrace({
          source: "UniversalRecordWorkspace.saveRecord",
          stage: "bank.save.create-asset-started",
          userId: user.id,
          error: null,
          assetInsertReached: false,
        });
        const assetResult = editingId
          ? await updateAsset(supabase, {
              assetId: editingId,
              ...assetInput,
            })
          : await createAsset(supabase, assetInput);
        recordId = assetResult.id;
        if (isCanonicalExecutor && recordId) {
          const executorContactMetadata = normalizedMetadata as Record<string, unknown>;
          await savePeopleContact(supabase, {
            ownerUserId: user.id,
            fullName: String(payload.title ?? "").trim() || "Contact",
            email: form.executor_contact_email.trim() || null,
            phone: form.executor_contact_phone.trim() || null,
            contactRole: String(executorContactMetadata["executor_type"] ?? "").trim() || "executor",
            relationship: String(executorContactMetadata["relationship_to_user"] ?? "").trim() || null,
            sourceType: "executor_asset",
            link: {
              sourceKind: "asset",
              sourceId: recordId,
              sectionKey,
              categoryKey,
              label: String(payload.title ?? "").trim() || "Executor",
              role: String(executorContactMetadata["executor_type"] ?? "").trim() || "executor",
            },
          });
        }
        if (canonicalLegalDocumentCategorySlug && recordId) {
          await unlinkPeopleContactSource(supabase, {
            ownerUserId: user.id,
            sourceKind: "asset",
            sourceId: recordId,
          }).catch(() => undefined);
          for (const legalContact of legalContactRows) {
            const canonicalContact = await savePeopleContact(supabase, {
              ownerUserId: user.id,
              fullName: legalContact.name || "Linked contact",
              email: legalContact.email || null,
              phone: legalContact.phone || null,
              contactRole: legalContact.role || resolvedLegacyContactRole,
              relationship: legalContact.role || null,
              sourceType: "record_contact",
              link: {
                sourceKind: "asset",
                sourceId: recordId,
                sectionKey,
                categoryKey,
                label: legalLinkedContactDefinition?.contactNameLabel ?? "Record contact",
                role: legalContact.role || resolvedLegacyContactRole,
              },
            });
            if (isTrustsWorkspace && legalContact.email && SIMPLE_EMAIL_PATTERN.test(legalContact.email)) {
              try {
                const invitationContactRole = legalContact.role || resolvedLegacyContactRole || "trustee";
                const inviteResult = await sendTrustLinkedContactInvitation({
                  ownerUserId: user.id,
                  ownerEmail: user.email ?? null,
                  recordId,
                  contactId: canonicalContact.id,
                  contactName: canonicalContact.full_name,
                  contactEmail: legalContact.email,
                  contactPhone: legalContact.phone,
                  contactRole: invitationContactRole,
                  recordTitle: assetTitle || "Trust record",
                  sourceKind: "asset",
                  origin: typeof window !== "undefined" ? window.location.origin : null,
                });
                if (inviteResult.sent) trustInvitationSuccessCount += 1;
              } catch (error) {
                const message = error instanceof Error ? error.message : "Unknown error";
                trustInvitationWarning = trustInvitationWarning
                  ? `${trustInvitationWarning} ${legalContact.name || legalContact.email} invitation failed: ${message}.`
                  : `${legalContact.name || legalContact.email} was saved, but the invitation email could not be sent: ${message}.`;
              }
            }
          }
        }
        if (!editingId && recordId && statementPrefill?.documentId && sectionKey === "finances" && categoryKey === "bank") {
          // The owner confirmed the details: file the statement on the account it describes.
          const moved = await moveDocumentToAsset(supabase, { documentId: statementPrefill.documentId, ownerUserId: user.id, targetAssetId: recordId });
          statementMoveNote = !moved.ok
            ? "The statement stayed on the record you uploaded it to."
            : moved.removedOriginal
              ? "The statement has moved to this account."
              : "The statement is now on this account. A copy also stayed on the record you uploaded it to.";
        }
        pushBankSubmitTrace(`createAsset success: asset_id="${recordId}"`);
        mergeDevBankContextTrace({
          source: "UniversalRecordWorkspace.saveRecord",
          stage: "bank.save.create-asset-success",
          userId: user.id,
          createdAssetId: recordId,
          error: null,
          assetInsertReached: true,
        });
      } else if (editingId) {
        const updateResult = await supabase
          .from("records")
          .update(payload)
          .eq("id", editingId)
          .eq("owner_user_id", user.id)
          .select("id")
          .single();
        if (updateResult.error) {
          throw new Error(updateResult.error.message);
        }
        recordId = updateResult.data.id;
      } else {
        const insertResult = await supabase.from("records").insert(payload).select("id").single();
        if (insertResult.error) {
          throw new Error(insertResult.error.message);
        }
        recordId = insertResult.data.id;
      }
    } catch (error) {
      const message = toPlainSaveError(error instanceof Error ? error.message : "Unknown error");
      setSubmitError(message);
      setStatus(`Save failed: ${message}`);
      // A plan limit opens the Premium sheet in place (never a redirect; Not now keeps the form as it was).
      if (getPlanLimitRedirectHref(error) || isPlanLimitError(error)) {
        setSubmitError("You've reached the free plan's record limit. Your other records are safe.");
        setStatus("You've reached the free plan's record limit. Your other records are safe.");
        showPremiumSheet(isTypeLimitError(error) ? "type" : "records");
      }
      pushBankSubmitTrace(`createAsset error: ${message}`);
      mergeDevBankContextTrace({
        source: "UniversalRecordWorkspace.saveRecord",
        stage: "bank.save.error",
        userId: user.id,
        error: message,
        assetInsertReached: false,
      });
      setSaving(false);
      return;
    }

    let uploadWarning = "";
    if (recordId) {
      const hasContact =
        form.contact_name.trim() ||
        form.contact_email.trim() ||
        form.contact_role.trim() ||
        legalContactRows.length > 0 ||
        (isTrustedContacts && form.title.trim()) ||
        (isTrustedContacts && form.provider_name.trim());
      const managesLegacyRecordContacts =
        !usesCanonicalAssets
        && (
          isTrustedContacts
          || Boolean(legalLinkedContactDefinition)
          || contacts.some((item) => item.record_id === recordId)
          || Boolean(form.contact_name.trim() || form.contact_email.trim() || form.contact_role.trim())
        );
      if (managesLegacyRecordContacts) {
        const existingCanonicalContactId = resolveSavedCanonicalContactIdForSource(
          contacts.map((item) => ({
            sourceId: item.record_id,
            contactId: item.contact_id,
            createdAt: item.created_at,
          })),
          recordId,
        );
        try {
          await unlinkPeopleContactSource(supabase, {
            ownerUserId: user.id,
            sourceKind: "record",
            sourceId: recordId,
          });
          await replacePeopleRecordContactProjection(supabase, {
            ownerUserId: user.id,
            recordId,
            contact: null,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unknown error";
          setStatus(`Saved record, but contact unlink failed: ${message}`);
        }
        if (hasContact && legalLinkedContactDefinition && legalContactRows.length) {
          try {
            const projectionRows = [];
            for (const legalContact of legalContactRows) {
              const canonicalContact = await savePeopleContact(supabase, {
                ownerUserId: user.id,
                fullName: legalContact.name || "Linked contact",
                email: legalContact.email || null,
                phone: legalContact.phone || null,
                contactRole: legalContact.role || resolvedLegacyContactRole,
                relationship: legalContact.role || null,
                sourceType: "record_contact",
                link: {
                  sourceKind: "record",
                  sourceId: recordId,
                  sectionKey,
                  categoryKey,
                  label: legalLinkedContactDefinition.contactNameLabel,
                  role: legalContact.role || resolvedLegacyContactRole,
                },
              });
              projectionRows.push({
                record_id: recordId,
                owner_user_id: user.id,
                contact_id: canonicalContact.id,
                contact_name: canonicalContact.full_name,
                contact_email: canonicalContact.email ? canonicalContact.email.toLowerCase() : null,
                contact_role: canonicalContact.relationship ?? canonicalContact.contact_role,
                notes: form.notes.trim() || null,
              });
              if (isTrustsWorkspace && legalContact.email && SIMPLE_EMAIL_PATTERN.test(legalContact.email)) {
                try {
                  const invitationContactRole = legalContact.role || resolvedLegacyContactRole || "trustee";
                  const inviteResult = await sendTrustLinkedContactInvitation({
                    ownerUserId: user.id,
                    ownerEmail: user.email ?? null,
                    recordId,
                    contactId: canonicalContact.id,
                    contactName: canonicalContact.full_name,
                    contactEmail: legalContact.email,
                    contactPhone: legalContact.phone,
                    contactRole: invitationContactRole,
                    recordTitle: form.title.trim() || "Trust record",
                    sourceKind: "record",
                    origin: typeof window !== "undefined" ? window.location.origin : null,
                  });
                  if (inviteResult.sent) trustInvitationSuccessCount += 1;
                } catch (error) {
                  const message = error instanceof Error ? error.message : "Unknown error";
                  trustInvitationWarning = trustInvitationWarning
                    ? `${trustInvitationWarning} ${legalContact.name || legalContact.email} invitation failed: ${message}.`
                    : `${legalContact.name || legalContact.email} was saved, but the invitation email could not be sent: ${message}.`;
                }
              }
            }
            if (projectionRows.length) {
              const projectionInsert = await supabase.from("record_contacts").insert(projectionRows);
              if (projectionInsert.error) {
                throw new Error(projectionInsert.error.message);
              }
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : "Unknown error";
            setStatus(`Saved record, but linked contacts failed: ${message}`);
          }
        } else if (hasContact) {
          try {
            const canonicalContact = await savePeopleContact(supabase, {
              ownerUserId: user.id,
              existingContactId: existingCanonicalContactId,
              fullName: isTrustedContacts ? form.title.trim() || "Contact" : form.contact_name.trim() || "Contact",
              email: form.contact_email.trim() || null,
              phone: isTrustedContacts ? form.provider_name.trim() || null : null,
              contactRole: isTrustedContacts ? "next_of_kin" : resolvedLegacyContactRole,
              relationship: isTrustedContacts ? form.contact_role.trim() || null : null,
              sourceType: isTrustedContacts ? "next_of_kin" : "record_contact",
              link: {
                sourceKind: "record",
                sourceId: recordId,
                sectionKey,
                categoryKey,
                label: isTrustedContacts ? "Next of kin" : legalLinkedContactDefinition?.contactNameLabel ?? "Record contact",
                role: isTrustedContacts ? form.contact_role.trim() || null : resolvedLegacyContactRole,
              },
            });
            await replacePeopleRecordContactProjection(supabase, {
              ownerUserId: user.id,
              recordId,
              contact: canonicalContact,
              notes: form.notes.trim() || null,
            });
          } catch (error) {
            const message = error instanceof Error ? error.message : "Unknown error";
            setStatus(`Saved record, but contact failed: ${message}`);
          }
        }
      }

      if (pendingDocumentFiles.length) {
        for (const pendingDocumentFile of pendingDocumentFiles) {
          if (pendingDocumentFile === pendingPhotoFile) continue;
          const documentUpload = await uploadAttachmentAfterSave({
            userId: user.id,
            recordId,
            file: pendingDocumentFile,
          });
          if (!documentUpload.ok) {
            uploadWarning = uploadWarning
              ? `${uploadWarning} ${documentUpload.error}`
              : documentUpload.error;
          }
        }
      }

      if (pendingPhotoFile) {
        const photoUpload = await uploadAttachmentAfterSave({
          userId: user.id,
          recordId,
          file: pendingPhotoFile,
        });
        if (!photoUpload.ok) {
          uploadWarning = uploadWarning
            ? `${uploadWarning} ${photoUpload.error}`
            : photoUpload.error;
        }
      }
    }

    const savedMessage = editingId ? "Changes saved securely." : "Record added securely.";
    const trustInviteMessage = trustInvitationWarning
      ? trustInvitationWarning
      : trustInvitationSuccessCount > 0
        ? `${trustInvitationSuccessCount} Trust invitation${trustInvitationSuccessCount === 1 ? "" : "s"} sent.`
        : "";
    // An expiry date already in the past is pointed out, never refused: old documents are worth keeping.
    const expiredNote = isIdentityDocuments ? expiredOnSaveMessage(form.renewal_date || null) ?? "" : "";
    setStatus([savedMessage, statementMoveNote, uploadWarning, trustInviteMessage, expiredNote].filter(Boolean).join(" "));
    setStatementPrefill(null);
    setSavedConfirmation(editingId ? "Changes saved" : "Saved record");
    setSavedRecordId(recordId);
    pushBankSubmitTrace(`reload started: asset_id="${recordId ?? ""}"`);
    mergeDevBankContextTrace({
      source: "UniversalRecordWorkspace.saveRecord",
      stage: "bank.save.reload-started",
      userId: user.id,
      createdAssetId: recordId ?? null,
      error: null,
      assetInsertReached: true,
    });
    await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
      targetOwnerUserId: viewer.targetOwnerUserId,
      forceCanonicalRead,
      recordFilter,
      viewer,
    });
    clearAddRecordQueryFlag();
    if (recordId && writesCanonicalAsset) {
      pushBankSubmitTrace(`sync notified: section="${sectionKey}" category="${categoryKey}" asset_id="${recordId}"`);
      notifyCanonicalAssetMutation({
        assetId: recordId,
        sectionKey,
        categoryKey,
        source: "UniversalRecordWorkspace.saveRecord",
      });
      pushBankSubmitTrace("router.refresh triggered");
      router.refresh();
    }
    if (addPersonAfterSave && recordId && canShowLinkedPeople) {
      setSavedConfirmation("");
      resetFormState();
      router.push(`${recordHref(recordId)}&addPerson=1`);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      setSavedConfirmation("");
      resetFormState({ focusExistingRecords: true });
      if (useTiles && editingId && recordId) { setBankOpen(null); router.push(recordHref(recordId)); window.scrollTo({ top: 0 }); }
    }
    pushBankSubmitTrace(`reload completed: asset_id="${recordId ?? ""}"`);
    mergeDevBankContextTrace({
      source: "UniversalRecordWorkspace.saveRecord",
      stage: "bank.save.reload-complete",
      userId: user.id,
      createdAssetId: recordId ?? null,
      error: null,
      assetInsertReached: true,
    });
    setSaving(false);
  }

  function clearAddRecordQueryFlag() {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("add") !== "1") return;
    url.searchParams.delete("add");
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  }

  async function archiveRecord(recordId: string) {
    if (viewer.mode === "linked") {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    setArchivingFor(recordId);
    setStatus("");
    const user = await requireUser(router);
    if (!user) {
      setArchivingFor(null);
      return;
    }
    const result = writesCanonicalAsset
      ? await supabase
          .from("assets")
          .update({ status: "archived", archived_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq("id", recordId)
          .eq("owner_user_id", user.id)
          .is("deleted_at", null)
      : await supabase
          .from("records")
          .update({ status: "archived", archived_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq("id", recordId)
          .eq("owner_user_id", user.id);
    setArchivingFor(null);
    if (result.error) {
      setStatus(`Archive failed: ${result.error.message}`);
      return;
    }
    setStatus("Record archived. You can still find it here if needed.");
    await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
      targetOwnerUserId: viewer.targetOwnerUserId,
      forceCanonicalRead,
      recordFilter,
      viewer,
    });
  }

  async function deleteRecord(recordId: string) {
    if (viewer.mode === "linked") {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    // One clear question, then straight back to the list (owner report 17 Nov 2026: a second "Discard this
    // unsaved record?" appeared after deleting, and the deleted record stayed on screen).
    const deletingTitle = records.find((row) => row.id === recordId)?.title?.trim();
    // Recently deleted (owner approved 30 days, 18 Nov 2026): kept for 30 days, then removed for good.
    const user = await requireUser(router);
    if (!user) return;
    let accessNextFor = "";
    let removeAfterDelete: string[] = [];
    // People linked to this record (owner, 29 Nov 2026): decide for each one first, a new role on another record or
    // keep them in People without this role, so nobody is left as a contact with no purpose by accident.
    const linkedRecordType = writesCanonicalAsset ? "asset" : "record";
    const linked = await loadRecordLinkedPeople(supabase, user.id, linkedRecordType, recordId).catch(() => null);
    if (linked?.links.length) {
      const targets = await loadVaultRoleTargets(supabase, user.id, recordId);
      const facts = await loadPeopleFactsForDelete(supabase, user.id, linked.links.map((link) => link.person_id), recordId, targets);
      const decisions = await linkedPeopleDeleteDialog({
        recordTitle: deletingTitle || "this record",
        people: linked.links.map((link) => {
          const person = linked.contacts.find((contact) => contact.id === link.person_id) as { full_name?: string | null; relationship?: string | null; contact_role?: string | null; linked_user_id?: string | null; invite_status?: string | null } | undefined;
          const fact = facts[link.person_id];
          return {
            linkId: link.id,
            personId: link.person_id,
            name: String(person?.full_name ?? "This person"),
            role: link.role === "Other" ? String(link.role_other_text ?? "Other") : link.role,
            relationship: person?.relationship ?? null,
            contactRole: person?.contact_role ?? null,
            otherRoles: fact?.otherRoles ?? [],
            connected: Boolean(person?.linked_user_id) || person?.invite_status === "accepted",
            canSeeVault: Boolean(fact?.canSeeVault),
            removeBlockedReason: fact?.removeBlockedReason ?? null,
          };
        }),
        targets,
        kindLabel: categoryKey === "wills" ? "will" : categoryKey === "power-of-attorney" ? "power of attorney" : "record",
      });
      if (!decisions) return;
      accessNextFor = decisions.find((decision) => decision.action !== "remove" && decision.thenAccess)?.personId ?? "";
      removeAfterDelete = decisions.filter((decision) => decision.action === "remove").map((decision) => decision.personId);
      try {
        for (const decision of decisions) {
          if (decision.action === "move") {
            await saveRecordLinkedPerson(supabase, { ownerUserId: user.id, recordType: decision.targetRecordType, recordId: decision.targetRecordId, existingPersonId: decision.personId, role: decision.role });
          }
          if (decision.action === "keep") {
            // Same update as People › relationship: it never gives access.
            const update = await supabase.from("contacts").update({ contact_role: decision.contactRole, ...(decision.relationship ? { relationship: decision.relationship } : {}), updated_at: new Date().toISOString() })
              .eq("owner_user_id", user.id).eq("id", decision.personId);
            if (update.error) throw new Error(update.error.message);
          }
          // Assets are soft-deleted, so end the role here; records' roles end as they move to Recently deleted.
          if (linkedRecordType === "asset") await unlinkRecordLinkedPerson(supabase, { ownerUserId: user.id, recordType: "asset", recordId, linkId: decision.linkId });
        }
      } catch (error) {
        stopSaveForValidation(`Nothing was deleted: ${error instanceof Error ? error.message : "a role couldn't be moved"}.`);
        return;
      }
    } else {
      const confirmed = await confirmDialog({ title: `Delete ${deletingTitle ? `“${deletingTitle}”` : "this record"}?`, body: "You can restore it, with its documents, from Settings › Recently deleted for 30 days.", confirmLabel: "Delete", tone: "danger" });
      if (!confirmed) return;
    }

    // Stored files are kept while the record is in Recently deleted; the daily job removes them after 30 days.
    const result = writesCanonicalAsset
      ? await supabase
          .from("assets")
          .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq("id", recordId)
          .eq("owner_user_id", user.id)
          .is("deleted_at", null)
      : await binRecord(supabase, user.id, recordId).then((binned) => ({ error: binned.ok ? null : { message: binned.message } }));
    if (result.error) {
      // Shown next to the buttons too, so a failed delete from the edit form isn't hidden behind it (owner report
      // 28 Nov 2026: Delete appeared to do nothing).
      stopSaveForValidation(`It wasn't deleted: ${result.error.message}. Please try again, or tell us if it keeps happening.`);
      return;
    }
    try {
      if ((usesCanonicalAssets && isCanonicalExecutor) || canonicalLegalDocumentCategorySlug) {
        await unlinkPeopleContactSource(supabase, {
          ownerUserId: user.id,
          sourceKind: "asset",
          sourceId: recordId,
        });
      }
      if (!usesCanonicalAssets && (isTrustedContacts || contacts.some((item) => item.record_id === recordId))) {
        await unlinkPeopleContactSource(supabase, {
          ownerUserId: user.id,
          sourceKind: "record",
          sourceId: recordId,
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      setStatus(`Record deleted, but contact link cleanup failed: ${message}`);
    }
    // People the owner chose to remove completely go after the record (their roles on it have ended by then).
    const notRemoved: string[] = [];
    for (const personId of [...new Set(removeAfterDelete)]) {
      try {
        await removePeopleContact(supabase, { ownerUserId: user.id, contactId: personId });
      } catch {
        notRemoved.push(personId);
      }
    }
    setRecords((current) => current.filter((row) => row.id !== recordId));
    if (notRemoved.length) {
      setStatus(`Deleted${deletingTitle ? ` “${deletingTitle}”` : ""}, but ${notRemoved.length === 1 ? "1 person" : `${notRemoved.length} people`} couldn't be removed from People. You can remove them from People.`);
    }
    if (editingId === recordId) {
      // Already confirmed: close the form without asking about unsaved changes.
      clearAddRecordQueryFlag();
      resetFormState();
    }
    if (!notRemoved.length) setStatus(deletingTitle ? `Deleted “${deletingTitle}”. You can restore it from Settings › Recently deleted for 30 days.` : "Record deleted. You can restore it from Settings › Recently deleted for 30 days.");
    // "Choose what they can see next": straight to that person's Vault access, where access is only ever granted
    // by the owner's explicit choice.
    if (accessNextFor) {
      router.push(`/people-access?view=people&contact=${encodeURIComponent(accessNextFor)}&access=1`);
      return;
    }
    // Leave the deleted record's page (?asset=, ?record=, ?edit=) for the list.
    if (selectedWorkspaceRecordId === recordId || searchParams.get("edit") === recordId) router.replace(pathname);
    await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
      targetOwnerUserId: viewer.targetOwnerUserId,
      forceCanonicalRead,
      recordFilter,
      viewer,
    });
  }

  async function uploadAttachment(recordId: string, file: File, kind: "document" | "photo") {
    if (!canEditWorkspaceRow(recordId)) {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    const validation = validateUploadFile(file, {
      allowedMimeTypes: kind === "photo" ? IMAGE_UPLOAD_MIME_TYPES : DOCUMENT_UPLOAD_MIME_TYPES,
      maxBytes: 15 * 1024 * 1024,
    });
    if (!validation.ok) {
      const allowed = kind === "photo" ? "JPG, PNG" : "PDF, DOCX, XLSX, CSV, JPG, PNG";
      setStatus(`${validation.error}. Allowed: ${allowed} up to 15MB.`);
      return;
    }

    const user = await requireUser(router);
    if (!user) return;

    setUploadingFor(recordId);
    setStatus("");
    const assetContext = await resolveCanonicalAssetDocumentContext(supabase, {
      assetId: recordId,
      ownerUserId: user.id,
    });
    const parentLabel = assetContext ? getCanonicalAssetDocumentParentLabel(assetContext) : "this record";
    setStatus(kind === "photo" ? `Uploading photo to ${parentLabel}...` : `Uploading document to ${parentLabel}...`);
    const metadataResult = assetContext
      ? await createCanonicalAssetDocument(supabase, {
          context: assetContext,
          file,
          kind,
        })
      : await createLegacyRecordAttachment({
          userId: user.id,
          recordId,
          file,
          kind,
        });
    setUploadingFor(null);
    if (!metadataResult.ok) {
      setStatus(metadataResult.error);
      return;
    }

    setStatus(kind === "photo" ? `Photo uploaded securely to ${parentLabel}.` : `Document uploaded securely to ${parentLabel}.`);
    if (assetContext && "documentId" in metadataResult) void startDocumentExtraction(String(metadataResult.documentId ?? ""), assetContext.assetId);
    await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
      targetOwnerUserId: viewer.targetOwnerUserId,
      forceCanonicalRead,
      recordFilter,
      viewer,
    });
  }

  async function removeAttachment(item: RecordAttachment) {
    if (viewer.mode === "linked") {
      setStatus("Linked users cannot remove owner attachments. Document contribution must preserve the original.");
      return;
    }
    if (!canEditWorkspaceRow(item.record_id)) {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    const confirmed = await confirmDialog({ title: `Remove “${item.file_name}”?`, body: "The document is removed from this record.", confirmLabel: "Remove", tone: "danger" });
    if (!confirmed) return;
    const user = await requireUser(router);
    if (!user) return;

    const storageResult = await supabase.storage.from(item.storage_bucket).remove([item.storage_path]);
    if (storageResult.error) {
      setStatus(`Could not remove file from storage: ${storageResult.error.message}`);
      return;
    }

    const deleteResult =
      item.source_table === "documents"
        ? await supabase
            .from("documents")
            .delete()
            .eq("id", item.id)
            .eq("owner_user_id", user.id)
        : await supabase
            .from("attachments")
            .delete()
            .eq("id", item.id)
            .eq("owner_user_id", user.id);
    if (deleteResult.error) {
      setStatus(`File removed, but metadata delete failed: ${deleteResult.error.message}`);
      return;
    }
    setStatus("Attachment removed.");
    await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
      targetOwnerUserId: viewer.targetOwnerUserId,
      forceCanonicalRead,
      recordFilter,
      viewer,
    });
  }

  async function replaceAttachment(item: RecordAttachment, file: File) {
    if (viewer.mode === "linked") {
      setStatus("Linked users cannot replace owner attachments. Upload a new contribution when that permission is available.");
      return;
    }
    if (!canEditWorkspaceRow(item.record_id)) {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    const kind = file.type.toLowerCase().startsWith("image/") ? "photo" : "document";
    const validation = validateUploadFile(file, {
      allowedMimeTypes: kind === "photo" ? IMAGE_UPLOAD_MIME_TYPES : DOCUMENT_UPLOAD_MIME_TYPES,
      maxBytes: 15 * 1024 * 1024,
    });
    if (!validation.ok) {
      setStatus(`${validation.error}. Allowed: PDF, DOCX, XLSX, CSV, JPG, PNG up to 15MB.`);
      return;
    }

    const user = await requireUser(router);
    if (!user) return;
    const assetContext = await resolveCanonicalAssetDocumentContext(supabase, {
      assetId: item.record_id,
      ownerUserId: user.id,
    });

    setUploadingFor(item.record_id);
    const replacement = assetContext
      ? await createCanonicalAssetDocument(supabase, {
          context: assetContext,
          file,
          kind,
        })
      : await createLegacyRecordAttachment({
          userId: user.id,
          recordId: item.record_id,
          file,
          kind,
        });
    if (!replacement.ok) {
      setUploadingFor(null);
      setStatus(replacement.error);
      return;
    }

    if (assetContext && "documentId" in replacement) void startDocumentExtraction(String(replacement.documentId ?? ""), assetContext.assetId);
    await supabase.storage.from(item.storage_bucket).remove([item.storage_path]);
    const deleteResult =
      item.source_table === "documents"
        ? await supabase
            .from("documents")
            .delete()
            .eq("id", item.id)
            .eq("owner_user_id", user.id)
        : await supabase
            .from("attachments")
            .delete()
            .eq("id", item.id)
            .eq("owner_user_id", user.id);
    setUploadingFor(null);
    if (deleteResult.error) {
      setStatus(`Replacement uploaded, but old attachment delete failed: ${deleteResult.error.message}`);
      await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
        targetOwnerUserId: viewer.targetOwnerUserId,
        forceCanonicalRead,
        recordFilter,
        viewer,
      });
      return;
    }

    setStatus(`Attachment replaced with ${file.name}.`);
    await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
      targetOwnerUserId: viewer.targetOwnerUserId,
      forceCanonicalRead,
      recordFilter,
      viewer,
    });
  }

  async function renameAttachment(item: RecordAttachment, title: string) {
    if (item.source_table !== "documents" || !canEditWorkspaceRow(item.record_id)) return false;
    const user = await requireUser(router);
    if (!user) return false;
    const result = await renameCanonicalAssetDocument(supabase, {
      documentId: item.id,
      ownerUserId: user.id,
      originalFileName: item.file_name,
      displayTitle: title,
    });
    if (!result.ok) {
      setStatus(`Could not save document title: ${result.error}`);
      return false;
    }
    await reloadWorkspace(router, sectionKey, categoryKey, setRecords, setAttachments, setContacts, setStatus, {
      targetOwnerUserId: viewer.targetOwnerUserId,
      forceCanonicalRead,
      recordFilter,
      viewer,
    });
    setStatus("Document title saved.");
    return true;
  }

  async function downloadAttachment(item: RecordAttachment) {
    const signedUrl = await getAttachmentSignedUrl(item, 120);
    if (!signedUrl) {
      setStatus(`Could not download ${item.file_name || "this file"}.`);
      return;
    }

    try {
      const response = await fetch(signedUrl);
      if (!response.ok) {
        setStatus(`Could not download file: ${response.status} ${response.statusText}`);
        return;
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = item.file_name || "document";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    } catch (error) {
      setStatus(`Could not download file: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }

  async function printAttachment(item: RecordAttachment) {
    if (!isPrintableDocumentMimeType(item.mime_type)) {
      setStatus("Print is available for PDF and image files only.");
      return;
    }

    const signedUrl = await getAttachmentSignedUrl(item, 120);
    if (!signedUrl) {
      setStatus(`Could not print ${item.file_name || "this file"}.`);
      return;
    }

    try {
      const response = await fetch(signedUrl);
      if (!response.ok) {
        setStatus(`Could not prepare file for print: ${response.status} ${response.statusText}`);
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
      printFrame.src = objectUrl;
      printFrame.onload = () => {
        try {
          printFrame.contentWindow?.focus();
          printFrame.contentWindow?.print();
        } finally {
          setTimeout(() => {
            printFrame.remove();
            URL.revokeObjectURL(objectUrl);
          }, 30_000);
        }
      };
      document.body.appendChild(printFrame);
    } catch (error) {
      setStatus(`Could not print file: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }

  const renderRow = (row: UniversalRecordRow, detailMode = false) => {
    const canonicalBankAsset =
      isBankCategory
        ? normalizeBankAssetRow({
            title: row.title,
            provider_name: row.provider_name,
            provider_key: row.provider_key,
            currency_code: row.currency_code,
            value_minor: row.value_minor,
            metadata: row.metadata,
          })
        : null;
    const bankProviderName = canonicalBankAsset?.provider_name || canonicalBankAsset?.title || "Unnamed bank account";
    const bankAccountTypeLabel = canonicalBankAsset
      ? canonicalBankAsset.account_type === "other_bank_account" && canonicalBankAsset.account_type_other
        ? canonicalBankAsset.account_type_other
        : formatBankAccountType(canonicalBankAsset.account_type)
      : "";
    const providerInput =
      (isBankCategory ? bankProviderName : null) ??
      row.provider_name ??
      row.provider_key ??
      row.title ??
      String(
        (categoryKey === "bank"
          ? row.metadata?.provider_name ?? row.metadata?.institution_name ?? row.metadata?.bank_name
          : categoryKey === "investments"
            ? row.metadata?.investment_provider
            : categoryKey === "pensions"
              ? row.metadata?.pension_provider
              : categoryKey === "insurance"
                ? row.metadata?.insurer_name
                : categoryKey === "debts"
                  ? row.metadata?.creditor_name
                  : categoryKey === DIRECT_DEBIT_CATEGORY
                    ? row.metadata?.payment_payee
                    : categoryKey === CARDS_CATEGORY
                      ? row.metadata?.card_provider ?? row.metadata?.creditor_name
                      : "") ?? "",
      );
    const provider =
      findProviderByKey(row.provider_key, catalog) ??
      detectProvider(providerInput, catalog);
    // Banks show the bank's name; the account type sits on the line below (owner, 8 Dec 2026). Older titles
    // were saved as "Barclays — Savings account", so the type is dropped from those here too.
    const rawRecordTitle = String(row.title ?? "").trim();
    const primaryRecordTitle = (isBankCategory ? (String(row.provider_name ?? "").trim() || rawRecordTitle.split(" — ")[0].trim()) : rawRecordTitle) || "Untitled record";
    const canonicalPropertyAsset =
      isCanonicalProperty
        ? readCanonicalPropertyAsset({
            title: row.title,
            currency_code: row.currency_code,
            value_minor: row.value_minor,
            metadata: row.metadata,
          })
        : null;
    const canonicalBusinessAsset =
      isCanonicalBusiness
        ? readCanonicalBusinessAsset({
            title: row.title,
            currency_code: row.currency_code,
            value_minor: row.value_minor,
            metadata: row.metadata,
          })
        : null;
    const canonicalBeneficiaryAsset =
      isCanonicalBeneficiary
        ? readCanonicalBeneficiaryAsset({
            title: row.title,
            metadata: row.metadata,
          })
        : null;
    const canonicalExecutorAsset =
      isCanonicalExecutor
        ? readCanonicalExecutorAsset({
            title: row.title,
            metadata: row.metadata,
          })
        : null;
    const canonicalTaskAsset =
      isCanonicalTask
        ? readCanonicalTaskAsset({
            title: row.title,
            metadata: row.metadata,
          })
        : null;
    const canonicalDigitalAsset =
      isCanonicalDigital
        ? readCanonicalDigitalAsset({
            title: row.title,
            currency_code: row.currency_code,
            value_minor: row.value_minor,
            metadata: row.metadata,
          })
        : null;
    const rowAttachments = attachments.filter((item) => item.record_id === row.id);
    const attachmentGalleryItems = rowAttachments.map((item) => ({
      id: item.id,
      fileName: item.display_title || item.file_name,
      originalFileName: item.file_name,
      mimeType: item.mime_type,
      createdAt: item.created_at,
      thumbnailUrl: isImageAttachment(item) ? photoPreviews[row.id] ?? "" : "",
      metaLabel: item.parent_label || "",
      attachment: item,
    }));

    const rowContacts = contacts.filter((item) => item.record_id === row.id);
    const primaryContact = rowContacts[0] ?? null;
    const isOpen = detailMode;
    const categoryKeyFromRow = String(row.metadata?.category ?? "");
    const categoryLabel =
      isPossessions && categoryKeyFromRow
        ? optionLabel(personalPossessionCategories, categoryKeyFromRow, categoryKeyFromRow)
        : null;
    const linkedContactsTable =
      rowContacts.length > 0 ? (
        <div className="lf-linked-contact-table-wrap" aria-label="Linked contacts for this record">
          <table className="lf-linked-contact-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">Invite status</th>
                <th scope="col">Identity</th>
                <th scope="col" className="lf-linked-contact-actions-heading">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rowContacts.map((item) => {
                const inviteState = getRecordContactInviteState(item);
                const identityState = getRecordContactIdentityState(item);
                const isEditingContact = editingLinkedContactId === item.id;
                const draft = linkedContactDrafts[item.id] ?? buildLinkedContactEditDraft(item, defaultLegalContactRole);
                const contactLabel = item.contact_name || "Linked contact";
                const role = item.relationship || item.contact_role || defaultLegalContactRole;
                return (
                  <Fragment key={item.id}>
                    <tr>
                      <td>
                        {item.contact_id ? (
                          <Link href={buildContactsWorkspaceHref(item.contact_id)} style={linkedContactLinkStyle}>
                            {contactLabel}
                          </Link>
                        ) : (
                          contactLabel
                        )}
                      </td>
                      <td>{formatLinkedContactRole(role || "Role not set")}</td>
                      <td>
                        <span className={`lf-record-contact-status is-${inviteState}`}>
                          <StatusIconForContact state={inviteState} />
                          {getRecordContactInviteLabel(inviteState)}
                        </span>
                      </td>
                      <td>
                        <span className={`lf-record-vault-status is-${identityState.state}`}>
                          <Icon name="verified_user" size={13} />
                          {identityState.label}
                        </span>
                      </td>
                      <td>
                        <div className="lf-linked-contact-row-actions" aria-label={`Actions for ${contactLabel}`}>
                          {item.contact_id ? (
                            <Link href={buildContactsWorkspaceHref(item.contact_id)} className="lf-icon-only-link" aria-label={`View ${contactLabel}`}>
                              <Icon name="visibility" size={16} />
                            </Link>
                          ) : null}
                          {canEditWorkspaceRow(row.id) ? (
                            <>
                              <button type="button" className="lf-icon-only-button" onClick={() => startLinkedContactEdit(item)} aria-label={`Edit ${contactLabel}`}>
                                <Icon name="edit" size={16} />
                              </button>
                              <button type="button" className="lf-icon-only-button is-danger" disabled={saving} onClick={() => void removeLinkedContactFromRecord(item)} aria-label={`Delete ${contactLabel} from this record`}>
                                <Icon name="delete" size={16} />
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                    {isEditingContact ? (
                      <tr>
                        <td colSpan={5}>
                          <div className="lf-linked-contact-edit-grid">
                            <FieldInput
                              label="Full name"
                              value={draft.fullName}
                              onChange={(value) => updateLinkedContactDraft(item.id, "fullName", value)}
                            />
                            <FieldInput
                              label="Email"
                              type="email"
                              value={draft.email}
                              onChange={(value) => updateLinkedContactDraft(item.id, "email", value)}
                            />
                            <FieldInput
                              label="Telephone number"
                              type="tel"
                              value={draft.phone}
                              onChange={(value) => updateLinkedContactDraft(item.id, "phone", value)}
                            />
                            <FieldSelect
                              label={legalLinkedContactDefinition?.contactRoleLabel ?? "Role"}
                              value={draft.role}
                              options={legalLinkedContactDefinition?.roleOptions ?? [{ value: draft.role, label: formatLinkedContactRole(draft.role || "Role") }]}
                              onChange={(value) => updateLinkedContactDraft(item.id, "role", value)}
                            />
                            <div className="lf-linked-contact-readonly-status">
                              <span className={`lf-record-contact-status is-${inviteState}`}>
                                <StatusIconForContact state={inviteState} />
                                {getRecordContactInviteLabel(inviteState)}
                              </span>
                              <span className={`lf-record-vault-status is-${identityState.state}`}>
                                <Icon name="verified_user" size={13} />
                                {identityState.label}
                              </span>
                            </div>
                            {linkedContactErrors[item.id] ? (
                              <div className="lf-linked-contact-error" role="alert">
                                {linkedContactErrors[item.id]}
                              </div>
                            ) : null}
                            <div className="lf-linked-contact-edit-actions">
                              <button type="button" style={ghostBtn} onClick={() => cancelLinkedContactEdit(item.id)}>
                                <Icon name="close" size={15} />
                                Cancel
                              </button>
                              <button type="button" style={primaryBtn} disabled={saving} onClick={() => void saveLinkedContactDetails(item)}>
                                <Icon name="save" size={15} />
                                {saving ? "Saving..." : "Save changes"}
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null;

    const previewUrl = photoPreviews[row.id];
    const thumbFailed = failedThumbs[row.id] === true;
    const recordType = isBankCategory
      ? bankAccountTypeLabel || "Bank account"
      : isFinanceSection && categoryKey === "investments"
        ? getCategoryTypeLabel("finances", "investments", row.metadata?.investment_type ?? "Investment")
        : isFinanceSection && categoryKey === "pensions"
          ? getCategoryTypeLabel("finances", "pensions", row.metadata?.pension_type ?? "Pension")
          : isFinanceSection && categoryKey === "insurance"
            ? getCategoryTypeLabel("finances", "insurance", row.metadata?.policy_type ?? "Insurance")
            : isFinanceSection && categoryKey === "debts"
              ? getCategoryTypeLabel("finances", "debts", row.metadata?.debt_type ?? "Debt")
            : isDirectDebits
              ? paymentOptionLabel(PAYMENT_METHOD_OPTIONS, row.metadata?.payment_method) ?? "Payment"
            : isCards
              ? [cardTypeLabel(resolveCardType(row)) ?? "Card", cleanLast4(row.metadata?.card_last4) ? `ending ${cleanLast4(row.metadata?.card_last4)}` : null].filter(Boolean).join(" · ")
      : isCanonicalProperty
        ? propertyListLine(canonicalPropertyAsset, row.title) || "Property"
        : isCanonicalBusiness
          ? canonicalBusinessAsset?.business_type || "Business interest"
          : isCanonicalDigital
            ? digitalTypeLabel(canonicalDigitalAsset?.digital_asset_type) || "Digital record"
            : categoryLabel || title;
    // A social media profile has no money value: no "£0.00" (owner, 28 Nov 2026).
    const isSocialProfileRow = isCanonicalDigital && canonicalDigitalAsset?.digital_asset_type === "social_media";
    const hasRecordedValue = !isSocialProfileRow && row.value_minor != null && (row.value_minor !== 0 || ["current_balance", "balance", "value_major", "estimated_value", "outstanding_balance", "cover_amount"].some((key) => {
      const value = row.metadata?.[key];
      return value !== null && value !== undefined && value !== "";
    }));
    const showListValue = viewer.mode !== "linked" && !isNarrativeDocumentWorkspace && !isTrustedContacts && hasRecordedValue;
    // Money owed (loans, mortgages, credit card balances) reads "−£12,000 owed" in the owed colour (27 Nov 2026).
    const isOwedRow = (isFinanceSection && ["debts", "debt", "loans-liabilities"].includes(String(row.category_key ?? categoryKey))) || (isCards && resolveCardType(row) === "credit_card");
    const rowCurrency = (row.currency_code ?? "GBP").toUpperCase();
    const rowAmount = (major: number) => isOwedRow ? <span className="lf-amount-owed">{formatOwed(major, rowCurrency, { whole: false })}</span> : formatCurrency(major, rowCurrency);
    const valueAsOf = canonicalBankAsset?.valuation_date || canonicalPropertyAsset?.valuation_date || canonicalBusinessAsset?.valuation_date || canonicalDigitalAsset?.valuation_date || String(row.metadata?.valuation_date ?? "");
    // Bank account page (owner, 9 Dec 2026): a short summary with action rows; each action is its own view and the
    // back link returns to the summary. Other record types keep the full page for now.
    const bankView = useTiles && detailMode ? "summary" : null;
    const peopleRequested = selectedWorkspaceRecordId === row.id && searchParams.get("addPerson") === "1";
    const show = (part: "summary" | "documents" | "cards" | "payments" | "loans" | "people" | "history") => !bankView || part === "summary" || bankOpen === part || (part === "people" && peopleRequested && bankOpen === null);
    const bankCards = bankView ? accountCards.filter((item) => (item.metadata as Record<string, unknown> | null)?.card_bank_id === linkRef("asset", row.id)).length : 0;
    const bankPayments = bankView ? accountPayments.filter((item) => (item.metadata as Record<string, unknown> | null)?.payment_from_id === linkRef("asset", row.id)).length : 0;
    const bankSection = (key: string, icon: string, label: string, note: string) => bankView ? (
      <button type="button" className={`lf-bank-section${bankOpen === key ? " is-open" : ""}`} aria-expanded={bankOpen === key} aria-controls={`bank-${key}-${row.id}`} onClick={() => setBankOpen(bankOpen === key ? null : key)}>
        <Icon name={icon} size={22} /><span>{label}<small>{note}</small></span><Icon name="expand_more" size={22} />
      </button>
    ) : null;
    return (
      <article key={row.id} className={`lf-record-card lf-v52-record-entry${detailMode ? " is-open lf-v52-detail-view" : ""}${detailMode && isFinanceSection ? " lf-v52-finance-detail" : ""}`} data-record-id={row.id} data-occupancy={isCanonicalProperty ? occupancyTone(canonicalPropertyAsset?.occupancy_status) : undefined}>
        {useTiles && !detailMode ? (() => {
          const pinned = (tilePrefs?.pinnedRecords?.[tileKey] ?? []).includes(row.id);
          const position = activeRecords.findIndex((item) => item.id === row.id);
          const canArrange = viewer.mode !== "linked" && row.status === "active";
          const reference = isBankCategory ? lastFour(canonicalBankAsset?.account_number)
            : isFinanceSection ? lastFour(row.metadata?.policy_number ?? row.metadata?.account_number ?? row.metadata?.reference_number ?? row.metadata?.card_last4 ?? "")
            : "";
          // Keep the cross-links visible on the card: what a loan is secured on, which account pays a
          // direct debit, which account a card belongs to (owner, 9 Dec 2026).
          const linked = categoryKey === "debts" ? linkedPropertyLabel(row.metadata ?? {}, paymentLinkOptions)
            : isDirectDebits ? linkedOptionLabel(row.metadata?.payment_from_id, paymentLinkOptions.from)
            : isCards ? linkedOptionLabel(row.metadata?.card_bank_id, paymentLinkOptions.from)
            : isCanonicalProperty ? (() => { const n = propertyLoans.filter((loan) => (loan.metadata as Record<string, unknown> | null)?.debt_property_id === linkRef("asset", row.id)).length; return n ? `${n === 1 ? "Mortgage" : `${n} mortgages or loans`} linked` : null; })()
            : null;
          const linkedText = linked ? (categoryKey === "debts" ? `on ${linked}` : isDirectDebits ? `from ${linked}` : isCards ? `${linked} account` : linked) : null;
          return (
            <div className="lf-asset-tile" data-tile-id={row.id}>
              <button type="button" className="lf-asset-tile-main" onClick={() => router.push(recordHref(row.id))} aria-label={`${primaryRecordTitle}, ${recordType}${showListValue ? `, ${formatCurrency(toMajorUnits(row.value_minor), rowCurrency)}` : ""}. Open`}>
                <span className="lf-asset-tile-logo">{isPossessions && previewUrl && !thumbFailed
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={previewUrl} alt="" onError={() => setFailedThumbs((prev) => ({ ...prev, [row.id]: true }))} />
                  : <ProviderBadge provider={provider} fallbackLabel={isBankCategory ? row.title ?? bankProviderName : row.provider_name ?? row.title ?? "Record"} categoryKey={isPossessions ? categoryKeyFromRow : categoryKey} />}</span>
                <span className="lf-asset-tile-type">{recordType}</span>
                <span className="lf-asset-tile-ref">{[primaryRecordTitle, reference].filter(Boolean).join("  ·  ")}</span>
                {linkedText ? <span className="lf-asset-tile-link"><Icon name={categoryKey === "debts" || isCanonicalProperty ? "home" : "account_balance"} size={14} />{linkedText}</span> : null}
                <span className="lf-asset-tile-foot">
                  <small>Updated {formatDate(row.updated_at)}</small>
                  {showListValue ? (() => {
                    // Like a banking app: pounds large, pence small (owner's HSBC example, 9 Dec 2026).
                    const text = formatCurrency(toMajorUnits(row.value_minor), rowCurrency);
                    const dot = text.lastIndexOf(".");
                    return isOwedRow || dot < 0
                      ? <strong className="lf-asset-tile-value">{rowAmount(toMajorUnits(row.value_minor))}</strong>
                      : <strong className="lf-asset-tile-value">{text.slice(0, dot)}<span className="lf-asset-tile-pence">{text.slice(dot)}</span></strong>;
                  })() : null}
                </span>
              </button>
              {canArrange ? (
                <div className="lf-asset-tile-tools">
                  <button type="button" className={`lf-asset-tile-star${pinned ? " is-on" : ""}`} aria-pressed={pinned} aria-label={pinned ? `Unpin ${primaryRecordTitle} from the top` : `Pin ${primaryRecordTitle} to the top`} onClick={() => void saveTileChange({ pinned: togglePin(tilePrefs?.pinnedRecords?.[tileKey] ?? [], row.id) })}>
                    <Icon name="star" size={22} filled={pinned} />
                  </button>
                  <button type="button" className="lf-asset-tile-more" aria-haspopup="menu" aria-expanded={tileMenuFor === row.id} aria-label={`More for ${primaryRecordTitle}`} onClick={() => setTileMenuFor(tileMenuFor === row.id ? null : row.id)}>
                    <Icon name="more_vert" size={22} />
                  </button>
                </div>
              ) : null}
              {tileMenuFor === row.id ? (
                <div className="lf-asset-tile-menu" role="menu" aria-label={`${primaryRecordTitle} actions`}>
                  {/* Edit opens the edit form over the list; saving or cancelling comes straight back to the list (owner, 9 Dec 2026). */}
                  <button type="button" role="menuitem" onClick={() => { setTileMenuFor(null); startEdit(row); }}><Icon name="edit" size={20} /> Edit</button>
                  {/* Add document opens the file picker at once and stays on the list. */}
                  <label role="menuitem" className="lf-asset-tile-menu-file"><Icon name="note_add" size={20} /> Add document<input type="file" accept={DOCUMENT_UPLOAD_ACCEPT} multiple onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; setTileMenuFor(null); files.forEach((file) => void uploadAttachment(row.id, file, "document")); }} /></label>
                  <button type="button" role="menuitem" disabled={position <= 0} onClick={() => { setTileMenuFor(null); moveTileBy(row.id, -position); }}><Icon name="vertical_align_top" size={20} /> Move to the top</button>
                  <button type="button" role="menuitem" disabled={position <= 0} onClick={() => { setTileMenuFor(null); moveTileBy(row.id, -1); }}><Icon name="arrow_upward" size={20} /> Move up</button>
                  <button type="button" role="menuitem" disabled={position < 0 || position >= activeRecords.length - 1} onClick={() => { setTileMenuFor(null); moveTileBy(row.id, 1); }}><Icon name="arrow_downward" size={20} /> Move down</button>
                  <button type="button" role="menuitem" className="is-danger" onClick={() => { setTileMenuFor(null); void deleteRecord(row.id); }}><Icon name="delete" size={20} /> {isBankCategory ? "Delete account" : "Delete"}</button>
                </div>
              ) : null}
            </div>
          );
        })() : null}
        <button
          type="button"
          className="lf-v52-record-summary"
          hidden={useTiles && !detailMode}
          onClick={() => router.push(recordHref(row.id))}
        >
          {isPossessions && previewUrl && !thumbFailed ? (
            // A possession's own photo is its icon (owner, 30 Nov 2026).
            // eslint-disable-next-line @next/next/no-img-element
            <img className="lf-possession-thumb" src={previewUrl} alt="" onError={() => setFailedThumbs((prev) => ({ ...prev, [row.id]: true }))} />
          ) : (
          <ProviderBadge
            provider={provider}
            fallbackLabel={isBankCategory ? row.title ?? bankProviderName : row.provider_name ?? row.title ?? "Record"}
            categoryKey={isPossessions ? categoryKeyFromRow : categoryKey}
          />
          )}
          <span className="lf-v52-record-summary-identity">
            <strong>{primaryRecordTitle}</strong>
            <small>{recordType}</small>
            <small className="lf-v52-record-summary-mobile-date">Updated {formatDate(row.updated_at)}</small>
          </span>
          <span className="lf-v52-record-summary-date">{formatDate(row.updated_at)}</span>
          {showListValue ? <span className="lf-v52-record-summary-value">{rowAmount(toMajorUnits(row.value_minor))}</span> : null}
          <Icon name="chevron_right" size={20} />
        </button>
        {isOpen ? <div id={`record-detail-${row.id}`} className="lf-v52-record-expanded">
        {!detailMode ? <div className="lf-v52-record-expanded-intro" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 16, alignItems: "flex-start" }}>
          <div style={{ display: "flex", gap: 14, alignItems: "flex-start", minWidth: 0 }}>
            {previewUrl && !thumbFailed ? (
              <div style={thumbWrapStyle}>
                <Image
                  src={previewUrl}
                  alt={row.title ? `${row.title} photo` : "Possession photo"}
                  width={44}
                  height={44}
                  unoptimized
                  style={{ objectFit: "cover", width: "100%", height: "100%" }}
                  onError={() => {
                    setFailedThumbs((prev) => ({ ...prev, [row.id]: true }));
                  }}
                />
              </div>
            ) : (
              <ProviderBadge
                provider={provider}
                fallbackLabel={isBankCategory ? row.title ?? bankProviderName : row.provider_name ?? row.title ?? "Record"}
                categoryKey={isPossessions ? categoryKeyFromRow : isFinanceSection ? categoryKey : undefined}
              />
            )}
            <div style={{ display: "grid", gap: 5, minWidth: 0 }}>
              <div className="lf-v52-record-duplicate-title" style={{ fontWeight: 800, color: "var(--lf-text)", lineHeight: 1.25, fontSize: 15 }}>
                {primaryRecordTitle}
              </div>
              {isTrustedContacts ? (
                <>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {primaryContact?.contact_role || String(row.metadata?.relationship ?? "Relationship not set")}
                    {" · "}
                    {primaryContact?.contact_email || "No email"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    Mobile: {String(row.metadata?.mobile_phone ?? row.provider_name ?? "Not set")}
                    {" · "}
                    Secondary: {String(row.metadata?.secondary_phone ?? "Not set")}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    Address: {String(row.metadata?.address ?? "Not set")}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>Updated {formatDate(row.updated_at)}</div>
                </>
              ) : isCanonicalDigital ? (
                <>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalDigitalAsset?.digital_summary || "Digital asset"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalDigitalAsset?.jurisdiction || "Jurisdiction not set"}
                    {canonicalDigitalAsset?.wallet_reference ? " · Reference on file" : ""}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {formatCurrency(
                      canonicalDigitalAsset?.estimated_value_major ?? toMajorUnits(row.value_minor),
                      canonicalDigitalAsset?.currency_code || (row.currency_code ?? "GBP").toUpperCase(),
                    )}{" "}
                    · Updated {formatDate(row.updated_at)}
                  </div>
                </>
              ) : isCanonicalBeneficiary ? (
                <>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalBeneficiaryAsset?.beneficiary_summary || "Beneficiary"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalBeneficiaryAsset?.contact_email || "No email"}
                    {" · "}
                    {canonicalBeneficiaryAsset?.contact_phone || "No phone"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalBeneficiaryAsset?.preferred_name ? `${canonicalBeneficiaryAsset.preferred_name} · ` : ""}
                    Updated {formatDate(row.updated_at)}
                  </div>
                </>
              ) : isCanonicalExecutor ? (
                <>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {primaryContact?.contact_role || canonicalExecutorAsset?.executor_summary || "Executor / trusted contact"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalExecutorAsset?.jurisdiction || primaryContact?.relationship || "Jurisdiction not set"}
                    {" · "}
                    {primaryContact?.verification_status || canonicalExecutorAsset?.executor_status || "Status not set"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalExecutorAsset?.appointed_on ? `Appointed ${canonicalExecutorAsset.appointed_on} · ` : ""}
                    Updated {formatDate(row.updated_at)}
                  </div>
                </>
              ) : isCanonicalTask ? (
                <>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalTaskAsset?.task_summary || "Task"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalTaskAsset?.related_asset_label || "No related asset"}
                    {canonicalTaskAsset?.due_date ? ` · Due ${canonicalTaskAsset.due_date}` : ""}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalTaskAsset?.assigned_executor_label || canonicalTaskAsset?.assigned_beneficiary_label || "Unassigned"}
                    {" · "}
                    Updated {formatDate(row.updated_at)}
                  </div>
                </>
              ) : isCanonicalBusiness ? (
                <>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalBusinessAsset?.business_summary || "Business interest"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalBusinessAsset?.jurisdiction || "Jurisdiction not set"}
                    {canonicalBusinessAsset?.registration_number ? " · Registration on file" : ""}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {formatCurrency(
                      canonicalBusinessAsset?.estimated_value_major ?? toMajorUnits(row.value_minor),
                      canonicalBusinessAsset?.currency_code || (row.currency_code ?? "GBP").toUpperCase(),
                    )}{" "}
                    · Updated {formatDate(row.updated_at)}
                  </div>
                </>
              ) : isCanonicalProperty ? (
                <>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalPropertyAsset?.property_summary || "Property"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {canonicalPropertyAsset?.property_address || "Address not set"}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {formatCurrency(
                      canonicalPropertyAsset?.estimated_value_major ?? toMajorUnits(row.value_minor),
                      canonicalPropertyAsset?.currency_code || (row.currency_code ?? "GBP").toUpperCase(),
                    )}{" "}
                    · Updated {formatDate(row.updated_at)}
                  </div>
                </>
              ) : isFinanceSection ? (
                <>
                  {categoryKey === "bank" ? (
                    <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                      {bankProviderName}
                      {" · "}
                      {bankAccountTypeLabel || "Account"}
                      {" · "}
                      {canonicalBankAsset?.account_holder || "Holder not set"}
                    </div>
                  ) : null}
                  {categoryKey === "bank" ? (
                    <div style={maskedRowStyle}>
                      <MaskedField label="Account" value={canonicalBankAsset?.account_number ?? ""} />
                      <MaskedField label="Sort code" value={canonicalBankAsset?.sort_code ?? ""} />
                    </div>
                  ) : null}
                  {categoryKey === "investments" ? (
                    <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                      {getCategoryTypeLabel("finances", "investments", row.metadata?.investment_type ?? "Investment")} · Ref: {String(row.metadata?.investment_reference ?? "Not set")}
                    </div>
                  ) : null}
                  {categoryKey === "pensions" ? (
                    <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                      {getCategoryTypeLabel("finances", "pensions", row.metadata?.pension_type ?? "Pension")} · Member no: {String(row.metadata?.pension_member_number ?? "Not set")}
                    </div>
                  ) : null}
                  {categoryKey === "insurance" ? (
                    <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                      {getCategoryTypeLabel("finances", "insurance", row.metadata?.policy_type ?? "Policy")} · {String(row.metadata?.policy_number ?? "No policy number")} · {String(row.metadata?.insured_item ?? "Insured item not set")}
                    </div>
                  ) : null}
                  {isDirectDebits ? (
                    <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                      {paymentSummaryLine(row.metadata ?? {}, paymentLinkOptions)}
                    </div>
                  ) : null}
                  {categoryKey === "debts" ? (
                    <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                      {getCategoryTypeLabel("finances", "debts", row.metadata?.debt_type ?? "Debt")} · Ref: {String(row.metadata?.debt_reference ?? "Not set")}
                    </div>
                  ) : null}
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {formatCurrency(
                      canonicalBankAsset?.current_balance ?? toMajorUnits(row.value_minor),
                      canonicalBankAsset?.currency || (row.currency_code ?? "GBP").toUpperCase(),
                    )} · Updated {formatDate(row.updated_at)}
                  </div>
                </>
              ) : (
                <>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {isIdentityDocuments
                      ? [String(row.metadata?.identity_document_type ?? ""), String(row.metadata?.identity_document_number ?? "").trim() ? "Reference on file" : ""].filter(Boolean).join(" · ") || "Identity document"
                      : showsNamedPeople ? namedPeople[row.id] || "" : row.summary || "No summary provided."}
                  </div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    {categoryLabel ? `${categoryLabel} · ` : ""}
                    {isNarrativeDocumentWorkspace ? null : (
                      <>
                        {rowAmount(toMajorUnits(row.value_minor))}
                        {" · "}
                      </>
                    )}
                    Updated {formatDate(row.updated_at)}
                  </div>
                </>
              )}
              {attachmentGalleryItems.length > 0 ? (
                <AttachmentGallerySummary items={attachmentGalleryItems} />
              ) : null}
              <div style={recordUpdateStampStyle}>
                Last updated by {viewer.mode === "linked" ? viewer.accountHolderName : "you"} on {formatDate(row.updated_at)}
              </div>
            </div>
          </div>
          <span style={row.status === "archived" ? archivedPillStyle : activePillStyle}>
            {row.status === "archived" ? "Archived" : "Active"}
          </span>
        </div> : null}

        {isOpen ? (
          <div style={detailsPanelStyle} className={`lf-v52-record-detail-grid${bankView ? " is-bank-summary" : ""}`}>
            <div className="lf-v52-record-main">
            {isDirectDebits ? (
              // A payment is an outgoing, not a value: show what it costs and how often instead.
              <section className="lf-v52-record-value" aria-label="Payment">
                <div><strong>Payment</strong><span>{paymentOptionLabel(PAYMENT_METHOD_OPTIONS, row.metadata?.payment_method) ?? "Regular payment"}</span></div>
                <p>{paymentAmountText(row.metadata ?? {}) ?? "Amount not recorded"}</p>
                <div><span>{paymentOptionLabel(PAYMENT_FREQUENCY_OPTIONS, row.metadata?.payment_frequency) ?? "How often not recorded"}{row.metadata?.payment_day ? ` · usually ${String(row.metadata.payment_day)}` : ""}</span></div>
              </section>
            ) : show("summary") && viewer.mode !== "linked" && !isSocialProfileRow && (isFinanceSection || isCanonicalProperty || isCanonicalBusiness || isCanonicalDigital || isPossessions) ? (
              <section className="lf-v52-record-value" aria-label={isOwedRow ? "Amount owed" : "Record value"}>
                <div><strong>{isOwedRow ? "Amount owed" : "Value"}</strong><span>Owner-recorded estimate</span></div>
                <p>{isOwedRow ? (hasRecordedValue ? rowAmount(toMajorUnits(row.value_minor)) : "Amount not recorded") : hasRecordedValue ? formatCurrency(canonicalBankAsset?.current_balance ?? canonicalPropertyAsset?.estimated_value_major ?? canonicalBusinessAsset?.estimated_value_major ?? canonicalDigitalAsset?.estimated_value_major ?? toMajorUnits(row.value_minor), (row.currency_code ?? "GBP").toUpperCase()) : "Value not recorded"}</p>
                <div><span>{valueAsOf ? `As of ${formatDate(valueAsOf)}` : "As of date not recorded"}</span></div>
              </section>
            ) : null}
            {isPossessions ? (
              <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, display: "grid", gap: 2 }}>
                <div>Description: {String(row.metadata?.description ?? "No description")}</div>
                <div>Acquired: {String(row.metadata?.acquired_date ?? "Not set")}</div>
                <div>Reference / serial: {String(row.metadata?.serial_number ?? "Not set")}</div>
                <div>Location: {String(row.metadata?.location ?? "Not set")}</div>
              </div>
            ) : isSocialProfileRow ? (
              <div className="lf-social-profile-detail">
                <div>Platform: {canonicalDigitalAsset?.platform_provider || "Not set"}</div>
                <div>Profile link: {safeProfileUrl(canonicalDigitalAsset?.social_profile_url) ? <a href={safeProfileUrl(canonicalDigitalAsset?.social_profile_url) ?? undefined} target="_blank" rel="noopener noreferrer">{canonicalDigitalAsset?.social_profile_url}</a> : canonicalDigitalAsset?.social_profile_url || "Not set"}</div>
                <div>Username: {canonicalDigitalAsset?.social_username || "Not set"}</div>
                <div>Status: {canonicalDigitalAsset?.digital_status || "Not set"}</div>
                <div>Notes: {canonicalDigitalAsset?.notes || "No additional notes."}</div>
              </div>
            ) : isCanonicalDigital ? (
              <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, display: "grid", gap: 2 }}>
                <div>Asset type: {digitalTypeLabel(canonicalDigitalAsset?.digital_asset_type) || "Not set"}</div>
                <div>Platform / provider: {canonicalDigitalAsset?.platform_provider || "Not set"}</div>
                <div>Jurisdiction: {canonicalDigitalAsset?.jurisdiction || "Not set"}</div>
                <div>Access contact / custodian: {canonicalDigitalAsset?.access_contact || "Not set"}</div>
                <div>Status: {canonicalDigitalAsset?.digital_status || "Not set"}</div>
                <div>Valuation date: {canonicalDigitalAsset?.valuation_date || "Not set"}</div>
                <div>
                  <MaskedField label="Wallet / account reference" value={canonicalDigitalAsset?.wallet_reference ?? ""} />
                </div>
                <div>Notes: {canonicalDigitalAsset?.notes || "No additional notes."}</div>
              </div>
            ) : isCanonicalBeneficiary ? (
              <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, display: "grid", gap: 2 }}>
                <div>Relationship: {canonicalBeneficiaryAsset?.relationship_to_user || "Not set"}</div>
                <div>Beneficiary type: {canonicalBeneficiaryAsset?.beneficiary_type || "Not set"}</div>
                <div>Status: {canonicalBeneficiaryAsset?.beneficiary_status || "Not set"}</div>
                <div>Preferred name: {canonicalBeneficiaryAsset?.preferred_name || "Not set"}</div>
                <div>Contact email: {canonicalBeneficiaryAsset?.contact_email || "Not set"}</div>
                <div>Contact phone: {canonicalBeneficiaryAsset?.contact_phone || "Not set"}</div>
                <div>Country: {canonicalBeneficiaryAsset?.country_code || "Not set"}</div>
                <div>Date of birth: {canonicalBeneficiaryAsset?.date_of_birth || "Not set"}</div>
                <div>Share: {canonicalBeneficiaryAsset?.share_percentage ? `${canonicalBeneficiaryAsset.share_percentage}%` : "Not set"}</div>
                <div>
                  <MaskedField label="Address" value={canonicalBeneficiaryAsset?.beneficiary_address ?? ""} />
                </div>
                <div>
                  <MaskedField label="Identification reference" value={canonicalBeneficiaryAsset?.identification_reference ?? ""} />
                </div>
                <div>Notes: {canonicalBeneficiaryAsset?.notes || "No additional notes."}</div>
              </div>
            ) : isCanonicalExecutor ? (
              <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, display: "grid", gap: 2 }}>
                <div>Role / type: {canonicalExecutorAsset?.executor_type || "Not set"}</div>
                <div>Relationship: {primaryContact?.relationship || canonicalExecutorAsset?.relationship_to_user || "Not set"}</div>
                <div>Authority level: {canonicalExecutorAsset?.authority_level || "Not set"}</div>
                <div>Jurisdiction: {canonicalExecutorAsset?.jurisdiction || "Not set"}</div>
                <div>Status: {primaryContact?.verification_status || canonicalExecutorAsset?.executor_status || "Not set"}</div>
                <div>Appointed on: {canonicalExecutorAsset?.appointed_on || "Not set"}</div>
                <div>Beneficiary reference: {canonicalExecutorAsset?.beneficiary_reference || "Not set"}</div>
                <div>Instruction reference: {canonicalExecutorAsset?.instruction_reference || "Not set"}</div>
                <div>
                  <MaskedField label="Email" value={primaryContact?.contact_email ?? canonicalExecutorAsset?.contact_email ?? ""} />
                </div>
                <div>
                  <MaskedField label="Phone" value={primaryContact?.contact_phone ?? canonicalExecutorAsset?.contact_phone ?? ""} />
                </div>
                <div>
                  <MaskedField label="Address" value={canonicalExecutorAsset?.executor_address ?? ""} />
                </div>
                <div>
                  <MaskedField label="Identity reference" value={canonicalExecutorAsset?.identity_reference ?? ""} />
                </div>
                <div>Notes: {canonicalExecutorAsset?.notes || "No additional notes."}</div>
              </div>
            ) : isCanonicalTask ? (
              <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, display: "grid", gap: 2 }}>
                <div>Description: {canonicalTaskAsset?.description || "No description."}</div>
                <div>Related asset / record: {canonicalTaskAsset?.related_asset_label || "Not set"}</div>
                <div>Assigned executor: {canonicalTaskAsset?.assigned_executor_label || "Not set"}</div>
                <div>Assigned beneficiary: {canonicalTaskAsset?.assigned_beneficiary_label || "Not set"}</div>
                <div>Priority: {canonicalTaskAsset?.priority || "Not set"}</div>
                <div>Status: {canonicalTaskAsset?.task_status || "Not set"}</div>
                <div>Due date: {canonicalTaskAsset?.due_date || "Not set"}</div>
                <div>Completion date: {canonicalTaskAsset?.completion_date || "Not set"}</div>
                <div>Instruction / wish reference: {canonicalTaskAsset?.instruction_reference || "Not set"}</div>
                <div>Notes: {canonicalTaskAsset?.notes || "No additional notes."}</div>
              </div>
            ) : isCanonicalBusiness ? (
              <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, display: "grid", gap: 2 }}>
                <div>Business type: {canonicalBusinessAsset?.business_type || "Not set"}</div>
                <div>Jurisdiction: {canonicalBusinessAsset?.jurisdiction || "Not set"}</div>
                <div>Ownership: {canonicalBusinessAsset?.ownership_percentage ? `${canonicalBusinessAsset.ownership_percentage}%` : "Not set"}</div>
                <div>Role / title: {canonicalBusinessAsset?.role_title || "Not set"}</div>
                <div>Status: {canonicalBusinessAsset?.business_status || "Not set"}</div>
                <div>Valuation date: {canonicalBusinessAsset?.valuation_date || "Not set"}</div>
                <div>
                  <MaskedField label="Registration" value={canonicalBusinessAsset?.registration_number ?? ""} />
                </div>
                <div>Notes: {canonicalBusinessAsset?.notes || "No additional notes."}</div>
              </div>
            ) : isCanonicalProperty ? (
              <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, display: "grid", gap: 2 }}>
                <div>Property type: {optionLabelFrom(PROPERTY_TYPE_OPTIONS, canonicalPropertyAsset?.property_type) || "Not set"}</div>
                <div>Ownership type: {optionLabelFrom(PROPERTY_OWNERSHIP_OPTIONS, canonicalPropertyAsset?.ownership_type) || "Not set"}</div>
                <div>Lived in as: {optionLabelFrom(PROPERTY_OCCUPANCY_OPTIONS, canonicalPropertyAsset?.occupancy_status) || "Not set"}</div>
                <div>Address: {canonicalPropertyAsset?.property_address || "Not set"}</div>
                <div>Country: {optionLabelFrom(COUNTRY_OPTIONS, canonicalPropertyAsset?.property_country) || "Not set"}</div>
                <div>Valuation date: {canonicalPropertyAsset?.valuation_date || "Not set"}</div>
                {/* A linked mortgage (Loans & mortgages) replaces the property's own mortgage fields, so there is one
                    figure, not two (owner, 27 Nov 2026). */}
                {propertyLoans.some((loan) => (loan.metadata as Record<string, unknown> | null)?.debt_property_id === linkRef("asset", row.id)) ? (
                  <div>Mortgage: see Mortgages and loans on this property</div>
                ) : <>
                <div>Mortgage status: {canonicalPropertyAsset?.mortgage_status || "Not set"}</div>
                <div>Mortgage lender: {canonicalPropertyAsset?.mortgage_lender || "Not set"}</div>
                <div>
                  Mortgage balance:{" "}
                  {canonicalPropertyAsset?.mortgage_balance_major
                    ? formatCurrency(
                        canonicalPropertyAsset.mortgage_balance_major,
                        canonicalPropertyAsset.currency_code || (row.currency_code ?? "GBP").toUpperCase(),
                      )
                    : "Not set"}
                </div>
                </>}
                <div>Notes: {canonicalPropertyAsset?.notes || "No additional notes."}</div>
              </div>
            ) : isFinanceSection && show("summary") ? (
              <section className={categoryKey === "bank" ? "lf-v52-account-details" : "lf-v52-record-generic-details"}>
                <h2>{categoryKey === "bank" ? "Account details" : "Details"}</h2>
                {categoryKey === "bank" ? (
                  <>
                    <dl className="lf-v52-account-rows">
                      <div><dt>Account holder</dt><dd>{canonicalBankAsset?.account_holder || "Not set"}</dd></div>
                      {!bankView ? <div><dt>Provider</dt><dd>{canonicalBankAsset?.provider_name || "Not set"}</dd></div> : null}
                      {!bankView ? <div><dt>Account type</dt><dd>{bankAccountTypeLabel || "Not set"}</dd></div> : null}
                      {canonicalBankAsset?.country && canonicalBankAsset.country !== "UK" && canonicalBankAsset.country !== "United Kingdom" ? <div><dt>Country</dt><dd>{canonicalBankAsset.country}</dd></div> : null}
                      {canonicalBankAsset?.currency && canonicalBankAsset.currency !== "GBP" ? <div><dt>Currency</dt><dd>{canonicalBankAsset.currency}</dd></div> : null}
                      {canonicalBankAsset?.iban ? <div><dt>IBAN</dt><dd><MaskedField label="IBAN" showLabel={false} value={canonicalBankAsset.iban} /></dd></div> : null}
                      {row.metadata?.swift_bic ? <div><dt>SWIFT / BIC</dt><dd><MaskedField label="SWIFT / BIC" showLabel={false} value={String(row.metadata.swift_bic)} /></dd></div> : null}
                      {canonicalBankAsset?.notes ? <div><dt>Notes</dt><dd>{canonicalBankAsset.notes}</dd></div> : null}
                    </dl>
                    <BankNumbers accountNumber={canonicalBankAsset?.account_number ?? ""} sortCode={canonicalBankAsset?.sort_code ?? ""} />
                  </>
                ) : null}
                {categoryKey === "investments" ? <div>Ownership: {String(row.metadata?.ownership_type ?? "Not set")}</div> : null}
                {categoryKey === "pensions" ? <div>Scheme: {String(row.metadata?.scheme_name ?? "Not set")}</div> : null}
                {categoryKey === "insurance" ? <div>Renewal date: {String(row.metadata?.renewal_date ?? "Not set")}</div> : null}
                {categoryKey === "debts" ? <SecuredOnRow metadata={row.metadata ?? {}} options={paymentLinkOptions} /> : null}
                {categoryKey === "debts" ? <div>Repayment: {String(row.metadata?.repayment_amount ?? "Not set")} ({String(row.metadata?.repayment_frequency ?? "frequency not set")})</div> : null}
                {isDirectDebits ? <PaymentDetail metadata={row.metadata ?? {}} options={paymentLinkOptions} /> : null}
                {isCards ? <CardDetail row={row} options={paymentLinkOptions} /> : null}
                {categoryKey !== "bank" ? <div>Notes: {String(row.metadata?.notes ?? "No additional notes.")}</div> : null}
              </section>
            ) : isIdentityDocuments ? (
              <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, display: "grid", gap: 2 }}>
                <div>Document type: {String(row.metadata?.identity_document_type ?? "Not set")}</div>
                <div>
                  <MaskedField label="Document number" value={String(row.metadata?.identity_document_number ?? "")} />
                </div>
                <div>Issuing country: {String(row.metadata?.identity_document_country ?? "Not set")}</div>
                <div>Issue date: {String(row.metadata?.identity_issue_date ?? "Not set")}</div>
                <div>Renewal / expiry date: {String(row.metadata?.renewal_date ?? "Not set")}{IDENTITY_STATUS_LABEL[identityStatuses.get(row.id) ?? "no_date"] ? <strong className="lf-v52-id-status"> · {IDENTITY_STATUS_LABEL[identityStatuses.get(row.id) ?? "no_date"]}</strong> : null}</div>
                <div>Notes: {String(row.metadata?.notes ?? "No additional notes.")}</div>
              </div>
            ) : showsNamedPeople ? (
              // The live list of who's named, never the old saved line (owner, 29 Nov 2026).
              (namedPeople[row.id] || row.metadata?.notes) ? <div className="lf-v52-record-notes">
                {namedPeople[row.id] ? <p>{namedPeople[row.id]}</p> : null}
                {row.metadata?.notes ? <p>{String(row.metadata.notes)}</p> : null}
              </div> : null
            ) : (row.summary || row.metadata?.short_description || row.metadata?.notes) ? (
              // Show what the person wrote; no empty "No additional notes." card (owner review 2 Nov 2026).
              <div className="lf-v52-record-notes">
                {row.summary || row.metadata?.short_description ? <p>{String(row.summary || row.metadata?.short_description)}</p> : null}
                {row.metadata?.notes ? <p>{String(row.metadata.notes)}</p> : null}
              </div>
            ) : null}

            {bankView ? <div className="lf-bank-sections">{bankSection("documents", "description", "Documents", rowAttachments.length ? `${rowAttachments.length} saved` : "None yet")}</div> : null}
            {show("documents") ? <div className="lf-v52-record-documents" id={`bank-documents-${row.id}`}>
              {bankView ? <div className="lf-section-add-row">
                <span>{uploadingFor === row.id ? "Uploading…" : rowAttachments.length ? `${rowAttachments.length} ${rowAttachments.length === 1 ? "document" : "documents"}` : "No documents yet"}</span>
                {canEditWorkspaceRow(row.id) ? <AddDocumentControl round accept={DOCUMENT_UPLOAD_ACCEPT} disabled={uploadingFor === row.id} onFilesSelected={(files) => files.forEach((file) => void uploadAttachment(row.id, file, "document"))} multiple /> : null}
              </div> : <div className="lf-v52-record-documents-heading"><h2>Documents</h2>
                {canEditWorkspaceRow(row.id) ? <AddDocumentControl accept={DOCUMENT_UPLOAD_ACCEPT} disabled={uploadingFor === row.id} onFilesSelected={(files) => files.forEach((file) => void uploadAttachment(row.id, file, "document"))} multiple /> : null}
              </div>}
              {isWillsWorkspace ? <WillDateLine signedOn={String(row.metadata?.will_signed_on ?? "") || null} canEdit={canEditWorkspaceRow(row.id)} recordId={row.id} table={writesCanonicalAsset ? "assets" : "records"} onSaved={(metadata) => applySavedMetadata(row.id, metadata)} /> : null}
              {canEditWorkspaceRow(row.id) ? <DocumentFindings recordId={row.id} table={writesCanonicalAsset ? "assets" : "records"} onDateSaved={(metadata) => applySavedMetadata(row.id, metadata)} /> : null}
              {rowAttachments.length === 0 ? (
                bankView ? null : <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>No files uploaded.</div>
              ) : (
                <AttachmentGallery
                  items={attachmentGalleryItems}
                  emptyText="No files uploaded."
                  onResolvePreviewUrl={(entry) => getAttachmentSignedUrl(entry.attachment, 120)}
                  onDownload={(entry) => void downloadAttachment(entry.attachment)}
                  onPrint={(entry) => void printAttachment(entry.attachment)}
                  onReplace={canEditWorkspaceRow(row.id) ? (entry, file) => void replaceAttachment(entry.attachment, file) : undefined}
                  replaceAccept={DOCUMENT_UPLOAD_ACCEPT}
                  onRemove={canEditWorkspaceRow(row.id) ? (entry) => void removeAttachment(entry.attachment) : undefined}
                  onRename={canEditWorkspaceRow(row.id) ? (entry, title) => renameAttachment(entry.attachment, title) : undefined}
                />
              )}
            </div> : null}
            {bankView ? <div className="lf-bank-sections">
              {isCanonicalProperty ? bankSection("loans", "account_balance", "Mortgages and loans", propertyLoanCountLabel(propertyLoans, linkRef("asset", row.id)) ?? "None yet") : null}
              {isCanonicalProperty && show("loans") ? <div id={`bank-loans-${row.id}`}><PropertyLoansList propertyRef={linkRef("asset", row.id)} loans={propertyLoans} /></div> : null}
              {isBankCategory ? bankSection("cards", "credit_card", "Cards", bankCards ? `${bankCards} on this account` : "None yet") : null}
              {isBankCategory && show("cards") ? <div id={`bank-cards-${row.id}`}><AccountCardsList accountRef={linkRef("asset", row.id)} cards={accountCards} /></div> : null}
              {isBankCategory ? bankSection("payments", "receipt_long", "Direct debits", bankPayments ? `${bankPayments} from this account` : "None yet") : null}
              {isBankCategory && show("payments") ? <div id={`bank-payments-${row.id}`}><AccountPaymentsList accountRef={linkRef("asset", row.id)} payments={accountPayments} /></div> : null}
              {canShowLinkedPeople || rowContacts.length || isWillsWorkspace ? bankSection("people", "group", isWillsWorkspace ? "Executors" : "People linked", isBankCategory ? "Joint holders, executors and helpers" : isWillsWorkspace ? "Executors and replacements" : "Who is linked to this, and helpers") : null}
            </div> : null}
            </div>
            {show("people") || show("history") || bankView ? <aside className="lf-v52-record-rail" aria-label="Record context" id={bankView ? `bank-people-${row.id}` : undefined}>
              {!show("people") ? null : canShowLinkedPeople ? <LinkedPeopleSection
                key={`${usesCanonicalAssetReadPath ? "asset" : "record"}:${row.id}`}
                ownerUserId={row.owner_user_id}
                recordId={row.id}
                recordType={usesCanonicalAssetReadPath ? "asset" : "record"}
                recordTitle={row.title ?? undefined}
                sectionKey={sectionKey}
                categoryKey={categoryKey}
                canManage={canEditWorkspaceRow(row.id)}
                autoOpen={selectedWorkspaceRecordId === row.id && searchParams.get("addPerson") === "1"}
                onPeopleChanged={showsNamedPeople ? (people) => setNamedPeople((prev) => ({ ...prev, [row.id]: namedPeopleLine(people, categoryKey) })) : undefined}
                onAutoOpened={() => router.replace(recordHref(row.id))}
              /> : <section className="lf-v52-record-people" aria-label="People linked to this record">
                <h2>{isWillsWorkspace ? "Executors" : "People linked to this record"}</h2>
                {rowContacts.length ? (
                  <>
                    <ul className="lf-v52-record-person-list">
                      {rowContacts.map((contact) => {
                        const name = contact.contact_name || "Linked contact";
                        const role = contact.relationship || contact.contact_role || defaultLegalContactRole;
                        return <li key={contact.id}>
                          <span className="lf-v52-record-person-avatar" aria-hidden="true">{name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>
                          <span className="lf-v52-record-person-copy">
                            {contact.contact_id ? <Link href={buildContactsWorkspaceHref(contact.contact_id)}>{name}</Link> : <strong>{name}</strong>}
                            <small>{formatLinkedContactRole(role || "Role not set")} · {getRecordContactInviteLabel(getRecordContactInviteState(contact))}</small>
                          </span>
                        </li>;
                      })}
                    </ul>
                    <details className="lf-v52-record-people-manage"><summary>Contact details and actions</summary>{linkedContactsTable}</details>
                  </>
                ) : <p>{isWillsWorkspace ? "No executor recorded." : "No linked people available in this view."}</p>}
              </section>}
              {bankView && show("people") && viewer.mode !== "linked" && canEditWorkspaceRow(row.id) ? <Link className="lf-bank-access-link" href={`/access-sharing?asset=${encodeURIComponent(row.id)}`}>Choose who can see this</Link> : null}
              {bankView && viewer.mode !== "linked" ? <div className="lf-bank-sections">{bankSection("history", "history", "History", `Updated ${formatDate(row.updated_at)}`)}</div> : null}
              {viewer.mode === "linked" || !show("history") ? null : <div id={bankView ? `bank-history-${row.id}` : undefined}><RecordHistoryPanel recordId={row.id} /></div>}
              {bankView && canEditWorkspaceRow(row.id) && !isPossessions && !usesCanonicalAssets && !isFinanceSection && row.status !== "archived" ? <button type="button" className="lf-bank-delete is-plain" disabled={archivingFor === row.id} onClick={() => void archiveRecord(row.id)}><Icon name="archive" size={22} /><span>{archivingFor === row.id ? "Archiving…" : "Archive"}</span></button> : null}
              {bankView && canEditWorkspaceRow(row.id) ? <button type="button" className="lf-bank-delete" onClick={() => void deleteRecord(row.id)}><Icon name="delete" size={22} /><span>{isBankCategory ? "Delete account" : "Delete"}</span></button> : null}
            </aside> : null}
          </div>
        ) : null}
        </div> : null}
      </article>
    );
  };

  const possessionSubtypes = personalPossessionSubcategories[form.possession_category] ?? [];
  const legalContactRowsForForm = form.legal_contacts.length
    ? form.legal_contacts
    : [createLegalContactRow({
        id: LEGAL_CONTACT_FALLBACK_ID,
        name: form.contact_name,
        email: form.contact_email,
        phone: "",
        role: form.contact_role || defaultLegalContactRole,
      })];
  const addLinkedContactLabel = legalLinkedContactDefinition
    ? isTrustsWorkspace
      ? "Add another person"
      : `Add another ${legalLinkedContactDefinition.contactNameLabel.replace(/\s+name$/i, "").toLowerCase()}`
    : "Add another contact";
  const legalContactFields = legalLinkedContactDefinition ? (
    <div style={{ display: "grid", gap: 12, gridColumn: "1 / -1" }}>
      {legalContactRowsForForm.map((row, index) => (
        <div key={row.id} className="lf-legal-contact-row" style={legalContactRowStyle}>
          <FieldInput
            label={legalLinkedContactDefinition.contactNameLabel}
            value={row.name}
            onChange={(value) => updateLegalContactRow(row.id, "name", value)}
          />
          <FieldInput
            label={legalLinkedContactDefinition.contactEmailLabel}
            type="email"
            value={row.email}
            onChange={(value) => updateLegalContactRow(row.id, "email", value)}
          />
          <FieldInput
            label="Telephone number"
            type="tel"
            value={row.phone}
            onChange={(value) => updateLegalContactRow(row.id, "phone", value)}
          />
          <FieldSelect
            label={legalLinkedContactDefinition.contactRoleLabel}
            value={row.role}
            options={legalLinkedContactDefinition.roleOptions}
            onChange={(value) => updateLegalContactRow(row.id, "role", value)}
          />
          <div style={linkedContactActionsStyle}>
            {index > 0 ? (
              <button
                type="button"
                style={removeLinkedContactIconButtonStyle}
                onClick={() => removeLegalContactRow(row.id)}
                aria-label={`Remove ${legalLinkedContactDefinition.contactNameLabel.replace(/\s+name$/i, "").toLowerCase()}`}
                title={`Remove ${legalLinkedContactDefinition.contactNameLabel.replace(/\s+name$/i, "").toLowerCase()}`}
              >
                <Icon name="remove" size={16} />
              </button>
            ) : null}
            {index === legalContactRowsForForm.length - 1 && !isWillsWorkspace ? (
              <button
                type="button"
                className="lf-legal-contact-add"
                onClick={addLegalContactRow}
                aria-label={addLinkedContactLabel}
                title={addLinkedContactLabel}
              >
                <Icon name="add" size={18} />
                <span>{addLinkedContactLabel}</span>
              </button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  ) : null;

  return (
    <section id={sectionId} className="lf-v52-record-workspace" style={{ display: "grid", gap: 14 }}>
      {!selectedWorkspaceRecordId ? <div className="lf-v52-category-heading">
        <Link href={categoryParentHref} className="lf-v52-record-page-back"><Icon name="chevron_left" size={20} /> {sectionKey === "finances" ? "Finances" : sectionKey === "legal" ? "Legal" : sectionKey === "personal" ? "Possessions" : "Home"}</Link>
        <div className="lf-v52-category-title-row"><h1 ref={existingRecordsHeadingRef} tabIndex={-1}>{title.replace(/^Legal · /, "").replace(/^Finances · Bank accounts$/, "Banks").replace(/^Property · Assets$/, "Property")}</h1>
          {canCreateRecords ? <button ref={addRecordButtonRef} type="button" className={`lf-v52-category-add${useTiles ? " lf-round-add" : ""}`} onClick={startCreate} aria-label={addLabel} aria-expanded={isCreatingRecord} aria-controls={createFormRegionId}><Icon name="add" size={20} /> <span className={useTiles ? "lf-add-label-wide" : undefined}>{isWillsWorkspace ? "Add a Will" : addLabel}</span></button> : null}
        </div>
        {useTiles ? (
          // A white summary card in line with the tiles (owner, 9 Dec 2026): the total like a balance, short help.
          <div className="lf-asset-summary">
            <div><strong>{categoryActiveCount} {categoryActiveCount === 1 ? tileNoun[0] : tileNoun[1]}</strong><small>Add your {tileNoun[1]} here so your loved ones can find what’s yours.</small></div>
            {viewer.mode !== "linked" && isDirectDebits ? <span className="lf-asset-summary-total"><small>Each month</small><strong>{directDebitMonthlyHeader(records).replace(/^\s*·\s*/, "") || "—"}</strong></span>
              : viewer.mode !== "linked" && !isCards && totals.active ? (() => {
              const owed = isFinanceSection && categoryKey === "debts";
              const text = formatCurrency(totals.active, "GBP");
              const dot = text.lastIndexOf(".");
              return <span className="lf-asset-summary-total"><small>{owed ? "Total owed" : "Total"}</small><strong className={owed ? "lf-amount-owed" : undefined}>{dot < 0 ? text : <>{text.slice(0, dot)}<span className="lf-asset-tile-pence">{text.slice(dot)}</span></>}</strong></span>;
            })() : null}
          </div>
        ) : <>
        <p>{categoryActiveCount} record{categoryActiveCount === 1 ? "" : "s"}{viewer.mode !== "linked" && isDirectDebits ? directDebitMonthlyHeader(records) : viewer.mode !== "linked" && isCards ? cardsHeader(records) : viewer.mode !== "linked" && isFinanceSection && categoryKey === "debts" ? (totals.active ? <> · <span className="lf-amount-owed">{formatOwed(totals.active, "GBP", { whole: false })}</span></> : "") : viewer.mode !== "linked" && assetFormFamily !== "document" && totals.active ? ` · ${formatCurrency(totals.active, "GBP")}` : ""}</p>
        {displaySubtitle ? <p className="lf-v52-category-description">{displaySubtitle}</p> : null}
        </>}
        {showPageHeading && helpMessage ? <InfoTip label={`Explain ${title}`} message={helpMessage} /> : null}
        {viewer.mode === "linked" ? (
          <div style={linkedPanelChipStyle}>
            <Icon name="visibility_lock" size={14} />
            {viewer.readOnly ? "Read-only shared panel" : "Shared panel"}
          </div>
        ) : null}
      </div> : null}

      {!selectedWorkspaceRecordId && isPossessions ? (
        <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
          Completion: {activeRecords.length} active · {archivedRecords.length} archived · {totals.missingValue} missing value
        </div>
      ) : null}


      {status ? <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>{status}</div> : null}
      {savedConfirmation ? (
        <div className="lf-save-confirmation" role="status" aria-live="polite">
          <div className="lf-save-confirmation-card">
            <span className="lf-save-confirmation-icon">
              <Icon name="check" size={40} />
            </span>
            <strong>{savedConfirmation}</strong>
            {savedRecordId && !isWillsWorkspace && !useTiles && viewer.mode !== "linked" ? <Link href={`/access-sharing?asset=${encodeURIComponent(savedRecordId)}`} className="lf-secondary-btn">Choose who can see this</Link> : null}
          </div>
        </div>
      ) : null}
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
              Auth/context: session <code>{devBankContextTrace?.sessionPresent == null ? "n/a" : devBankContextTrace.sessionPresent ? "yes" : "no"}</code> · user <code>{devBankContextTrace?.userId ?? "n/a"}</code> · organisation <code>{devBankContextTrace?.organisationId ?? "n/a"}</code> · wallet <code>{devBankContextTrace?.walletId ?? "n/a"}</code>
            </div>
            <div>
              Current stage: <code>{devBankContextTrace?.stage ?? "n/a"}</code> · asset insert reached <code>{devBankContextTrace?.assetInsertReached ? "yes" : "no"}</code>
            </div>
            {devBankContextTrace?.error ? (
              <div>
                Current error: <code>{devBankContextTrace.error}</code>
              </div>
            ) : null}
            <div>
              Latest create: {
                (() => {
                  const entry = devBankTraceEntries.filter((item) => item.kind === "create").at(-1);
                  return (
                    <>
                      user <code>{entry?.userId ?? "n/a"}</code> · organisation <code>{entry?.organisationId ?? "n/a"}</code> · wallet <code>{entry?.walletId ?? "n/a"}</code> · asset <code>{entry?.createdAssetId ?? "n/a"}</code>
                    </>
                  );
                })()
              }
            </div>
            <div>
              Latest bank page load: {
                (() => {
                  const entry = devBankTraceEntries.filter((item) => item.kind === "bank-load").at(-1);
                  return (
                    <>
                      user <code>{entry?.userId ?? "n/a"}</code> · organisation <code>{entry?.organisationId ?? "n/a"}</code> · wallet <code>{entry?.walletId ?? "n/a"}</code> · ids <code>{(entry?.assetIds ?? []).join(", ") || "none"}</code>
                    </>
                  );
                })()
              }
            </div>
            <div>
              Bank category trace: {
                (() => {
                  const entry = devBankTraceEntries.filter((item) => item.kind === "bank-load").at(-1);
                  return <code>{(entry?.assetCategoryTokens ?? []).join(", ") || entry?.assetCategoryToken || "none"}</code>;
                })()
              }
            </div>
            <div>
              Build marker: <code>{DEV_BANK_BUILD_MARKER}</code>
            </div>
            {devBankSubmitTrace.length ? (
              <div style={{ display: "grid", gap: 4 }}>
                <strong style={{ fontSize: 13 }}>Submit trace</strong>
                {devBankSubmitTrace.map((step, index) => (
                  <code key={`${index}-${step}`} style={{ whiteSpace: "pre-wrap" }}>{step}</code>
                ))}
              </div>
            ) : null}
            {devBankRequestTrace.length ? (
              <div style={{ display: "grid", gap: 4 }}>
                <strong style={{ fontSize: 13 }}>Assets request trace</strong>
                {devBankRequestTrace.slice(-12).map((step, index) => (
                  <code key={`${index}-${step}`} style={{ whiteSpace: "pre-wrap" }}>{step}</code>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
      {devBankTraceEnabled ? (
        <aside
          style={{
            position: "fixed",
            right: 16,
            bottom: 16,
            width: "min(520px, calc(100vw - 32px))",
            maxHeight: "45vh",
            overflow: "auto",
            zIndex: 70,
            border: "1px solid #f59e0b",
            borderRadius: 12,
            background: "var(--lf-primary-bg)",
            color: "#f8fafc",
            padding: 12,
            boxShadow: "0 16px 40px rgba(15, 23, 42, 0.3)",
            display: "grid",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Icon name="lan" size={16} />
            <strong style={{ fontSize: 13 }}>DEV PostgREST trace</strong>
          </div>
          <div style={{ fontSize: 13, color: "#cbd5e1" }}>
            {DEV_BANK_BUILD_MARKER}
          </div>
          {devBankRequestTrace.length ? (
            devBankRequestTrace.slice(-14).map((step, index) => (
              <code key={`${index}-${step}`} style={{ whiteSpace: "pre-wrap", fontSize: 13, color: "#fde68a" }}>{step}</code>
            ))
          ) : (
            <div style={{ fontSize: 13, color: "var(--lf-text-secondary)" }}>No PostgREST assets requests captured yet.</div>
          )}
        </aside>
      ) : null}

      {selectedWorkspaceRecordId && !loading ? selectedRecord ? (
        <section className="lf-v52-record-page" aria-label="Record detail">
          <div className="lf-v52-record-page-nav">
            <Link href={pathname} className="lf-v52-record-page-back"><Icon name="chevron_left" size={20} /> {title}</Link>
            {canEditWorkspaceRow(selectedRecord.id) ? <button type="button" className="lf-v52-record-page-edit" onClick={() => startEdit(selectedRecord)}><Icon name="edit" size={18} /> Edit</button> : null}
          </div>
          {isPossessions && photoPreviews[selectedRecord.id] && !failedThumbs[selectedRecord.id] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="lf-possession-photo" src={photoPreviews[selectedRecord.id]} alt={selectedRecord.title ? `Photo of ${selectedRecord.title}` : "Photo of the item"} />
          ) : null}
          <div className="lf-v52-record-page-heading">
            <ProviderBadge provider={findProviderByKey(selectedRecord.provider_key, catalog) ?? detectProvider(selectedRecord.provider_name ?? selectedRecord.title ?? "", catalog)} fallbackLabel={selectedRecord.provider_name ?? selectedRecord.title ?? "Record"} categoryKey={categoryKey} />
            <div><h1>{isBankCategory ? (String(selectedRecord.provider_name ?? "").trim() || String(selectedRecord.title ?? "").split(" — ")[0].trim() || "Bank account") : selectedRecord.title || "Untitled record"}</h1><p>{isBankCategory ? [String(selectedRecord.title ?? "").split(" — ")[1]?.trim() || getCategoryTypeLabel("finances", "bank", String(selectedRecord.metadata?.account_type ?? "")) || null, `Updated ${formatDate(selectedRecord.updated_at)}`].filter(Boolean).join(" · ") : `${selectedRecord.provider_name || title} · Updated ${formatDate(selectedRecord.updated_at)}`}</p>{selectedBankNickname ? <p className="lf-v52-record-nickname">Account nickname: <strong>{selectedBankNickname}</strong></p> : null}</div>
          </div>
          {isBankCategory && viewer.mode !== "linked" && isBankCashIsa(selectedRecord) ? (
            <p className="lf-isa-moved-note" role="note">
              <Icon name="trending_up" size={18} /> Cash ISAs now live under Investments, with your other ISAs.{" "}
              <Link href="/finances/investments?add=1">Add it there</Link>, then archive this one.
            </p>
          ) : null}
          {renderRow(selectedRecord, true)}
          {isCanonicalProperty && !useTiles ? <PropertyLoansList propertyRef={linkRef("asset", selectedRecord.id)} loans={propertyLoans} /> : null}
          {viewer.mode !== "linked" && !useTiles ? <details className="lf-v52-record-more-actions"><summary>More record actions</summary>
            {!isWillsWorkspace && canEditWorkspaceRow(selectedRecord.id) ? <Link href={`/access-sharing?asset=${encodeURIComponent(selectedRecord.id)}`}>Manage record access</Link> : null}
            {!isPossessions && !isTrustedContacts && !usesCanonicalAssets && !isFinanceSection && selectedRecord.status !== "archived" ? <button type="button" disabled={archivingFor === selectedRecord.id} onClick={() => void archiveRecord(selectedRecord.id)}>{archivingFor === selectedRecord.id ? "Archiving..." : "Archive record"}</button> : null}
            <button type="button" className="lf-v52-record-delete" onClick={() => void deleteRecord(selectedRecord.id)}>Delete record</button>
          </details> : null}
          {(() => { const note = brandChangeNote(selectedRecord.provider_name || selectedRecord.title || ""); return note ? <p className="lf-v52-record-brand-change">{note}</p> : null; })()}
        </section>
      ) : <p role="alert">This record is unavailable or you do not have access. <Link href={pathname}>Back to {title}</Link></p> : null}

      {!selectedWorkspaceRecordId && shouldShowExistingRecords ? (
      <section className="lf-v52-category-list-shell">
        {hasDiscoveryFilters ? <p role="status">{recordProgressText}</p> : null}

        {!isTrustedContacts ? (
          <div className="lf-v52-record-toolbar">
            <label style={fieldStyle}>
              <span style={labelStyle}>
                <Icon name="search" size={16} />
                Search {title}
              </span>
              <input
                style={inputStyle}
                placeholder={`Search ${title.toLowerCase()} records`}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label style={fieldStyle}>
              <span style={labelStyle}>
                <Icon name="swap_vert" size={16} />
                Sort
              </span>
              <select style={inputStyle} value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}>
                <option value="updated_desc">Recently updated</option>
                <option value="updated_asc">Oldest updated</option>
                <option value="value_desc">Highest value</option>
                <option value="value_asc">Lowest value</option>
              </select>
            </label>
            <details className="lf-v52-record-filters">
              <summary><Icon name="filter_alt" size={18} /> More filters{recordStatusFilter !== "all" || categoryFilter !== "all" ? " applied" : ""}</summary>
              <div>
                <label style={fieldStyle}>
                  <span style={labelStyle}>State</span>
                  <select style={inputStyle} value={recordStatusFilter} onChange={(event) => setRecordStatusFilter(event.target.value as typeof recordStatusFilter)}>
                    <option value="all">All records</option>
                    <option value="active">Active only</option>
                    <option value="archived">Archived only</option>
                  </select>
                </label>
                {isPossessions ? (
                  <label style={fieldStyle}>
                    <span style={labelStyle}>Category</span>
                    <select style={inputStyle} value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
                      <option value="all">All categories</option>
                      {personalPossessionCategories.map((item) => (
                        <option key={item.value} value={item.value}>{item.label}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            </details>
            {hasDiscoveryFilters ? <button type="button" className="lf-v52-record-clear" onClick={() => { setSearch(""); setRecordStatusFilter("all"); setCategoryFilter("all"); }}>Clear search and filters</button> : null}
          </div>
        ) : null}

        {loading ? <div role="status" className="lf-v52-record-loading">Loading records…</div> : null}
        {!loading && filteredRecords.length === 0 ? (
          <div className="lf-v52-record-empty">
            <span className="lf-v52-add-icon" aria-hidden="true"><Icon name={isWillsWorkspace ? "history_edu" : sectionKey === "legal" ? "gavel" : sectionKey === "finances" ? "account_balance_wallet" : "folder"} size={24} /></span>
            <strong>{hasDiscoveryFilters ? "No matching records" : isWillsWorkspace ? "No Wills recorded yet" : "No records yet"}</strong>
            <p>
              {hasDiscoveryFilters
                ? "Try adjusting the search or filters to see more of this section."
                : isWillsWorkspace ? "Record where your Will is kept, who your executors are and the solicitor who holds it. You can add the document later." : "Add a record here when you are ready. You can include details and documents later."}
            </p>
            {!hasDiscoveryFilters && canCreateRecords ? <button type="button" className="lf-v52-record-empty-add" onClick={startCreate}>{isWillsWorkspace ? "Add a Will" : "Add first record"}</button> : null}
          </div>
        ) : null}
        {/* After adding a social media or online account, offer to add a photo if they have none (27 Nov 2026). */}
        <AddPhotoPrompt show={viewer.mode !== "linked" && (isSocialMedia || isCanonicalDigital) && !loading && activeRecords.length > 0} />
        {!loading && activeRecords.length > 0 ? <div className={`lf-v52-record-list${useTiles ? " lf-asset-tiles" : ""}`}><div className="lf-v52-record-list-head" aria-hidden="true"><span></span><span>Name and type</span><span>Updated</span><span>{isFinanceSection && categoryKey === "debts" ? "Amount owed" : "Value"}</span><span></span></div>{activeRecords.map((row) => renderRow(row))}</div> : null}
        </section>
      ) : null}

      {!selectedWorkspaceRecordId && archivedRecords.length > 0 ? (
        <details className="lf-v52-record-closed"><summary>Archived records ({archivedRecords.length})</summary>
          <div className="lf-v52-record-list">{archivedRecords.map((row) => renderRow(row))}</div>
        </details>
      ) : null}

      {formVisible ? (
      <section
        id={createFormRegionId}
        className="lf-v4-record-form"
        style={cardStyle}
        ref={formSectionRef}
        role="region"
        aria-labelledby={`${createFormRegionId}-heading`}
      >
        <div className="lf-v4-form-header">
          <div>
            <button type="button" className="lf-v4-form-back" onClick={cancelForm}><Icon name="chevron_left" size={18} /><span className="lf-v4-form-back-parent">{title}</span><span className="lf-v4-form-back-mobile">Cancel</span></button>
            <h2 id={`${createFormRegionId}-heading`}>
            {editingId
              ? isTrustedContacts
                ? "Edit contact"
                : isCanonicalBeneficiary
                  ? "Edit beneficiary"
                  : isCanonicalExecutor
                    ? "Edit executor"
                    : isCanonicalTask
                      ? "Edit task"
                  : isFinanceSection ? `Edit ${financeTypeName || "record"}` : "Edit record"
              : isTrustedContacts
                ? "Add new contact"
                : isCanonicalBeneficiary
                  ? "Add new beneficiary"
                  : isCanonicalExecutor
                    ? "Add new executor"
                    : isCanonicalTask
                      ? "Add new task"
                  : addLabel}
            </h2>
          </div>
          <button type="button" className="lf-v4-form-close" onClick={cancelForm} aria-label="Close form" title="Close form"><Icon name="close" size={20} /></button>
        </div>
        <div className="lf-v4-form-body">
        {statementPrefill && !editingId ? (
          <div className="lf-v52-prefill-banner" role="note">
            <Icon name="fact_check" size={20} />
            <div><strong>Check these details are correct</strong><span>We filled this in from your statement. Correct anything that’s wrong, then confirm to add it to your Vault. The statement will move to this account.</span></div>
          </div>
        ) : null}

        {!formVisible ? (
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
              Add a record when you are ready. It stays in your vault, and you control who can access it.
            </div>
            {!hasAnyRecords ? (
              <div>
                {canCreateRecords ? <button type="button" style={primaryBtn} onClick={startCreate} title={`Recommended next action: ${addLabel}`}>
                  {addLabel}
                </button> : null}
              </div>
            ) : null}
          </div>
        ) : usesStructuredWorkspaceForm ? (
          <FinanceFields
            sectionKey={sectionKey}
            categoryKey={categoryKey}
            form={form}
            setForm={setForm}
            paymentLinkOptions={paymentLinkOptions}
            showValidation={Boolean(submitError)}
            taskRelationOptions={taskRelationOptions}
            taskExecutorOptions={taskExecutorOptions}
            taskBeneficiaryOptions={taskBeneficiaryOptions}
          />
        ) : (
        <div className="lf-content-grid">
          {isNarrativeDocumentWorkspace && !isWillsWorkspace && !isTrustsWorkspace ? (
            <div style={documentInputModeStyle}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                <Icon name="description" size={18} />
                Add details or upload a document
              </span>
              <span>
                A name and a short description is enough. You can upload the document now or later.
              </span>
            </div>
          ) : null}
          {isWillsWorkspace ? (
            <div className="lf-will-title-upload-row" style={{ gridColumn: "1 / -1" }}>
              <label style={fieldStyle}>
                <span style={labelStyle}>Will title (required)</span>
                <input style={inputStyle} value={form.title} onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))} />
              </label>
              <label style={fieldStyle}>
                <span style={labelStyle}>Date it was signed</span>
                <input style={inputStyle} type="date" value={form.will_signed_on} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setForm((prev) => ({ ...prev, will_signed_on: event.target.value }))} />
              </label>
              {!editingId ? (
                <InlineDocumentUploadField
                  files={pendingDocumentFiles}
                  onFilesSelected={stageDocumentFiles}
                  onRemoveFile={removePendingDocumentFile}
                  disabled={saving}
                />
              ) : null}
            </div>
          ) : isTrustsWorkspace ? (
            <div className="lf-trust-document-form" style={{ gridColumn: "1 / -1" }}>
              <div className="lf-trust-title-upload-row">
                <FieldInput
                  label="Document name (required)"
                  value={form.title}
                  onChange={(value) => setForm((prev) => ({ ...prev, title: value }))}
                />
                <div className="lf-trust-type-column">
                  <FieldSelect
                    label="Document type (required)"
                    value={form.trust_document_type}
                    options={TRUST_DOCUMENT_TYPE_OPTIONS}
                    onChange={(value) => setForm((prev) => ({
                      ...prev,
                      trust_document_type: value,
                      trust_document_type_other: value === "Other" ? prev.trust_document_type_other : "",
                    }))}
                  />
                  {form.trust_document_type === "Other" ? (
                    <FieldInput
                      label="Other document type"
                      value={form.trust_document_type_other}
                      onChange={(value) => setForm((prev) => ({ ...prev, trust_document_type_other: value }))}
                    />
                  ) : null}
                </div>
                {!editingId ? (
                  <InlineDocumentUploadField
                    files={pendingDocumentFiles}
                    onFilesSelected={(files) => stageDocumentFiles(files, TRUST_DOCUMENT_UPLOAD_MIME_TYPES, "Photos, PDFs and Word documents up to 15 MB.")}
                    onRemoveFile={removePendingDocumentFile}
                    disabled={saving}
                    accept={TRUST_DOCUMENT_UPLOAD_ACCEPT}
                    helpText="Drop a file here or choose one. Photos, PDFs and Word documents up to 15 MB."
                  />
                ) : null}
              </div>
              <div className="lf-trust-optional-grid">
                <FieldInput
                  label="Date created"
                  type="date"
                  value={form.trust_date_created}
                  onChange={(value) => setForm((prev) => ({ ...prev, trust_date_created: value }))}
                />
                <FieldSelect
                  label="Jurisdiction / country"
                  value={form.trust_jurisdiction}
                  options={TRUST_JURISDICTION_OPTIONS}
                  onChange={(value) => setForm((prev) => ({
                    ...prev,
                    trust_jurisdiction: value,
                    trust_jurisdiction_other: value === "Other" ? prev.trust_jurisdiction_other : "",
                  }))}
                />
                {form.trust_jurisdiction === "Other" ? (
                  <FieldInput
                    label="Other jurisdiction / country"
                    value={form.trust_jurisdiction_other}
                    onChange={(value) => setForm((prev) => ({ ...prev, trust_jurisdiction_other: value }))}
                  />
                ) : null}
                <FieldInput
                  label="Reference number"
                  value={form.trust_reference}
                  onChange={(value) => setForm((prev) => ({ ...prev, trust_reference: value }))}
                />
              </div>
            </div>
          ) : (
            <label style={fieldStyle}>
              <span style={labelStyle}>
                {isTrustedContacts
                  ? "Full name"
                  : isNarrativeDocumentWorkspace
                    ? `${narrativeTitleLabel} (required)`
                    : "Item title"}
              </span>
              <input style={inputStyle} value={form.title} onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))} />
            </label>
          )}
          {isPossessions && showInlineDocumentUpload ? (
            // Owner, 30 Nov 2026: a possession needs its details and a picture; the picture is its icon and helps
            // people recognise it, so it comes straight after the name. The first photo is the icon.
            <InlineDocumentUploadField
              files={pendingDocumentFiles}
              onFilesSelected={stageDocumentFiles}
              onRemoveFile={removePendingDocumentFile}
              disabled={saving}
              label="Photo of the item"
              showPreviews
              helpText="Take a photo or choose one. It becomes the item's picture so it's easy to recognise. You can add a receipt or valuation too."
            />
          ) : null}
          {isPossessions ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Category</span>
              <select
                style={inputStyle}
                value={form.possession_category}
                onChange={(event) => setForm((prev) => ({ ...prev, possession_category: event.target.value, possession_subtype: "" }))}
              >
                {personalPossessionCategories.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          ) : isWillsWorkspace || isTrustsWorkspace ? null : (
            <label style={fieldStyle}>
              <span style={labelStyle}>{isTrustedContacts ? "Mobile phone" : isNarrativeDocumentWorkspace ? narrativeTypeLabel : "Provider or service"}</span>
              <input style={inputStyle} value={form.provider_name} onChange={(event) => setForm((prev) => ({ ...prev, provider_name: event.target.value }))} />
            </label>
          )}
          {isPossessions ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Subtype</span>
              <select style={inputStyle} value={form.possession_subtype} onChange={(event) => setForm((prev) => ({ ...prev, possession_subtype: event.target.value }))}>
                <option value="">Not set</option>
                {possessionSubtypes.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          ) : isWillsWorkspace || isTrustsWorkspace ? null : (
            <label style={fieldStyle}>
              <span style={labelStyle}>{isTrustedContacts ? "Relationship" : isNarrativeDocumentWorkspace ? narrativeSummaryLabel : "Summary"}</span>
              <input
                style={inputStyle}
                value={isTrustedContacts ? form.contact_role : form.summary}
                onChange={(event) =>
                  setForm((prev) =>
                    isTrustedContacts
                      ? { ...prev, contact_role: event.target.value }
                      : { ...prev, summary: event.target.value },
                  )
                }
              />
            </label>
          )}
          {isTrustedContacts ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Email</span>
              <input style={inputStyle} value={form.contact_email} onChange={(event) => setForm((prev) => ({ ...prev, contact_email: event.target.value }))} />
            </label>
          ) : null}
          {isTrustedContacts ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Secondary phone</span>
              <input style={inputStyle} value={form.secondary_phone} onChange={(event) => setForm((prev) => ({ ...prev, secondary_phone: event.target.value }))} />
            </label>
          ) : null}
          {isTrustedContacts ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Address</span>
              <input style={inputStyle} value={form.address} onChange={(event) => setForm((prev) => ({ ...prev, address: event.target.value }))} />
            </label>
          ) : null}
          {isTrustedContacts ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Preferred contact method</span>
              <input style={inputStyle} value={form.preferred_contact_method} onChange={(event) => setForm((prev) => ({ ...prev, preferred_contact_method: event.target.value }))} />
            </label>
          ) : null}
          {isTrustedContacts ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Contact label</span>
              <input style={inputStyle} value={form.contact_label} onChange={(event) => setForm((prev) => ({ ...prev, contact_label: event.target.value }))} />
            </label>
          ) : null}
          {!isTrustedContacts && !isNarrativeDocumentWorkspace ? (
          <label style={fieldStyle}>
            <span style={labelStyle}>Estimated value</span>
            <input type="number" step="0.01" style={inputStyle} value={form.value_major} onChange={(event) => setForm((prev) => ({ ...prev, value_major: event.target.value }))} />
          </label>
          ) : null}
          {!isTrustedContacts && !isNarrativeDocumentWorkspace ? (
          <label style={fieldStyle}>
            <span style={labelStyle}>Currency</span>
            <input style={inputStyle} value={form.currency_code} onChange={(event) => setForm((prev) => ({ ...prev, currency_code: event.target.value.toUpperCase() }))} maxLength={3} />
          </label>
          ) : null}
          {isPossessions ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Description</span>
              <input style={inputStyle} value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
            </label>
          ) : null}
          {isPossessions ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Purchase / acquired date</span>
              <input type="date" style={inputStyle} value={form.acquired_date} onChange={(event) => setForm((prev) => ({ ...prev, acquired_date: event.target.value }))} />
            </label>
          ) : null}
          {isPossessions ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Reference / serial number</span>
              <input style={inputStyle} value={form.serial_number} onChange={(event) => setForm((prev) => ({ ...prev, serial_number: event.target.value }))} />
            </label>
          ) : null}
          {isPossessions ? (
            <label style={fieldStyle}>
              <span style={labelStyle}>Location</span>
              <input style={inputStyle} value={form.location} onChange={(event) => setForm((prev) => ({ ...prev, location: event.target.value }))} />
            </label>
          ) : null}
          {/* V5.2 rule 48: people are added through the People section ("Save and add person"), not inline fields. */}
          {!isTrustedContacts && !canShowLinkedPeople ? (
            legalLinkedContactDefinition ? (
              legalContactFields
            ) : (
            <>
              <label style={fieldStyle}>
                <span style={labelStyle}>Contact name</span>
                <input style={inputStyle} value={form.contact_name} onChange={(event) => setForm((prev) => ({ ...prev, contact_name: event.target.value }))} />
              </label>
              <label style={fieldStyle}>
                <span style={labelStyle}>Contact email</span>
                <input style={inputStyle} value={form.contact_email} onChange={(event) => setForm((prev) => ({ ...prev, contact_email: event.target.value }))} />
              </label>
              <label style={fieldStyle}>
                <span style={labelStyle}>Contact role</span>
                <input style={inputStyle} value={form.contact_role} onChange={(event) => setForm((prev) => ({ ...prev, contact_role: event.target.value }))} />
              </label>
            </>
            )
          ) : null}
          {!usesStructuredWorkspaceForm && !showNarrativeNotes ? null : (
            <label style={{ ...fieldStyle, gridColumn: isNarrativeDocumentWorkspace ? "1 / -1" : undefined }}>
              <span style={labelStyle}>
                {isNarrativeDocumentWorkspace && !editingId
                  ? `${narrativeNotesLabel} (or a short description, or upload the document)`
                  : isNarrativeDocumentWorkspace
                    ? narrativeNotesLabel
                    : "Notes"}
              </span>
              <textarea style={textAreaStyle} value={form.notes} onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))} />
            </label>
          )}
        </div>
        )}

        {showInlineDocumentUpload ? (
          isPossessions ? null : (
          <InlineDocumentUploadField
            files={pendingDocumentFiles}
            onFilesSelected={stageDocumentFiles}
            onRemoveFile={removePendingDocumentFile}
            disabled={saving}
          />
          )
        ) : null}

        {formVisible ? (
          <div style={{ display: "grid", gap: 12 }}>
            {submitError ? (
              <div
                role="alert"
                style={{
                  border: "1px solid var(--lf-status-rejected-bg)",
                  background: "var(--lf-status-rejected-bg)",
                  color: "var(--lf-status-rejected-text)",
                  borderRadius: 10,
                  padding: 12,
                  fontSize: 13,
                  display: "grid",
                  gap: 4,
                }}
              >
                <div style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                  <Icon name="error" size={16} />
                  Save blocked
                </div>
                <div>{submitError}</div>
              </div>
            ) : null}
            {usesCanonicalAssets && hasStagedExtractionInput ? (
              <label style={confirmationCardStyle}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                  <Icon name="fact_check" size={18} />
                  Review before saving
                </span>
                <span style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                  {isCanonicalTask
                    ? "Confirm the task details and any staged document uploads before saving this record."
                    : isCanonicalExecutor
                    ? "Confirm the executor details and any staged document uploads before saving this record."
                    : isCanonicalBeneficiary
                    ? "Confirm the beneficiary details and any staged document uploads before saving this record."
                    : isCanonicalProperty
                    ? "Confirm the property details and any staged document uploads before saving this record."
                    : isCanonicalBusiness
                      ? "Confirm the business interest details and any staged document uploads before saving this record."
                      : isCanonicalDigital
                        ? "Confirm the digital record details and any staged document uploads before saving this record."
                    : "Confirm the account details and any staged document uploads before saving this record."}
                </span>
                <span style={{ color: "var(--lf-text)", fontSize: 13 }}>
                  {isCanonicalTask
                    ? [
                        form.title.trim() || "Task",
                        form.task_priority === "__other" ? form.task_priority_other.trim() || "Priority not set" : form.task_priority || "Priority not set",
                        form.task_status === "__other" ? form.task_status_other.trim() || "Status not set" : form.task_status || "Status not set",
                      ].join(" · ")
                    : isCanonicalExecutor
                    ? [
                        form.title.trim() || "Executor",
                        form.executor_type === "__other" ? form.executor_type_other.trim() || "Role not set" : form.executor_type || "Role not set",
                        form.executor_status === "__other" ? form.executor_status_other.trim() || "Status not set" : form.executor_status || "Status not set",
                      ].join(" · ")
                    : isCanonicalBeneficiary
                    ? [
                        form.title.trim() || "Beneficiary",
                        form.beneficiary_relationship_to_user === "__other" ? form.beneficiary_relationship_to_user_other.trim() || "Relationship not set" : form.beneficiary_relationship_to_user || "Relationship not set",
                        form.beneficiary_status === "__other" ? form.beneficiary_status_other.trim() || "Status not set" : form.beneficiary_status || "Status not set",
                      ].join(" · ")
                    : isCanonicalProperty
                    ? [
                        form.title.trim() || "Property asset",
                        form.property_address.trim() || "No address yet",
                        form.mortgage_status === "__other" ? form.mortgage_status_other.trim() || "Mortgage status not set" : form.mortgage_status || "Mortgage status not set",
                      ].join(" · ")
                    : isCanonicalBusiness
                      ? [
                          form.title.trim() || "Business interest",
                          form.business_type === "__other" ? form.business_type_other.trim() || "Business type not set" : form.business_type || "Business type not set",
                          form.business_status === "__other" ? form.business_status_other.trim() || "Status not set" : form.business_status || "Status not set",
                        ].join(" · ")
                      : isCanonicalDigital
                        ? [
                            form.title.trim() || "Digital asset",
                            form.digital_asset_type === "__other" ? form.digital_asset_type_other.trim() || "Asset type not set" : form.digital_asset_type || "Asset type not set",
                            form.digital_status === "__other" ? form.digital_status_other.trim() || "Status not set" : form.digital_status || "Status not set",
                          ].join(" · ")
                    : `${form.bank_name.trim() || form.title.trim() || "Bank account"} · ${form.account_number ? maskAllButLast(form.account_number) : "No account number yet"} · ${form.sort_code ? maskAllButLast(form.sort_code) : "No sort code yet"}`}
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={assetReviewConfirmed}
                    onChange={(event) => setAssetReviewConfirmed(event.target.checked)}
                    disabled={saving}
                  />
                  {isCanonicalTask
                    ? "I confirm these task details and staged files are correct before save."
                    : isCanonicalExecutor
                    ? "I confirm these executor details and staged files are correct before save."
                    : isCanonicalBeneficiary
                    ? "I confirm these beneficiary details and staged files are correct before save."
                    : isCanonicalProperty
                    ? "I confirm these property details and staged files are correct before save."
                    : isCanonicalBusiness
                      ? "I confirm these business details and staged files are correct before save."
                      : isCanonicalDigital
                        ? "I confirm these digital asset details and staged files are correct before save."
                    : "I confirm these bank details and staged files are correct before save."}
                </span>
              </label>
            ) : null}
          </div>
        ) : null}

        {formVisible && editingId ? (
          <div style={{ display: "grid", gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Current attachments</div>
            {attachments.filter((item) => item.record_id === editingId).length === 0 ? (
              <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>No documents attached to this record yet.</div>
            ) : (
              <AttachmentGallery
                items={attachments
                  .filter((item) => item.record_id === editingId)
                  .map((item) => ({
                    id: item.id,
                    fileName: item.display_title || item.file_name,
                    originalFileName: item.file_name,
                    mimeType: item.mime_type,
                    createdAt: item.created_at,
                    thumbnailUrl: isImageAttachment(item) ? photoPreviews[item.record_id] ?? "" : "",
                    attachment: item,
                  }))}
                emptyText="No documents attached to this record yet."
                onResolvePreviewUrl={(entry) => getAttachmentSignedUrl(entry.attachment, 120)}
                onDownload={(entry) => void downloadAttachment(entry.attachment)}
                onPrint={(entry) => void printAttachment(entry.attachment)}
                onRemove={viewer.mode === "linked" || viewer.readOnly ? undefined : (entry) => void removeAttachment(entry.attachment)}
                onRename={viewer.mode === "linked" || viewer.readOnly ? undefined : (entry, title) => renameAttachment(entry.attachment, title)}
              />
            )}
          </div>
        ) : null}
        {!showNarrativeNotes && !usesStructuredWorkspaceForm ? <button type="button" style={ghostBtn} onClick={() => setShowNarrativeNotes(true)}><Icon name="add" size={16} /> Add notes</button> : null}
        {!editingId && canShowLinkedPeople && canCreateRecords ? <section className="lf-v52-form-people" aria-label="People on this record">
          <h3>{linkedPeopleConfig(sectionKey, categoryKey)?.formHeading ?? linkedPeopleConfig(sectionKey, categoryKey)?.heading} (optional)</h3>
          {/* One Save (UX review 2): saving a new Will or Power of Attorney goes straight on to choosing the people.
              Other records (insurance, pensions…) keep people optional: a separate button, never opened by Save. */}
          {savesThenChoosesPeople ? <p>When you save, we’ll ask you to choose {categoryKey === "power-of-attorney" ? "your attorney" : "your executors"} from your People. You can skip it. Linking someone doesn’t give them access.</p> : <>
          <p>We save this first, then you choose the people linked to it from your People. Linking someone doesn’t give them access.</p>
          <button type="button" disabled={saving} onClick={() => void saveRecord(true)}>{saving ? "Saving…" : linkedPeopleConfig(sectionKey, categoryKey)?.formAction ?? "Save, then add a person"}</button></>}
        </section> : null}
        {submitError ? <div ref={submitErrorRef} tabIndex={-1} className="lf-v4-form-error"><Icon name="error" size={16} /><span><strong>Not saved yet.</strong> {submitError}</span></div> : null}
        </div>
        <div className="lf-v4-form-footer">
          <span className="lf-v4-form-security"><Icon name="lock" size={16} />Stored securely. Not shared with anyone.</span>
          <div className="lf-v4-form-actions">
            <button type="button" className="lf-v4-form-cancel" style={ghostBtn} onClick={cancelForm}><Icon name="close" size={16} />Cancel</button>
            {(!editingId ? canCreateRecords : canEditWorkspaceRow(editingId)) ? <button type="button" className="lf-v4-form-save" style={primaryBtn} disabled={saving} onClick={() => void saveRecord(savesThenChoosesPeople)} title={editingId ? "Save changes to this record" : "Save this new record"}>
              <Icon name="save" size={16} style={{ marginRight: 6, verticalAlign: "text-bottom" }} />
              {saving ? (savedConfirmation ? "Saved" : "Saving...") : <><span className="lf-v4-form-save-desktop">{editingId ? "Save changes" : statementPrefill ? "Confirm and add to Vault" : saveLabel}</span><span className="lf-v4-form-save-mobile">{editingId ? "Save changes" : statementPrefill ? "Confirm and add" : "Save record"}</span></>}
            </button> : null}
            {editingId && viewer.mode !== "linked" ? <button type="button" className="lf-v4-form-delete" style={dangerBtn} onClick={() => void deleteRecord(editingId)}><Icon name="delete" size={16} />Delete</button> : null}
          </div>
        </div>
      </section>
      ) : null}
    </section>
  );
}

function InlineDocumentUploadField({
  files,
  onFilesSelected,
  onRemoveFile,
  disabled,
  accept = DOCUMENT_UPLOAD_ACCEPT,
  helpText = "Drop a file here or choose one. Photos, PDFs and documents up to 15 MB.",
  label,
  showPreviews = false,
}: {
  files: File[];
  onFilesSelected: (files: File[] | FileList) => void;
  onRemoveFile: (index: number) => void;
  disabled: boolean;
  accept?: string;
  helpText?: string;
  label?: string;
  showPreviews?: boolean;
}) {
  const previews = useMemo(
    () => (showPreviews ? files.map((file) => (file.type.startsWith("image/") ? URL.createObjectURL(file) : "")) : []),
    [files, showPreviews],
  );
  useEffect(() => () => { previews.forEach((url) => { if (url) URL.revokeObjectURL(url); }); }, [previews]);
  return (
    <label
      className="lf-will-upload-field lf-shared-document-upload-field"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        onFilesSelected(event.dataTransfer.files);
      }}
    >
      <span style={labelStyle}>{label ?? (files.length ? `${files.length} document${files.length === 1 ? "" : "s"} or photos selected` : "Add documents or photos")}</span>
      {previews.some(Boolean) ? (
        <span className="lf-possession-photo-previews">
          {previews.map((url, index) => (url ? <img key={url} src={url} alt={`Selected photo ${index + 1}`} /> : null))}
        </span>
      ) : null}
      <span className="lf-will-upload-control lf-shared-document-upload-control">
        <span className="lf-will-upload-icon">
          <Icon name="note_add" size={24} />
        </span>
        <span className="lf-will-upload-copy">
          {helpText}
        </span>
      </span>
      {files.length ? (
        <span className="lf-pending-document-list">
          {files.map((file, index) => (
            <span key={`${file.name}-${file.size}-${index}`} className="lf-pending-document-item">
              <span>{file.name}</span>
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  onRemoveFile(index);
                }}
                disabled={disabled}
                aria-label={`Remove ${file.name}`}
              >
                <Icon name="close" size={14} />
              </button>
            </span>
          ))}
        </span>
      ) : null}
      <input
        type="file"
        aria-label="Add documents or photos"
        multiple
        accept={accept}
        disabled={disabled}
        style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
        onChange={(event) => {
          onFilesSelected(event.target.files ?? []);
          event.currentTarget.value = "";
        }}
      />
    </label>
  );
}

function withSelectPlaceholder(options: Array<{ value: string; label: string }>, label: string) {
  return options.some((option) => option.value === "")
    ? options
    : [{ value: "", label }, ...options];
}

function FinanceFields({
  sectionKey,
  categoryKey,
  form,
  setForm,
  showValidation,
  taskRelationOptions = [],
  taskExecutorOptions = [],
  taskBeneficiaryOptions = [],
  paymentLinkOptions = { from: [], to: [] },
}: {
  sectionKey: string;
  categoryKey: string;
  paymentLinkOptions?: PaymentLinkOptions;
  form: EditForm;
  setForm: (value: EditForm | ((prev: EditForm) => EditForm)) => void;
  showValidation: boolean;
  taskRelationOptions?: Array<{ value: string; label: string }>;
  taskExecutorOptions?: Array<{ value: string; label: string }>;
  taskBeneficiaryOptions?: Array<{ value: string; label: string }>;
}) {
  const fieldErrors = (config: AssetCategoryFormConfig, values: Record<string, string>) => showValidation ? validateAssetFormValues(config, values) : {};
  if (sectionKey === "personal" && categoryKey === "tasks") {
    if (!TASK_FORM_CONFIG) {
      return <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>Task form configuration is unavailable.</div>;
    }
    const taskValues = taskFormToConfigValues(form);
    const taskConfig = buildTaskConfig(TASK_FORM_CONFIG, {
      relatedAssetOptions: taskRelationOptions,
      executorOptions: taskExecutorOptions,
      beneficiaryOptions: taskBeneficiaryOptions,
    });
    const taskErrors = fieldErrors(taskConfig, taskValues);

    return (
      <div style={{ display: "grid", gap: 16 }}>
        <FormSection title="Task" description="Track the action and attach it to a real canonical asset or record.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(taskConfig, ["title", "description", "related_asset_id", "priority", "task_status"])}
            values={taskValues}
            errors={taskErrors}
            onChange={(key, value) => {
              setForm((prev) => applyTaskConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Assignment" description="Optionally assign the task to canonical executor or beneficiary records.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(taskConfig, ["assigned_executor_asset_id", "assigned_beneficiary_asset_id", "instruction_reference"])}
            values={taskValues}
            errors={taskErrors}
            onChange={(key, value) => {
              setForm((prev) => applyTaskConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Dates & notes" description="Track due and completion dates plus any supporting notes.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(taskConfig, ["due_date", "completion_date", "notes"])}
            values={taskValues}
            errors={taskErrors}
            onChange={(key, value) => {
              setForm((prev) => applyTaskConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
      </div>
    );
  }

  if (sectionKey === "legal" && categoryKey === "identity-documents") {
    if (!IDENTITY_DOCUMENT_FORM_CONFIG) {
      return <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>Identity document form configuration is unavailable.</div>;
    }
    const legalContactDefinition = getLegalLinkedContactDefinition(categoryKey);
    const identityValues = identityDocumentFormToConfigValues(form);
    const identityErrors = fieldErrors(IDENTITY_DOCUMENT_FORM_CONFIG, identityValues);

    return (
      <div style={{ display: "grid", gap: 16 }}>
        <FormSection title="Document details" description="Keep the key identity reference details in the saved record, then attach scans or photos below.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(IDENTITY_DOCUMENT_FORM_CONFIG, ["title", "identity_document_type", "identity_document_number", "identity_document_country"])}
            values={identityValues}
            errors={identityErrors}
            onChange={(key, value) => {
              setForm((prev) => applyIdentityDocumentConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Dates and notes" description="Track issue and renewal dates so the document can be reviewed without opening edit mode later.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(IDENTITY_DOCUMENT_FORM_CONFIG, ["identity_issue_date", "renewal_date", "notes"])}
            values={identityValues}
            errors={identityErrors}
            onChange={(key, value) => {
              setForm((prev) => applyIdentityDocumentConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection
          title={legalContactDefinition?.contactNameLabel ?? "Linked contact"}
          description={legalContactDefinition?.description ?? "Optionally link the named person or family contact attached to this document."}
        >
          <div className="lf-content-grid">
            <FieldInput label={legalContactDefinition?.contactNameLabel ?? "Contact name"} value={form.contact_name} onChange={(value) => setForm((prev) => ({ ...prev, contact_name: value }))} />
            <FieldInput label={legalContactDefinition?.contactEmailLabel ?? "Contact email"} value={form.contact_email} onChange={(value) => setForm((prev) => ({ ...prev, contact_email: value }))} />
            <FieldInput label={legalContactDefinition?.contactRoleLabel ?? "Contact role"} value={form.contact_role} onChange={(value) => setForm((prev) => ({ ...prev, contact_role: value }))} />
          </div>
        </FormSection>
      </div>
    );
  }

  if (sectionKey === "digital" && categoryKey === "digital") {
    if (!DIGITAL_FORM_CONFIG) {
      return <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>Digital form configuration is unavailable.</div>;
    }
    const digitalValues = digitalFormToConfigValues(form);
    const digitalErrors = fieldErrors(DIGITAL_FORM_CONFIG, digitalValues);

    return (
      <ConfigDrivenAssetFields
          config={DIGITAL_FORM_CONFIG}
          values={digitalValues}
          errors={digitalErrors}
          onChange={(key, value) => {
            setForm((prev) => applyDigitalConfigFieldChange(prev, key, value));
          }}
      />
    );
  }

  if (sectionKey === "personal" && categoryKey === "social-media") {
    if (!SOCIAL_MEDIA_FORM_CONFIG) {
      return <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>Social media form configuration is unavailable.</div>;
    }
    const socialValues = socialMediaFormToConfigValues(form);
    const socialErrors = fieldErrors(SOCIAL_MEDIA_FORM_CONFIG, socialValues);

    return (
      <div style={{ display: "grid", gap: 16 }}>
        <FormSection title="Account" description="Capture the platform, profile URL, and handle so someone can recognise and locate the account quickly.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(SOCIAL_MEDIA_FORM_CONFIG, ["title", "social_profile_url", "social_username", "social_login_email"])}
            values={socialValues}
            errors={socialErrors}
            onChange={(key, value) => {
              setForm((prev) => applySocialMediaConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Access & recovery" description="Store hints and recovery notes only when they help with handover and review.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(SOCIAL_MEDIA_FORM_CONFIG, ["social_credential_hint", "social_recovery_notes", "notes"])}
            values={socialValues}
            errors={socialErrors}
            onChange={(key, value) => {
              setForm((prev) => applySocialMediaConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
      </div>
    );
  }

  if (sectionKey === "personal" && categoryKey === "beneficiaries") {
    if (!BENEFICIARY_FORM_CONFIG) {
      return <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>Beneficiary form configuration is unavailable.</div>;
    }
    const beneficiaryValues = beneficiaryFormToConfigValues(form);
    const beneficiaryErrors = fieldErrors(BENEFICIARY_FORM_CONFIG, beneficiaryValues);

    return (
      <div style={{ display: "grid", gap: 16 }}>
        <FormSection title="Identity" description="Core beneficiary identity and date of birth details.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(BENEFICIARY_FORM_CONFIG, ["title", "preferred_name", "date_of_birth", "identification_reference"])}
            values={beneficiaryValues}
            errors={beneficiaryErrors}
            onChange={(key, value) => {
              setForm((prev) => applyBeneficiaryConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Relationship" description="Define how this beneficiary relates to you and how they should be treated.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(BENEFICIARY_FORM_CONFIG, ["relationship_to_user", "beneficiary_type", "beneficiary_status", "share_percentage"])}
            values={beneficiaryValues}
            errors={beneficiaryErrors}
            onChange={(key, value) => {
              setForm((prev) => applyBeneficiaryConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Contact details" description="Use the shared contact fields for beneficiary communications.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(BENEFICIARY_FORM_CONFIG, ["contact_email", "contact_phone"])}
            values={beneficiaryValues}
            errors={beneficiaryErrors}
            onChange={(key, value) => {
              setForm((prev) => applyBeneficiaryConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Address" description="Store address details only when they are needed for estate administration.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(BENEFICIARY_FORM_CONFIG, ["beneficiary_address", "country_code"])}
            values={beneficiaryValues}
            errors={beneficiaryErrors}
            onChange={(key, value) => {
              setForm((prev) => applyBeneficiaryConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Supporting information" description="Capture any extra context or executor notes.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(BENEFICIARY_FORM_CONFIG, ["notes"])}
            values={beneficiaryValues}
            errors={beneficiaryErrors}
            onChange={(key, value) => {
              setForm((prev) => applyBeneficiaryConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
      </div>
    );
  }

  if (sectionKey === "personal" && categoryKey === "executors") {
    if (!EXECUTOR_FORM_CONFIG) {
      return <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>Executor form configuration is unavailable.</div>;
    }
    const executorValues = executorFormToConfigValues(form);
    const executorErrors = fieldErrors(EXECUTOR_FORM_CONFIG, executorValues);

    return (
      <div style={{ display: "grid", gap: 16 }}>
        <FormSection title="Identity" description="Core identity and role details for the executor or trusted contact.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(EXECUTOR_FORM_CONFIG, ["title", "executor_type", "appointed_on", "identity_reference"])}
            values={executorValues}
            errors={executorErrors}
            onChange={(key, value) => {
              setForm((prev) => applyExecutorConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Relationship" description="Capture relationship, authority, and jurisdiction for this contact.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(EXECUTOR_FORM_CONFIG, ["relationship_to_user", "authority_level", "jurisdiction", "executor_status"])}
            values={executorValues}
            errors={executorErrors}
            onChange={(key, value) => {
              setForm((prev) => applyExecutorConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Contact details" description="Sensitive contact details are stored through the encrypted payload path only.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(EXECUTOR_FORM_CONFIG, ["contact_email", "contact_phone", "executor_address"])}
            values={executorValues}
            errors={executorErrors}
            onChange={(key, value) => {
              setForm((prev) => applyExecutorConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
        <FormSection title="Supporting links" description="Reference related beneficiaries or wishes by name only; no new schema links are introduced.">
          <ConfigDrivenAssetFields
            config={pickConfigFields(EXECUTOR_FORM_CONFIG, ["beneficiary_reference", "instruction_reference", "notes"])}
            values={executorValues}
            errors={executorErrors}
            onChange={(key, value) => {
              setForm((prev) => applyExecutorConfigFieldChange(prev, key, value));
            }}
          />
        </FormSection>
      </div>
    );
  }

  if (sectionKey === "business" && categoryKey === "business") {
    if (!BUSINESS_FORM_CONFIG) {
      return <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>Business form configuration is unavailable.</div>;
    }
    const businessValues = businessFormToConfigValues(form);
    const businessErrors = fieldErrors(BUSINESS_FORM_CONFIG, businessValues);

    return (
      <ConfigDrivenAssetFields
          config={BUSINESS_FORM_CONFIG}
          values={businessValues}
          errors={businessErrors}
          onChange={(key, value) => {
            setForm((prev) => applyBusinessConfigFieldChange(prev, key, value));
          }}
      />
    );
  }

  if (sectionKey === "property" && categoryKey === "property") {
    if (!PROPERTY_FORM_CONFIG) {
      return <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>Property form configuration is unavailable.</div>;
    }
    const propertyValues = propertyFormToConfigValues(form);
    const propertyErrors = fieldErrors(PROPERTY_FORM_CONFIG, propertyValues);

    return (
      <ConfigDrivenAssetFields
          config={PROPERTY_FORM_CONFIG}
          values={propertyValues}
          errors={propertyErrors}
          onChange={(key, value) => {
            setForm((prev) => applyPropertyConfigFieldChange(prev, key, value));
          }}
      />
    );
  }

  if (categoryKey === "bank") {
    if (!BANK_FORM_CONFIG) {
      return <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>Bank form configuration is unavailable.</div>;
    }
    const bankValues = bankFormToConfigValues(form);
    const bankErrors = fieldErrors(BANK_FORM_CONFIG, bankValues);

    return (
      <ConfigDrivenAssetFields
          config={BANK_FORM_CONFIG}
          values={bankValues}
          errors={bankErrors}
          primaryFieldKeys={["account_number", "sort_code"]}
          onChange={(key, value) => {
            setForm((prev) => applyBankConfigFieldChange(prev, key, value));
          }}
      />
    );
  }

  if (categoryKey === "investments") {
    return (
      <FinanceFormLayout required={<>
        <FieldInput label="Provider / platform name" required value={form.investment_provider} onChange={(value) => setForm((prev) => ({ ...prev, investment_provider: value }))} />
        <FieldSelect label="Investment type" required value={form.investment_type} options={INVESTMENT_SELECT_OPTIONS} onChange={(value) => setForm((prev) => ({ ...prev, investment_type: value }))} />
        <CurrencyAmountField label="Estimated value" value={form.value_major} currency={form.currency_code} onValueChange={(value) => setForm((prev) => ({ ...prev, value_major: value }))} onCurrencyChange={(value) => setForm((prev) => ({ ...prev, currency_code: value }))} />
      </>} optional={[
        { title: "Account details", description: "Reference, ownership and beneficiary", icon: "account_balance", fields: <>
          <FieldInput label="Account/reference number" value={form.investment_reference} onChange={(value) => setForm((prev) => ({ ...prev, investment_reference: value }))} />
          <FieldSelect label="Ownership type" value={form.ownership_type} options={OWNERSHIP_TYPE_OPTIONS} onChange={(value) => setForm((prev) => ({ ...prev, ownership_type: value }))} />
          <div className="lf-v4-form-span"><FieldInput label="Beneficiary notes" value={form.beneficiary_notes} onChange={(value) => setForm((prev) => ({ ...prev, beneficiary_notes: value }))} /></div>
        </> },
        { title: "Adviser and online access", description: "Name, contact and portal", icon: "support_agent", fields: <>
          <FieldInput label="Adviser name" value={form.adviser_name} onChange={(value) => setForm((prev) => ({ ...prev, adviser_name: value }))} />
          <FieldInput label="Adviser company" value={form.adviser_company} onChange={(value) => setForm((prev) => ({ ...prev, adviser_company: value }))} />
          <FieldInput label="Adviser phone" type="tel" value={form.adviser_phone} onChange={(value) => setForm((prev) => ({ ...prev, adviser_phone: value }))} />
          <FieldInput label="Adviser email" type="email" value={form.adviser_email} onChange={(value) => setForm((prev) => ({ ...prev, adviser_email: value }))} />
          <div className="lf-v4-form-span"><FieldInput label="Online portal URL" value={form.investment_portal_url} onChange={(value) => setForm((prev) => ({ ...prev, investment_portal_url: value }))} /></div>
        </> },
        { title: "Notes", description: "Additional context", icon: "description", fields: <div className="lf-v4-form-span"><FieldTextArea label="Notes" value={form.notes} onChange={(value) => setForm((prev) => ({ ...prev, notes: value }))} /></div> },
      ]} />
    );
  }

  if (categoryKey === "pensions") {
    return (
      <FinanceFormLayout required={<>
        <FieldInput label="Pension provider" required value={form.pension_provider} onChange={(value) => setForm((prev) => ({ ...prev, pension_provider: value }))} />
        <FieldSelect label="Pension type" required value={form.pension_type} options={PENSION_SELECT_OPTIONS} onChange={(value) => setForm((prev) => ({ ...prev, pension_type: value }))} />
        <CurrencyAmountField label="Estimated value" value={form.value_major} currency={form.currency_code} onValueChange={(value) => setForm((prev) => ({ ...prev, value_major: value }))} onCurrencyChange={(value) => setForm((prev) => ({ ...prev, currency_code: value }))} />
      </>} optional={[
        { title: "Scheme details", description: "Membership, employer and beneficiary", icon: "savings", fields: <>
          <FieldInput label="Policy/member number" value={form.pension_member_number} onChange={(value) => setForm((prev) => ({ ...prev, pension_member_number: value }))} />
          <FieldInput label="Employer name" value={form.employer_name} onChange={(value) => setForm((prev) => ({ ...prev, employer_name: value }))} />
          <FieldInput label="Scheme name" value={form.scheme_name} onChange={(value) => setForm((prev) => ({ ...prev, scheme_name: value }))} />
          <FieldInput label="Beneficiary / nominated person" value={form.pension_beneficiary} onChange={(value) => setForm((prev) => ({ ...prev, pension_beneficiary: value }))} />
        </> },
        { title: "Provider contact", description: "Phone, email, address and portal", icon: "support_agent", fields: <>
          <FieldInput label="Provider phone" type="tel" value={form.provider_phone} onChange={(value) => setForm((prev) => ({ ...prev, provider_phone: value }))} />
          <FieldInput label="Provider email" type="email" value={form.provider_email} onChange={(value) => setForm((prev) => ({ ...prev, provider_email: value }))} />
          <FieldInput label="Provider address" value={form.provider_address} onChange={(value) => setForm((prev) => ({ ...prev, provider_address: value }))} />
          <FieldInput label="Online portal URL" value={form.pension_portal_url} onChange={(value) => setForm((prev) => ({ ...prev, pension_portal_url: value }))} />
        </> },
        { title: "Notes", description: "Additional context", icon: "description", fields: <div className="lf-v4-form-span"><FieldTextArea label="Notes" value={form.notes} onChange={(value) => setForm((prev) => ({ ...prev, notes: value }))} /></div> },
      ]} />
    );
  }

  if (categoryKey === CARDS_CATEGORY) {
    return <CardFields form={form} setForm={setForm} options={paymentLinkOptions} />;
  }

  if (categoryKey === DIRECT_DEBIT_CATEGORY) {
    return <DirectDebitFields form={form} setForm={setForm} options={paymentLinkOptions} />;
  }

  if (categoryKey === "insurance") {
    return (
      <FinanceFormLayout required={<>
        <FieldInput label="Insurer name" required value={form.insurer_name} onChange={(value) => setForm((prev) => ({ ...prev, insurer_name: value }))} />
        <FieldSelect label="Policy type" required value={form.policy_type} options={INSURANCE_SELECT_OPTIONS} onChange={(value) => setForm((prev) => ({ ...prev, policy_type: value }))} />
        <CurrencyAmountField label="Cover amount" value={form.cover_amount} currency={form.currency_code} onValueChange={(value) => setForm((prev) => ({ ...prev, cover_amount: value }))} onCurrencyChange={(value) => setForm((prev) => ({ ...prev, currency_code: value }))} />
      </>} optional={[
        { title: "Policy details", description: "Number, insured item and renewal", icon: "health_and_safety", fields: <>
          <FieldInput label="Policy number" value={form.policy_number} onChange={(value) => setForm((prev) => ({ ...prev, policy_number: value }))} />
          <FieldInput label="Insured person/item" value={form.insured_item} onChange={(value) => setForm((prev) => ({ ...prev, insured_item: value }))} />
          <FieldInput label="Renewal date" type="date" value={form.renewal_date} onChange={(value) => setForm((prev) => ({ ...prev, renewal_date: value }))} />
        </> },
        { title: "Contacts", description: "Insurer and broker details", icon: "support_agent", fields: <>
          <FieldInput label="Insurer phone" type="tel" value={form.insurer_phone} onChange={(value) => setForm((prev) => ({ ...prev, insurer_phone: value }))} />
          <FieldInput label="Insurer email" type="email" value={form.insurer_email} onChange={(value) => setForm((prev) => ({ ...prev, insurer_email: value }))} />
          <FieldInput label="Broker/adviser name" value={form.broker_name} onChange={(value) => setForm((prev) => ({ ...prev, broker_name: value }))} />
          <FieldInput label="Broker/adviser contact" value={form.broker_contact} onChange={(value) => setForm((prev) => ({ ...prev, broker_contact: value }))} />
        </> },
        { title: "Notes", description: "Additional context", icon: "description", fields: <div className="lf-v4-form-span"><FieldTextArea label="Notes" value={form.notes} onChange={(value) => setForm((prev) => ({ ...prev, notes: value }))} /></div> },
      ]} />
    );
  }

  return (
    <FinanceFormLayout required={<>
      <FieldSelect label="Type" required value={form.debt_type} options={DEBT_SELECT_OPTIONS} onChange={(value) => setForm((prev) => ({ ...prev, debt_type: value }))} />
      <div className="lf-v52-payee-field">
        {findProviderBrand(form.creditor_name)?.logo ? <BrandMark name={form.creditor_name} logoPath={findProviderBrand(form.creditor_name)?.logo ?? undefined} /> : null}
        <FieldInput label={debtLenderLabel(form.debt_type)} required value={form.creditor_name} onChange={(value) => setForm((prev) => ({ ...prev, creditor_name: value }))} />
      </div>
      <CurrencyAmountField label="Amount left to pay" value={form.outstanding_balance} currency={form.currency_code} onValueChange={(value) => setForm((prev) => ({ ...prev, outstanding_balance: value }))} onCurrencyChange={(value) => setForm((prev) => ({ ...prev, currency_code: value }))} />
      {isSecuredDebt(form.debt_type) ? (
        <FieldLogoPicker
          label="Secured on"
          value={wantsNewProperty(form, paymentLinkOptions) ? NEW_PROPERTY : form.debt_property_id}
          options={[
            ...toPickerOptions(paymentLinkOptions.properties ?? []).map((option) => ({ ...option, detail: "Property" })),
            { value: NEW_PROPERTY, label: "Add a new property", detail: "It will be saved in Property too", icon: "add" },
          ]}
          placeholder="Which property is this on?"
          onChange={(value) => setForm((prev) => ({ ...prev, debt_property_id: value }))}
        />
      ) : null}
      {isSecuredDebt(form.debt_type) && wantsNewProperty(form, paymentLinkOptions) ? (
        <fieldset className="lf-v52-new-property lf-v4-form-span">
          <legend>The property it&apos;s on</legend>
          <p>We&apos;ll add this to Property as well, linked to this {debtLenderLabel(form.debt_type) === "Mortgage lender" ? "mortgage" : "loan"}.</p>
          <FieldInput label="Property address" required value={form.debt_new_property_address} onChange={(value) => setForm((prev) => ({ ...prev, debt_new_property_address: value }))} />
          <FieldSelect label="Property type" required value={form.debt_new_property_type} options={PROPERTY_TYPE_OPTIONS.filter((option) => option.value !== "__other")} onChange={(value) => setForm((prev) => ({ ...prev, debt_new_property_type: value }))} />
          <FieldSelect label="Ownership type" required value={form.debt_new_property_ownership} options={PROPERTY_OWNERSHIP_OPTIONS.filter((option) => option.value !== "__other")} onChange={(value) => setForm((prev) => ({ ...prev, debt_new_property_ownership: value }))} />
          <FieldSelect label="Occupancy" required value={form.debt_new_property_occupancy} options={PROPERTY_OCCUPANCY_OPTIONS.filter((option) => option.value !== "__other")} onChange={(value) => setForm((prev) => ({ ...prev, debt_new_property_occupancy: value }))} />
          <FieldSelect label="Country" required value={form.debt_new_property_country} options={COUNTRY_OPTIONS.filter((option) => option.value !== "__other")} onChange={(value) => setForm((prev) => ({ ...prev, debt_new_property_country: value }))} />
          <FieldInput label="Estimated value (optional)" type="number" value={form.debt_new_property_value} onChange={(value) => setForm((prev) => ({ ...prev, debt_new_property_value: value }))} />
        </fieldset>
      ) : null}
      {debtTypeHint(form.debt_type) ? <p className="lf-v52-payment-hint lf-v4-form-span">{debtTypeHint(form.debt_type)}</p> : null}
    </>} optional={[
      { title: "Loan details", description: "Reference, borrower and repayment", icon: "credit_card", fields: <>
        <FieldInput label="Account/reference number" value={form.debt_reference} onChange={(value) => setForm((prev) => ({ ...prev, debt_reference: value }))} />
        <FieldInput label="Borrower name" value={form.debtor_name} onChange={(value) => setForm((prev) => ({ ...prev, debtor_name: value }))} />
        <FieldInput label="Repayment amount" type="number" value={form.repayment_amount} onChange={(value) => setForm((prev) => ({ ...prev, repayment_amount: value }))} />
        <FieldInput label="Repayment frequency" value={form.repayment_frequency} onChange={(value) => setForm((prev) => ({ ...prev, repayment_frequency: value }))} />
        <FieldInput label="Interest rate" type="number" value={form.interest_rate} onChange={(value) => setForm((prev) => ({ ...prev, interest_rate: value }))} />
      </> },
      { title: "Lender contact", description: "Phone, email and address", icon: "support_agent", fields: <>
        <FieldInput label="Creditor phone" type="tel" value={form.creditor_phone} onChange={(value) => setForm((prev) => ({ ...prev, creditor_phone: value }))} />
        <FieldInput label="Creditor email" type="email" value={form.creditor_email} onChange={(value) => setForm((prev) => ({ ...prev, creditor_email: value }))} />
        <FieldInput label="Creditor address" value={form.creditor_address} onChange={(value) => setForm((prev) => ({ ...prev, creditor_address: value }))} />
      </> },
      { title: "Notes", description: "Additional context", icon: "description", fields: <div className="lf-v4-form-span"><FieldTextArea label="Notes" value={form.notes} onChange={(value) => setForm((prev) => ({ ...prev, notes: value }))} /></div> },
    ]} />
  );
}

function FieldInput({
  label,
  iconName,
  value,
  onChange,
  type = "text",
  required = false,
}: {
  label: string;
  iconName?: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "number" | "date" | "email" | "tel";
  required?: boolean;
}) {
  return (
    <FormField label={label} iconName={iconName} required={required}>
      {type === "number" ? <NumberInput value={value} onChange={onChange} /> : <TextInput type={type} value={value} onChange={onChange} />}
    </FormField>
  );
}

function FieldSelect({
  label,
  iconName,
  value,
  options,
  onChange,
  required = false,
}: {
  label: string;
  iconName?: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <FormField label={label} iconName={iconName} required={required}>
      <SelectInput value={value} options={options} onChange={onChange} required={required} />
    </FormField>
  );
}

function FieldTextArea({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <FormField label={label}><TextAreaInput value={value} onChange={onChange} /></FormField>;
}

function CurrencyAmountField({
  label,
  value,
  currency,
  onValueChange,
  onCurrencyChange,
}: {
  label: string;
  value: string;
  currency: string;
  onValueChange: (value: string) => void;
  onCurrencyChange: (value: string) => void;
}) {
  const inputId = useId();
  return <div className="lf-v4-form-field">
    <label htmlFor={inputId} style={labelStyle}>{label}<RequiredIndicator /></label>
    <div className="lf-v4-currency-amount">
      <span className="lf-v4-currency-prefix">
        <select aria-label={`${label} currency`} value={currency} onChange={(event) => onCurrencyChange(event.target.value)}>
          {CURRENCY_SELECT_OPTIONS.filter((option) => option.value).map((option) => <option key={option.value} value={option.value}>{option.value}</option>)}
        </select>
        <Icon name="expand_more" size={16} />
      </span>
      <input id={inputId} aria-label={label} type="number" inputMode="decimal" value={value} onChange={(event) => onValueChange(event.target.value)} />
    </div>
  </div>;
}

function FinanceFormLayout({
  required,
  optional,
}: {
  required: ReactNode;
  optional: Array<{ title: string; description: string; icon: string; fields: ReactNode }>;
}) {
  return <GroupedAssetFormContext.Provider value><div className="lf-v4-form-sections">
    <section className="lf-v4-required-block" aria-label="Required fields">
      <h3>Required</h3>
      <p className="lf-v51-form-helper">Choose the closest option in each list. Use Other only when none fit.</p>
      <div className="lf-v4-form-grid">{required}</div>
    </section>
    {optional.length ? <details className="lf-v4-optional-group">
      <summary><Icon name="tune" size={20} /><span><strong>Optional details</strong><small>{optional.map((group) => group.title).join(" · ")}</small></span><Icon name="expand_more" size={20} /></summary>
      <div className="lf-v51-optional-groups">{optional.map((group) => <section key={group.title} aria-label={group.title}><h4>{group.title}</h4><div className="lf-v4-form-grid">{group.fields}</div></section>)}</div>
    </details> : null}
  </div></GroupedAssetFormContext.Provider>;
}

function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "grid", gap: 4 }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{title}</div>
        <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>{description}</div>
      </div>
      <div className="lf-content-grid">{children}</div>
    </section>
  );
}

function pickConfigFields(
  config: NonNullable<ReturnType<typeof getAssetCategoryFormConfig>>,
  keys: string[],
) {
  return {
    ...config,
    fields: config.fields.filter((field) => keys.includes(field.key)),
  };
}

function bankFormToConfigValues(form: EditForm): Record<string, string> {
  return {
    provider_name: form.bank_name,
    account_type: form.bank_account_type,
    account_type_other: form.bank_account_type_other,
    account_nickname: form.account_nickname,
    account_holder: form.account_holder_name,
    account_number: form.account_number,
    sort_code: form.sort_code,
    iban: form.iban,
    country: form.country,
    country_other: form.country_other,
    currency: form.currency_code,
    currency_other: form.currency_other,
    current_balance: form.value_major,
    valuation_date: form.last_updated_on,
    notes: form.notes,
  };
}

function identityDocumentFormToConfigValues(form: EditForm): Record<string, string> {
  return {
    title: form.title,
    identity_document_type: form.identity_document_type,
    identity_document_type_other: form.identity_document_type_other,
    identity_document_number: form.identity_document_number,
    identity_document_country: form.identity_document_country,
    identity_document_country_other: form.identity_document_country_other,
    identity_issue_date: form.identity_issue_date,
    renewal_date: form.renewal_date,
    notes: form.notes,
  };
}

function propertyFormToConfigValues(form: EditForm): Record<string, string> {
  return {
    title: form.title,
    property_type: form.property_type,
    property_type_other: form.property_type_other,
    ownership_type: form.property_ownership_type,
    ownership_type_other: form.property_ownership_type_other,
    property_address: form.property_address,
    property_country: form.property_country,
    property_country_other: form.property_country_other,
    occupancy_status: form.occupancy_status,
    occupancy_status_other: form.occupancy_status_other,
    tenant_name: form.tenant_name,
    tenancy_type: form.tenancy_type,
    tenancy_type_other: form.tenancy_type_other,
    managing_agent: form.managing_agent,
    managing_agent_contact: form.managing_agent_contact,
    monthly_rent: form.monthly_rent,
    tenancy_end_date: form.tenancy_end_date,
    deposit_scheme_reference: form.deposit_scheme_reference,
    lease_or_tenant_summary: form.lease_or_tenant_summary,
    estimated_value: form.value_major,
    currency: form.currency_code,
    currency_other: form.currency_other,
    valuation_date: form.property_valuation_date,
    mortgage_status: form.mortgage_status,
    mortgage_status_other: form.mortgage_status_other,
    mortgage_lender: form.mortgage_lender,
    mortgage_balance: form.mortgage_balance,
    notes: form.notes,
  };
}

function businessFormToConfigValues(form: EditForm): Record<string, string> {
  return {
    title: form.title,
    business_type: form.business_type,
    business_type_other: form.business_type_other,
    registration_number: form.business_registration_number,
    jurisdiction: form.business_jurisdiction,
    jurisdiction_other: form.business_jurisdiction_other,
    ownership_percentage: form.business_ownership_percentage,
    estimated_value: form.value_major,
    currency: form.currency_code,
    currency_other: form.currency_other,
    valuation_date: form.business_valuation_date,
    role_title: form.business_role_title,
    business_status: form.business_status,
    business_status_other: form.business_status_other,
    notes: form.notes,
  };
}

function digitalFormToConfigValues(form: EditForm): Record<string, string> {
  return {
    title: form.title,
    digital_asset_type: form.digital_asset_type,
    digital_asset_type_other: form.digital_asset_type_other,
    platform_provider: form.digital_platform_provider,
    wallet_reference: form.digital_wallet_reference,
    jurisdiction: form.digital_jurisdiction,
    jurisdiction_other: form.digital_jurisdiction_other,
    estimated_value: form.value_major,
    currency: form.currency_code,
    currency_other: form.currency_other,
    valuation_date: form.digital_valuation_date,
    access_contact: form.digital_access_contact,
    digital_status: form.digital_status,
    digital_status_other: form.digital_status_other,
    social_profile_url: form.social_profile_url,
    social_username: form.social_username,
    notes: form.notes,
  };
}

function socialMediaFormToConfigValues(form: EditForm): Record<string, string> {
  return {
    title: form.title,
    social_profile_url: form.social_profile_url,
    social_username: form.social_username,
    social_login_email: form.social_login_email,
    social_credential_hint: form.social_credential_hint,
    social_recovery_notes: form.social_recovery_notes,
    notes: form.notes,
  };
}

function beneficiaryFormToConfigValues(form: EditForm): Record<string, string> {
  return {
    title: form.title,
    preferred_name: form.beneficiary_preferred_name,
    relationship_to_user: form.beneficiary_relationship_to_user,
    relationship_to_user_other: form.beneficiary_relationship_to_user_other,
    date_of_birth: form.beneficiary_date_of_birth,
    contact_email: form.beneficiary_contact_email,
    contact_phone: form.beneficiary_contact_phone,
    beneficiary_address: form.beneficiary_address,
    country_code: form.beneficiary_country_code,
    country_code_other: form.beneficiary_country_code_other,
    beneficiary_type: form.beneficiary_type,
    beneficiary_type_other: form.beneficiary_type_other,
    beneficiary_status: form.beneficiary_status,
    beneficiary_status_other: form.beneficiary_status_other,
    share_percentage: form.beneficiary_share_percentage,
    identification_reference: form.beneficiary_identification_reference,
    notes: form.notes,
  };
}

function executorFormToConfigValues(form: EditForm): Record<string, string> {
  return {
    title: form.title,
    executor_type: form.executor_type,
    executor_type_other: form.executor_type_other,
    relationship_to_user: form.executor_relationship_to_user,
    relationship_to_user_other: form.executor_relationship_to_user_other,
    contact_email: form.executor_contact_email,
    contact_phone: form.executor_contact_phone,
    authority_level: form.executor_authority_level,
    authority_level_other: form.executor_authority_level_other,
    jurisdiction: form.executor_jurisdiction,
    jurisdiction_other: form.executor_jurisdiction_other,
    executor_status: form.executor_status,
    executor_status_other: form.executor_status_other,
    appointed_on: form.executor_appointed_on,
    executor_address: form.executor_address,
    identity_reference: form.executor_identity_reference,
    beneficiary_reference: form.executor_beneficiary_reference,
    instruction_reference: form.executor_instruction_reference,
    notes: form.notes,
  };
}

function taskFormToConfigValues(form: EditForm): Record<string, string> {
  return {
    title: form.title,
    description: form.task_description,
    related_asset_id: form.task_related_asset_id,
    assigned_executor_asset_id: form.task_assigned_executor_asset_id,
    assigned_beneficiary_asset_id: form.task_assigned_beneficiary_asset_id,
    priority: form.task_priority,
    priority_other: form.task_priority_other,
    task_status: form.task_status,
    task_status_other: form.task_status_other,
    due_date: form.task_due_date,
    completion_date: form.task_completion_date,
    instruction_reference: form.task_instruction_reference,
    notes: form.notes,
  };
}

function applyBankConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "provider_name") return { ...prev, bank_name: value };
  if (key === "account_type") return { ...prev, bank_account_type: value, bank_account_type_other: value === "__other" ? prev.bank_account_type_other : "" };
  if (key === "account_type_other") return { ...prev, bank_account_type_other: value };
  if (key === "account_nickname") return { ...prev, account_nickname: value };
  if (key === "account_holder") return { ...prev, account_holder_name: value };
  if (key === "account_number") return { ...prev, account_number: value };
  if (key === "sort_code") return { ...prev, sort_code: value };
  if (key === "iban") return { ...prev, iban: value };
  if (key === "current_balance") return { ...prev, value_major: value };
  if (key === "valuation_date") return { ...prev, last_updated_on: value };
  if (key === "notes") return { ...prev, notes: value };

  if (key === "country_other") return { ...prev, country_other: value };
  if (key === "currency_other") return { ...prev, currency_other: value.toUpperCase() };

  if (key === "currency") {
    if (value === "__other") {
      return { ...prev, currency_code: "__other" };
    }
    return { ...prev, currency_code: value.toUpperCase(), currency_other: "" };
  }

  if (key === "country") {
    const previousCountry = prev.country;
    const previousSuggested = COUNTRY_TO_CURRENCY_DEFAULT[previousCountry];
    const nextSuggested = COUNTRY_TO_CURRENCY_DEFAULT[value];
    const shouldAutoSetCurrency =
      Boolean(nextSuggested) &&
      (!prev.currency_code || prev.currency_code === previousSuggested || prev.currency_code === "__other");

    return {
      ...prev,
      country: value,
      country_other: value === "__other" ? prev.country_other : "",
      currency_code: shouldAutoSetCurrency ? String(nextSuggested) : prev.currency_code,
      currency_other: shouldAutoSetCurrency ? "" : prev.currency_other,
    };
  }

  return prev;
}

function applyIdentityDocumentConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "title") return { ...prev, title: value };
  if (key === "identity_document_type") {
    return {
      ...prev,
      identity_document_type: value,
      identity_document_type_other: value === "__other" ? prev.identity_document_type_other : "",
    };
  }
  if (key === "identity_document_type_other") return { ...prev, identity_document_type_other: value };
  if (key === "identity_document_number") return { ...prev, identity_document_number: value };
  if (key === "identity_document_country") {
    return {
      ...prev,
      identity_document_country: value,
      identity_document_country_other: value === "__other" ? prev.identity_document_country_other : "",
    };
  }
  if (key === "identity_document_country_other") return { ...prev, identity_document_country_other: value };
  if (key === "identity_issue_date") return { ...prev, identity_issue_date: value };
  if (key === "renewal_date") return { ...prev, renewal_date: value };
  if (key === "notes") return { ...prev, notes: value };
  return prev;
}

function applyPropertyConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "title") return { ...prev, title: value };
  if (key === "property_type") return { ...prev, property_type: value, property_type_other: value === "__other" ? prev.property_type_other : "" };
  if (key === "property_type_other") return { ...prev, property_type_other: value };
  if (key === "ownership_type") {
    return { ...prev, property_ownership_type: value, property_ownership_type_other: value === "__other" ? prev.property_ownership_type_other : "" };
  }
  if (key === "ownership_type_other") return { ...prev, property_ownership_type_other: value };
  if (key === "property_address") return { ...prev, property_address: value };
  if (key === "occupancy_status") return { ...prev, occupancy_status: value, occupancy_status_other: value === "__other" ? prev.occupancy_status_other : "" };
  if (key === "occupancy_status_other") return { ...prev, occupancy_status_other: value };
  if (key === "tenant_name") return { ...prev, tenant_name: value };
  if (key === "tenancy_type") return { ...prev, tenancy_type: value, tenancy_type_other: value === "__other" ? prev.tenancy_type_other : "" };
  if (key === "tenancy_type_other") return { ...prev, tenancy_type_other: value };
  if (key === "managing_agent") return { ...prev, managing_agent: value };
  if (key === "managing_agent_contact") return { ...prev, managing_agent_contact: value };
  if (key === "monthly_rent") return { ...prev, monthly_rent: value };
  if (key === "tenancy_end_date") return { ...prev, tenancy_end_date: value };
  if (key === "deposit_scheme_reference") return { ...prev, deposit_scheme_reference: value };
  if (key === "lease_or_tenant_summary") return { ...prev, lease_or_tenant_summary: value };
  if (key === "estimated_value") return { ...prev, value_major: value };
  if (key === "valuation_date") return { ...prev, property_valuation_date: value };
  if (key === "mortgage_status") return { ...prev, mortgage_status: value, mortgage_status_other: value === "__other" ? prev.mortgage_status_other : "" };
  if (key === "mortgage_status_other") return { ...prev, mortgage_status_other: value };
  if (key === "mortgage_lender") return { ...prev, mortgage_lender: value };
  if (key === "mortgage_balance") return { ...prev, mortgage_balance: value };
  if (key === "notes") return { ...prev, notes: value };
  if (key === "property_country_other") return { ...prev, property_country_other: value };
  if (key === "currency_other") return { ...prev, currency_other: value.toUpperCase() };

  if (key === "currency") {
    if (value === "__other") {
      return { ...prev, currency_code: "__other" };
    }
    return { ...prev, currency_code: value.toUpperCase(), currency_other: "" };
  }

  if (key === "property_country") {
    const previousCountry = prev.property_country;
    const previousSuggested = COUNTRY_TO_CURRENCY_DEFAULT[previousCountry];
    const nextSuggested = COUNTRY_TO_CURRENCY_DEFAULT[value];
    const shouldAutoSetCurrency =
      Boolean(nextSuggested) &&
      (!prev.currency_code || prev.currency_code === previousSuggested || prev.currency_code === "__other");

    return {
      ...prev,
      property_country: value,
      property_country_other: value === "__other" ? prev.property_country_other : "",
      currency_code: shouldAutoSetCurrency ? String(nextSuggested) : prev.currency_code,
      currency_other: shouldAutoSetCurrency ? "" : prev.currency_other,
    };
  }

  return prev;
}

function applyBusinessConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "title") return { ...prev, title: value };
  if (key === "business_type") return { ...prev, business_type: value, business_type_other: value === "__other" ? prev.business_type_other : "" };
  if (key === "business_type_other") return { ...prev, business_type_other: value };
  if (key === "registration_number") return { ...prev, business_registration_number: value };
  if (key === "ownership_percentage") return { ...prev, business_ownership_percentage: value };
  if (key === "estimated_value") return { ...prev, value_major: value };
  if (key === "valuation_date") return { ...prev, business_valuation_date: value };
  if (key === "role_title") return { ...prev, business_role_title: value };
  if (key === "business_status") return { ...prev, business_status: value, business_status_other: value === "__other" ? prev.business_status_other : "" };
  if (key === "business_status_other") return { ...prev, business_status_other: value };
  if (key === "notes") return { ...prev, notes: value };
  if (key === "jurisdiction_other") return { ...prev, business_jurisdiction_other: value };
  if (key === "currency_other") return { ...prev, currency_other: value.toUpperCase() };

  if (key === "currency") {
    if (value === "__other") {
      return { ...prev, currency_code: "__other" };
    }
    return { ...prev, currency_code: value.toUpperCase(), currency_other: "" };
  }

  if (key === "jurisdiction") {
    const previousJurisdiction = prev.business_jurisdiction;
    const previousSuggested = COUNTRY_TO_CURRENCY_DEFAULT[previousJurisdiction];
    const nextSuggested = COUNTRY_TO_CURRENCY_DEFAULT[value];
    const shouldAutoSetCurrency =
      Boolean(nextSuggested) &&
      (!prev.currency_code || prev.currency_code === previousSuggested || prev.currency_code === "__other");

    return {
      ...prev,
      business_jurisdiction: value,
      business_jurisdiction_other: value === "__other" ? prev.business_jurisdiction_other : "",
      currency_code: shouldAutoSetCurrency ? String(nextSuggested) : prev.currency_code,
      currency_other: shouldAutoSetCurrency ? "" : prev.currency_other,
    };
  }

  return prev;
}

function applyDigitalConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "title") return { ...prev, title: value };
  if (key === "digital_asset_type") return { ...prev, digital_asset_type: value, digital_asset_type_other: value === "__other" ? prev.digital_asset_type_other : "" };
  if (key === "digital_asset_type_other") return { ...prev, digital_asset_type_other: value };
  if (key === "platform_provider") return { ...prev, digital_platform_provider: value };
  if (key === "wallet_reference") return { ...prev, digital_wallet_reference: value };
  if (key === "social_profile_url") return { ...prev, social_profile_url: value };
  if (key === "social_username") return { ...prev, social_username: value };
  if (key === "estimated_value") return { ...prev, value_major: value };
  if (key === "valuation_date") return { ...prev, digital_valuation_date: value };
  if (key === "access_contact") return { ...prev, digital_access_contact: value };
  if (key === "digital_status") return { ...prev, digital_status: value, digital_status_other: value === "__other" ? prev.digital_status_other : "" };
  if (key === "digital_status_other") return { ...prev, digital_status_other: value };
  if (key === "notes") return { ...prev, notes: value };
  if (key === "jurisdiction_other") return { ...prev, digital_jurisdiction_other: value };
  if (key === "currency_other") return { ...prev, currency_other: value.toUpperCase() };

  if (key === "currency") {
    if (value === "__other") {
      return { ...prev, currency_code: "__other" };
    }
    return { ...prev, currency_code: value.toUpperCase(), currency_other: "" };
  }

  if (key === "jurisdiction") {
    const previousJurisdiction = prev.digital_jurisdiction;
    const previousSuggested = COUNTRY_TO_CURRENCY_DEFAULT[previousJurisdiction];
    const nextSuggested = COUNTRY_TO_CURRENCY_DEFAULT[value];
    const shouldAutoSetCurrency =
      Boolean(nextSuggested) &&
      (!prev.currency_code || prev.currency_code === previousSuggested || prev.currency_code === "__other");

    return {
      ...prev,
      digital_jurisdiction: value,
      digital_jurisdiction_other: value === "__other" ? prev.digital_jurisdiction_other : "",
      currency_code: shouldAutoSetCurrency ? String(nextSuggested) : prev.currency_code,
      currency_other: shouldAutoSetCurrency ? "" : prev.currency_other,
    };
  }

  return prev;
}

function applySocialMediaConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "title") return { ...prev, title: value };
  if (key === "social_profile_url") return { ...prev, social_profile_url: value };
  if (key === "social_username") return { ...prev, social_username: value };
  if (key === "social_login_email") return { ...prev, social_login_email: value };
  if (key === "social_credential_hint") return { ...prev, social_credential_hint: value };
  if (key === "social_recovery_notes") return { ...prev, social_recovery_notes: value };
  if (key === "notes") return { ...prev, notes: value };
  return prev;
}

function applyBeneficiaryConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "title") return { ...prev, title: value };
  if (key === "preferred_name") return { ...prev, beneficiary_preferred_name: value };
  if (key === "relationship_to_user") {
    return {
      ...prev,
      beneficiary_relationship_to_user: value,
      beneficiary_relationship_to_user_other: value === "__other" ? prev.beneficiary_relationship_to_user_other : "",
    };
  }
  if (key === "relationship_to_user_other") return { ...prev, beneficiary_relationship_to_user_other: value };
  if (key === "date_of_birth") return { ...prev, beneficiary_date_of_birth: value };
  if (key === "contact_email") return { ...prev, beneficiary_contact_email: value };
  if (key === "contact_phone") return { ...prev, beneficiary_contact_phone: value };
  if (key === "beneficiary_address") return { ...prev, beneficiary_address: value };
  if (key === "country_code") {
    return {
      ...prev,
      beneficiary_country_code: value,
      beneficiary_country_code_other: value === "__other" ? prev.beneficiary_country_code_other : "",
    };
  }
  if (key === "country_code_other") return { ...prev, beneficiary_country_code_other: value };
  if (key === "beneficiary_type") {
    return {
      ...prev,
      beneficiary_type: value,
      beneficiary_type_other: value === "__other" ? prev.beneficiary_type_other : "",
    };
  }
  if (key === "beneficiary_type_other") return { ...prev, beneficiary_type_other: value };
  if (key === "beneficiary_status") {
    return {
      ...prev,
      beneficiary_status: value,
      beneficiary_status_other: value === "__other" ? prev.beneficiary_status_other : "",
    };
  }
  if (key === "beneficiary_status_other") return { ...prev, beneficiary_status_other: value };
  if (key === "share_percentage") return { ...prev, beneficiary_share_percentage: value };
  if (key === "identification_reference") return { ...prev, beneficiary_identification_reference: value };
  if (key === "notes") return { ...prev, notes: value };
  return prev;
}

function applyExecutorConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "title") return { ...prev, title: value };
  if (key === "executor_type") {
    return {
      ...prev,
      executor_type: value,
      executor_type_other: value === "__other" ? prev.executor_type_other : "",
    };
  }
  if (key === "executor_type_other") return { ...prev, executor_type_other: value };
  if (key === "relationship_to_user") {
    return {
      ...prev,
      executor_relationship_to_user: value,
      executor_relationship_to_user_other: value === "__other" ? prev.executor_relationship_to_user_other : "",
    };
  }
  if (key === "relationship_to_user_other") return { ...prev, executor_relationship_to_user_other: value };
  if (key === "contact_email") return { ...prev, executor_contact_email: value };
  if (key === "contact_phone") return { ...prev, executor_contact_phone: value };
  if (key === "authority_level") {
    return {
      ...prev,
      executor_authority_level: value,
      executor_authority_level_other: value === "__other" ? prev.executor_authority_level_other : "",
    };
  }
  if (key === "authority_level_other") return { ...prev, executor_authority_level_other: value };
  if (key === "jurisdiction") {
    return {
      ...prev,
      executor_jurisdiction: value,
      executor_jurisdiction_other: value === "__other" ? prev.executor_jurisdiction_other : "",
    };
  }
  if (key === "jurisdiction_other") return { ...prev, executor_jurisdiction_other: value };
  if (key === "executor_status") {
    return {
      ...prev,
      executor_status: value,
      executor_status_other: value === "__other" ? prev.executor_status_other : "",
    };
  }
  if (key === "executor_status_other") return { ...prev, executor_status_other: value };
  if (key === "appointed_on") return { ...prev, executor_appointed_on: value };
  if (key === "executor_address") return { ...prev, executor_address: value };
  if (key === "identity_reference") return { ...prev, executor_identity_reference: value };
  if (key === "beneficiary_reference") return { ...prev, executor_beneficiary_reference: value };
  if (key === "instruction_reference") return { ...prev, executor_instruction_reference: value };
  if (key === "notes") return { ...prev, notes: value };
  return prev;
}

function applyTaskConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "title") return { ...prev, title: value };
  if (key === "description") return { ...prev, task_description: value };
  if (key === "related_asset_id") return { ...prev, task_related_asset_id: value };
  if (key === "assigned_executor_asset_id") return { ...prev, task_assigned_executor_asset_id: value };
  if (key === "assigned_beneficiary_asset_id") return { ...prev, task_assigned_beneficiary_asset_id: value };
  if (key === "priority") {
    return {
      ...prev,
      task_priority: value,
      task_priority_other: value === "__other" ? prev.task_priority_other : "",
    };
  }
  if (key === "priority_other") return { ...prev, task_priority_other: value };
  if (key === "task_status") {
    return {
      ...prev,
      task_status: value,
      task_status_other: value === "__other" ? prev.task_status_other : "",
    };
  }
  if (key === "task_status_other") return { ...prev, task_status_other: value };
  if (key === "due_date") return { ...prev, task_due_date: value };
  if (key === "completion_date") return { ...prev, task_completion_date: value };
  if (key === "instruction_reference") return { ...prev, task_instruction_reference: value };
  if (key === "notes") return { ...prev, notes: value };
  return prev;
}

function buildTaskConfig(
  config: NonNullable<ReturnType<typeof getAssetCategoryFormConfig>>,
  {
    relatedAssetOptions,
    executorOptions,
    beneficiaryOptions,
  }: {
    relatedAssetOptions: Array<{ value: string; label: string }>;
    executorOptions: Array<{ value: string; label: string }>;
    beneficiaryOptions: Array<{ value: string; label: string }>;
  },
) {
  return {
    ...config,
    fields: config.fields.map((field) => {
      if (field.key === "related_asset_id") return { ...field, options: relatedAssetOptions };
      if (field.key === "assigned_executor_asset_id") return { ...field, options: executorOptions };
      if (field.key === "assigned_beneficiary_asset_id") return { ...field, options: beneficiaryOptions };
      return field;
    }),
  };
}

function findOptionLabel(options: Array<{ value: string; label: string }>, value: string) {
  return options.find((option) => option.value === value)?.label ?? "";
}

function buildTaskRelatedAssetLabel(row: Record<string, unknown>) {
  const title = String(row.title ?? "").trim() || "Untitled";
  const sectionKey = String(row.section_key ?? "").trim();
  const categoryKey = String(row.category_key ?? "").trim();
  return [title, sectionKey, categoryKey].filter(Boolean).join(" · ");
}

function toSelectableValue(
  config: ReturnType<typeof getAssetCategoryFormConfig>,
  fieldKey: string,
  rawValue: string,
  explicitOtherValue = "",
) {
  const normalized = rawValue.trim();
  if (!config) return { selected: normalized, other: "" };
  const field = config.fields.find((item) => item.key === fieldKey);
  if (!field?.options?.length) return { selected: normalized, other: "" };
  if (!normalized) return { selected: "", other: "" };
  const valid = field.options.some((option) => option.value === normalized);
  if (valid) return { selected: normalized, other: "" };
  const canonicalOption = field.options.find((option) => "canonicalValue" in option && option.canonicalValue === normalized);
  if (canonicalOption?.value) {
    return { selected: canonicalOption.value, other: explicitOtherValue.trim() };
  }
  return { selected: "__other", other: normalized };
}

function getFinanceDraft(categoryKey: string, form: EditForm) {
  if (categoryKey === "bank") {
    const values = bankFormToConfigValues(form);
    const accountTypeField = BANK_FORM_CONFIG?.fields.find((field) => field.key === "account_type");
    const countryField = BANK_FORM_CONFIG?.fields.find((field) => field.key === "country");
    const currencyField = BANK_FORM_CONFIG?.fields.find((field) => field.key === "currency");
    const resolvedAccountType = form.bank_account_type === "__other"
      ? "other_bank_account"
      : accountTypeField
        ? resolveConfiguredFieldValue(accountTypeField, values)
        : form.bank_account_type.trim();
    const resolvedAccountTypeOther = form.bank_account_type === "__other" ? form.bank_account_type_other.trim() : "";
    const displayAccountType = resolvedAccountType === "other_bank_account" && resolvedAccountTypeOther
      ? resolvedAccountTypeOther
      : resolvedAccountType;
    const resolvedCountry = countryField ? resolveConfiguredFieldValue(countryField, values) : form.country.trim();
    const resolvedCurrency = (currencyField ? resolveConfiguredFieldValue(currencyField, values) : form.currency_code).toUpperCase();
    const resolvedBankName = form.bank_name.trim() || form.title.trim();
    const resolvedTitle = buildBankDisplayName(resolvedBankName, displayAccountType, form.title);

    return {
      title: resolvedTitle || null,
      providerName: resolvedBankName || null,
      summary: [displayAccountType, form.account_nickname.trim(), form.account_holder_name.trim()].filter(Boolean).join(" · ") || null,
      valueMajor: form.value_major || "0",
      currencyCode: resolvedCurrency || "GBP",
      metadata: {
        provider_name: resolvedBankName || null,
        account_type: resolvedAccountType || null,
        account_type_other: resolvedAccountTypeOther || null,
        account_nickname: form.account_nickname.trim() || null,
        account_holder: form.account_holder_name.trim() || null,
        sort_code: form.sort_code.trim() || null,
        account_number: form.account_number.trim() || null,
        iban: form.iban.trim() || null,
        current_balance: form.value_major ? Number(form.value_major) : null,
        valuation_date: form.last_updated_on || null,
        country: resolvedCountry || null,
        currency: resolvedCurrency || null,
        swift_bic: form.swift_bic.trim() || null,
        branch_name: form.branch_name.trim() || null,
        branch_address: form.branch_address.trim() || null,
        bank_contact_phone: form.bank_contact_phone.trim() || null,
        bank_contact_email: form.bank_contact_email.trim() || null,
        online_banking_url: form.online_banking_url.trim() || null,
        notes: form.notes.trim() || null,
      },
    };
  }

  if (categoryKey === "investments") {
    const investmentTypeKey = canonicalizeCategoryTypeValue("finances", "investments", form.investment_type);
    return {
      title: form.investment_provider.trim() || null,
      providerName: form.investment_provider.trim() || null,
      summary: [getCategoryTypeLabel("finances", "investments", investmentTypeKey), form.investment_reference.trim()].filter(Boolean).join(" · ") || null,
      valueMajor: form.value_major || "0",
      currencyCode: form.currency_code || "GBP",
      metadata: {
        investment_provider: form.investment_provider.trim() || null,
        investment_type: investmentTypeKey || null,
        investment_reference: form.investment_reference.trim() || null,
        adviser_name: form.adviser_name.trim() || null,
        adviser_company: form.adviser_company.trim() || null,
        adviser_phone: form.adviser_phone.trim() || null,
        adviser_email: form.adviser_email.trim() || null,
        investment_portal_url: form.investment_portal_url.trim() || null,
        ownership_type: form.ownership_type.trim() || null,
        beneficiary_notes: form.beneficiary_notes.trim() || null,
      },
    };
  }

  if (categoryKey === "pensions") {
    const pensionTypeKey = canonicalizeCategoryTypeValue("finances", "pensions", form.pension_type);
    return {
      title: form.pension_provider.trim() || null,
      providerName: form.pension_provider.trim() || null,
      summary: [getCategoryTypeLabel("finances", "pensions", pensionTypeKey), form.pension_member_number.trim()].filter(Boolean).join(" · ") || null,
      valueMajor: form.value_major || "0",
      currencyCode: form.currency_code || "GBP",
      metadata: {
        pension_provider: form.pension_provider.trim() || null,
        pension_type: pensionTypeKey || null,
        pension_member_number: form.pension_member_number.trim() || null,
        employer_name: form.employer_name.trim() || null,
        scheme_name: form.scheme_name.trim() || null,
        provider_phone: form.provider_phone.trim() || null,
        provider_email: form.provider_email.trim() || null,
        provider_address: form.provider_address.trim() || null,
        pension_portal_url: form.pension_portal_url.trim() || null,
        pension_beneficiary: form.pension_beneficiary.trim() || null,
      },
    };
  }

  if (categoryKey === "insurance") {
    const policyTypeKey = canonicalizeCategoryTypeValue("finances", "insurance", form.policy_type);
    return {
      title: form.insurer_name.trim() || null,
      providerName: form.insurer_name.trim() || null,
      summary: [getCategoryTypeLabel("finances", "insurance", policyTypeKey), form.policy_number.trim(), form.insured_item.trim()].filter(Boolean).join(" · ") || null,
      valueMajor: form.cover_amount || "0",
      currencyCode: form.currency_code || "GBP",
      metadata: {
        insurer_name: form.insurer_name.trim() || null,
        policy_type: policyTypeKey || null,
        policy_number: form.policy_number.trim() || null,
        insured_item: form.insured_item.trim() || null,
        cover_amount: form.cover_amount || null,
        renewal_date: form.renewal_date || null,
        insurer_phone: form.insurer_phone.trim() || null,
        insurer_email: form.insurer_email.trim() || null,
        broker_name: form.broker_name.trim() || null,
        broker_contact: form.broker_contact.trim() || null,
      },
    };
  }

  if (categoryKey === CARDS_CATEGORY) {
    const provider = form.card_provider.trim();
    const type = form.card_type;
    // The value is what the card is worth to the estate: a credit balance (taken off in totals), a gift balance, or
    // the guide value of points. Debit cards and discount memberships hold none.
    const value = type === "credit_card" ? form.card_balance : type === "gift_card" ? form.card_balance : type === "loyalty" ? form.card_points_value : "";
    return {
      title: [provider, form.card_name.trim()].filter(Boolean).join(" ") || provider || null,
      providerName: provider || null,
      summary: [cardTypeLabel(type), cleanLast4(form.card_last4) ? `ending ${cleanLast4(form.card_last4)}` : null].filter(Boolean).join(" · ") || null,
      valueMajor: value || "0",
      currencyCode: form.currency_code || "GBP",
      metadata: {
        card_type: type || null,
        card_provider: provider || null,
        card_name: form.card_name.trim() || null,
        card_last4: cleanLast4(form.card_last4) || null,
        card_expiry: cleanExpiry(form.card_expiry) || null,
        card_bank_id: type === "debit_card" && parseLinkRef(form.card_bank_id) ? form.card_bank_id : null,
        card_balance: type === "credit_card" || type === "gift_card" ? form.card_balance || null : null,
        card_member_number: form.card_member_number.trim() || null,
        card_points: type === "loyalty" ? form.card_points.trim() || null : null,
        card_points_checked: type === "loyalty" ? form.card_points_checked || null : null,
        card_points_value: type === "loyalty" ? form.card_points_value || null : null,
        card_renewal: form.card_renewal || null,
        card_after_death: form.card_after_death || null,
        currency: form.currency_code || "GBP",
        notes: form.notes.trim() || null,
      },
    };
  }

  if (categoryKey === DIRECT_DEBIT_CATEGORY) {
    const payee = form.payment_payee.trim();
    // The amount is an outgoing, not an asset: it lives in metadata only, so no total or net worth ever adds it.
    return {
      title: payee || null,
      providerName: payee || null,
      summary: [paymentOptionLabel(PAYMENT_METHOD_OPTIONS, form.payment_method), paymentOptionLabel(PAYMENT_FREQUENCY_OPTIONS, form.payment_frequency)].filter(Boolean).join(" · ") || null,
      valueMajor: "0",
      currencyCode: form.currency_code || "GBP",
      metadata: {
        payment_payee: payee || null,
        payment_link_id: parseLinkRef(form.payment_link_id) ? form.payment_link_id : null,
        payment_from_id: parseLinkRef(form.payment_from_id) ? form.payment_from_id : null,
        payment_method: form.payment_method || null,
        payment_amount: form.payment_amount || null,
        payment_frequency: form.payment_frequency || null,
        payment_day: form.payment_day.trim() || null,
        payment_reference: form.payment_reference.trim() || null,
        payment_account_name: form.payment_account_name.trim() || null,
        payment_after_death: form.payment_after_death || null,
        currency: form.currency_code || "GBP",
        notes: form.notes.trim() || null,
      },
    };
  }

  if (categoryKey === "debts") {
    const debtTypeKey = canonicalizeCategoryTypeValue("finances", "debts", form.debt_type);
    return {
      title: form.creditor_name.trim() || null,
      providerName: form.creditor_name.trim() || null,
      summary: [getCategoryTypeLabel("finances", "debts", debtTypeKey), form.debt_reference.trim()].filter(Boolean).join(" · ") || null,
      valueMajor: form.outstanding_balance || "0",
      currencyCode: form.currency_code || "GBP",
      metadata: {
        creditor_name: form.creditor_name.trim() || null,
        debt_type: debtTypeKey || null,
        debt_reference: form.debt_reference.trim() || null,
        outstanding_balance: form.outstanding_balance || null,
        debtor_name: form.debtor_name.trim() || null,
        repayment_amount: form.repayment_amount || null,
        repayment_frequency: form.repayment_frequency.trim() || null,
        interest_rate: form.interest_rate || null,
        creditor_phone: form.creditor_phone.trim() || null,
        creditor_email: form.creditor_email.trim() || null,
        creditor_address: form.creditor_address.trim() || null,
        // A mortgage or secured loan can name the property it is secured on (27 Nov 2026).
        debt_property_id: parseLinkRef(form.debt_property_id) ? form.debt_property_id : null,
      },
    };
  }

  return {
    title: form.title.trim() || null,
    providerName: form.provider_name.trim() || null,
    summary: form.summary.trim() || null,
    valueMajor: form.value_major || "0",
    currencyCode: form.currency_code || "GBP",
    metadata: {},
  };
}

function getCanonicalAssetDraft(
  categorySlug: CanonicalAssetCategorySlug,
  form: EditForm,
  relationOptions?: {
    taskRelationOptions?: Array<{ value: string; label: string }>;
    taskExecutorOptions?: Array<{ value: string; label: string }>;
    taskBeneficiaryOptions?: Array<{ value: string; label: string }>;
  },
) {
  if (categorySlug === "bank-accounts") {
    return getFinanceDraft("bank", form);
  }

  if (categorySlug === "tasks") {
    const values = taskFormToConfigValues(form);
    const priorityField = TASK_FORM_CONFIG?.fields.find((field) => field.key === "priority");
    const statusField = TASK_FORM_CONFIG?.fields.find((field) => field.key === "task_status");
    const resolvedPriority = priorityField ? resolveConfiguredFieldValue(priorityField, values) : form.task_priority.trim();
    const resolvedStatus = statusField ? resolveConfiguredFieldValue(statusField, values) : form.task_status.trim();

    const relatedAssetLabel = findOptionLabel(relationOptions?.taskRelationOptions ?? [], form.task_related_asset_id);
    const assignedExecutorLabel = findOptionLabel(relationOptions?.taskExecutorOptions ?? [], form.task_assigned_executor_asset_id);
    const assignedBeneficiaryLabel = findOptionLabel(relationOptions?.taskBeneficiaryOptions ?? [], form.task_assigned_beneficiary_asset_id);

    return {
      title: form.title.trim() || null,
      providerName: null,
      summary: [resolvedPriority, resolvedStatus, relatedAssetLabel].filter(Boolean).join(" · ") || null,
      valueMajor: "0",
      currencyCode: "GBP",
      metadata: {
        task_title: form.title.trim() || null,
        description: form.task_description.trim() || null,
        related_asset_id: form.task_related_asset_id || null,
        related_asset_label: relatedAssetLabel || null,
        assigned_executor_asset_id: form.task_assigned_executor_asset_id || null,
        assigned_executor_label: assignedExecutorLabel || null,
        assigned_beneficiary_asset_id: form.task_assigned_beneficiary_asset_id || null,
        assigned_beneficiary_label: assignedBeneficiaryLabel || null,
        priority: resolvedPriority || null,
        task_status: resolvedStatus || null,
        due_date: form.task_due_date || null,
        completion_date: form.task_completion_date || null,
        instruction_reference: form.task_instruction_reference.trim() || null,
        notes: form.notes.trim() || null,
      },
    };
  }

  if (categorySlug === "executors") {
    const values = executorFormToConfigValues(form);
    const typeField = EXECUTOR_FORM_CONFIG?.fields.find((field) => field.key === "executor_type");
    const relationshipField = EXECUTOR_FORM_CONFIG?.fields.find((field) => field.key === "relationship_to_user");
    const authorityField = EXECUTOR_FORM_CONFIG?.fields.find((field) => field.key === "authority_level");
    const jurisdictionField = EXECUTOR_FORM_CONFIG?.fields.find((field) => field.key === "jurisdiction");
    const statusField = EXECUTOR_FORM_CONFIG?.fields.find((field) => field.key === "executor_status");
    const resolvedType = typeField ? resolveConfiguredFieldValue(typeField, values) : form.executor_type.trim();
    const resolvedRelationship = relationshipField ? resolveConfiguredFieldValue(relationshipField, values) : form.executor_relationship_to_user.trim();
    const resolvedAuthority = authorityField ? resolveConfiguredFieldValue(authorityField, values) : form.executor_authority_level.trim();
    const resolvedJurisdiction = jurisdictionField ? resolveConfiguredFieldValue(jurisdictionField, values) : form.executor_jurisdiction.trim();
    const resolvedStatus = statusField ? resolveConfiguredFieldValue(statusField, values) : form.executor_status.trim();

    return {
      title: form.title.trim() || null,
      providerName: null,
      summary: [resolvedType, resolvedAuthority, resolvedRelationship].filter(Boolean).join(" · ") || null,
      valueMajor: "0",
      currencyCode: "GBP",
      metadata: {
        full_name: form.title.trim() || null,
        executor_name: form.title.trim() || null,
        executor_type: resolvedType || null,
        relationship_to_user: resolvedRelationship || null,
        contact_email: form.executor_contact_email.trim() || null,
        contact_phone: form.executor_contact_phone.trim() || null,
        authority_level: resolvedAuthority || null,
        jurisdiction: resolvedJurisdiction || null,
        executor_status: resolvedStatus || null,
        appointed_on: form.executor_appointed_on || null,
        executor_address: form.executor_address.trim() || null,
        identity_reference: form.executor_identity_reference.trim() || null,
        beneficiary_reference: form.executor_beneficiary_reference.trim() || null,
        instruction_reference: form.executor_instruction_reference.trim() || null,
        notes: form.notes.trim() || null,
      },
    };
  }

  if (categorySlug === "beneficiaries") {
    const values = beneficiaryFormToConfigValues(form);
    const relationshipField = BENEFICIARY_FORM_CONFIG?.fields.find((field) => field.key === "relationship_to_user");
    const typeField = BENEFICIARY_FORM_CONFIG?.fields.find((field) => field.key === "beneficiary_type");
    const statusField = BENEFICIARY_FORM_CONFIG?.fields.find((field) => field.key === "beneficiary_status");
    const countryField = BENEFICIARY_FORM_CONFIG?.fields.find((field) => field.key === "country_code");
    const resolvedRelationship = relationshipField ? resolveConfiguredFieldValue(relationshipField, values) : form.beneficiary_relationship_to_user.trim();
    const resolvedType = typeField ? resolveConfiguredFieldValue(typeField, values) : form.beneficiary_type.trim();
    const resolvedStatus = statusField ? resolveConfiguredFieldValue(statusField, values) : form.beneficiary_status.trim();
    const resolvedCountry = countryField ? resolveConfiguredFieldValue(countryField, values) : form.beneficiary_country_code.trim();

    return {
      title: form.title.trim() || null,
      providerName: null,
      summary: [resolvedType, resolvedRelationship, form.beneficiary_share_percentage ? `${form.beneficiary_share_percentage}% share` : ""].filter(Boolean).join(" · ") || null,
      valueMajor: "0",
      currencyCode: "GBP",
      metadata: {
        full_name: form.title.trim() || null,
        preferred_name: form.beneficiary_preferred_name.trim() || null,
        relationship_to_user: resolvedRelationship || null,
        date_of_birth: form.beneficiary_date_of_birth || null,
        contact_email: form.beneficiary_contact_email.trim() || null,
        contact_phone: form.beneficiary_contact_phone.trim() || null,
        beneficiary_address: form.beneficiary_address.trim() || null,
        country_code: resolvedCountry || null,
        beneficiary_type: resolvedType || null,
        beneficiary_status: resolvedStatus || null,
        share_percentage: form.beneficiary_share_percentage ? Number(form.beneficiary_share_percentage) : null,
        identification_reference: form.beneficiary_identification_reference.trim() || null,
        notes: form.notes.trim() || null,
      },
    };
  }

  if (categorySlug === "digital-assets") {
    const values = digitalFormToConfigValues(form);
    const assetTypeField = DIGITAL_FORM_CONFIG?.fields.find((field) => field.key === "digital_asset_type");
    const jurisdictionField = DIGITAL_FORM_CONFIG?.fields.find((field) => field.key === "jurisdiction");
    const currencyField = DIGITAL_FORM_CONFIG?.fields.find((field) => field.key === "currency");
    const statusField = DIGITAL_FORM_CONFIG?.fields.find((field) => field.key === "digital_status");
    const resolvedAssetType = assetTypeField ? resolveConfiguredFieldValue(assetTypeField, values) : form.digital_asset_type.trim();
    const resolvedJurisdiction = jurisdictionField ? resolveConfiguredFieldValue(jurisdictionField, values) : form.digital_jurisdiction.trim();
    const resolvedCurrency = (currencyField ? resolveConfiguredFieldValue(currencyField, values) : form.currency_code).toUpperCase();
    const resolvedStatus = statusField ? resolveConfiguredFieldValue(statusField, values) : form.digital_status.trim();
    const isSocialProfile = resolvedAssetType === "social_media";

    return {
      title: form.title.trim() || null,
      providerName: form.digital_platform_provider.trim() || form.title.trim() || null,
      summary: [resolvedAssetType, form.digital_platform_provider.trim()].filter(Boolean).join(" · ") || null,
      valueMajor: isSocialProfile ? "0" : form.value_major || "0",
      currencyCode: resolvedCurrency || "GBP",
      metadata: {
        asset_name: form.title.trim() || null,
        provider_name: form.digital_platform_provider.trim() || null,
        digital_asset_type: resolvedAssetType || null,
        platform_provider: form.digital_platform_provider.trim() || null,
        wallet_reference: isSocialProfile ? null : form.digital_wallet_reference.trim() || null,
        jurisdiction: isSocialProfile ? null : resolvedJurisdiction || null,
        currency_code: resolvedCurrency || null,
        estimated_value: !isSocialProfile && form.value_major ? Number(form.value_major) : null,
        valuation_date: isSocialProfile ? null : form.digital_valuation_date || null,
        social_profile_url: isSocialProfile ? form.social_profile_url.trim() || null : null,
        social_username: isSocialProfile ? form.social_username.trim() || null : null,
        access_contact: form.digital_access_contact.trim() || null,
        digital_status: resolvedStatus || null,
        notes: form.notes.trim() || null,
      },
    };
  }

  if (categorySlug === "business-interests") {
    const values = businessFormToConfigValues(form);
    const businessTypeField = BUSINESS_FORM_CONFIG?.fields.find((field) => field.key === "business_type");
    const jurisdictionField = BUSINESS_FORM_CONFIG?.fields.find((field) => field.key === "jurisdiction");
    const currencyField = BUSINESS_FORM_CONFIG?.fields.find((field) => field.key === "currency");
    const statusField = BUSINESS_FORM_CONFIG?.fields.find((field) => field.key === "business_status");
    const resolvedBusinessType = businessTypeField ? resolveConfiguredFieldValue(businessTypeField, values) : form.business_type.trim();
    const resolvedJurisdiction = jurisdictionField ? resolveConfiguredFieldValue(jurisdictionField, values) : form.business_jurisdiction.trim();
    const resolvedCurrency = (currencyField ? resolveConfiguredFieldValue(currencyField, values) : form.currency_code).toUpperCase();
    const resolvedStatus = statusField ? resolveConfiguredFieldValue(statusField, values) : form.business_status.trim();

    return {
      title: form.title.trim() || null,
      providerName: form.title.trim() || null,
      summary: [resolvedBusinessType, form.business_role_title.trim(), form.business_ownership_percentage ? `${form.business_ownership_percentage}% owned` : ""].filter(Boolean).join(" · ") || null,
      valueMajor: form.value_major || "0",
      currencyCode: resolvedCurrency || "GBP",
      metadata: {
        business_name: form.title.trim() || null,
        provider_name: form.title.trim() || null,
        business_type: resolvedBusinessType || null,
        registration_number: form.business_registration_number.trim() || null,
        jurisdiction: resolvedJurisdiction || null,
        ownership_percentage: form.business_ownership_percentage ? Number(form.business_ownership_percentage) : null,
        currency_code: resolvedCurrency || null,
        estimated_value: form.value_major ? Number(form.value_major) : null,
        valuation_date: form.business_valuation_date || null,
        role_title: form.business_role_title.trim() || null,
        business_status: resolvedStatus || null,
        notes: form.notes.trim() || null,
      },
    };
  }

  const values = propertyFormToConfigValues(form);
  const propertyTypeField = PROPERTY_FORM_CONFIG?.fields.find((field) => field.key === "property_type");
  const ownershipTypeField = PROPERTY_FORM_CONFIG?.fields.find((field) => field.key === "ownership_type");
  const countryField = PROPERTY_FORM_CONFIG?.fields.find((field) => field.key === "property_country");
  const occupancyField = PROPERTY_FORM_CONFIG?.fields.find((field) => field.key === "occupancy_status");
  const tenancyTypeField = PROPERTY_FORM_CONFIG?.fields.find((field) => field.key === "tenancy_type");
  const currencyField = PROPERTY_FORM_CONFIG?.fields.find((field) => field.key === "currency");
  const mortgageField = PROPERTY_FORM_CONFIG?.fields.find((field) => field.key === "mortgage_status");
  const resolvedPropertyType = propertyTypeField ? resolveConfiguredFieldValue(propertyTypeField, values) : form.property_type.trim();
  const resolvedOwnershipType = ownershipTypeField ? resolveConfiguredFieldValue(ownershipTypeField, values) : form.property_ownership_type.trim();
  const resolvedCountry = countryField ? resolveConfiguredFieldValue(countryField, values) : form.property_country.trim();
  const resolvedOccupancyStatus = occupancyField ? resolveConfiguredFieldValue(occupancyField, values) : form.occupancy_status.trim();
  const resolvedTenancyType = tenancyTypeField ? resolveConfiguredFieldValue(tenancyTypeField, values) : form.tenancy_type.trim();
  const resolvedCurrency = (currencyField ? resolveConfiguredFieldValue(currencyField, values) : form.currency_code).toUpperCase();
  const resolvedMortgageStatus = mortgageField ? resolveConfiguredFieldValue(mortgageField, values) : form.mortgage_status.trim();

  return {
    title: form.title.trim() || null,
    providerName: null,
    summary: [resolvedPropertyType, resolvedOwnershipType].filter(Boolean).join(" · ") || null,
    valueMajor: form.value_major || "0",
    currencyCode: resolvedCurrency || "GBP",
    metadata: {
      property_name: form.title.trim() || null,
      property_type: resolvedPropertyType || null,
      ownership_type: resolvedOwnershipType || null,
      property_address: form.property_address.trim() || null,
      property_country: resolvedCountry || null,
      occupancy_status: resolvedOccupancyStatus || null,
      tenant_name: form.tenant_name.trim() || null,
      tenancy_type: resolvedTenancyType || null,
      managing_agent: form.managing_agent.trim() || null,
      managing_agent_contact: form.managing_agent_contact.trim() || null,
      monthly_rent: form.monthly_rent ? Number(form.monthly_rent) : null,
      tenancy_end_date: form.tenancy_end_date || null,
      deposit_scheme_reference: form.deposit_scheme_reference.trim() || null,
      lease_or_tenant_summary: form.lease_or_tenant_summary.trim() || null,
      currency_code: resolvedCurrency || null,
      estimated_value: form.value_major ? Number(form.value_major) : null,
      valuation_date: form.property_valuation_date || null,
      mortgage_status: resolvedMortgageStatus || null,
      mortgage_lender: form.mortgage_lender.trim() || null,
      mortgage_balance: form.mortgage_balance ? Number(form.mortgage_balance) : null,
      notes: form.notes.trim() || null,
    },
  };
}

function resolveCanonicalCategorySlug(sectionKey: string, categoryKey: string) {
  const managedAssetConfig = getManagedAssetWorkspaceConfig(sectionKey, categoryKey);
  if (managedAssetConfig) return managedAssetConfig.canonicalCategorySlug;
  if (sectionKey === "personal" && categoryKey === "beneficiaries") return "beneficiaries" as const;
  if (sectionKey === "personal" && categoryKey === "executors") return "executors" as const;
  if (sectionKey === "personal" && categoryKey === "tasks") return "tasks" as const;
  if (sectionKey === "legal" && categoryKey === "identity-documents") return "identity-documents" as const;
  return null;
}

function resolveCanonicalLegalDocumentCategorySlug(categoryKey: string): CanonicalAssetCategorySlug | null {
  if (categoryKey === "power-of-attorney") return "power-of-attorney";
  return null;
}

function toPlainSaveError(message: string) {
  const normalized = message.trim();
  if (/cannot coerce the result to a single json object/i.test(normalized) || /json object requested/i.test(normalized)) {
    return "We could not save changes because this record was not editable from this view. Refresh the page and try again, then open the record from its original vault section if it still fails.";
  }
  return normalized || "We could not save this record. Check the required fields and try again.";
}

function ProviderBadge({
  provider,
  fallbackLabel,
  categoryKey,
}: {
  provider: ProviderCatalogRow | null;
  fallbackLabel: string;
  categoryKey?: string;
}) {
  const categoryIcon = categoryKey ? POSSESSION_CATEGORY_ICONS[categoryKey] || RECORD_CATEGORY_ICONS[categoryKey] : undefined;
  // Money records (banks, savings, investments, pensions, insurance, debts): the provider's logo, or a tile in its
  // colour with its first letter; any named provider gets a tile (owner decision 23 Nov 2026).
  if (categoryKey && FINANCE_BRAND_CATEGORIES.has(categoryKey)) {
    const name = (provider?.display_name || fallbackLabel || "").trim();
    const brand = findProviderBrand(name);
    const logoPath = resolveProviderLogoPath(provider) || brand?.logo || "";
    const named = name && !/^(record|untitled record|unknown bank)$/i.test(name);
    if (logoPath || named) return <BrandMark name={brand?.name || name} logoPath={logoPath} tileColor={brand?.color ?? tileColourFor(name)} />;
  }
  if (categoryKey === CARDS_CATEGORY) {
    const brand = findCardBrand(provider?.display_name || "") ?? findCardBrand(fallbackLabel || "");
    if (brand?.logo) return <BrandMark name={brand.name} logoPath={brand.logo} />;
  }
  if (categoryKey === DIRECT_DEBIT_CATEGORY) {
    const brand = findPayeeBrand(provider?.display_name || "") ?? findPayeeBrand(fallbackLabel || "");
    if (brand?.logo) return <BrandMark name={brand.name} logoPath={brand.logo} />;
  }
  // Digital accounts and everyday services (social media, subscriptions, email, bills, loyalty): the app icon when known.
  if (categoryKey && DIGITAL_BRAND_CATEGORIES.has(categoryKey)) {
    const brand = findDigitalBrand(provider?.display_name || "") ?? findDigitalBrand(fallbackLabel || "");
    if (brand) return <BrandMark name={brand.name} logoPath={brand.logo} />;
  }
  if (categoryKey && SERVICE_BRAND_CATEGORIES.has(categoryKey)) {
    const brand = findServiceBrand(provider?.display_name || "") ?? findServiceBrand(fallbackLabel || "");
    if (brand) return <BrandMark name={brand.name} logoPath={brand.logo} />;
  }
  return <BrandMark name={provider?.display_name || fallbackLabel} logoPath={resolveProviderLogoPath(provider)} categoryIcon={provider ? undefined : categoryIcon} markText={provider?.icon_text} />;
}

function detectProvider(input: string, catalog: ProviderCatalogRow[]) {
  const normalized = input.trim().toLowerCase();
  if (!normalized) return null;
  const merged = mergeCatalogRows(catalog);
  let best: { score: number; row: ProviderCatalogRow } | null = null;
  for (const item of merged) {
    const terms = [item.provider_key.toLowerCase(), item.display_name.toLowerCase(), ...(item.match_terms ?? []).map((term) => term.toLowerCase())];
    for (const term of terms) {
      if (!term) continue;
      // Whole words only: a one-letter term such as "x" must not match "extraction".
      if (normalized === term || new RegExp(`(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(normalized)) {
        const score = term.length;
        if (!best || score > best.score) best = { score, row: item };
      }
    }
  }
  return best?.row ?? null;
}

function findProviderByKey(providerKey: string | null | undefined, catalog: ProviderCatalogRow[]) {
  const normalizedKey = providerKey?.trim().toLowerCase();
  if (!normalizedKey) return null;
  const merged = mergeCatalogRows(catalog);
  return merged.find((item) => item.provider_key.toLowerCase() === normalizedKey) ?? null;
}

function mergeCatalogRows(rows: ProviderCatalogRow[]) {
  const byKey = new Map<string, ProviderCatalogRow>();
  for (const row of DEFAULT_PROVIDER_CATALOG) byKey.set(row.provider_key, row);
  for (const row of rows) {
    const existing = byKey.get(row.provider_key);
    if (!existing) {
      byKey.set(row.provider_key, row);
      continue;
    }
    byKey.set(row.provider_key, {
      ...existing,
      ...row,
      logo_path: row.logo_path && row.logo_path.trim() ? row.logo_path : existing.logo_path,
      icon_text: row.icon_text && row.icon_text.trim() ? row.icon_text : existing.icon_text,
      match_terms: row.match_terms?.length ? row.match_terms : existing.match_terms,
    });
  }
  return Array.from(byKey.values());
}

function isImageAttachment(item: RecordAttachment) {
  if (item.document_kind === "photo") return true;
  if (item.mime_type?.toLowerCase().startsWith("image/")) return true;
  const lowerPath = item.storage_path.toLowerCase();
  return lowerPath.endsWith(".jpg") || lowerPath.endsWith(".jpeg") || lowerPath.endsWith(".png") || lowerPath.endsWith(".webp");
}

function getRecordContactInviteState(contact: RecordContact): RecordContactInviteState {
  const inviteStatus = String(contact.invite_status ?? "").toLowerCase();
  const verificationStatus = String(contact.verification_status ?? "").toLowerCase();
  if (["accepted", "active", "verified"].includes(inviteStatus) || ["accepted", "active", "verified"].includes(verificationStatus)) {
    return "accepted";
  }
  if (inviteStatus === "failed") {
    return "failed";
  }
  if (["read", "opened"].includes(inviteStatus) || ["read", "opened"].includes(verificationStatus)) {
    return "read";
  }
  if (["invite_sent", "sent", "pending", "invited"].includes(inviteStatus) || ["invited", "pending"].includes(verificationStatus)) {
    return "sent";
  }
  return "not_sent";
}

function getRecordContactInviteLabel(state: RecordContactInviteState) {
  if (state === "accepted") return "Accepted";
  if (state === "read") return "Message opened";
  if (state === "sent") return "Message sent";
  if (state === "failed") return "Delivery failed";
  return "Not yet invited";
}

function StatusIconForContact({ state }: { state: RecordContactInviteState }) {
  if (state === "failed") return <Icon name="warning" size={13} />;
  if (state === "not_sent") return <Icon name="radio_button_unchecked" size={13} />;
  return <Icon name="check" size={13} />;
}

function getRecordContactIdentityState(contact: RecordContact): { state: "locked" | "review" | "approved" | "revoked"; label: string } {
  const verificationStatus = String(contact.verification_status ?? "").trim().toLowerCase();
  if (["revoked", "rejected"].includes(verificationStatus)) return { state: "revoked", label: "Identity verification revoked" };
  if (["active", "verified"].includes(verificationStatus)) return { state: "approved", label: "Identity verified; access is set in Sharing" };
  if (["pending_verification", "verification_submitted"].includes(verificationStatus)) return { state: "review", label: "Verification under review" };
  return { state: "locked", label: "Identity not verified" };
}

function buildLinkedContactEditDraft(contact: RecordContact, fallbackRole: string): LinkedContactEditDraft {
  return {
    fullName: contact.contact_name || "",
    email: contact.contact_email || "",
    phone: contact.contact_phone || "",
    role: contact.relationship || contact.contact_role || fallbackRole,
  };
}

function normalizeLinkedContactEditDraft(draft: LinkedContactEditDraft): LinkedContactEditDraft {
  return {
    fullName: draft.fullName.trim(),
    email: draft.email.trim().toLowerCase(),
    phone: draft.phone.trim().replace(/\s+/g, " "),
    role: draft.role.trim(),
  };
}

function validateLinkedContactEditDraft(draft: LinkedContactEditDraft) {
  if (!draft.fullName) return "Full name is required.";
  if (draft.email && !SIMPLE_EMAIL_PATTERN.test(draft.email)) return "Email must be a valid email address.";
  if (draft.phone && !isReasonableTelephoneNumber(draft.phone)) {
    return "Telephone number looks too long or malformed. Use digits, spaces and an optional country code.";
  }
  if (!draft.role) return "Role is required.";
  return "";
}

function isReasonableTelephoneNumber(value: string) {
  const trimmed = value.trim();
  if (!/^\+?[0-9][0-9\s().-]*$/.test(trimmed)) return false;
  const digitCount = trimmed.replace(/\D/g, "").length;
  return digitCount >= 7 && digitCount <= 15;
}

async function sendTrustLinkedContactInvitation({
  ownerUserId,
  ownerEmail,
  recordId,
  contactId,
  contactName,
  contactEmail,
  contactPhone,
  contactRole,
  recordTitle,
  sourceKind,
  origin,
}: {
  ownerUserId: string;
  ownerEmail: string | null;
  recordId: string;
  contactId: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string | null;
  contactRole: string;
  recordTitle: string;
  sourceKind: "asset" | "record";
  origin: string | null;
}): Promise<{ invitationId: string | null; sent: boolean; skipped: boolean }> {
  const normalizedEmail = contactEmail.trim().toLowerCase();
  const assignedRole = mapTrustContactRoleToCollaboratorRole(contactRole);
  const existingRes = await supabase
    .from("contact_invitations")
    .select("id,contact_email,invitation_status,sent_at")
    .eq("owner_user_id", ownerUserId)
    .eq("contact_id", contactId)
    .neq("invitation_status", "revoked")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existingRes.error) {
    throw new Error(existingRes.error.message);
  }

  const existing = existingRes.data as Record<string, unknown> | null;
  if (existing) {
    const existingEmail = String(existing.contact_email ?? "").trim().toLowerCase();
    const existingStatus = String(existing.invitation_status ?? "").trim().toLowerCase();
    const alreadySent = Boolean(String(existing.sent_at ?? "").trim());
    if (existingEmail === normalizedEmail && (alreadySent || existingStatus === "accepted" || existingStatus === "failed")) {
      return { invitationId: String(existing.id ?? "") || null, sent: false, skipped: true };
    }
  }

  const result = await sendContactInvite(supabase, {
    ownerUserId,
    ownerEmail,
    contactId,
    contactName,
    contactEmail: normalizedEmail,
    contactPhone,
    contactRelationship: contactRole,
    assignedRole,
    activationStatus: "invited",
    permissionsOverride: {
      read_only: true,
      allowed_sections: [],
      asset_ids: [],
      record_ids: [],
      editable_asset_ids: [],
      editable_record_ids: [],
      owner_notes: `Trust invitation for ${recordTitle}. Acceptance confirms the role only and does not unlock vault documents.`,
      requires_unlock_approval: true,
      source: "trust_record_contact",
      source_kind: sourceKind,
      source_id: recordId,
      trust_role: contactRole,
    },
    origin,
  });

  return { invitationId: result.invitationId, sent: true, skipped: false };
}

function mapTrustContactRoleToCollaboratorRole(role: string): CollaboratorRole {
  const normalized = role.trim().toLowerCase();
  if (normalized === "trustee" || normalized.includes("trustee")) return "trustee";
  if (normalized.includes("accountant")) return "accountant";
  if (normalized.includes("solicitor") || normalized.includes("lawyer")) return "lawyer";
  if (normalized.includes("adviser") || normalized.includes("advisor") || normalized.includes("protector")) return "professional_advisor";
  return "friend_or_family";
}

function formatLinkedContactRole(value: string) {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function isPhotoAttachmentRecord(item: Record<string, unknown>) {
  const mimeType = String(item.mime_type ?? "").toLowerCase();
  if (mimeType.startsWith("image/")) return true;
  const storagePath = String(item.storage_path ?? "").toLowerCase();
  return storagePath.endsWith(".jpg") || storagePath.endsWith(".jpeg") || storagePath.endsWith(".png") || storagePath.endsWith(".webp");
}

function mapDocumentRowsToAttachments(rows: Array<Record<string, unknown>>): RecordAttachment[] {
  return rows.map((item) => ({
    id: String(item.id ?? ""),
    record_id: String(item.asset_id ?? ""),
    owner_user_id: String(item.owner_user_id ?? ""),
    storage_bucket: String(item.storage_bucket ?? ""),
    storage_path: String(item.storage_path ?? ""),
    file_name: String(item.file_name ?? ""),
    display_title: typeof item.display_title === "string" ? item.display_title : null,
    mime_type: String(item.mime_type ?? ""),
    size_bytes: Number(item.size_bytes ?? 0),
    checksum: typeof item.checksum === "string" ? item.checksum : null,
    created_at: String(item.created_at ?? ""),
    source_table: "documents",
    document_kind: item.document_kind === "photo" ? "photo" : "document",
    parent_label: String(item.parent_label ?? ""),
  }));
}

function mapLegacyAttachmentRowsToAttachments(rows: Array<Record<string, unknown>>): RecordAttachment[] {
  return rows.map((item) => ({
    id: String(item.id ?? ""),
    record_id: String(item.record_id ?? ""),
    owner_user_id: String(item.owner_user_id ?? ""),
    storage_bucket: String(item.storage_bucket ?? ""),
    storage_path: String(item.storage_path ?? ""),
    file_name: String(item.file_name ?? ""),
    mime_type: String(item.mime_type ?? ""),
    size_bytes: Number(item.size_bytes ?? 0),
    checksum: typeof item.checksum === "string" ? item.checksum : null,
    created_at: String(item.created_at ?? ""),
    source_table: "attachments",
    document_kind: isPhotoAttachmentRecord(item) ? "photo" : "document",
  }));
}

async function getAttachmentSignedUrl(item: RecordAttachment, expiresInSeconds: number) {
  return getStoredFileSignedUrl(supabase, {
    storageBucket: item.storage_bucket,
    storagePath: item.storage_path,
    expiresInSeconds,
  });
}

async function uploadAttachmentAfterSave({
  userId,
  recordId,
  file,
}: {
  userId: string;
  recordId: string;
  file: File;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const isImage = file.type.toLowerCase().startsWith("image/");
  const assetContext = await resolveCanonicalAssetDocumentContext(supabase, {
    assetId: recordId,
    ownerUserId: userId,
  });
  if (!assetContext) {
    return createLegacyRecordAttachment({
      userId,
      recordId,
      file,
      kind: isImage ? "photo" : "document",
    });
  }

  const uploadResult = await createCanonicalAssetDocument(supabase, {
    context: assetContext,
    file,
    kind: isImage ? "photo" : "document",
  });
  if (!uploadResult.ok) {
    return { ok: false, error: `${uploadResult.error}.` };
  }
  void startDocumentExtraction(uploadResult.documentId, assetContext.assetId);

  return { ok: true };
}

async function createLegacyRecordAttachment({
  userId,
  recordId,
  file,
  kind,
}: {
  userId: string;
  recordId: string;
  file: File;
  kind: "document" | "photo";
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const storageBucket = "vault-docs";
  const folder = kind === "photo" ? "photos" : "documents";
  const storagePath = `users/${userId}/records/${recordId}/${folder}/${Date.now()}-${sanitizeFileName(file.name)}`;
  const uploadResult = await supabase.storage.from(storageBucket).upload(storagePath, file, { upsert: false });
  if (uploadResult.error) {
    return { ok: false, error: `Upload failed: ${uploadResult.error.message}.` };
  }

  const insertResult = await supabase.from("attachments").insert({
    record_id: recordId,
    owner_user_id: userId,
    storage_bucket: storageBucket,
    storage_path: storagePath,
    file_name: file.name,
    mime_type: file.type || "application/octet-stream",
    size_bytes: file.size,
    checksum: null,
  }).select("id").maybeSingle();
  if (insertResult.error) {
    await supabase.storage.from(storageBucket).remove([storagePath]);
    if (isFairUseLimit(insertResult.error)) return { ok: false, error: FAIR_USE_MESSAGE };
    const limit = planLimitReason(insertResult.error);
    if (limit) { showPremiumSheet(limit); return { ok: false, error: limit === "documentPack" ? "You\u2019ve used the documents included with your plan. Nothing has been lost; add 100 more to keep going." : "The free plan holds 10 documents. Nothing has been lost; remove one or upgrade to add more." }; }
    return { ok: false, error: `Attachment link failed: ${insertResult.error.message}.` };
  }
  void startDocumentExtraction((insertResult.data as { id?: string } | null)?.id, recordId, "attachment");

  return { ok: true };
}

function hasFormData(form: EditForm) {
  const formRecord = form as unknown as Record<string, unknown>;
  const emptyRecord = EMPTY_FORM as unknown as Record<string, unknown>;

  for (const [key, value] of Object.entries(formRecord)) {
    if (key === "legal_contacts") continue;
    if (key === "contact_role" && !String(form.contact_name ?? "").trim() && !String(form.contact_email ?? "").trim()) {
      continue;
    }
    const normalizedValue = String(value ?? "").trim();
    if (!normalizedValue) continue;
    if (normalizedValue !== String(emptyRecord[key] ?? "").trim()) {
      return true;
    }
  }

  return form.legal_contacts.some((contact) =>
    Boolean(contact.name.trim() || contact.email.trim() || contact.phone.trim()),
  );
}

function focusFirstFormControl(container: HTMLElement | null) {
  const firstField = container?.querySelector<HTMLElement>(
    "input:not([type='hidden']):not([disabled]), select:not([disabled]), textarea:not([disabled])",
  );
  const firstControl = firstField ?? container?.querySelector<HTMLElement>("button:not([disabled])");
  firstControl?.focus();
}

function prefersReducedMotion() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

async function loadWorkspaceRows({
  userId,
  sectionKey,
  categoryKey,
  usesCanonicalAssets,
  recordFilter,
}: {
  userId: string;
  sectionKey: string;
  categoryKey: string;
  usesCanonicalAssets: boolean;
  recordFilter?: (row: UniversalRecordRow) => boolean;
}): Promise<{ ok: true; rows: UniversalRecordRow[]; warning?: string } | { ok: false; error: string }> {
  if (!usesCanonicalAssets) {
    // Cards also shows credit cards saved in Debts before Cards existed; Debts stops showing them (27 Nov 2026).
    const readsLegacyCards = sectionKey === "finances" && categoryKey === CARDS_CATEGORY;
    const recordsResult = await supabase
      .from("records")
      .select("id,owner_user_id,section_key,category_key,title,provider_name,provider_key,summary,value_minor,currency_code,status,metadata,created_at,updated_at,archived_at")
      .eq("owner_user_id", userId)
      .eq("section_key", sectionKey)
      .in("category_key", readsLegacyCards ? [categoryKey, "debts"] : [categoryKey])
      .order("created_at", { ascending: false });

    if (recordsResult.error) {
      return { ok: false, error: recordsResult.error.message };
    }
    const allRows = (recordsResult.data ?? []) as UniversalRecordRow[];
    const rows = readsLegacyCards
      ? allRows.filter((row) => row.category_key === categoryKey || isLegacyCreditCard(row))
      : sectionKey === "finances" && categoryKey === "debts" ? allRows.filter((row) => !isLegacyCreditCard(row)) : allRows;
    assertWorkspaceRowsMatchCategory(rows.filter((row) => row.category_key === categoryKey), { sectionKey, categoryKey });
    return { ok: true, rows: recordFilter ? rows.filter(recordFilter) : rows };
  }

  const walletContext = await resolveWalletContextForRead(supabase, userId);
  const assetSelect = [
    "id",
    "wallet_id",
    "section_key",
    "category_key",
    "title",
    "provider_name",
    "provider_key",
    "summary",
    "value_minor",
    "currency_code",
    "status",
    "metadata_json",
    "created_at",
    "updated_at",
    "archived_at",
  ].join(",");
  const assetsResult = await fetchCanonicalAssets(supabase, {
    userId,
    walletId: walletContext.walletId,
    sectionKey,
    categoryKey,
    select: assetSelect,
  });

  if (assetsResult.error) {
    return { ok: false, error: assetsResult.error.message };
  }

  const rows = ((assetsResult.data ?? []) as unknown[]) as Array<Record<string, unknown>>;
  const ids = rows.map((row) => String(row.id ?? "")).filter(Boolean);
  let sensitivePayloads = new Map<string, Record<string, unknown>>();
  let warning = "";
  try {
    const hydrationResult = await loadSensitiveAssetPayloads(supabase, ids);
    sensitivePayloads = hydrationResult.payloads;
    warning = hydrationResult.warning ?? "";
  } catch (error) {
    warning = error instanceof Error ? error.message : "Could not load encrypted asset fields.";
  }

  const canonicalRows = rows.map((row) => {
    const id = String(row.id ?? "");
    const publicMetadata = (row.metadata_json as Record<string, unknown> | null) ?? {};
    const sensitiveMetadata = sensitivePayloads.get(id) ?? {};
    return {
      id,
      owner_user_id: String(row.owner_user_id ?? userId),
      section_key: String(row.section_key ?? ""),
      category_key: String(row.category_key ?? ""),
      title: typeof row.title === "string" ? row.title : null,
      provider_name:
        typeof publicMetadata.provider_name === "string"
          ? publicMetadata.provider_name
          : typeof row.provider_name === "string"
            ? row.provider_name
            : null,
      provider_key: typeof row.provider_key === "string" ? row.provider_key : null,
      summary: typeof row.summary === "string" ? row.summary : null,
      value_minor: typeof row.value_minor === "number" ? row.value_minor : Number(row.value_minor ?? 0),
      currency_code: typeof row.currency_code === "string" ? row.currency_code : null,
      status: row.status === "archived" ? "archived" : "active",
      metadata: { ...publicMetadata, ...sensitiveMetadata },
      created_at: String(row.created_at ?? ""),
      updated_at: String(row.updated_at ?? ""),
      archived_at: typeof row.archived_at === "string" ? row.archived_at : null,
    } satisfies UniversalRecordRow;
  });

  assertWorkspaceRowsMatchCategory(canonicalRows, { sectionKey, categoryKey });
  const filteredRows = recordFilter ? canonicalRows.filter(recordFilter) : canonicalRows;

  if (sectionKey === "finances" && categoryKey === "bank") {
    appendDevBankTrace({
      kind: "bank-load",
      source: "UniversalRecordWorkspace.loadWorkspaceRows",
      timestamp: new Date().toISOString(),
      userId,
      organisationId: walletContext.organisationId,
      walletId: walletContext.walletId,
      assetIds: filteredRows.map((row) => row.id),
      assetCategoryTokens: filteredRows.map((row) =>
        String(row.metadata?.asset_category_token ?? row.metadata?.category_slug ?? "").trim(),
      ),
      titles: filteredRows.map((row) =>
        String(row.metadata?.provider_name ?? row.provider_name ?? row.metadata?.institution_name ?? row.title ?? "").trim(),
      ),
    });
  }

  return {
    ok: true,
    warning,
    rows: filteredRows,
  };
}

async function reloadWorkspace(
  router: ReturnType<typeof useRouter>,
  sectionKey: string,
  categoryKey: string,
  setRecords: (rows: UniversalRecordRow[]) => void,
  setAttachments: (rows: RecordAttachment[]) => void,
  setContacts: (rows: RecordContact[]) => void,
  setStatus: (value: string) => void,
  {
    targetOwnerUserId,
    forceCanonicalRead = false,
    recordFilter,
    viewer,
  }: {
    targetOwnerUserId?: string | null;
    forceCanonicalRead?: boolean;
    recordFilter?: ((row: UniversalRecordRow) => boolean) | undefined;
    viewer?: ReturnType<typeof useViewerAccess>["viewer"];
  } = {},
) {
  const user = await requireUser(router);
  if (!user) return;
  const effectiveOwnerUserId = targetOwnerUserId || user.id;

  const usesCanonicalAssets = Boolean(resolveCanonicalCategorySlug(sectionKey, categoryKey));
  const usesCanonicalAssetReadPath = forceCanonicalRead || Boolean(getManagedAssetWorkspaceConfig(sectionKey, categoryKey)?.readsCanonicalAssets) || usesCanonicalAssets;
  const recordsResult = await loadWorkspaceRows({
    userId: effectiveOwnerUserId,
    sectionKey,
    categoryKey,
    usesCanonicalAssets: usesCanonicalAssetReadPath,
    recordFilter,
  });

  if (!recordsResult.ok) {
    setStatus(`Could not refresh records: ${recordsResult.error}`);
    return;
  }
  const nextRecords = viewer
    ? (usesCanonicalAssetReadPath
        ? filterAssetIdsForViewer(recordsResult.rows, viewer)
        : filterRecordIdsForViewer(recordsResult.rows, viewer))
    : recordsResult.rows;
  if (recordsResult.warning) {
    setStatus(`Your records refreshed, but some protected details could not be shown: ${recordsResult.warning}`);
  }
  setRecords(nextRecords);
  const ids = nextRecords.map((item) => item.id);
  if (ids.length === 0) {
    setAttachments([]);
    setContacts([]);
    return;
  }

  const [documentsResult, attachmentsResult, contactsResult] = await Promise.all([
    supabase
      .from("documents")
      .select("id,asset_id,owner_user_id,storage_bucket,storage_path,file_name,display_title,mime_type,size_bytes,checksum,created_at,document_kind")
      .eq("owner_user_id", effectiveOwnerUserId)
      .in("asset_id", ids)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("attachments")
      .select("id,record_id,owner_user_id,storage_bucket,storage_path,file_name,mime_type,size_bytes,checksum,created_at")
      .eq("owner_user_id", effectiveOwnerUserId)
      .in("record_id", ids)
      .order("created_at", { ascending: false }),
    loadWorkspaceContacts({
      userId: effectiveOwnerUserId,
      ids,
      usesCanonicalAssetReadPath,
    }),
  ]);

  if (documentsResult.error && attachmentsResult.error) {
    setStatus(`Could not refresh attachments: ${documentsResult.error.message}`);
  } else {
    setAttachments(
      mergeWorkspaceAttachments({
        documents: !documentsResult.error
          ? mapDocumentRowsToAttachments((documentsResult.data ?? []) as Array<Record<string, unknown>>)
          : [],
        legacyAttachments: !attachmentsResult.error
          ? mapLegacyAttachmentRowsToAttachments((attachmentsResult.data ?? []) as Array<Record<string, unknown>>)
          : [],
      }),
    );
  }
  if (!contactsResult.ok) setStatus(`Could not refresh contacts: ${contactsResult.error}`);
  setContacts(contactsResult.ok ? contactsResult.rows : []);
}

function toMinorUnits(valueMajorText: string) {
  const parsed = Number(valueMajorText || 0);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 100);
}

async function loadWorkspaceContacts({
  userId,
  ids,
  usesCanonicalAssetReadPath,
}: {
  userId: string;
  ids: string[];
  usesCanonicalAssetReadPath: boolean;
}): Promise<{ ok: true; rows: RecordContact[] } | { ok: false; error: string }> {
  if (ids.length === 0) return { ok: true, rows: [] };

  if (usesCanonicalAssetReadPath) {
    const linksRes = await supabase
      .from("contact_links")
      .select("id,owner_user_id,contact_id,source_id,source_kind,context_label,role_label,created_at")
      .eq("owner_user_id", userId)
      .eq("source_kind", "asset")
      .in("source_id", ids);
    if (linksRes.error) return { ok: false, error: linksRes.error.message };

    const linkRows = ((linksRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id ?? ""),
      owner_user_id: String(row.owner_user_id ?? userId),
      contact_id: String(row.contact_id ?? ""),
      record_id: String(row.source_id ?? ""),
      contact_name: "",
      contact_email: null,
      contact_phone: null,
      contact_role: typeof row.role_label === "string" ? row.role_label : null,
      relationship: null,
      invite_status: null,
      verification_status: null,
      linked_context: [],
      notes: typeof row.context_label === "string" ? row.context_label : null,
      created_at: String(row.created_at ?? ""),
    })) as RecordContact[];

    return {
      ok: true,
      rows: await hydratePeopleProjectionRows(supabase, userId, linkRows),
    };
  }

  const contactsRes = await supabase
    .from("record_contacts")
    .select("id,record_id,owner_user_id,contact_id,contact_name,contact_email,contact_role,notes,created_at")
    .eq("owner_user_id", userId)
    .in("record_id", ids)
    .order("created_at", { ascending: false });
  if (contactsRes.error) return { ok: false, error: contactsRes.error.message };

  const baseRows = ((contactsRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id ?? ""),
    record_id: String(row.record_id ?? ""),
    owner_user_id: String(row.owner_user_id ?? userId),
    contact_id: typeof row.contact_id === "string" ? row.contact_id : null,
    contact_name: String(row.contact_name ?? ""),
    contact_email: typeof row.contact_email === "string" ? row.contact_email : null,
    contact_phone: null,
    contact_role: typeof row.contact_role === "string" ? row.contact_role : null,
    relationship: null,
    invite_status: null,
    verification_status: null,
    linked_context: [],
    notes: typeof row.notes === "string" ? row.notes : null,
    created_at: String(row.created_at ?? ""),
  })) as RecordContact[];

  return {
    ok: true,
    rows: await hydratePeopleProjectionRows(supabase, userId, baseRows),
  };
}

function toMajorUnits(valueMinor: number | null) {
  const safe = Number(valueMinor ?? 0);
  if (!Number.isFinite(safe)) return 0;
  return safe / 100;
}

async function requireUser(router: ReturnType<typeof useRouter>) {
  const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
  if (!user) {
    router.replace("/sign-in");
    return null;
  }
  return user;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not recorded" : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

const cardStyle: CSSProperties = {
  border: "1px solid var(--lf-border)",
  borderRadius: 12,
  background: "var(--lf-surface-card)",
  padding: 22,
  display: "grid",
  gap: 18,
  boxShadow: "0 1px 2px rgba(33, 17, 13, 0.025)",
};

const linkedPanelChipStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  width: "fit-content",
  marginTop: 8,
  borderRadius: 999,
  border: "1px solid var(--lf-border-input)",
  background: "var(--lf-surface-page)",
  color: "var(--lf-text-secondary)",
  padding: "4px 10px",
  fontSize: 13,
  fontWeight: 700,
};

const detailsPanelStyle: CSSProperties = {
  border: "1px solid var(--lf-divider)",
  borderRadius: 10,
  background: "var(--lf-surface-card)",
  padding: 10,
  display: "grid",
  gap: 10,
};

const activePillStyle: CSSProperties = {
  borderRadius: 999,
  border: "1px solid #cfe8dc",
  background: "#f0f8f4",
  color: "var(--lf-status-approved-text)",
  fontSize: 13,
  fontWeight: 700,
  padding: "5px 10px",
  whiteSpace: "nowrap",
};

const documentInputModeStyle: CSSProperties = {
  gridColumn: "1 / -1",
  border: "1px solid var(--lf-border)",
  borderRadius: 12,
  background: "var(--lf-surface-card)",
  color: "#5f4b3f",
  padding: 12,
  display: "grid",
  gap: 5,
  fontSize: 13,
  lineHeight: 1.45,
};

const archivedPillStyle: CSSProperties = {
  ...activePillStyle,
  borderRadius: 999,
  border: "1px solid #d9dde3",
  background: "var(--lf-surface-subtle)",
  color: "var(--lf-text-secondary)",
};

const thumbWrapStyle: CSSProperties = {
  width: 48,
  height: 48,
  borderRadius: 12,
  border: "1px solid var(--lf-border)",
  overflow: "hidden",
  background: "var(--lf-surface-card)",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};

const maskedRowStyle: CSSProperties = {
  color: "var(--lf-text-secondary)",
  fontSize: 13,
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 12,
};

const recordUpdateStampStyle: CSSProperties = {
  color: "#9a918b",
  fontSize: 13,
};

const linkedContactLinkStyle: CSSProperties = {
  color: "#1d4ed8",
  fontWeight: 600,
  textDecoration: "none",
};

const confirmationCardStyle: CSSProperties = {
  display: "grid",
  gap: 8,
  border: "1px solid var(--lf-border-input)",
  borderRadius: 12,
  background: "var(--lf-surface-page)",
  padding: 12,
};

const fieldStyle: CSSProperties = {
  display: "grid",
  gap: 6,
};

// V5.2 forms: labels are readable and dark (owner review 2 Nov 2026: 12px grey looked cramped on phones).
const labelStyle: CSSProperties = {
  color: "var(--lf-text)",
  fontSize: 15,
  fontWeight: 600,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

const inputStyle: CSSProperties = {
  border: "1px solid var(--lf-border)",
  borderRadius: 10,
  padding: "11px 12px",
  fontSize: 14,
  width: "100%",
  minHeight: 44,
  height: 44,
  background: "var(--lf-surface-card)",
};

const textAreaStyle: CSSProperties = {
  ...inputStyle,
  height: undefined,
  minHeight: 90,
  resize: "vertical",
};

const legalContactRowStyle: CSSProperties = {
  display: "grid",
  gap: 14,
  alignItems: "end",
};

const linkedContactActionsStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: 8,
  paddingBottom: 6,
};

const primaryBtn: CSSProperties = {
  border: "1px solid var(--lf-primary-bg)",
  background: "var(--lf-primary-bg)",
  color: "var(--lf-primary-text)",
  borderRadius: 10,
  padding: "8px 12px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

const ghostBtn: CSSProperties = {
  border: "1px solid #e3ded9",
  background: "var(--lf-surface-card)",
  color: "var(--lf-text)",
  borderRadius: 10,
  padding: "10px 13px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

const removeLinkedContactIconButtonStyle: CSSProperties = {
  borderColor: "var(--lf-status-rejected-bg)",
  border: "1px solid var(--lf-status-rejected-bg)",
  color: "var(--lf-status-rejected-text)",
  background: "#fff1f2",
  borderRadius: 999,
  width: 44,
  height: 44,
  padding: 0,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};

const dangerBtn: CSSProperties = {
  ...ghostBtn,
  borderColor: "var(--lf-status-rejected-bg)",
  color: "var(--lf-status-rejected-text)",
  background: "#fff1f2",
};

/* ---------------------------------------------------------------------------------------------------------------
 * Direct debits (owner, 26 Nov 2026). "Paid from" lists only the owner's own bank accounts and credit cards; "Paid to"
 * links to the provider's own record where there is one, and offers to add it where there isn't. Everything is read
 * as the signed-in person under row-level security, so a linked viewer only ever sees what they were given.
 * ------------------------------------------------------------------------------------------------------------- */
type PaymentLinkOption = { value: string; label: string; category?: string; logo?: string | null; icon?: string };
type PaymentLinkOptions = { from: PaymentLinkOption[]; to: PaymentLinkOption[]; properties?: PaymentLinkOption[] };

/**
 * What a direct debit can be paid TO (owner, 29 Nov 2026): accounts, policies, loans, pensions, investments and
 * subscriptions. Never a will, power of attorney, property, possession, business or social media profile.
 */
const PAYABLE_CATEGORIES = new Set(["bank", "investments", "pensions", "insurance", "debts", "debt", "loans-liabilities", "subscriptions", "utilities", "digital"]);
function isPayable(row: { section_key?: unknown; category_key?: unknown; metadata?: unknown; metadata_json?: unknown }) {
  const section = String(row.section_key ?? "");
  const category = String(row.category_key ?? "");
  if (["legal", "property", "business", "possessions"].includes(section)) return false;
  if (!PAYABLE_CATEGORIES.has(category)) return false;
  const meta = ((row.metadata_json ?? row.metadata) ?? {}) as Record<string, unknown>;
  return String(meta.digital_asset_type ?? "") !== "social_media";
}
const PAYMENT_CATEGORY_LABELS: Record<string, string> = {
  bank: "Bank account", investments: "Investment", pensions: "Pension", insurance: "Insurance", debts: "Loan",
  subscriptions: "Subscription", "social-media": "Social media", digital: "Digital", property: "Property", business: "Business",
};

async function loadPaymentLinkOptions(ownerUserId: string): Promise<{ options: PaymentLinkOptions; payments: Array<Record<string, unknown>>; cards: Array<Record<string, unknown>>; loans: Array<Record<string, unknown>> }> {
  const empty = { options: { from: [], to: [], properties: [] }, payments: [], cards: [], loans: [] };
  try {
    const walletContext = await resolveWalletContextForRead(supabase, ownerUserId);
    const [assetResult, recordResult] = await Promise.all([
      fetchCanonicalAssets(supabase, { userId: ownerUserId, walletId: walletContext.walletId, select: "id,title,section_key,category_key,metadata_json" }),
      supabase.from("records").select("id,section_key,category_key,title,provider_name,status,archived_at,metadata").eq("owner_user_id", ownerUserId).limit(2000),
    ]);
    const assets = (((assetResult.data ?? []) as unknown) as Array<Record<string, unknown>>);
    const records = ((recordResult.data ?? []) as Array<Record<string, unknown>>).filter((row) => !row.archived_at && row.status !== "archived");
    const label = (row: Record<string, unknown>) => String(row.title ?? row.provider_name ?? "").trim() || "Untitled";
    const from: PaymentLinkOption[] = [
      ...assets.filter((row) => row.category_key === "bank").map((row) => ({ value: linkRef("asset", String(row.id)), label: label(row), category: "bank" })),
      ...records.filter((row) => isLegacyCreditCard(row as { category_key?: unknown; metadata?: Record<string, unknown> | null }))
        .map((row) => ({ value: linkRef("record", String(row.id)), label: `${label(row)} (credit card)`, category: "cards" })),
      ...records.filter((row) => row.category_key === CARDS_CATEGORY && ["credit_card", "debit_card"].includes(String((row.metadata as Record<string, unknown> | null)?.card_type ?? "")))
        .map((row) => {
          // "HSBC (debit card ending 4821)", so a card is never mistaken for the account it belongs to.
          const meta = row.metadata as Record<string, unknown>;
          const last4 = cleanLast4(meta.card_last4);
          return { value: linkRef("record", String(row.id)), label: `${label(row)} (${cardTypeLabel(meta.card_type)?.toLowerCase()}${last4 ? ` ending ${last4}` : ""})`, category: "cards" };
        }),
    ].sort((a, b) => a.label.localeCompare(b.label));
    const to: PaymentLinkOption[] = [
      ...assets.filter((row) => isPayable(row)).map((row) => ({ value: linkRef("asset", String(row.id)), label: label(row), category: String(row.category_key ?? "") })),
      ...records.filter((row) => isPayable(row)).map((row) => ({ value: linkRef("record", String(row.id)), label: label(row), category: String(row.category_key ?? "") })),
    ].map((option) => ({ ...option, label: PAYMENT_CATEGORY_LABELS[option.category ?? ""] ? `${option.label} · ${PAYMENT_CATEGORY_LABELS[option.category ?? ""]}` : option.label }))
      .sort((a, b) => a.label.localeCompare(b.label));
    // Each option carries its provider's logo, so pickers can show it beside the name (27 Nov 2026).
    for (const option of from) option.logo = findCardBrand(option.label.replace(/\s*\(.*\)\s*$/, ""))?.logo ?? null;
    for (const option of to) option.logo = findPayeeBrand(option.label.split(" · ")[0])?.logo ?? null;
    const payments = records.filter((row) => row.category_key === DIRECT_DEBIT_CATEGORY);
    const cards = records.filter((row) => row.category_key === CARDS_CATEGORY);
    const properties: PaymentLinkOption[] = assets.filter((row) => row.section_key === "property")
      .map((row) => ({ value: linkRef("asset", String(row.id)), label: label(row), category: "property", logo: null, icon: "home" }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const loans = records.filter((row) => ["debts", "debt", "loans-liabilities"].includes(String(row.category_key ?? "")) && (row.metadata as Record<string, unknown> | null)?.debt_property_id);
    return { options: { from, to, properties }, payments, cards, loans };
  } catch {
    return empty;
  }
}

/** Direct debits page header: what the payments cost a month, never a "value" (they hold none). */
function directDebitMonthlyHeader(rows: Array<{ metadata?: Record<string, unknown> | null; status?: string | null; archived_at?: string | null }>) {
  const total = rows.filter((row) => row.status !== "archived" && !row.archived_at)
    .reduce((sum, row) => sum + monthlyEquivalent(row.metadata?.payment_amount, row.metadata?.payment_frequency), 0);
  return total > 0 ? ` · about ${formatCurrency(total, "GBP")} a month` : "";
}

function paymentAmountText(metadata: Record<string, unknown>) {
  const amount = Number(metadata.payment_amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const currency = /^[A-Z]{3}$/.test(String(metadata.currency ?? "")) ? String(metadata.currency) : "GBP";
  return formatCurrency(amount, currency);
}

function paymentSummaryLine(metadata: Record<string, unknown>, options: PaymentLinkOptions) {
  const from = options.from.find((option) => option.value === metadata.payment_from_id)?.label;
  return [
    [paymentAmountText(metadata), paymentOptionLabel(PAYMENT_FREQUENCY_OPTIONS, metadata.payment_frequency)?.toLowerCase()].filter(Boolean).join(" "),
    from ? `from ${from}` : null,
    paymentOptionLabel(AFTER_DEATH_OPTIONS, metadata.payment_after_death),
  ].filter(Boolean).join(" · ") || "Payment details not set";
}

function PaymentDetail({ metadata, options }: { metadata: Record<string, unknown>; options: PaymentLinkOptions }) {
  const from = options.from.find((option) => option.value === metadata.payment_from_id);
  const to = options.to.find((option) => option.value === metadata.payment_link_id);
  const toLink = parseLinkRef(metadata.payment_link_id);
  const toHref = toLink && to ? `${paymentRecordHref(to.category)}?${toLink.kind === "asset" ? "asset" : "record"}=${encodeURIComponent(toLink.id)}` : null;
  const fromLink = parseLinkRef(metadata.payment_from_id);
  const fromHref = fromLink && from ? `${paymentRecordHref(from.category)}?${fromLink.kind === "asset" ? "asset" : "record"}=${encodeURIComponent(fromLink.id)}` : null;
  return (
    <dl className="lf-v52-account-rows">
      <div><dt>Paid from</dt><dd>{from ? (fromHref ? <Link href={fromHref}>{from.label}</Link> : from.label) : "Not set"}</dd></div>
      <div><dt>Paid to</dt><dd>{to ? (toHref ? <Link href={toHref}>{to.label}</Link> : to.label) : String(metadata.payment_payee ?? "Not set")}</dd></div>
      <div><dt>Amount</dt><dd>{[paymentAmountText(metadata) ?? "Not set", paymentOptionLabel(PAYMENT_FREQUENCY_OPTIONS, metadata.payment_frequency)?.toLowerCase()].filter(Boolean).join(" ")}</dd></div>
      {metadata.payment_day ? <div><dt>Usually paid</dt><dd>{String(metadata.payment_day)}</dd></div> : null}
      {metadata.payment_account_name ? <div><dt>Name on the account</dt><dd>{String(metadata.payment_account_name)}</dd></div> : null}
      {metadata.payment_reference ? <div><dt>Account or customer number</dt><dd><MaskedField label="Account or customer number" showLabel={false} value={String(metadata.payment_reference)} /></dd></div> : null}
      <div><dt>After my death</dt><dd>{paymentOptionLabel(AFTER_DEATH_OPTIONS, metadata.payment_after_death) ?? "Not decided"}</dd></div>
    </dl>
  );
}

function paymentRecordHref(category: string | undefined) {
  switch (category) {
    case "bank": return "/finances/bank";
    case "debts": return "/finances/debts";
    case "cards": return "/finances/cards";
    case "insurance": return "/finances/insurance";
    case "pensions": return "/finances/pensions";
    case "investments": return "/finances/investments";
    case "subscriptions": return "/personal/subscriptions";
    case "social-media": return "/personal/social-media";
    case "digital": return "/vault/digital";
    case "property": return "/vault/property";
    case "business": return "/vault/business";
    default: return "/dashboard";
  }
}

function AccountPaymentsList({ accountRef, payments }: { accountRef: string; payments: Array<Record<string, unknown>> }) {
  const mine = payments.filter((row) => (row.metadata as Record<string, unknown> | null)?.payment_from_id === accountRef);
  return (
    <section className="lf-v52-account-payments" aria-label="Payments from this account">
      <h2>Payments from this account</h2>
      {mine.length ? (
        <ul>
          {mine.map((row) => {
            const meta = (row.metadata ?? {}) as Record<string, unknown>;
            const brand = findPayeeBrand(String(meta.payment_payee ?? row.title ?? ""));
            return (
              <li key={String(row.id)}>
                <Link href={`/finances/direct-debits?record=${encodeURIComponent(String(row.id))}`}>
                  <BrandMark name={String(meta.payment_payee ?? row.title ?? "Payment")} logoPath={brand?.logo ?? undefined} />
                  <span><strong>{String(meta.payment_payee ?? row.title ?? "Payment")}</strong><small>{[paymentAmountText(meta), paymentOptionLabel(PAYMENT_FREQUENCY_OPTIONS, meta.payment_frequency)?.toLowerCase(), paymentOptionLabel(PAYMENT_METHOD_OPTIONS, meta.payment_method)].filter(Boolean).join(" · ")}</small></span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="lf-section-add-row">
        <span>{mine.length ? "Add another direct debit" : "No direct debits recorded for this account yet."}</span>
        <Link href="/finances/direct-debits?add=1" className="lf-section-round-add" aria-label="Add a direct debit" title="Add a direct debit"><Icon name="add" size={24} /></Link>
      </div>
    </section>
  );
}

function DirectDebitFields({ form, setForm, options }: { form: EditForm; setForm: (value: EditForm | ((prev: EditForm) => EditForm)) => void; options: PaymentLinkOptions }) {
  const set = (key: keyof EditForm) => (value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  const payee = form.payment_payee.trim();
  const brand = findPayeeBrand(payee);
  // Picking an existing record fills "Paid to"; typing a name with no record offers to add one.
  const pickLinked = (value: string) => setForm((prev) => {
    const option = options.to.find((item) => item.value === value);
    const name = option ? option.label.split(" · ")[0] : prev.payment_payee;
    return { ...prev, payment_link_id: value, payment_payee: option ? name : prev.payment_payee };
  });
  // A new payee is chosen explicitly, or it's an older direct debit saved with only a name.
  const payingNewPayee = form.payment_link_id === NEW_PAYEE || (!form.payment_link_id && Boolean(payee));
  return (
    <FinanceFormLayout required={<>
      {options.from.length ? (
        <FieldLogoPicker label="Paid from" required value={form.payment_from_id} options={toPickerOptions(options.from)} placeholder="Choose one of your accounts" onChange={set("payment_from_id")} />
      ) : (
        <div className="lf-v52-payment-hint">
          <strong>Paid from</strong>
          <p>Add the bank account or credit card this comes out of first.</p>
          <Link href="/finances/bank?add=1">Add a bank account</Link>
        </div>
      )}
      {/* Owner (29 Nov 2026): "Paid to" is anything in your vault OR a company that isn't, such as Octopus Energy,
          with the account details the executor will need. The account it's paid from isn't offered again. */}
      <FieldLogoPicker
        label="Paid to"
        required
        value={payingNewPayee ? NEW_PAYEE : form.payment_link_id}
        options={[
          { value: NEW_PAYEE, label: "A company or person not in my Vault", detail: "Energy, phone, insurance, charity…", icon: "add" },
          ...toPickerOptions(options.to.filter((item) => item.value !== form.payment_from_id)),
        ]}
        placeholder="Who is it paid to?"
        onChange={(value) => (value === NEW_PAYEE ? setForm((prev) => ({ ...prev, payment_link_id: NEW_PAYEE, payment_payee: options.to.some((item) => item.value === prev.payment_link_id) ? "" : prev.payment_payee })) : pickLinked(value))}
      />
      {payingNewPayee ? (
        <fieldset className="lf-v52-new-property lf-v4-form-span">
          <legend>Who you pay</legend>
          <div className="lf-v52-payee-field">
            {brand?.logo ? <BrandMark name={brand.name} logoPath={brand.logo} /> : null}
            <FieldInput label="Company or person" required value={form.payment_payee} onChange={set("payment_payee")} />
          </div>
          <FieldInput label="Name on the account (optional)" value={form.payment_account_name} onChange={set("payment_account_name")} />
          <FieldInput label="Your account or customer number with them (optional)" value={form.payment_reference} onChange={set("payment_reference")} />
          {payee.length > 1 ? (
            <p className="lf-v52-payment-hint">Want {payee} as its own record too? <Link href={payeeAddHref(payee)} target="_blank">Add {payee} to your Vault</Link> (opens in a new tab, so you don&apos;t lose this form).</p>
          ) : null}
        </fieldset>
      ) : null}
      <FieldSelect label="Payment type" required value={form.payment_method} options={withSelectPlaceholder(PAYMENT_METHOD_OPTIONS, "Select payment type")} onChange={set("payment_method")} />
      <CurrencyAmountField label="Amount" value={form.payment_amount} currency={form.currency_code} onValueChange={set("payment_amount")} onCurrencyChange={set("currency_code")} />
    </>} optional={[
      { title: "When and after death", description: "How often, and what should happen", icon: "event_repeat", fields: <>
        <FieldSelect label="How often" value={form.payment_frequency} options={withSelectPlaceholder(PAYMENT_FREQUENCY_OPTIONS, "Select how often")} onChange={set("payment_frequency")} />
        <FieldInput label="Usually paid on" value={form.payment_day} onChange={set("payment_day")} />
        {payingNewPayee ? null : <FieldInput label="Your account or customer number with them" value={form.payment_reference} onChange={set("payment_reference")} />}
        <FieldSelect label="After my death" value={form.payment_after_death} options={withSelectPlaceholder(AFTER_DEATH_OPTIONS, "What should happen")} onChange={set("payment_after_death")} />
        <p className="lf-v52-payment-hint lf-v4-form-span">{KEEP_PAYING_HINT}</p>
      </> },
      { title: "Notes", description: "Anything else your executors should know", icon: "description", fields: <div className="lf-v4-form-span"><FieldTextArea label="Notes" value={form.notes} onChange={set("notes")} /></div> },
    ]} />
  );
}

/* ---------------------------------------------------------------------------------------------------------------
 * Cards (owner, 27 Nov 2026). Credit, debit (linked to one of the owner's bank accounts), loyalty and rewards,
 * discount memberships and gift cards. Never the full card number, security code or PIN: last four digits only.
 * ------------------------------------------------------------------------------------------------------------- */
function CardFields({ form, setForm, options }: { form: EditForm; setForm: (value: EditForm | ((prev: EditForm) => EditForm)) => void; options: PaymentLinkOptions }) {
  const set = (key: keyof EditForm) => (value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  const type = form.card_type;
  const brand = findCardBrand(form.card_provider);
  const bankAccounts = options.from.filter((option) => option.category === "bank");
  const isPaymentCard = type === "credit_card" || type === "debit_card";
  const providerLabel = type === "loyalty" ? "Scheme" : type === "discount" ? "Membership" : type === "gift_card" ? "Shop or brand" : "Card provider";
  return (
    <FinanceFormLayout required={<>
      <FieldSelect label="Card type" required value={type} options={withSelectPlaceholder(CARD_TYPE_OPTIONS, "Select card type")} onChange={set("card_type")} />
      <div className="lf-v52-payee-field">
        {brand?.logo ? <BrandMark name={brand.name} logoPath={brand.logo} /> : null}
        <FieldInput label={providerLabel} required value={form.card_provider} onChange={set("card_provider")} />
      </div>
      {type === "debit_card" ? (bankAccounts.length ? (
        <FieldLogoPicker label="Bank account" required value={form.card_bank_id} options={toPickerOptions(bankAccounts)} placeholder="Which account is this card for?" onChange={set("card_bank_id")} />
      ) : (
        <div className="lf-v52-payment-hint">
          <strong>Bank account</strong>
          <p>Add the bank account this card belongs to first.</p>
          <Link href="/finances/bank?add=1" target="_blank">Add a bank account</Link>
        </div>
      )) : null}
      {type === "credit_card" ? <CurrencyAmountField label="Balance owed" value={form.card_balance} currency={form.currency_code} onValueChange={set("card_balance")} onCurrencyChange={set("currency_code")} /> : null}
      {type === "gift_card" ? <CurrencyAmountField label="Balance left" value={form.card_balance} currency={form.currency_code} onValueChange={set("card_balance")} onCurrencyChange={set("currency_code")} /> : null}
      {type === "loyalty" ? <FieldInput label="Points balance" value={form.card_points} onChange={set("card_points")} /> : null}
    </>} optional={[
      { title: "Card details", description: isPaymentCard ? "Last four digits and expiry only" : "Membership number and dates", icon: "credit_card", fields: <>
        <FieldInput label="Card name (optional)" value={form.card_name} onChange={set("card_name")} />
        {isPaymentCard || type === "gift_card" ? <FieldInput label="Last four digits" value={form.card_last4} onChange={(value) => setForm((prev) => ({ ...prev, card_last4: value.replace(/\D/g, "").slice(0, 4) }))} /> : null}
        {type !== "loyalty" ? <FieldInput label="Expiry (MM/YY)" value={form.card_expiry} onChange={set("card_expiry")} /> : null}
        {!isPaymentCard ? <FieldInput label={type === "gift_card" ? "Card or voucher code" : "Membership number"} value={form.card_member_number} onChange={set("card_member_number")} /> : null}
        {type === "loyalty" ? <>
          <FieldInput label="Points checked on" type="date" value={form.card_points_checked} onChange={set("card_points_checked")} />
          <CurrencyAmountField label="Rough value of the points" value={form.card_points_value} currency={form.currency_code} onValueChange={set("card_points_value")} onCurrencyChange={set("currency_code")} />
        </> : null}
        {type === "discount" ? <FieldInput label="Renews on" type="date" value={form.card_renewal} onChange={set("card_renewal")} /> : null}
        <p className="lf-v52-payment-hint lf-v4-form-span">We never keep a full card number, security code or PIN. The last four digits are enough to recognise a card.</p>
      </> },
      { title: "After my death", description: "What should happen to this card", icon: "event_repeat", fields: <>
        <FieldSelect label="After my death" value={form.card_after_death} options={withSelectPlaceholder(CARD_AFTER_DEATH_OPTIONS, "What should happen")} onChange={set("card_after_death")} />
        {type === "loyalty" ? <p className="lf-v52-payment-hint lf-v4-form-span">{POINTS_HINT}</p> : null}
      </> },
      { title: "Notes", description: "Anything else your executors should know", icon: "description", fields: <div className="lf-v4-form-span"><FieldTextArea label="Notes" value={form.notes} onChange={set("notes")} /></div> },
    ]} />
  );
}

function CardDetail({ row, options }: { row: UniversalRecordRow; options: PaymentLinkOptions }) {
  const meta = (row.metadata ?? {}) as Record<string, unknown>;
  const type = resolveCardType(row);
  const bank = options.from.find((option) => option.value === meta.card_bank_id);
  const bankRef = parseLinkRef(meta.card_bank_id);
  const currency = /^[A-Z]{3}$/.test(String(meta.currency ?? row.currency_code ?? "")) ? String(meta.currency ?? row.currency_code) : "GBP";
  const money = (value: unknown) => (Number.isFinite(Number(value)) && String(value ?? "") !== "" ? formatCurrency(Number(value), currency) : null);
  const balance = money(meta.card_balance ?? (isLegacyCreditCard(row) ? meta.outstanding_balance : null));
  return (
    <dl className="lf-v52-account-rows">
      <div><dt>Type</dt><dd>{cardTypeLabel(type) ?? "Card"}</dd></div>
      {bank ? <div><dt>Bank account</dt><dd>{bankRef ? <Link href={`/finances/bank?asset=${encodeURIComponent(bankRef.id)}`}>{bank.label}</Link> : bank.label}</dd></div> : null}
      {cleanLast4(meta.card_last4) ? <div><dt>Card ending</dt><dd>{cleanLast4(meta.card_last4)}</dd></div> : null}
      {meta.card_expiry ? <div><dt>Expires</dt><dd>{String(meta.card_expiry)}</dd></div> : null}
      {type === "credit_card" ? <div><dt>Balance owed</dt><dd>{balance ? <span className="lf-amount-owed">{formatOwed(Number(meta.card_balance ?? meta.outstanding_balance), currency, { whole: false })}</span> : "Not recorded"}</dd></div> : null}
      {type === "gift_card" ? <div><dt>Balance left</dt><dd>{balance ?? "Not recorded"}</dd></div> : null}
      {type === "loyalty" ? <div><dt>Points</dt><dd>{[meta.card_points ? String(meta.card_points) : "Not recorded", meta.card_points_checked ? `checked ${formatDate(String(meta.card_points_checked))}` : null, money(meta.card_points_value) ? `about ${money(meta.card_points_value)}` : null].filter(Boolean).join(" · ")}</dd></div> : null}
      {meta.card_member_number ? <div><dt>{type === "gift_card" ? "Code" : "Membership number"}</dt><dd><MaskedField label="Membership number" showLabel={false} value={String(meta.card_member_number)} /></dd></div> : null}
      {meta.card_renewal ? <div><dt>Renews</dt><dd>{formatDate(String(meta.card_renewal))}</dd></div> : null}
      <div><dt>After my death</dt><dd>{cardAfterDeathLabel(meta.card_after_death) ?? "Not decided"}</dd></div>
    </dl>
  );
}

function AccountCardsList({ accountRef, cards }: { accountRef: string; cards: Array<Record<string, unknown>> }) {
  const mine = cards.filter((row) => (row.metadata as Record<string, unknown> | null)?.card_bank_id === accountRef);
  return (
    <section className="lf-v52-account-payments" aria-label="Cards on this account">
      <h2>Cards on this account</h2>
      {mine.length ? (
        <ul>
          {mine.map((row) => {
            const meta = (row.metadata ?? {}) as Record<string, unknown>;
            const name = String(meta.card_provider ?? row.title ?? "Card");
            const brand = findCardBrand(name);
            return (
              <li key={String(row.id)}>
                <Link href={`/finances/cards?record=${encodeURIComponent(String(row.id))}`}>
                  <BrandMark name={name} logoPath={brand?.logo ?? undefined} />
                  <span><strong>{String(row.title ?? name)}</strong><small>{[cardTypeLabel(meta.card_type), cleanLast4(meta.card_last4) ? `ending ${cleanLast4(meta.card_last4)}` : null, meta.card_expiry ? `expires ${String(meta.card_expiry)}` : null].filter(Boolean).join(" · ")}</small></span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="lf-section-add-row">
        <span>{mine.length ? "Add another card" : "No cards recorded for this account yet."}</span>
        <Link href="/finances/cards?add=1" className="lf-section-round-add" aria-label="Add a card" title="Add a card"><Icon name="add" size={24} /></Link>
      </div>
    </section>
  );
}


/** A form field whose dropdown shows each option's logo beside its name (owner request 27 Nov 2026). */
function FieldLogoPicker({ label, value, options, placeholder, onChange, required = false }: { label: string; value: string; options: LogoPickerOptionInput[]; placeholder: string; onChange: (value: string) => void; required?: boolean }) {
  return (
    <FormField label={label} required={required}>
      <LogoPicker value={value} options={options} placeholder={placeholder} onChange={onChange} />
    </FormField>
  );
}

type LogoPickerOptionInput = { value: string; label: string; logo?: string | null; detail?: string | null; icon?: string };

/** "Netflix · Subscription" becomes the name with the kind underneath; "Amex (credit card)" likewise. */
function toPickerOptions(options: PaymentLinkOption[]): LogoPickerOptionInput[] {
  return options.map((option) => {
    const [name, kind] = option.label.split(" · ");
    const bracket = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(name);
    return {
      value: option.value,
      label: bracket ? bracket[1] : name,
      detail: kind ?? (bracket ? bracket[2].replace(/^./, (letter) => letter.toUpperCase()) : option.category === "bank" ? "Bank account" : null),
      logo: option.logo ?? null,
      // No logo: a plain icon for the kind of thing (a house, a bank), never initials like "1O".
      icon: option.icon ?? (option.category === "property" ? "home" : option.category === "bank" ? "account_balance" : option.category === "cards" ? "credit_card" : "folder"),
    };
  });
}

/** Cards page header: money owed on credit cards and what gift cards and points are worth, never a misleading £0.00. */
function cardsHeader(rows: Array<{ category_key?: string | null; metadata?: Record<string, unknown> | null; status?: string | null; archived_at?: string | null }>) {
  let owed = 0;
  let worth = 0;
  for (const row of rows) {
    if (row.status === "archived" || row.archived_at) continue;
    const meta = row.metadata ?? {};
    const type = resolveCardType(row);
    const amount = (value: unknown) => (Number.isFinite(Number(value)) ? Math.abs(Number(value)) : 0);
    if (type === "credit_card") owed += amount(meta.card_balance ?? meta.outstanding_balance);
    if (type === "gift_card") worth += amount(meta.card_balance);
    if (type === "loyalty") worth += amount(meta.card_points_value);
  }
  return [owed ? ` · ${formatCurrency(owed, "GBP")} owed` : "", worth ? ` · ${formatCurrency(worth, "GBP")} in balances and points` : ""].join("");
}


/* Loans & mortgages (owner, 27 Nov 2026). */
function isSecuredDebt(type: string) {
  return /^(mortgage|business_debt|personal_loan)$/.test(canonicalizeCategoryTypeValue("finances", "debts", type) || type);
}

function debtLenderLabel(type: string) {
  const key = canonicalizeCategoryTypeValue("finances", "debts", type) || type;
  if (key === "mortgage") return "Mortgage lender";
  if (key === "family_loan") return "Who it is owed to";
  if (key === "buy_now_pay_later") return "Provider (for example Klarna)";
  if (key === "student_loan") return "Lender (usually Student Loans Company)";
  return "Lender";
}

function debtTypeHint(type: string) {
  const key = canonicalizeCategoryTypeValue("finances", "debts", type) || type;
  if (key === "student_loan") return "UK student loans are normally cancelled when the borrower dies. Your executor tells the Student Loans Company and sends a copy of the death certificate.";
  if (key === "family_loan") return "Saying who you owe, and how much, helps your executors settle it fairly and avoids misunderstandings in the family.";
  if (key === "car_finance") return "On HP or PCP the car usually belongs to the finance company until the last payment. Your executor will need to settle or hand back the car.";
  return null;
}

/** The name of an option a record links to, e.g. the account a direct debit is paid from. */
function linkedOptionLabel(value: unknown, options: PaymentLinkOption[] | undefined) {
  const label = (options ?? []).find((option) => option.value === value)?.label;
  return label ? label.replace(/\s*\(.*\)\s*$/, "") : null;
}

/** The property a mortgage or secured loan is on, by name. */
function linkedPropertyLabel(metadata: Record<string, unknown>, options: PaymentLinkOptions) {
  return linkedOptionLabel(metadata.debt_property_id, options.properties);
}

function propertyLoanCountLabel(loans: Array<Record<string, unknown>>, propertyRef: string) {
  const count = loans.filter((row) => (row.metadata as Record<string, unknown> | null)?.debt_property_id === propertyRef).length;
  return count ? `${count} mortgage${count === 1 ? "" : "s"} or loan${count === 1 ? "" : "s"} on this property` : null;
}

/** "Secured on 12 Elm Road", linking back to the property, so the mortgage and the home stay connected. */
function SecuredOnRow({ metadata, options }: { metadata: Record<string, unknown>; options: PaymentLinkOptions }) {
  const name = linkedPropertyLabel(metadata, options);
  const ref = parseLinkRef(metadata.debt_property_id);
  if (!name || !ref) return null;
  return <div className="lf-secured-on">Secured on: <Link href={`/vault/property?asset=${encodeURIComponent(ref.id)}`}>{name}</Link></div>;
}

function PropertyLoansList({ propertyRef, loans }: { propertyRef: string; loans: Array<Record<string, unknown>> }) {
  const mine = loans.filter((row) => (row.metadata as Record<string, unknown> | null)?.debt_property_id === propertyRef);
  return (
    <section className="lf-v52-account-payments" aria-label="Mortgages and loans on this property">
      <h2>Mortgages and loans on this property</h2>
      {mine.length ? (
        <ul>
          {mine.map((row) => {
            const meta = (row.metadata ?? {}) as Record<string, unknown>;
            const name = String(meta.creditor_name ?? row.title ?? "Loan");
            const balance = Number(meta.outstanding_balance);
            return (
              <li key={String(row.id)}>
                <Link href={`/finances/debts?record=${encodeURIComponent(String(row.id))}`}>
                  <BrandMark name={name} logoPath={findProviderBrand(name)?.logo ?? undefined} tileColor={findProviderBrand(name)?.color ?? null} />
                  <span><strong>{name}</strong><small>{[getCategoryTypeLabel("finances", "debts", String(meta.debt_type ?? "")), ].filter(Boolean).join(" · ")}{Number.isFinite(balance) && balance > 0 ? <> · <span className="lf-amount-owed">{formatOwed(balance, "GBP")}</span></> : null}</small></span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <p>No mortgage recorded for this property.</p>}
      <Link href="/finances/debts?add=1" className="lf-v52-account-payments-add"><Icon name="add" size={18} /> Add a mortgage or loan</Link>
    </section>
  );
}

/** A bank record saved as a Cash ISA before ISAs moved to Investments (28 Nov 2026). */
function isBankCashIsa(row: UniversalRecordRow) {
  const type = String(row.metadata?.account_type ?? "").trim().toLowerCase().replace(/[^a-z]+/g, "_");
  return type === "isa_cash" || type === "cash_isa" || type === "isa";
}

const NEW_PROPERTY = "__new_property";

/** The mortgage form adds a new property when that's chosen, or when the vault has no property to pick (28 Nov 2026). */
function wantsNewProperty(form: EditForm, options: { properties?: PaymentLinkOption[] }) {
  if (form.debt_property_id === NEW_PROPERTY) return true;
  return !form.debt_property_id && !(options.properties?.length);
}

/** "social_media" reads "Social media profile" (owner report 28 Nov 2026). */
function digitalTypeLabel(value: string | null | undefined) {
  const token = String(value ?? "").trim();
  return DIGITAL_ASSET_TYPE_OPTIONS.find((option) => option.value === token)?.label ?? token;
}

/** Only http(s) links become clickable; anything else is shown as text. */
function safeProfileUrl(value: string | null | undefined) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** "residential" reads "Residential home", "UK" reads "United Kingdom" (owner, 28 Nov 2026). */
function optionLabelFrom(options: Array<{ value: string; label: string }>, value: string | null | undefined) {
  const token = String(value ?? "").trim();
  return options.find((option) => option.value === token)?.label ?? token;
}

/**
 * Property list line (owner, 28 Nov 2026): where it is and how it's used, e.g. "33 Knighton Road · Main home", so
 * properties are told apart by address. The address is left out when the name already is the address.
 */
function propertyListLine(property: { property_address?: string; occupancy_status?: string } | null | undefined, title: string | null | undefined) {
  const firstLine = String(property?.property_address ?? "").split(/[,\n]/)[0].trim();
  const name = String(title ?? "").trim().toLowerCase();
  const showAddress = firstLine && !name.includes(firstLine.toLowerCase()) && !firstLine.toLowerCase().includes(name || "\u0000");
  const use = OCCUPANCY_SHORT[String(property?.occupancy_status ?? "").trim()] ?? "";
  return [showAddress ? firstLine : "", use].filter(Boolean).join(" · ");
}

const OCCUPANCY_SHORT: Record<string, string> = {
  main_residence: "Main home",
  second_home: "Second or holiday home",
  rental_property: "Rental",
  vacant: "Empty",
};

/** A light tint per use, so a rental or holiday home stands out from the main home in the list. */
function occupancyTone(value: string | null | undefined) {
  const token = String(value ?? "").trim();
  return token === "main_residence" ? "main" : token === "rental_property" ? "rental" : token === "second_home" ? "second" : token === "vacant" ? "vacant" : undefined;
}

const VAULT_AREA_LABELS: Record<string, string> = { legal: "Legal", finances: "Finances", property: "Property", business: "Business", digital: "Digital", possessions: "Possessions", personal: "Personal" };

/** Everything in the owner's vault a person's role can move to, grouped by area (owner, 29 Nov 2026). */
async function loadVaultRoleTargets(client: typeof supabase, ownerUserId: string, excludeId: string) {
  const [records, assets] = await Promise.all([
    client.from("records").select("id,title,provider_name,section_key,category_key").eq("owner_user_id", ownerUserId).limit(500),
    client.from("assets").select("id,title,section_key,category_key").eq("owner_user_id", ownerUserId).is("deleted_at", null).limit(500),
  ]);
  const rows = [
    ...((records.data ?? []) as Array<{ id: string; title: string | null; provider_name?: string | null; section_key: string; category_key: string }>).map((row) => ({ ...row, recordType: "record" as const })),
    ...((assets.data ?? []) as Array<{ id: string; title: string | null; section_key: string; category_key: string }>).map((row) => ({ ...row, recordType: "asset" as const })),
  ];
  return rows
    .filter((row) => row.id !== excludeId)
    .map((row) => ({ row, config: linkedPeopleConfig(String(row.section_key ?? ""), String(row.category_key ?? "")) }))
    .filter(({ config }) => config && config.roles.some((role) => role !== "Other"))
    .map(({ row, config }) => ({
      id: row.id,
      title: String(row.title || ("provider_name" in row ? row.provider_name : "") || "Untitled").trim(),
      group: VAULT_AREA_LABELS[String(row.section_key)] ?? "Other",
      recordType: row.recordType,
      roles: config?.roles ?? [],
    }))
    .sort((a, b) => a.group.localeCompare(b.group) || a.title.localeCompare(b.title));
}

const NEW_PAYEE = "__new_payee";

/**
 * For each person on a record being deleted (owner, 29 Nov 2026): their other roles ("Executor on Will 2019"),
 * whether they can see any of the vault, and anything that must be ended elsewhere before they can be removed.
 */
async function loadPeopleFactsForDelete(client: typeof supabase, ownerUserId: string, personIds: string[], recordId: string, targets: Array<{ id: string; title: string }>) {
  const ids = [...new Set(personIds)];
  const facts: Record<string, { otherRoles: string[]; canSeeVault: boolean; removeBlockedReason: string | null }> = {};
  for (const id of ids) facts[id] = { otherRoles: [], canSeeVault: false, removeBlockedReason: null };
  if (!ids.length) return facts;
  const titles = new Map(targets.map((target) => [target.id, target.title]));
  const [links, grants, nominations, authorities] = await Promise.all([
    client.from("record_links").select("person_id,record_id,role,role_other_text").eq("owner_user_id", ownerUserId).is("removed_at", null).in("person_id", ids),
    client.from("account_access_grants").select("contact_id,activation_status").eq("owner_user_id", ownerUserId).in("contact_id", ids),
    client.from("vault_nominations").select("person_id,status").eq("owner_user_id", ownerUserId).in("person_id", ids),
    client.from("legal_authorities").select("person_id").eq("owner_user_id", ownerUserId).in("person_id", ids),
  ]);
  for (const link of (links.data ?? []) as Array<{ person_id: string; record_id: string; role: string; role_other_text?: string | null }>) {
    if (link.record_id === recordId) continue;
    const role = link.role === "Other" ? String(link.role_other_text ?? "Other") : link.role;
    facts[link.person_id]?.otherRoles.push(`${role} on ${titles.get(link.record_id) ?? "another record"}`);
  }
  for (const grant of (grants.data ?? []) as Array<{ contact_id: string; activation_status?: string | null }>) {
    if (facts[grant.contact_id] && !["revoked", "removed", "rejected"].includes(String(grant.activation_status ?? ""))) facts[grant.contact_id].canSeeVault = true;
  }
  // An attorney or someone nominated to see the vault later is ended on their own page first, on purpose.
  for (const row of (authorities.data ?? []) as Array<{ person_id: string }>) {
    if (facts[row.person_id]) facts[row.person_id].removeBlockedReason = "They're your attorney under a Power of Attorney. End that in People › their Vault access first, then remove them.";
  }
  for (const row of (nominations.data ?? []) as Array<{ person_id: string; status?: string | null }>) {
    if (!facts[row.person_id] || facts[row.person_id].removeBlockedReason) continue;
    facts[row.person_id].removeBlockedReason = row.status === "active"
      ? "They're nominated to see your vault later. Cancel that in People › their Vault access first, then remove them."
      : "They were nominated to see your vault in the past, and that history is kept, so they stay in People. Keep them without a role instead.";
  }
  return facts;
}

/**
 * "Executors: Jacqui Yardley, Mary Placeholder (reserve)" / "Attorneys: …" from who is named on the record now.
 * Empty when nobody is named yet.
 */
function namedPeopleLine(people: Array<{ name: string; role: string }>, categoryKey: string) {
  if (!people.length) return "";
  const isWill = categoryKey === "wills";
  const main = isWill ? /^executor$/i : /^attorney$/i;
  const reserve = isWill ? /reserve|replacement/i : /replacement/i;
  const label = (person: { name: string; role: string }) => main.test(person.role) ? person.name
    : reserve.test(person.role) ? `${person.name} (replacement)`
    : `${person.name} (${person.role.toLowerCase()})`;
  const ordered = [...people.filter((p) => main.test(p.role)), ...people.filter((p) => reserve.test(p.role)), ...people.filter((p) => !main.test(p.role) && !reserve.test(p.role))];
  return `${isWill ? "Executors" : "Attorneys"}: ${ordered.map(label).join(", ")}`;
}
