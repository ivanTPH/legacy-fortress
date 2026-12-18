"use client";

import { useId, type ReactNode, type CSSProperties } from "react";
import { FormField, GroupedAssetFormContext, NumberInput, RequiredIndicator, SelectInput, TextAreaInput, TextInput } from "../../forms/asset/AssetFormControls";
import Icon from "../../ui/Icon";
import { CURRENCY_OPTIONS } from "../../../lib/assets/fieldDictionary";

export function FieldInput({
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

export function FieldSelect({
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

export function FieldTextArea({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <FormField label={label}><TextAreaInput value={value} onChange={onChange} /></FormField>;
}

export function CurrencyAmountField({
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

export function FinanceFormLayout({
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

export function FormSection({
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

export function withSelectPlaceholder(options: Array<{ value: string; label: string }>, label: string) {
  return options.some((option) => option.value === "")
    ? options
    : [{ value: "", label }, ...options];
}

export const labelStyle: CSSProperties = {
  color: "var(--lf-text)",
  fontSize: 15,
  fontWeight: 600,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

export const CURRENCY_SELECT_OPTIONS = withSelectPlaceholder(
  CURRENCY_OPTIONS.filter((option) => option.value !== "__other"),
  "Select currency",
);

export function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not recorded" : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export const NEW_PAYEE = "__new_payee";
