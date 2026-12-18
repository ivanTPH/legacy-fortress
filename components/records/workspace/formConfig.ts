import { COUNTRY_TO_CURRENCY_DEFAULT, getAssetCategoryFormConfig } from "../../../lib/assets/fieldDictionary";
import type { EditForm } from "./types";
import { getCategoryTypeSelectOptions } from "../../../lib/assets/categoryTypeIntegrity.mjs";

export function pickConfigFields(
  config: NonNullable<ReturnType<typeof getAssetCategoryFormConfig>>,
  keys: string[],
) {
  return {
    ...config,
    fields: config.fields.filter((field) => keys.includes(field.key)),
  };
}

export function bankFormToConfigValues(form: EditForm): Record<string, string> {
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

export function identityDocumentFormToConfigValues(form: EditForm): Record<string, string> {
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

export function propertyFormToConfigValues(form: EditForm): Record<string, string> {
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

export function businessFormToConfigValues(form: EditForm): Record<string, string> {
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

export function digitalFormToConfigValues(form: EditForm): Record<string, string> {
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

export function socialMediaFormToConfigValues(form: EditForm): Record<string, string> {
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

export function beneficiaryFormToConfigValues(form: EditForm): Record<string, string> {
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

export function executorFormToConfigValues(form: EditForm): Record<string, string> {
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

export function taskFormToConfigValues(form: EditForm): Record<string, string> {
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

export function applyBankConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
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

export function applyIdentityDocumentConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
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

export function applyPropertyConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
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

export function applyBusinessConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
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

export function applyDigitalConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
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

export function applySocialMediaConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
  if (key === "title") return { ...prev, title: value };
  if (key === "social_profile_url") return { ...prev, social_profile_url: value };
  if (key === "social_username") return { ...prev, social_username: value };
  if (key === "social_login_email") return { ...prev, social_login_email: value };
  if (key === "social_credential_hint") return { ...prev, social_credential_hint: value };
  if (key === "social_recovery_notes") return { ...prev, social_recovery_notes: value };
  if (key === "notes") return { ...prev, notes: value };
  return prev;
}

export function applyBeneficiaryConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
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

export function applyExecutorConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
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

export function applyTaskConfigFieldChange(prev: EditForm, key: string, value: string): EditForm {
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

export function buildTaskConfig(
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

export function findOptionLabel(options: Array<{ value: string; label: string }>, value: string) {
  return options.find((option) => option.value === value)?.label ?? "";
}

export function buildTaskRelatedAssetLabel(row: Record<string, unknown>) {
  const title = String(row.title ?? "").trim() || "Untitled";
  const sectionKey = String(row.section_key ?? "").trim();
  const categoryKey = String(row.category_key ?? "").trim();
  return [title, sectionKey, categoryKey].filter(Boolean).join(" · ");
}

export function toSelectableValue(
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

export const INSURANCE_SELECT_OPTIONS = getCategoryTypeSelectOptions("finances", "insurance", "Select policy type");
// Credit cards moved to Cards (27 Nov 2026), so Debts no longer offers them.
export const DEBT_SELECT_OPTIONS = getCategoryTypeSelectOptions("finances", "debts", "Select debt type").filter((option: { value: string }) => option.value !== "credit_card");
export const OWNERSHIP_TYPE_OPTIONS = [
  { value: "", label: "Select ownership type" },
  { value: "Sole owner", label: "Sole owner" },
  { value: "Joint owner", label: "Joint owner" },
  { value: "Trust", label: "Trust" },
  { value: "Company", label: "Company" },
  { value: "Other", label: "Other" },
];
export const INVESTMENT_SELECT_OPTIONS = getCategoryTypeSelectOptions("finances", "investments", "Select investment type");
export const PENSION_SELECT_OPTIONS = getCategoryTypeSelectOptions("finances", "pensions", "Select pension type");
export const BANK_FORM_CONFIG = getAssetCategoryFormConfig("bank-accounts");
export const BENEFICIARY_FORM_CONFIG = getAssetCategoryFormConfig("beneficiaries");
export const EXECUTOR_FORM_CONFIG = getAssetCategoryFormConfig("executors");
export const TASK_FORM_CONFIG = getAssetCategoryFormConfig("tasks");
export const BUSINESS_FORM_CONFIG = getAssetCategoryFormConfig("business-interests");
export const DIGITAL_FORM_CONFIG = getAssetCategoryFormConfig("digital-assets");
export const PROPERTY_FORM_CONFIG = getAssetCategoryFormConfig("property");
export const IDENTITY_DOCUMENT_FORM_CONFIG = getAssetCategoryFormConfig("identity-documents");
export const SOCIAL_MEDIA_FORM_CONFIG = getAssetCategoryFormConfig("social-media");
