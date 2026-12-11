import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { loadAccounts } from "@/lib/admin/testAccounts";
import { listPartners } from "@/lib/admin/analytics";
import { describeSegment, displayCount, EMPTY_SEGMENT, HAS_RECORDED, includeTestAccountsInOffers, parseSegment, resolveSegment, SEGMENT_QUESTIONS, usesVaultDetails } from "@/lib/marketing/audience";
import { createCampaign, loadCampaignBrand, moveCampaign, parseCampaignInput, publicImageUrl, renderOfferEmail, reportCount, sendCampaign, sendTestEmail } from "@/lib/marketing/campaigns";
import { renderDesignedEmail, validateBlocks } from "@/lib/marketing/emailBlocks";
import { appBaseUrl } from "@/lib/summaryEmail/service";

/**
 * Offers (owner, 5–6 Dec 2026): providers, saved audiences, campaigns with two-person approval, and reports.
 * Counts only; who receives, clicks or claims never leaves the server.
 */
// Sites many organisations share: a provider must have its own website (security review, 6 Dec 2026).
const SHARED_HOSTS = ["facebook.com", "instagram.com", "linkedin.com", "x.com", "twitter.com", "youtube.com", "tiktok.com", "google.com", "sites.google.com", "bit.ly", "tinyurl.com", "linktr.ee", "github.io", "wixsite.com", "squarespace.com", "wordpress.com", "blogspot.com", "medium.com", "notion.site", "vercel.app", "netlify.app"];

// At most 300 audience counts per admin per hour (security review: repeated counts can be subtracted).
const COUNT_LIMIT = 300;
const counted = new Map<string, number[]>();
function allowCount(userId: string, now = Date.now()) {
  const recent = (counted.get(userId) ?? []).filter((time) => time > now - 60 * 60 * 1000);
  if (recent.length >= COUNT_LIMIT) { counted.set(userId, recent); return false; }
  recent.push(now);
  counted.set(userId, recent);
  return true;
}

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
  const client = admin.adminClient;
  const [partners, providers, segments, campaigns, links, templates] = await Promise.all([
    listPartners(client),
    client.from("offer_providers").select("id,name,website_url,website_host,logo_path,status").order("name"),
    client.from("offer_segments").select("id,name,definition,created_at").is("archived_at", null).order("created_at", { ascending: false }).limit(50),
    client.from("admin_offer_campaigns").select("id,created_by,name,subject,status,provider_id,offer_code,uses_vault_details,audience,audience_count,eligible_count,sent_count,not_sent_count,page_views,claims,unsubscribes,created_at,sent_at,approved_at,page_token,brand_organisation_id,partner_approval,partner_note").order("created_at", { ascending: false }).limit(50),
    client.from("admin_offer_campaign_links").select("campaign_id,label,clicks,position,token,target_url").order("position"),
    client.from("offer_email_templates").select("id,name,blocks,created_at").is("archived_at", null).order("created_at", { ascending: false }).limit(50),
  ]);
  const partnerName = (id: string | null | undefined) => partners.find((item) => item.id === id)?.name ?? null;
  return NextResponse.json({
    ok: true,
    available: !campaigns.error,
    testSite: includeTestAccountsInOffers(),
    questions: SEGMENT_QUESTIONS,
    hasRecorded: HAS_RECORDED,
    templates: (templates.data ?? []).map((row) => ({ id: row.id, name: row.name, blocks: row.blocks })),
    designer: !templates.error,
    emptySegment: EMPTY_SEGMENT,
    partners,
    providers: (providers.data ?? []).map((row) => ({ ...row, logo_url: publicImageUrl(row.logo_path as string | null) })),
    segments: (segments.data ?? []).map((row) => {
      const definition = parseSegment(row.definition);
      return { id: row.id, name: row.name, definition, summary: definition ? describeSegment(definition, partnerName(definition.organisationId)) : "Unavailable" };
    }),
    campaigns: (campaigns.data ?? []).map((row) => {
      const definition = parseSegment(row.audience);
      const campaignLinks = (links.data ?? []).filter((link) => link.campaign_id === row.id);
      const clicks = campaignLinks.reduce((sum, link) => sum + Number(link.clicks ?? 0), 0);
      return {
        id: row.id, name: row.name, subject: row.subject, status: row.status, offerCode: row.offer_code, usesVaultDetails: row.uses_vault_details,
        provider: (providers.data ?? []).find((provider) => provider.id === row.provider_id)?.name ?? "",
        audience: definition ? describeSegment(definition, partnerName(definition.organisationId)) : "",
        mine: row.created_by === admin.access.user.id,
        createdAt: row.created_at, sentAt: row.sent_at,
        // Brand and the partner's own approval (owner, 11 Dec 2026).
        brand: partnerName(row.brand_organisation_id as string | null) ?? "Legacy Fortress",
        partnerApproval: String(row.partner_approval ?? "not_needed"), partnerNote: (row.partner_note as string | null) ?? null,
        report: {
          eligible: displayCount(Number(row.eligible_count)).label, sent: reportCount(Number(row.sent_count)), notSent: reportCount(Number(row.not_sent_count)),
          opened: reportCount(Number(row.page_views)), claimed: reportCount(Number(row.claims)), toProvider: reportCount(clicks), unsubscribed: reportCount(Number(row.unsubscribes)),
          links: campaignLinks.map((link) => ({ label: link.label, clicks: reportCount(Number(link.clicks ?? 0)) })),
        },
        // The campaign's own counted links (owner, 6 Dec 2026: "the link is generated in admin campaigns"), to use
        // in the email or anywhere else; every click on them is counted for this campaign. Live once sent.
        trackedLinks: [
          { label: "Offer page", url: `${appBaseUrl()}/offers/${row.page_token}` },
          ...campaignLinks.map((link) => ({ label: `${link.label} → ${new URL(String(link.target_url)).hostname}`, url: `${appBaseUrl()}/o/${link.token}` })),
        ],
      };
    }),
  });
}

