import { resolveConfiguredFieldValue } from "../../../lib/assets/fieldDictionary";
import { canonicalizeCategoryTypeValue, getCategoryTypeLabel } from "../../../lib/assets/categoryTypeIntegrity.mjs";
import { buildBankDisplayName } from "../../../lib/assets/bankAsset";
import type { CanonicalAssetCategorySlug } from "../../../lib/assets/createAsset";
import { getManagedAssetWorkspaceConfig } from "../../../lib/assets/workspaceCategoryConfig";
import { DIRECT_DEBIT_CATEGORY, PAYMENT_FREQUENCY_OPTIONS, PAYMENT_METHOD_OPTIONS, optionLabel as paymentOptionLabel, parseLinkRef } from "../../../lib/vault/directDebits";
import { CARDS_CATEGORY, cardTypeLabel, cleanExpiry, cleanLast4 } from "../../../lib/vault/cards";
import type { EditForm } from "./types";
import { bankFormToConfigValues, propertyFormToConfigValues, businessFormToConfigValues, digitalFormToConfigValues, beneficiaryFormToConfigValues, executorFormToConfigValues, taskFormToConfigValues, findOptionLabel, BANK_FORM_CONFIG, BENEFICIARY_FORM_CONFIG, EXECUTOR_FORM_CONFIG, TASK_FORM_CONFIG, BUSINESS_FORM_CONFIG, DIGITAL_FORM_CONFIG, PROPERTY_FORM_CONFIG } from "./formConfig";

export function getFinanceDraft(categoryKey: string, form: EditForm) {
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

export function getCanonicalAssetDraft(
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

export function resolveCanonicalCategorySlug(sectionKey: string, categoryKey: string) {
  const managedAssetConfig = getManagedAssetWorkspaceConfig(sectionKey, categoryKey);
  if (managedAssetConfig) return managedAssetConfig.canonicalCategorySlug;
  if (sectionKey === "personal" && categoryKey === "beneficiaries") return "beneficiaries" as const;
  if (sectionKey === "personal" && categoryKey === "executors") return "executors" as const;
  if (sectionKey === "personal" && categoryKey === "tasks") return "tasks" as const;
  if (sectionKey === "legal" && categoryKey === "identity-documents") return "identity-documents" as const;
  return null;
}

export function resolveCanonicalLegalDocumentCategorySlug(categoryKey: string): CanonicalAssetCategorySlug | null {
  if (categoryKey === "power-of-attorney") return "power-of-attorney";
  return null;
}

export function toPlainSaveError(message: string) {
  const normalized = message.trim();
  if (/cannot coerce the result to a single json object/i.test(normalized) || /json object requested/i.test(normalized)) {
    return "We could not save changes because this record was not editable from this view. Refresh the page and try again, then open the record from its original vault section if it still fails.";
  }
  return normalized || "We could not save this record. Check the required fields and try again.";
}
