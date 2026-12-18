import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { applySubscription, invoiceSubscriptionId, stripeRequest, verifyStripeSignature } from "@/lib/billing/stripe";
import { recordInvoice, recordRefunds } from "@/lib/billing/ledger";

export const dynamic = "force-dynamic";

/**
 * POST — Stripe's event delivery. The only way a plan changes. The signature is checked against the raw body,
 * each event is applied once, and the subscription is re-read from Stripe rather than trusted from the payload.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyStripeSignature(raw, request.headers.get("stripe-signature"))) return NextResponse.json({ ok: false }, { status: 400 });
  const event = JSON.parse(raw) as { id: string; type: string; data: { object: Record<string, unknown> } };
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: false }, { status: 503 });
  const seen = await admin.from("stripe_webhook_events").insert({ id: event.id, type: event.type });
  if (seen.error) return NextResponse.json({ ok: true, duplicate: true });

  try {
    let subscriptionId: string | null = null;
    if (event.type.startsWith("customer.subscription.")) subscriptionId = String(event.data.object.id ?? "");
    if (event.type === "checkout.session.completed") subscriptionId = String(event.data.object.subscription ?? "") || null;
    if (event.type === "invoice.payment_failed" || event.type === "invoice.paid") subscriptionId = invoiceSubscriptionId(event.data.object);
    let userId: string | null = null;
    if (subscriptionId) {
      const subscription = await stripeRequest<Parameters<typeof applySubscription>[1]>("GET", `subscriptions/${encodeURIComponent(subscriptionId)}`);
      const applied = await applySubscription(admin, subscription);
      userId = "userId" in applied ? applied.userId ?? null : null;
    }
    // Payments ledger (owner, 18 Dec 2026): after the plan is applied, so a first payment is recorded against the
    // partner it locked in. Refunds need "charge.refunded" switched on for this webhook in Stripe.
    if (event.type === "invoice.paid") await recordInvoice(admin, "paid", event.data.object, userId);
    if (event.type === "invoice.payment_failed") await recordInvoice(admin, "failed", event.data.object, userId);
    if (event.type === "charge.refunded") {
      const chargeId = String(event.data.object.id ?? "");
      const refunds = chargeId ? await stripeRequest<{ data?: Array<Record<string, unknown>> }>("GET", "refunds", { charge: chargeId, limit: 100 }) : { data: [] };
      await recordRefunds(admin, event.data.object, refunds.data ?? []);
    }
    return NextResponse.json({ ok: true });
  } catch {
    // Let Stripe retry: forget the event so the retry is applied.
    await admin.from("stripe_webhook_events").delete().eq("id", event.id);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

