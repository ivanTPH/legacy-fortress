import { NextResponse } from "next/server";
import { requireIdentityApiAccess } from "@/lib/identity-verification/api";
import { paymentsBlockedOnTest, stripeMode } from "@/lib/billing/stripe";

/** GET — the signed-in person's plan, as the server holds it. */
export async function GET(request: Request) {
  const access = await requireIdentityApiAccess(request);
  if (!access.ok) return access.response;
  let row = await access.admin.from("billing_profiles")
    .select("account_plan,plan_status,billing_interval,current_period_end,trial_ends_at,cancel_at_period_end,stripe_customer_id,trial_used_at")
    .eq("user_id", access.user.id).maybeSingle();
  // Until the billing columns exist on a server, fall back to the plan alone.
  if (row.error) row = await access.admin.from("billing_profiles").select("account_plan,plan_status,trial_ends_at").eq("user_id", access.user.id).maybeSingle() as typeof row;
  const data = (row.data ?? null) as Record<string, unknown> | null;
  const [documents, attachments, packs] = await Promise.all([
    access.admin.from("documents").select("id", { count: "exact", head: true }).eq("owner_user_id", access.user.id).is("deleted_at", null),
    access.admin.from("attachments").select("id", { count: "exact", head: true }).eq("owner_user_id", access.user.id),
    access.admin.from("billing_profiles").select("document_packs,plan_source,record_limit").eq("user_id", access.user.id).maybeSingle(),
  ]);
  const premium = data?.account_plan === "premium";
  const documentPacks = Number((packs.data as { document_packs?: number } | null)?.document_packs ?? 0);
  // Free allowance (owner, 18 Dec 2026): 10 records and invitations in total; 0 for partner-link customers.
  const freeAllowance = premium ? null : Number((packs.data as { record_limit?: number | null } | null)?.record_limit ?? 10);
  const planSource = String((packs.data as { plan_source?: string | null } | null)?.plan_source ?? "manual");
  // Counted the same way as the database rule (lf_vault_access_private.owner_record_limit_reached), 20 Dec 2026.
  let freeUsed: number | null = null;
  if (!premium) {
    const id = access.user.id;
    const [assets, records, entries, invitations] = await Promise.all([
      access.admin.from("assets").select("id", { count: "exact", head: true }).eq("owner_user_id", id).is("deleted_at", null).or("category_key.is.null,category_key.not.in.(beneficiaries,executors,tasks)"),
      access.admin.from("records").select("id", { count: "exact", head: true }).eq("owner_user_id", id).is("archived_at", null),
      access.admin.from("section_entries").select("id", { count: "exact", head: true }).eq("user_id", id).neq("section_key", "support"),
      access.admin.from("contact_invitations").select("id", { count: "exact", head: true }).eq("owner_user_id", id).in("invitation_status", ["pending", "accepted"]).or("assigned_role.is.null,assigned_role.not.in.(executor,power_of_attorney)"),
    ]);
    freeUsed = [assets, records, entries, invitations].reduce((total, result) => total + Number(result.count ?? 0), 0);
  }
  return NextResponse.json({
    ok: true,
    mode: paymentsBlockedOnTest() ? "live_blocked" : stripeMode(),
    plan: data?.account_plan === "premium" ? "premium" : "free",
    status: data?.plan_status ?? "active",
    interval: data?.billing_interval ?? null,
    renewsAt: data?.current_period_end ?? null,
    trialEndsAt: data?.trial_ends_at ?? null,
    cancelAtPeriodEnd: Boolean(data?.cancel_at_period_end),
    canManage: Boolean(data?.stripe_customer_id),
    trialAvailable: !data?.trial_used_at,
    documentsUsed: Number(documents.count ?? 0) + Number(attachments.count ?? 0),
    documentsIncluded: premium ? 100 * (1 + documentPacks) : 10,
    documentPacks: premium ? documentPacks : 0,
    freeAllowance,
    freeUsed,
    // "partner": Premium arranged by the member's organisation; "partner_ended": their licence has ended (18 Nov 2026).
    source: planSource === "partner" || planSource === "partner_ended" || planSource === "stripe" ? planSource : "manual",
  }, { headers: { "Cache-Control": "no-store" } });
}