export async function POST(request: Request) {
  const checked = await guard(request);
  if ("error" in checked) return checked.error;
  const { admin } = checked;
  const client = admin.adminClient;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "");
  const id = typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  const audit = (label: string, metadata: Record<string, unknown> = {}, resourceId: string | null = id) => recordAdminAuditEvent(client, admin.access, {
    category: "admin_review", action: label, result: "success", resourceType: "access_policy", resourceId, resourceLabel: "Offers", route: "/api/internal/admin/offers", metadata,
  }).catch(() => null);
  const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status });
  const accounts = async () => (await loadAccounts(client)).all;

  if (action === "count") {
    const segment = parseSegment(body.segment);
    if (!segment) return fail("Choose one answer for each question.");
    if (!allowCount(admin.access.user.id)) return fail("Too many counts in the last hour. Please wait a few minutes.", 429);
    const result = await resolveSegment(client, await accounts(), segment).catch(() => null);
    if (!result) return fail("That audience could not be counted. Please try again.", 503);
    await audit("Offer audience counted", { segment, uses_vault_details: usesVaultDetails(segment), organisation_filter: Boolean(segment.organisationId) }, null);
    const partner = segment.organisationId ? (await listPartners(client)).find((item) => item.id === segment.organisationId)?.name ?? null : null;
    return NextResponse.json({
      ok: true, summary: describeSegment(segment, partner), usesVaultDetails: usesVaultDetails(segment),
      // Vault-detail audiences: only people who allowed it are counted at all (security review, 6 Dec 2026).
      audience: usesVaultDetails(segment) ? displayCount(result.consenting) : displayCount(result.audienceIds.length),
      consenting: displayCount(result.consenting), eligible: displayCount(result.eligible.length), canSend: result.eligible.length >= 10,
    });
  }
  if (action === "segment_save") {
    const segment = parseSegment(body.segment);
    const name = String(body.name ?? "").trim();
    if (!segment || !name || name.length > 120) return fail("Name the audience (up to 120 characters).");
    const saved = await client.from("offer_segments").insert({ name, definition: segment, created_by: admin.access.user.id }).select("id").single();
    if (saved.error) return fail("The audience could not be saved.", 503);
    await audit("Offer audience saved", {}, saved.data.id);
    return NextResponse.json({ ok: true, id: saved.data.id });
  }
  if (action === "segment_archive" && id) {
    await client.from("offer_segments").update({ archived_at: new Date().toISOString() }).eq("id", id);
    await audit("Offer audience removed");
    return NextResponse.json({ ok: true });
  }
  if (action === "provider_create") {
    const name = String(body.name ?? "").trim();
    let url: URL | null = null;
    try { url = new URL(String(body.websiteUrl ?? "").trim()); } catch { url = null; }
    const logoPath = typeof body.logoPath === "string" && /^providers\/[0-9a-f-]{36}\.(png|jpg)$/.test(body.logoPath) ? body.logoPath : null;
    if (!name || name.length > 120 || !url || url.protocol !== "https:") return fail("Add the provider's name and website (starting https://).");
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (SHARED_HOSTS.some((shared) => host === shared || host.endsWith(`.${shared}`))) return fail("Use the provider's own website, not a shared site such as a social network or link shortener.");
    const saved = await client.from("offer_providers").insert({ name, website_url: url.origin + url.pathname.replace(/\/$/, ""), website_host: host, logo_path: logoPath, created_by: admin.access.user.id }).select("id").single();
    if (saved.error) return fail("The provider could not be saved.", 503);
    await audit("Offer provider added", { host: url.hostname }, saved.data.id);
    return NextResponse.json({ ok: true, id: saved.data.id });
  }
  if (action === "provider_archive" && id) {
    await client.from("offer_providers").update({ status: "archived", updated_at: new Date().toISOString() }).eq("id", id);
    await audit("Offer provider archived");
    return NextResponse.json({ ok: true });
  }
  if (action === "preview_blocks") {
    // Live preview from the designer: sample name, links shown but not live.
    const provider = typeof body.providerId === "string" && /^[0-9a-f-]{36}$/i.test(body.providerId)
      ? (await client.from("offer_providers").select("name,logo_path,website_host").eq("id", body.providerId).maybeSingle()).data as { name: string; logo_path: string | null; website_host: string } | null
      : null;
    const blocks = validateBlocks(body.blocks, null);
    if (typeof blocks === "string") return fail(blocks);
    const sampleName = typeof body.sampleName === "string" ? body.sampleName.slice(0, 40) : "Sam";
    const email = renderDesignedEmail({
      blocks, preheader: typeof body.preheader === "string" ? body.preheader.slice(0, 150) : "",
      context: { firstName: sampleName || null, fallback: typeof body.firstNameFallback === "string" && body.firstNameFallback.trim() ? body.firstNameFallback.slice(0, 40) : "there", logoUrl: publicImageUrl(provider?.logo_path ?? null), providerName: provider?.name ?? "the provider", imageUrl: (path) => publicImageUrl(path), linkHref: () => "#link", offerPageUrl: "#offer",
        brand: await loadCampaignBrand(client, typeof body.brandOrganisationId === "string" && /^[0-9a-f-]{36}$/i.test(body.brandOrganisationId) ? body.brandOrganisationId : null) },
      unsubscribeUrl: "#unsubscribe", settingsUrl: "#settings",
    });
    return NextResponse.json({ ok: true, html: email.html });
  }
  if (action === "template_save") {
    const name = String(body.name ?? "").trim();
    const blocks = validateBlocks(body.blocks, null);
    if (!name || name.length > 120) return fail("Name the template (up to 120 characters).");
    if (typeof blocks === "string") return fail(blocks);
    const saved = await client.from("offer_email_templates").insert({ name, blocks, created_by: admin.access.user.id }).select("id").single();
    if (saved.error) return fail("The template could not be saved.", 503);
    await audit("Offer email template saved", {}, saved.data.id);
    return NextResponse.json({ ok: true, id: saved.data.id });
  }
  if (action === "template_archive" && id) {
    await client.from("offer_email_templates").update({ archived_at: new Date().toISOString() }).eq("id", id);
    await audit("Offer email template removed");
    return NextResponse.json({ ok: true });
  }
  if (action === "load_design" && id) {
    const row = (await client.from("admin_offer_campaigns").select("subject,preheader,content_blocks,offer_code,offer_details,provider_id,audience,first_name_fallback").eq("id", id).maybeSingle()).data;
    if (!row) return fail("That campaign wasn't found.", 404);
    return NextResponse.json({ ok: true, design: { subject: row.subject, preheader: row.preheader ?? "", blocks: row.content_blocks ?? null, offerCode: row.offer_code ?? "", offerDetails: row.offer_details ?? "", providerId: row.provider_id, segment: parseSegment(row.audience), firstNameFallback: row.first_name_fallback ?? "there" } });
  }
  if (action === "test_send" && id) {
    const email = admin.access.user.email ?? "";
    const profile = (await client.from("user_profiles").select("first_name").eq("user_id", admin.access.user.id).maybeSingle()).data as { first_name?: string | null } | null;
    const result = await sendTestEmail(client, { campaignId: id, toEmail: email, firstName: profile?.first_name ?? null }).catch(() => ({ ok: false as const, message: "The test email couldn't be sent." }));
    if (!result.ok) return fail(result.message, 409);
    await audit("Offer test email sent to self");
    return NextResponse.json({ ok: true, to: email.replace(/^(.).*(@.*)$/, "$1…$2") });
  }
  if (action === "preview") {
    const input = parseCampaignInput(body);
    if (typeof input === "string") return fail(input);
    const provider = (await client.from("offer_providers").select("name,logo_path").eq("id", input.providerId).maybeSingle()).data as { name: string; logo_path: string | null } | null;
    const email = renderOfferEmail({
      subject: input.subject, heading: input.heading, body: input.body, imageUrl: publicImageUrl(input.imagePath), logoUrl: publicImageUrl(provider?.logo_path ?? null), providerName: provider?.name ?? "the provider",
      offerPageUrl: "#offer", links: input.links.map((link) => ({ label: link.label, href: "#link" })), unsubscribeUrl: "#unsubscribe", settingsUrl: "#settings",
    });
    return NextResponse.json({ ok: true, html: email.html, subject: email.subject });
  }
  if (action === "create") {
    const input = parseCampaignInput(body);
    if (typeof input === "string") return fail(input);
    const created = await createCampaign(client, admin.access.user.id, input);
    if (!created.ok) return fail(created.message);
    await audit("Offer campaign drafted", { uses_vault_details: usesVaultDetails(input.segment), links: input.links.length }, created.campaignId);
    return NextResponse.json({ ok: true, campaignId: created.campaignId });
  }
  if ((action === "submit" || action === "approve" || action === "cancel") && id) {
    const refused = await moveCampaign(client, id, admin.access.user.id, action);
    if (refused) return fail(refused, 409);
    await audit(action === "submit" ? "Offer campaign sent for approval" : action === "approve" ? "Offer campaign approved" : "Offer campaign cancelled");
    return NextResponse.json({ ok: true });
  }
  if (action === "send" && id) {
    const result = await sendCampaign(client, await accounts(), { campaignId: id, adminUserId: admin.access.user.id }).catch(() => null);
    if (!result) return fail("Sending stopped. Please check the campaign before trying again.", 503);
    if (!result.ok) {
      const messages: Record<string, string> = { not_found: "That campaign wasn't found.", not_approved: "A second admin must approve it first.", too_small: "Fewer than 10 people in this audience can receive an offer now, so it can't be sent.", provider_archived: "That provider has been archived, so this campaign can't be sent.", not_partner_approved: "The partner must approve it first, because it goes out in their name." };
      return fail(messages[result.reason] ?? "It couldn't be sent.", 409);
    }
    await audit("Offer campaign sent", { eligible: result.eligible, sent: result.sent, not_sent: result.notSent });
    return NextResponse.json({ ok: true, sent: reportCount(result.sent), notSent: reportCount(result.notSent) });
  }
  return fail("Unknown action.");
}
