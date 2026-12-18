"use client";

import { useEffect, useMemo } from "react";
import ConfigDrivenAssetFields from "../../forms/asset/ConfigDrivenAssetFields";
import Icon from "../../ui/Icon";
import { COUNTRY_OPTIONS, PROPERTY_OCCUPANCY_OPTIONS, PROPERTY_OWNERSHIP_OPTIONS, PROPERTY_TYPE_OPTIONS, validateAssetFormValues, type AssetCategoryFormConfig } from "../../../lib/assets/fieldDictionary";
import { getLegalLinkedContactDefinition } from "../../../lib/legalCategories";
import { DOCUMENT_UPLOAD_ACCEPT } from "../../../lib/validation/upload";
import { findProviderBrand } from "../../../lib/assets/providerBrands.mjs";
import { DIRECT_DEBIT_CATEGORY } from "../../../lib/vault/directDebits";
import { CARDS_CATEGORY } from "../../../lib/vault/cards";
import BrandMark from "../../ui/BrandMark";
import type { EditForm } from "./types";
import { FieldInput, FieldSelect, FieldTextArea, CurrencyAmountField, FinanceFormLayout, FormSection, labelStyle } from "./fields";
import { pickConfigFields, bankFormToConfigValues, identityDocumentFormToConfigValues, propertyFormToConfigValues, businessFormToConfigValues, digitalFormToConfigValues, socialMediaFormToConfigValues, beneficiaryFormToConfigValues, executorFormToConfigValues, taskFormToConfigValues, applyBankConfigFieldChange, applyIdentityDocumentConfigFieldChange, applyPropertyConfigFieldChange, applyBusinessConfigFieldChange, applyDigitalConfigFieldChange, applySocialMediaConfigFieldChange, applyBeneficiaryConfigFieldChange, applyExecutorConfigFieldChange, applyTaskConfigFieldChange, buildTaskConfig, INSURANCE_SELECT_OPTIONS, DEBT_SELECT_OPTIONS, OWNERSHIP_TYPE_OPTIONS, INVESTMENT_SELECT_OPTIONS, PENSION_SELECT_OPTIONS, BANK_FORM_CONFIG, BENEFICIARY_FORM_CONFIG, EXECUTOR_FORM_CONFIG, TASK_FORM_CONFIG, BUSINESS_FORM_CONFIG, DIGITAL_FORM_CONFIG, PROPERTY_FORM_CONFIG, IDENTITY_DOCUMENT_FORM_CONFIG, SOCIAL_MEDIA_FORM_CONFIG } from "./formConfig";
import { type PaymentLinkOptions, DirectDebitFields, CardFields, FieldLogoPicker, toPickerOptions, isSecuredDebt, debtLenderLabel, debtTypeHint, NEW_PROPERTY, wantsNewProperty } from "./PaymentsAndCards";

export function InlineDocumentUploadField({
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


export function FinanceFields({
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
