import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { loadAccounts } from "@/lib/admin/testAccounts";
import { listPartners } from "@/lib/admin/analytics";
import { AUDIENCE_FILTERS, displayCount, parseAudience, usesVaultDetails } from "@/lib/marketing/audience";
import { countAudience, sendCampaign } from "@/lib/marketing/campaigns";

/** Offer audiences and campaigns (owner, 5 Dec 2026). Counts only; who receives an offer never leaves the server. */
async function guard(request: Request) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) return { error: NextResponse.json({ ok: false, message: admin.message }, { status: admin.status }) } as const;
  const denied = requireAdminCapability(admin.access, "partner.campaign.manage");
  if (denied) return { error: NextResponse.json({ ok: false, message: denied.message }, { status: denied.status }) } as const;
  return { admin } as const;
}

export async function GET(request: Request) {
  const checked = await guard(request);
  if ("error" in checked) return checked.error;
  const { admin } = checked;
  const campaigns = await admin.adminClient.from("admin_offer_campaigns")
    .select("id,name,subject,status,uses_vault_details,audience_count,eligible_count,sent_count,suppressed_count,created_at,sent_at")
    .order("created_at", { ascending: false }).limit(50);
  return NextResponse.json({
    ok: true,
    available: !campaigns.error,
    filters: AUDIENCE_FILTERS,
    partners: await listPartners(admin.adminClient),
    campaigns: (campaigns.data ?? []).map((row) => ({ ...row, audience_count: displayCount(Number(row.audience_count)).label, eligible_count: displayCount(Number(row.eligible_count)).label })),
  });
}

export async function POST(request: Request) {
  const checked = await guard(request);
  if ("error" in checked) return checked.error;
  const { admin } = checked;
  const body = (await request.json().catch(() => ({}))) as { action?: string; audience?: unknown; name?: string; subject?: string; body?: string; campaignId?: string };
  const accounts = (await loadAccounts(admin.adminClient)).all;
  const audit = (action: string, metadata: Record<string, unknown>, resourceId: string | null = null) => recordAdminAuditEvent(admin.adminClient, admin.access, {
    category: "admin_review", action, result: "success", resourceType: "access_policy", resourceId, resourceLabel: "Offer campaign", route: "/api/internal/admin/offers", metadata,
  }).catch(() => null);

  if (body.action === "count") {
    const audience = parseAudience(body.audience);
    if (!audience) return NextResponse.json({ ok: false, message: "Choose up to 8 filters from the list." }, { status: 400 });
    const counts = await countAudience(admin.adminClient, accounts, audience).catch(() => null);
    if (!counts) return NextResponse.json({ ok: false, message: "That audience could not be counted. Please try again." }, { status: 503 });
    await audit("Offer audience counted", { filters: audience.filters, organisation_filter: Boolean(audience.organisationId) });
    return NextResponse.json({ ok: true, audience: displayCount(counts.audience), eligible: displayCount(counts.eligible), usesVaultDetails: counts.usesVaultDetails, canSend: counts.canSend });
  }

  if (body.action === "create") {
    const audience = parseAudience(body.audience);
    const name = String(body.name ?? "").trim(), subject = String(body.subject ?? "").trim(), text = String(body.body ?? "").trim();
    if (!audience || !name || !subject || !text || name.length > 120 || subject.length > 150 || text.length > 5000) {
      return NextResponse.json({ ok: false, message: "Add a name, a subject and the message, and choose the audience." }, { status: 400 });
    }
    const created = await admin.adminClient.from("admin_offer_campaigns").insert({ created_by: admin.access.user.id, name, subject, body_text: text, audience, uses_vault_details: usesVaultDetails(audience) }).select("id").single();
    if (created.error) return NextResponse.json({ ok: false, message: "The campaign could not be saved. Please try again." }, { status: 503 });
    await audit("Offer campaign drafted", { filters: audience.filters, organisation_filter: Boolean(audience.organisationId) }, created.data.id);
    return NextResponse.json({ ok: true, campaignId: created.data.id });
  }

  if (body.action === "send" && body.campaignId) {
    const result = await sendCampaign(admin.adminClient, accounts, { campaignId: body.campaignId, adminUserId: admin.access.user.id }).catch(() => null);
    if (!result) return NextResponse.json({ ok: false, message: "Sending stopped. Please check the campaign before trying again." }, { status: 503 });
    if (!result.ok) {
      const messages: Record<string, string> = { not_found: "That campaign wasn't found.", already_sent: "That campaign has already been sent.", too_small: "Fewer than 10 people in this audience can receive offers, so it can't be sent." };
      return NextResponse.json({ ok: false, message: messages[result.reason] ?? "It couldn't be sent." }, { status: 409 });
    }
    await audit("Offer campaign sent", { eligible: result.eligible, sent: result.sent, not_sent: result.suppressed }, body.campaignId);
    return NextResponse.json({ ok: true, sent: result.sent, notSent: result.suppressed, eligible: displayCount(result.eligible).label });
  }

  if (body.action === "cancel" && body.campaignId) {
    const cancelled = await admin.adminClient.from("admin_offer_campaigns").update({ status: "cancelled" }).eq("id", body.campaignId).eq("status", "draft").select("id").maybeSingle();
    if (cancelled.error || !cancelled.data) return NextResponse.json({ ok: false, message: "Only a draft can be cancelled." }, { status: 409 });
    await audit("Offer campaign cancelled", {}, body.campaignId);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ ok: false, message: "Unknown action." }, { status: 400 });
}
