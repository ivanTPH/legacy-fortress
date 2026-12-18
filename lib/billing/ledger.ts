import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Payments ledger (owner, 18 Dec 2026): one row per invoice paid, per invoice refused and per refund, written from
 * Stripe's signed events, so Admin can report each month's revenue and pay partners on what was actually collected.
 * Server only (service role). Rows are keyed by Stripe ids, so a repeated event never counts twice.
 */
type Invoice = Record<string, unknown>;
type Admin = SupabaseClient;

const toInt = (value: unknown) => (Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0);

/** VAT in an invoice: older API versions use `tax`; newer ones list `total_taxes`. */
export function invoiceTaxPence(invoice: Invoice) {
  if (invoice.tax !== undefined && invoice.tax !== null) return toInt(invoice.tax);
  const taxes = Array.isArray(invoice.total_taxes) ? invoice.total_taxes as Array<{ amount?: unknown }> : [];
  return taxes.reduce((total, tax) => total + toInt(tax.amount), 0);
}

/**
 * Revenue after VAT. Where Stripe shows the VAT, it's taken off; where it doesn't, prices are treated as including
 * 20% VAT (the same rule as the partner report). To be confirmed with the accountant.
 */
export function netPence(grossPence: number, taxPence: number) {
  if (grossPence <= 0) return 0;
  return taxPence > 0 ? Math.max(0, grossPence - taxPence) : Math.round(grossPence / 1.2);
}

export function invoiceInterval(invoice: Invoice): "month" | "year" | null {
  const lines = (invoice.lines as { data?: Array<{ price?: { recurring?: { interval?: string } }; pricing?: unknown; period?: { start?: number; end?: number } }> } | undefined)?.data ?? [];
  for (const line of lines) {
    const interval = line.price?.recurring?.interval;
    if (interval === "month" || interval === "year") return interval;
    const span = Number(line.period?.end ?? 0) - Number(line.period?.start ?? 0);
    if (span > 0) return span > 40 * 24 * 3600 ? "year" : "month";
  }
  return null;
}

function eventTime(seconds: unknown, fallback = Date.now()) {
  const value = Number(seconds);
  return new Date(Number.isFinite(value) && value > 0 ? value * 1000 : fallback).toISOString();
}

async function accountFor(admin: Admin, customerId: string | null, userIdHint?: string | null) {
  let userId = userIdHint ?? null;
  if (!userId && customerId) {
    const profile = await admin.from("billing_profiles").select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
    userId = (profile.data as { user_id?: string } | null)?.user_id ?? null;
  }
  if (!userId) return { userId: null, organisationId: null };
  // The partner at this moment: their partner tag (pending or attributed). Payments from people on a partner seat
  // don't go through Stripe, so they aren't here.
  const referral = await admin.from("partner_referrals").select("organisation_id").eq("user_id", userId).maybeSingle();
  return { userId, organisationId: (referral.data as { organisation_id?: string } | null)?.organisation_id ?? null };
}

async function write(admin: Admin, row: Record<string, unknown>) {
  const result = await admin.from("billing_payments").upsert(row, { onConflict: "id", ignoreDuplicates: true });
  if (result.error) throw new Error(result.error.message);
}

/** invoice.paid / invoice.payment_failed. Zero-value invoices (the free trial) aren't payments and are skipped. */
export async function recordInvoice(admin: Admin, kind: "paid" | "failed", invoice: Invoice, userIdHint?: string | null) {
  const invoiceId = String(invoice.id ?? "");
  if (!invoiceId) return { recorded: false };
  const gross = toInt(kind === "paid" ? invoice.amount_paid : invoice.amount_due);
  if (gross <= 0) return { recorded: false };
  const customerId = typeof invoice.customer === "string" ? invoice.customer : null;
  const { userId, organisationId } = await accountFor(admin, customerId, userIdHint);
  const transitions = invoice.status_transitions as { paid_at?: number } | undefined;
  await write(admin, {
    id: kind === "paid" ? invoiceId : `failed:${invoiceId}`, kind, invoice_id: invoiceId,
    user_id: userId, stripe_customer_id: customerId, organisation_id: organisationId,
    gross_pence: gross, net_pence: netPence(gross, invoiceTaxPence(invoice)),
    currency: String(invoice.currency ?? "gbp").toLowerCase(), billing_interval: invoiceInterval(invoice),
    occurred_at: eventTime(kind === "paid" ? transitions?.paid_at ?? invoice.created : invoice.created),
  });
  return { recorded: true };
}

/** charge.refunded: each refund on the charge, once. VAT taken off at 20%, as for payments without a VAT line. */
export async function recordRefunds(admin: Admin, charge: Record<string, unknown>, refunds: Array<Record<string, unknown>>) {
  const customerId = typeof charge.customer === "string" ? charge.customer : null;
  const { userId, organisationId } = await accountFor(admin, customerId);
  let recorded = 0;
  for (const refund of refunds) {
    const id = String(refund.id ?? "");
    const gross = toInt(refund.amount);
    if (!id || gross <= 0 || (refund.status && refund.status !== "succeeded" && refund.status !== "pending")) continue;
    await write(admin, {
      id, kind: "refund", invoice_id: null, user_id: userId, stripe_customer_id: customerId, organisation_id: organisationId,
      gross_pence: gross, net_pence: netPence(gross, 0),
      currency: String(refund.currency ?? charge.currency ?? "gbp").toLowerCase(), billing_interval: null,
      occurred_at: eventTime(refund.created),
    });
    recorded += 1;
  }
  return { recorded };
}
