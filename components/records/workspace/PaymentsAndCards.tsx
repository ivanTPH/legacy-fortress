"use client";

import Link from "next/link";
import MaskedField from "../../ui/MaskedField";
import { FormField } from "../../forms/asset/AssetFormControls";
import Icon from "../../ui/Icon";
import { formatCurrency, formatOwed } from "../../../lib/currency";
import { canonicalizeCategoryTypeValue, getCategoryTypeLabel } from "../../../lib/assets/categoryTypeIntegrity.mjs";
import { fetchCanonicalAssets } from "../../../lib/assets/fetchCanonicalAssets";
import { resolveWalletContextForRead } from "../../../lib/canonicalPersistence";
import { supabase } from "../../../lib/supabaseClient";
import { findProviderBrand } from "../../../lib/assets/providerBrands.mjs";
import { AFTER_DEATH_OPTIONS, DIRECT_DEBIT_CATEGORY, KEEP_PAYING_HINT, PAYMENT_FREQUENCY_OPTIONS, PAYMENT_METHOD_OPTIONS, findPayeeBrand, linkRef, monthlyEquivalent, optionLabel as paymentOptionLabel, parseLinkRef, payeeAddHref } from "../../../lib/vault/directDebits";
import { CARD_AFTER_DEATH_OPTIONS, CARD_TYPE_OPTIONS, CARDS_CATEGORY, POINTS_HINT, cardAfterDeathLabel, cardTypeLabel, cleanLast4, findCardBrand, isLegacyCreditCard, resolveCardType } from "../../../lib/vault/cards";
import BrandMark from "../../ui/BrandMark";
import type { UniversalRecordRow, EditForm } from "./types";
import { FieldInput, FieldSelect, FieldTextArea, CurrencyAmountField, FinanceFormLayout, withSelectPlaceholder, formatDate, NEW_PAYEE } from "./fields";
import dynamic from "next/dynamic";

// Loaded only when a logo is being picked (stage C, 18 Dec 2026).
const LogoPicker = dynamic(() => import("../../ui/LogoPicker"), { ssr: false });

export type PaymentLinkOption = { value: string; label: string; category?: string; logo?: string | null; icon?: string };
export type PaymentLinkOptions = { from: PaymentLinkOption[]; to: PaymentLinkOption[]; properties?: PaymentLinkOption[] };

/**
 * What a direct debit can be paid TO (owner, 29 Nov 2026): accounts, policies, loans, pensions, investments and
 * subscriptions. Never a will, power of attorney, property, possession, business or social media profile.
 */
export const PAYABLE_CATEGORIES = new Set(["bank", "investments", "pensions", "insurance", "debts", "debt", "loans-liabilities", "subscriptions", "utilities", "digital"]);
export function isPayable(row: { section_key?: unknown; category_key?: unknown; metadata?: unknown; metadata_json?: unknown }) {
  const section = String(row.section_key ?? "");
  const category = String(row.category_key ?? "");
  if (["legal", "property", "business", "possessions"].includes(section)) return false;
  if (!PAYABLE_CATEGORIES.has(category)) return false;
  const meta = ((row.metadata_json ?? row.metadata) ?? {}) as Record<string, unknown>;
  return String(meta.digital_asset_type ?? "") !== "social_media";
}
export const PAYMENT_CATEGORY_LABELS: Record<string, string> = {
  bank: "Bank account", investments: "Investment", pensions: "Pension", insurance: "Insurance", debts: "Loan",
  subscriptions: "Subscription", "social-media": "Social media", digital: "Digital", property: "Property", business: "Business",
};

