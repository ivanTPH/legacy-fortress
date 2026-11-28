"use client";

import { useId } from "react";
import { shouldShowAssetField, type AssetCategoryFormConfig } from "../../../lib/assets/fieldDictionary";
import Icon from "../../ui/Icon";
import {
  DateInput,
  FileUploadPlaceholder,
  FormField,
  GroupedAssetFormContext,
  NumberInput,
  OtherSelectInput,
  SelectInput,
  TextAreaInput,
  TextInput,
  ToggleInput,
} from "./AssetFormControls";

type ConfigDrivenAssetFieldsProps = {
  config: AssetCategoryFormConfig;
  values: Record<string, string>;
  errors: Record<string, string>;
  onChange: (key: string, value: string) => void;
  disabled?: boolean;
  primaryFieldKeys?: readonly string[];
};

export default function ConfigDrivenAssetFields({
  config,
  values,
  errors,
  onChange,
  disabled = false,
  primaryFieldKeys = [],
}: ConfigDrivenAssetFieldsProps) {
  const fieldIdPrefix = useId();

  const visibleFields = config.fields.filter((field) => shouldShowAssetField(field, values));
  const valueKeys = new Set(["estimated_value", "current_balance", "valuation_date"]);
  const valueFields = visibleFields.filter((field) => valueKeys.has(field.key));
  const mainFields = visibleFields.filter((field) => (field.required || field.primary || primaryFieldKeys.includes(field.key)) && !valueKeys.has(field.key));
  const optionalFields = visibleFields.filter((field) => !field.required && !field.primary && !primaryFieldKeys.includes(field.key) && !valueKeys.has(field.key));

  function renderField(field: typeof config.fields[number]) {
        const value = values[field.key] ?? "";
        const fieldId = `${fieldIdPrefix}-${config.categorySlug}-${field.key}`;

        if (field.inputType === "select" && field.supportsOther && field.otherKey) {
          const otherKey = field.otherKey;
          return (
            <OtherSelectInput
              key={field.key}
              fieldId={fieldId}
              label={field.label}
              value={value}
              otherValue={values[otherKey] ?? ""}
              onChange={(next) => onChange(field.key, next)}
              onOtherChange={(next) => onChange(otherKey, next)}
              options={currentOptions(field.options, value)}
              placeholder={field.placeholder}
              required={field.required}
              disabled={disabled}
              error={errors[field.key]}
              otherError={errors[otherKey]}
              helpText={field.helpText}
            />
          );
        }

        return (
          <div key={field.key} style={{ display: "grid", gap: 6 }}>
            <FormField fieldId={fieldId} label={field.label} iconName={field.iconName} required={field.required} error={errors[field.key]} helpText={field.helpText}>
              {field.inputType === "text" ? (
                <TextInput id={fieldId} ariaLabel={field.label} value={value} onChange={(next) => onChange(field.key, next)} placeholder={field.placeholder} disabled={disabled} />
              ) : null}

              {field.inputType === "textarea" ? (
                <TextAreaInput id={fieldId} ariaLabel={field.label} value={value} onChange={(next) => onChange(field.key, next)} placeholder={field.placeholder} disabled={disabled} />
              ) : null}

              {field.inputType === "select" ? (
                <SelectInput
                  id={fieldId}
                  ariaLabel={field.label}
                  value={value}
                  onChange={(next) => onChange(field.key, next)}
                  options={currentOptions(field.options, value)}
                  placeholder={field.placeholder}
                  disabled={disabled}
                />
              ) : null}

              {field.inputType === "number" || field.inputType === "currency" ? (
                <NumberInput id={fieldId} ariaLabel={field.label} value={value} onChange={(next) => onChange(field.key, next)} placeholder={field.placeholder} disabled={disabled} />
              ) : null}

              {field.inputType === "date" ? (
                <DateInput id={fieldId} ariaLabel={field.label} value={value} onChange={(next) => onChange(field.key, next)} disabled={disabled} />
              ) : null}

              {field.inputType === "toggle" ? (
                <ToggleInput value={value} onChange={(next) => onChange(field.key, next)} disabled={disabled} />
              ) : null}

              {field.inputType === "file" ? <FileUploadPlaceholder /> : null}
            </FormField>
          </div>
        );
  }

  return <GroupedAssetFormContext.Provider value><div className="lf-v4-form-sections">
    {mainFields.length ? <section className="lf-v4-required-block" aria-label={primaryFieldKeys.length ? "Main details" : "Required fields"}><h3>{primaryFieldKeys.length ? "Main details" : "Required"}</h3><p className="lf-v51-form-helper">Choose the closest option in each list. Use Other only when none fit.</p><div className="lf-v4-form-grid">{mainFields.map(renderField)}</div></section> : null}
    {valueFields.length ? <section className="lf-v52-value-block" aria-label="Record value"><h3>Value</h3><p>Use your own recorded estimate. It is not a verified balance.</p><div className="lf-v4-form-grid">{valueFields.map(renderField)}</div></section> : null}
    {optionalFields.length ? <details className="lf-v4-optional-group" open={optionalFields.some((field) => Boolean(errors[field.key])) || undefined}>
      <summary><Icon name="tune" size={20} /><span><strong>Optional details</strong><small>{optionalFields.map((field) => field.label).join(" · ")}</small></span><Icon name="expand_more" size={20} /></summary>
      <div className="lf-v4-form-grid">{optionalFields.map(renderField)}</div>
    </details> : null}
  </div></GroupedAssetFormContext.Provider>;
}

/** Retired options (e.g. Cash ISA under Banks, 28 Nov 2026) only show on a record that already uses them. */
function currentOptions<T extends { value: string; retired?: boolean }>(options: T[] | undefined, value: string) {
  return (options ?? []).filter((option) => !option.retired || option.value === value);
}
