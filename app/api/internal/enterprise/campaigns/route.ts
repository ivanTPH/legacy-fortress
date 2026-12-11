import { NextResponse } from "next/server";
import { requireEnterpriseAccess, resolveEnterpriseMembershipAccess } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { describeSegment, parseSegment } from "@/lib/marketing/audience";
import { buildDesignedEmail, loadCampaignBrand, loadProvider, partnerDecideCampaign } from "@/lib/marketing/campaigns";
import { appBaseUrl } from "@/lib/summaryEmail/service";

/**
 * Campaigns sent in a partner's name, for that partner to approve (owner, 11 Dec 2026: "Partner approves").
 * Only people at the partner with campaign rights see or decide; Legacy Fortress admins who aren't members of
 * the partner can't approve on its behalf. Counts only: who receives an offer is never shown.
 */
async function partnerAccess(request: Request) {
  const access = await requireEnterpriseAccess(request);
  if (!access.ok) return { error: NextResponse.json({ ok: false, message: access.message }, { status: access.status }) } as const;
  const membership = await resolveEnterpriseMembershipAccess(access.adminClient, access.access.user.id);
  const canDecide = membership.capabilities.includes("partner.campaign.manage");
  const canRead = canDecide || membership.capabilities.includes("partner.campaign.read");
  if (!canRead) return { error: NextResponse.json({ ok: false, message: "Campaigns are not available for your role." }, { status: 403 }) } as const;
  return { access, organisationIds: membership.scope.organisationIds, canDecide } as const;
}

export async function GET(request: Request) {
  const checked = await partnerAccess(request);
  if ("error" in checked) return checked.error;
  const { access, organisationIds, canDecide } = checked;
  const client = access.adminClient;
  if (!organisationIds.length) return NextResponse.json({ ok: true, canDecide: false, campaigns: [] });
  const rows = await client.from("admin_offer_campaigns")
    .select("id,created_by,name,subject,status,provider_id,audience,brand_organisation_id,partner_approval,partner_note,partner_decided_at,content_blocks,preheader,first_name_fallback,page_token,sent_at,sent_count,page_views,claims,created_at")
    .in("brand_organisation_id", organisationIds).neq("status", "draft").order("created_at", { ascending: false }).limit(50);
  if (rows.error) return NextResponse.json({ ok: true, canDecide, campaigns: [], available: false });
  const base = appBaseUrl();
  const campaigns = await Promise.all(((rows.data ?? []) as Array<Record<string, unknown>>).map(async (row) => {
    const provider = await loadProvider(client, String(row.provider_id));
    const brand = await loadCampaignBrand(client, String(row.brand_organisation_id));
    const segment = parseSegment(row.audience);
    // A preview in the partner's brand with a sample name; links don't go anywhere.
    const preview = provider && row.content_blocks
      ? buildDesignedEmail(row as never, provider, [], { firstName: "Sam", base, unsubscribeUrl: "#unsubscribe", brand }).html.replace(/href="[^"]*"/g, 'href="#"')
      : null;
    return {
      id: row.id, name: row.name, subject: row.subject, status: row.status, provider: provider?.name ?? "",
      audience: segment ? describeSegment(segment, brand?.name ?? null) : "", partnerApproval: row.partner_approval, partnerNote: row.partner_note ?? null,
      decidedAt: row.partner_decided_at ?? null, sentAt: row.sent_at ?? null, mine: row.created_by === access.access.user.id,
      report: { sent: Number(row.sent_count ?? 0), opened: Number(row.page_views ?? 0), claimed: Number(row.claims ?? 0) },
      preview,
    };
  }));
  return NextResponse.json({ ok: true, canDecide, campaigns });
}

export async function POST(request: Request) {
  const checked = await partnerAccess(request);
  if ("error" in checked) return checked.error;
  const { access, organisationIds, canDecide } = checked;
  if (!canDecide) return NextResponse.json({ ok: false, message: "Only partner admins can approve campaigns." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  const decision = body.decision === "approve" || body.decision === "decline" ? body.decision : null;
  if (!id || !decision) return NextResponse.json({ ok: false, message: "Choose approve or decline." }, { status: 400 });
  const refused = await partnerDecideCampaign(access.adminClient, { campaignId: id, userId: access.access.user.id, organisationIds, decision, note: String(body.note ?? "") });
  if (refused) return NextResponse.json({ ok: false, message: refused }, { status: 409 });
  await recordAdminAuditEvent(access.adminClient, access.access, {
    category: "admin_review", action: decision === "approve" ? "Partner approved a campaign in its name" : "Partner declined a campaign in its name",
    result: "success", resourceType: "access_policy", resourceId: id, resourceLabel: "Campaigns", route: "/api/internal/enterprise/campaigns", metadata: { decision },
  }).catch(() => null);
  return NextResponse.json({ ok: true });
}