export async function loadPaymentLinkOptions(ownerUserId: string): Promise<{ options: PaymentLinkOptions; payments: Array<Record<string, unknown>>; cards: Array<Record<string, unknown>>; loans: Array<Record<string, unknown>> }> {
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
export function directDebitMonthlyHeader(rows: Array<{ metadata?: Record<string, unknown> | null; status?: string | null; archived_at?: string | null }>) {
  const total = rows.filter((row) => row.status !== "archived" && !row.archived_at)
    .reduce((sum, row) => sum + monthlyEquivalent(row.metadata?.payment_amount, row.metadata?.payment_frequency), 0);
  return total > 0 ? ` · about ${formatCurrency(total, "GBP")} a month` : "";
}

export function paymentAmountText(metadata: Record<string, unknown>) {
  const amount = Number(metadata.payment_amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const currency = /^[A-Z]{3}$/.test(String(metadata.currency ?? "")) ? String(metadata.currency) : "GBP";
  return formatCurrency(amount, currency);
}

export function paymentSummaryLine(metadata: Record<string, unknown>, options: PaymentLinkOptions) {
  const from = options.from.find((option) => option.value === metadata.payment_from_id)?.label;
  return [
    [paymentAmountText(metadata), paymentOptionLabel(PAYMENT_FREQUENCY_OPTIONS, metadata.payment_frequency)?.toLowerCase()].filter(Boolean).join(" "),
    from ? `from ${from}` : null,
    paymentOptionLabel(AFTER_DEATH_OPTIONS, metadata.payment_after_death),
  ].filter(Boolean).join(" · ") || "Payment details not set";
}

export function PaymentDetail({ metadata, options }: { metadata: Record<string, unknown>; options: PaymentLinkOptions }) {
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

export function paymentRecordHref(category: string | undefined) {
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

export function AccountPaymentsList({ accountRef, payments }: { accountRef: string; payments: Array<Record<string, unknown>> }) {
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

export function DirectDebitFields({ form, setForm, options }: { form: EditForm; setForm: (value: EditForm | ((prev: EditForm) => EditForm)) => void; options: PaymentLinkOptions }) {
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
export function CardFields({ form, setForm, options }: { form: EditForm; setForm: (value: EditForm | ((prev: EditForm) => EditForm)) => void; options: PaymentLinkOptions }) {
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

export function CardDetail({ row, options }: { row: UniversalRecordRow; options: PaymentLinkOptions }) {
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

export function AccountCardsList({ accountRef, cards }: { accountRef: string; cards: Array<Record<string, unknown>> }) {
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
export function FieldLogoPicker({ label, value, options, placeholder, onChange, required = false }: { label: string; value: string; options: LogoPickerOptionInput[]; placeholder: string; onChange: (value: string) => void; required?: boolean }) {
  return (
    <FormField label={label} required={required}>
      <LogoPicker value={value} options={options} placeholder={placeholder} onChange={onChange} />
    </FormField>
  );
}

export type LogoPickerOptionInput = { value: string; label: string; logo?: string | null; detail?: string | null; icon?: string };

/** "Netflix · Subscription" becomes the name with the kind underneath; "Amex (credit card)" likewise. */
export function toPickerOptions(options: PaymentLinkOption[]): LogoPickerOptionInput[] {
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
export function cardsHeader(rows: Array<{ category_key?: string | null; metadata?: Record<string, unknown> | null; status?: string | null; archived_at?: string | null }>) {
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
export function isSecuredDebt(type: string) {
  return /^(mortgage|business_debt|personal_loan)$/.test(canonicalizeCategoryTypeValue("finances", "debts", type) || type);
}

export function debtLenderLabel(type: string) {
  const key = canonicalizeCategoryTypeValue("finances", "debts", type) || type;
  if (key === "mortgage") return "Mortgage lender";
  if (key === "family_loan") return "Who it is owed to";
  if (key === "buy_now_pay_later") return "Provider (for example Klarna)";
  if (key === "student_loan") return "Lender (usually Student Loans Company)";
  return "Lender";
}

export function debtTypeHint(type: string) {
  const key = canonicalizeCategoryTypeValue("finances", "debts", type) || type;
  if (key === "student_loan") return "UK student loans are normally cancelled when the borrower dies. Your executor tells the Student Loans Company and sends a copy of the death certificate.";
  if (key === "family_loan") return "Saying who you owe, and how much, helps your executors settle it fairly and avoids misunderstandings in the family.";
  if (key === "car_finance") return "On HP or PCP the car usually belongs to the finance company until the last payment. Your executor will need to settle or hand back the car.";
  return null;
}

/** The name of an option a record links to, e.g. the account a direct debit is paid from. */
export function linkedOptionLabel(value: unknown, options: PaymentLinkOption[] | undefined) {
  const label = (options ?? []).find((option) => option.value === value)?.label;
  return label ? label.replace(/\s*\(.*\)\s*$/, "") : null;
}

/** The property a mortgage or secured loan is on, by name. */
export function linkedPropertyLabel(metadata: Record<string, unknown>, options: PaymentLinkOptions) {
  return linkedOptionLabel(metadata.debt_property_id, options.properties);
}

export function propertyLoanCountLabel(loans: Array<Record<string, unknown>>, propertyRef: string) {
  const count = loans.filter((row) => (row.metadata as Record<string, unknown> | null)?.debt_property_id === propertyRef).length;
  return count ? `${count} mortgage${count === 1 ? "" : "s"} or loan${count === 1 ? "" : "s"} on this property` : null;
}

/** "Secured on 12 Elm Road", linking back to the property, so the mortgage and the home stay connected. */
export function SecuredOnRow({ metadata, options }: { metadata: Record<string, unknown>; options: PaymentLinkOptions }) {
  const name = linkedPropertyLabel(metadata, options);
  const ref = parseLinkRef(metadata.debt_property_id);
  if (!name || !ref) return null;
  return <div className="lf-secured-on">Secured on: <Link href={`/vault/property?asset=${encodeURIComponent(ref.id)}`}>{name}</Link></div>;
}

export function PropertyLoansList({ propertyRef, loans }: { propertyRef: string; loans: Array<Record<string, unknown>> }) {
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

export const NEW_PROPERTY = "__new_property";

export function wantsNewProperty(form: EditForm, options: { properties?: PaymentLinkOption[] }) {
  if (form.debt_property_id === NEW_PROPERTY) return true;
  return !form.debt_property_id && !(options.properties?.length);
}
