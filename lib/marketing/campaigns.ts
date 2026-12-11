import { partnerLogoUrl } from "../partners/referrals.ts";
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isDeliverableAddress } from "../email/deliverable.ts";
import { validateStagingSender } from "../auth/sendEmailHook.ts";
import { appBaseUrl } from "../summaryEmail/service.ts";
import { MIN_GROUP } from "../admin/analytics.ts";
import { parseSegment, resolveSegment, usesVaultDetails, type SegmentDefinition } from "./audience.ts";
import { blocksToText, collectLinks, renderDesignedEmail, validateBlocks, type EmailBlock } from "./emailBlocks.ts";
import { resendFetch } from "../email/resendFetch.ts";

/**
 * Offer campaigns (owner, 5–6 Dec 2026).
 * - Admin writes the words; no merge fields, so no record details can be put in an email.
 * - Links only to the chosen approved provider's website, each through a Legacy Fortress link that counts clicks.
 * - The main button opens the Legacy Fortress offer page, which counts views and claims (taking the code).
 * - A second admin must approve; groups under 10 can't be sent; test addresses are never emailed.
 * Counts only: nothing records who clicked or claimed.
 */
export const OFFER_IMAGE_BUCKET = "offer-images";
export const UNSUBSCRIBE_PATH = "/api/offers/unsubscribe";
export const token = (bytes = 18) => randomBytes(bytes).toString("base64url");

export type LinkInput = { label: string; url: string };
export type CampaignInput = {
  name: string; subject: string; heading: string | null; body: string; imagePath: string | null;
  providerId: string; offerCode: string | null; offerDetails: string | null; segment: SegmentDefinition; links: LinkInput[];
  /** Designer emails (owner, 6 Dec 2026): blocks replace the single message; links come from the blocks. */
  blocks: unknown[] | null; preheader: string | null; firstNameFallback: string;
};

/** A link is allowed only on the provider's own website (its host or a subdomain), over https. */
export function linkAllowed(url: string, providerHost: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    // Exact host (with or without www): security review, 6 Dec 2026.
    return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port && (host === providerHost || host === `www.${providerHost}`);
  } catch {
    return false;
  }
}

export function parseCampaignInput(body: Record<string, unknown>): CampaignInput | string {
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max + 1) : "");
  const name = text(body.name, 120), subject = text(body.subject, 150), heading = text(body.heading, 150), message = text(body.body, 5000);
  const offerCode = text(body.offerCode, 30).toUpperCase(), offerDetails = text(body.offerDetails, 1000);
  const imagePath = typeof body.imagePath === "string" && /^campaigns\/[0-9a-f-]{36}\.(png|jpg)$/.test(body.imagePath) ? body.imagePath : null;
  const providerId = typeof body.providerId === "string" && /^[0-9a-f-]{36}$/i.test(body.providerId) ? body.providerId : "";
  const segment = parseSegment(body.segment);
  const links = Array.isArray(body.links) ? (body.links as Array<Record<string, unknown>>).slice(0, 4).map((link) => ({ label: text(link.label, 60), url: text(link.url, 2000) })).filter((link) => link.label || link.url) : [];
  if (!name || name.length > 120) return "Give the campaign a name (up to 120 characters).";
  if (!subject || subject.length > 150) return "Add a subject (up to 150 characters).";
  const blocks = Array.isArray(body.blocks) ? body.blocks as unknown[] : null;
  const preheader = text(body.preheader, 150);
  const firstNameFallback = text(body.firstNameFallback, 40) || "there";
  if (!blocks && (!message || message.length > 5000)) return "Add the message (up to 5,000 characters).";
  if (preheader.length > 150 || firstNameFallback.length > 40) return "The preview text or name fallback is too long.";
  if (heading.length > 150 || offerDetails.length > 1000) return "The heading or offer details are too long.";
  if (offerCode && !/^[A-Z0-9-]{3,30}$/.test(offerCode)) return "Offer codes use letters, numbers and dashes (3–30).";
  if (!providerId) return "Choose the provider.";
  if (!segment) return "Choose the audience.";
  if (links.some((link) => !link.label || !link.url || link.label.length > 60)) return "Each link needs a label (up to 60 characters) and a web address.";
  return { name, subject, heading: heading || null, body: message, imagePath, providerId, offerCode: offerCode || null, offerDetails: offerDetails || null, segment, links, blocks, preheader: preheader || null, firstNameFallback };
}

export function publicImageUrl(path: string | null) {
  if (!path || !/^(campaigns|providers)\/[0-9a-f-]{36}\.(png|jpg)$/.test(path)) return null;
  const base = String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  return base ? `${base}/storage/v1/object/public/${OFFER_IMAGE_BUCKET}/${path}` : null;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function renderOfferEmail(input: {
  subject: string; heading: string | null; body: string; imageUrl: string | null; logoUrl: string | null; providerName: string;
  offerPageUrl: string; links: Array<{ label: string; href: string }>; unsubscribeUrl: string; settingsUrl: string;
}) {
  const paragraphs = input.body.split(/\n{2,}/).map((part) => `<p style="margin:0 0 14px">${escape(part).replace(/\n/g, "<br>")}</p>`).join("");
  const button = (label: string, href: string, primary: boolean) => `<a href="${escape(href)}" style="display:inline-block;margin:0 8px 10px 0;padding:12px 20px;border-radius:12px;text-decoration:none;font-weight:600;${primary ? "background:#8C4A32;color:#ffffff" : "border:1px solid #8C4A32;color:#8C4A32"}">${escape(label)}</a>`;
  const footer = `You're receiving this because you chose "Send me offers" in Legacy Fortress. Legacy Fortress never shares your records with ${input.providerName}.`;
  return {
    subject: input.subject,
    text: [input.heading, input.body, `See the offer: ${input.offerPageUrl}`, ...input.links.map((link) => `${link.label}: ${link.href}`), "—", footer, `Unsubscribe: ${input.unsubscribeUrl}`, `Change your choices: ${input.settingsUrl}`].filter(Boolean).join("\n\n"),
    html: `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.5;color:#1F1A17;max-width:560px;margin:0 auto">`
      + (input.logoUrl ? `<img src="${escape(input.logoUrl)}" alt="${escape(input.providerName)}" style="max-height:48px;max-width:200px;margin:0 0 16px">` : "")
      + (input.imageUrl ? `<img src="${escape(input.imageUrl)}" alt="" style="width:100%;max-width:560px;border-radius:12px;margin:0 0 16px">` : "")
      + (input.heading ? `<h1 style="font-size:22px;line-height:1.25;margin:0 0 12px">${escape(input.heading)}</h1>` : "")
      + paragraphs
      + `<p style="margin:18px 0 8px">${button("See the offer", input.offerPageUrl, true)}${input.links.map((link) => button(link.label, link.href, false)).join("")}</p>`
      + `<hr style="border:0;border-top:1px solid #EBE4DE;margin:20px 0"><p style="font-size:12px;color:#6B625C">${escape(footer)}<br><a href="${escape(input.unsubscribeUrl)}">Unsubscribe</a> · <a href="${escape(input.settingsUrl)}">Change your choices</a></p></div>`,
    headers: { "List-Unsubscribe": `<${input.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

type Account = { id: string; email?: string | null; created_at?: string | null };
type CampaignRow = {
  id: string; created_by: string; subject: string; heading: string | null; body_text: string; image_path: string | null; provider_id: string;
  page_token: string; audience: SegmentDefinition; status: string; content_blocks: EmailBlock[] | null; preheader: string | null; first_name_fallback: string | null;
  brand_organisation_id?: string | null; partner_approval?: string | null;
};

export type CampaignBrand = { name: string; logoUrl: string | null; color: string };

/**
 * The brand a campaign is sent in (owner, 11 Dec 2026): the partner whose customers it goes to, using their
 * published branding; Legacy Fortress (null) for direct customers.
 */
export async function loadCampaignBrand(client: SupabaseClient, organisationId: string | null | undefined): Promise<CampaignBrand | null> {
  if (!organisationId) return null;
  const [brand, org] = await Promise.all([
    client.from("partner_brands").select("display_name,logo_path,primary_color,status").eq("organisation_id", organisationId).maybeSingle(),
    client.from("enterprise_organisations").select("legal_name,trading_name").eq("id", organisationId).maybeSingle(),
  ]);
  const published = brand.data && (brand.data as { status: string }).status === "published" ? brand.data as { display_name: string; logo_path: string | null; primary_color: string } : null;
  const orgRow = org.data as { legal_name?: string | null; trading_name?: string | null } | null;
  return {
    name: published?.display_name ?? orgRow?.trading_name ?? orgRow?.legal_name ?? "Your provider",
    logoUrl: published ? partnerLogoUrl(published.logo_path) : null,
    color: published?.primary_color ?? "#8C4A32",
  };
}

/** First names from accounts only (never from a Vault), for {{first_name}}. */
export async function firstNames(client: SupabaseClient, userIds: string[]) {
  const names = new Map<string, string>();
  for (let start = 0; start < userIds.length; start += 300) {
    const res = await client.from("user_profiles").select("user_id,first_name").in("user_id", userIds.slice(start, start + 300));
    for (const row of (res.data ?? []) as Array<{ user_id: string; first_name: string | null }>) if (row.first_name?.trim()) names.set(row.user_id, row.first_name.trim().slice(0, 40));
  }
  return names;
}

/** One designed email, ready to send or preview. */
export function buildDesignedEmail(row: Pick<CampaignRow, "content_blocks" | "preheader" | "first_name_fallback" | "page_token">, provider: { name: string; logo_path: string | null }, links: Array<{ token: string }>, input: { firstName: string | null; base: string; unsubscribeUrl: string; brand?: CampaignBrand | null }) {
  return renderDesignedEmail({
    blocks: row.content_blocks ?? [],
    preheader: row.preheader ?? "",
    context: {
      firstName: input.firstName, fallback: row.first_name_fallback ?? "there", logoUrl: publicImageUrl(provider.logo_path), providerName: provider.name,
      imageUrl: (path) => publicImageUrl(path), linkHref: (index) => (links[index] ? `${input.base}/o/${links[index].token}` : `${input.base}/offers/${row.page_token}`),
      offerPageUrl: `${input.base}/offers/${row.page_token}`,
      brand: input.brand ?? null,
    },
    unsubscribeUrl: input.unsubscribeUrl, settingsUrl: `${input.base}/account/marketing-preference`,
  });
}

export async function loadProvider(client: SupabaseClient, id: string) {
  const res = await client.from("offer_providers").select("id,name,website_url,website_host,logo_path,status").eq("id", id).maybeSingle();
  return (res.data ?? null) as { id: string; name: string; website_url: string; website_host: string; logo_path: string | null; status: string } | null;
}

export async function createCampaign(client: SupabaseClient, adminUserId: string, campaignInput: CampaignInput) {
  let input = campaignInput;
  const provider = await loadProvider(client, input.providerId);
  if (!provider || provider.status !== "active") return { ok: false as const, message: "Choose an approved provider." };
  let blocks: EmailBlock[] | null = null;
  if (input.blocks) {
    const checked = validateBlocks(input.blocks, provider.website_host);
    if (typeof checked === "string") return { ok: false as const, message: checked };
    blocks = checked;
    input = { ...input, links: collectLinks(checked), body: blocksToText(checked, { firstName: null, fallback: input.firstNameFallback }) || input.subject };
  }
  if (input.links.some((link) => !linkAllowed(link.url, provider.website_host))) return { ok: false as const, message: `Links must go to ${provider.website_host}.` };
  const created = await client.from("admin_offer_campaigns").insert({
    created_by: adminUserId, name: input.name, subject: input.subject, heading: input.heading, body_text: input.body.slice(0, 5000), image_path: input.imagePath,
    provider_id: provider.id, offer_code: input.offerCode, offer_details: input.offerDetails, page_token: token(), audience: input.segment, uses_vault_details: usesVaultDetails(input.segment),
    content_blocks: blocks, preheader: input.preheader, first_name_fallback: blocks ? input.firstNameFallback : null,
    // The brand follows whose customers these are; a partner-branded campaign waits for that partner's approval.
    brand_organisation_id: input.segment.organisationId ?? null,
    partner_approval: input.segment.organisationId ? "waiting" : "not_needed",
  }).select("id").single();
  if (created.error) return { ok: false as const, message: "The campaign could not be saved. Please try again." };
  if (input.links.length) {
    const links = await client.from("admin_offer_campaign_links").insert(input.links.map((link, position) => ({ campaign_id: created.data.id, label: link.label, target_url: link.url, token: token(), position })));
    if (links.error) {
      await client.from("admin_offer_campaigns").update({ status: "cancelled" }).eq("id", created.data.id);
      return { ok: false as const, message: "The links could not be saved. Please try again." };
    }
  }
  return { ok: true as const, campaignId: created.data.id as string };
}

/** Draft → awaiting approval → approved (by someone else) → sent. Returns a plain reason when refused. */
export async function moveCampaign(client: SupabaseClient, campaignId: string, adminUserId: string, action: "submit" | "approve" | "cancel") {
  const res = await client.from("admin_offer_campaigns").select("id,created_by,status,brand_organisation_id,partner_approval").eq("id", campaignId).maybeSingle();
  const row = res.data as { id: string; created_by: string; status: string; brand_organisation_id: string | null; partner_approval: string } | null;
  if (!row) return "That campaign wasn't found.";
  const change = async (from: string[], values: Record<string, unknown>) => {
    const updated = await client.from("admin_offer_campaigns").update(values).eq("id", row.id).in("status", from).select("id").maybeSingle();
    return updated.error || !updated.data ? "That campaign has moved on; refresh to see where it is." : null;
  };
  if (action === "submit") return change(["draft"], row.brand_organisation_id
    ? { status: "awaiting_approval", partner_approval: "waiting", partner_decided_by: null, partner_decided_at: null, partner_note: null }
    : { status: "awaiting_approval" });
  if (action === "approve") {
    if (row.created_by === adminUserId) return "Someone else must approve a campaign you wrote.";
    if (row.brand_organisation_id && row.partner_approval !== "approved") return "The partner must approve it first, because it goes out in their name.";
    return change(["awaiting_approval"], { status: "approved", approved_by: adminUserId, approved_at: new Date().toISOString() });
  }
  return change(["draft", "awaiting_approval", "approved"], { status: "cancelled", approved_by: null, approved_at: null });
}

/**
 * A partner's decision on a campaign sent in its name (owner, 11 Dec 2026). Only someone at that partner with
 * campaign rights, never the writer. Declining sends it back to draft with their note.
 */
export async function partnerDecideCampaign(client: SupabaseClient, input: { campaignId: string; userId: string; organisationIds: string[]; decision: "approve" | "decline"; note: string }) {
  const res = await client.from("admin_offer_campaigns").select("id,created_by,status,brand_organisation_id,partner_approval").eq("id", input.campaignId).maybeSingle();
  const row = res.data as { id: string; created_by: string; status: string; brand_organisation_id: string | null; partner_approval: string } | null;
  if (!row || !row.brand_organisation_id || !input.organisationIds.includes(row.brand_organisation_id)) return "That campaign wasn't found.";
  if (row.created_by === input.userId) return "Someone else must approve a campaign you wrote.";
  if (row.status !== "awaiting_approval" || row.partner_approval !== "waiting") return "That campaign has moved on; refresh to see where it is.";
  const note = input.note.trim().slice(0, 500) || null;
  if (input.decision === "decline" && !note) return "Say why, so Legacy Fortress can change it.";
  const now = new Date().toISOString();
  const values = input.decision === "approve"
    ? { partner_approval: "approved", partner_decided_by: input.userId, partner_decided_at: now, partner_note: note }
    : { status: "draft", partner_approval: "declined", partner_decided_by: input.userId, partner_decided_at: now, partner_note: note };
  const updated = await client.from("admin_offer_campaigns").update(values).eq("id", row.id).eq("status", "awaiting_approval").eq("partner_approval", "waiting").select("id").maybeSingle();
  return updated.error || !updated.data ? "That campaign has moved on; refresh to see where it is." : null;
}

export async function sendCampaign(client: SupabaseClient, accounts: Account[], input: { campaignId: string; adminUserId: string; now?: Date }) {
  const now = input.now ?? new Date();
  const campaign = await client.from("admin_offer_campaigns").select("id,created_by,subject,heading,body_text,image_path,provider_id,page_token,audience,status,content_blocks,preheader,first_name_fallback,brand_organisation_id,partner_approval").eq("id", input.campaignId).maybeSingle();
  const row = (campaign.data ?? null) as CampaignRow | null;
  if (campaign.error || !row) return { ok: false as const, reason: "not_found" };
  if (row.status !== "approved") return { ok: false as const, reason: "not_approved" };
  if (row.brand_organisation_id && row.partner_approval !== "approved") return { ok: false as const, reason: "not_partner_approved" };
  const brand = await loadCampaignBrand(client, row.brand_organisation_id);
  const segment = parseSegment(row.audience);
  const provider = await loadProvider(client, row.provider_id);
  if (!segment || !provider) return { ok: false as const, reason: "not_found" };
  if (provider.status !== "active") return { ok: false as const, reason: "provider_archived" };
  const { audienceIds, eligible } = await resolveSegment(client, accounts, segment, now.getTime());
  if (eligible.length < MIN_GROUP) return { ok: false as const, reason: "too_small" };
  const claim = await client.from("admin_offer_campaigns").update({ status: "sending", sent_at: now.toISOString(), sent_by: input.adminUserId, audience_count: audienceIds.length, eligible_count: eligible.length })
    .eq("id", row.id).eq("status", "approved").select("id").maybeSingle();
  if (claim.error || !claim.data) return { ok: false as const, reason: "not_approved" };
  const links = ((await client.from("admin_offer_campaign_links").select("label,token,position").eq("campaign_id", row.id).order("position")).data ?? []) as Array<{ label: string; token: string }>;
  const base = appBaseUrl();
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  const from = apiKey ? validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? "")) : "";
  const names = row.content_blocks ? await firstNames(client, eligible.map((account) => account.id)) : new Map<string, string>();
  let sent = 0;
  let notSent = 0;
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  for (const account of eligible) {
    // Re-check the 30-day limit person by person, in case another campaign reached them since the count.
    const recent = await client.from("admin_offer_campaign_sends").select("id", { count: "exact", head: true }).eq("user_id", account.id).in("status", ["sent", "unsubscribed"]).gte("created_at", since);
    if ((recent.count ?? 0) > 0) { notSent += 1; continue; }
    const unsubscribe = token(24);
    const deliverable = isDeliverableAddress(account.email) && Boolean(apiKey);
    let status: "sent" | "failed" | "suppressed_test" = deliverable ? "failed" : "suppressed_test";
    if (deliverable) {
      const unsubscribeUrl = `${base}${UNSUBSCRIBE_PATH}?token=${unsubscribe}`;
      const message = row.content_blocks
        ? { subject: row.subject, ...buildDesignedEmail(row, provider, links, { firstName: names.get(account.id) ?? null, base, unsubscribeUrl, brand }), headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }
        : renderOfferEmail({
          subject: row.subject, heading: row.heading, body: row.body_text, imageUrl: publicImageUrl(row.image_path), logoUrl: publicImageUrl(provider.logo_path), providerName: provider.name,
          offerPageUrl: `${base}/offers/${row.page_token}`, links: links.map((link) => ({ label: link.label, href: `${base}/o/${link.token}` })),
          unsubscribeUrl, settingsUrl: `${base}/account/marketing-preference`,
        });
      const response = await resendFetch({
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `lf-offer/${row.id}/${account.id}` },
        body: JSON.stringify({ from, to: [account.email], subject: message.subject, text: message.text, html: message.html, headers: message.headers }),
      }).catch(() => null);
      status = response?.ok ? "sent" : "failed";
    }
    if (status === "sent") sent += 1; else notSent += 1;
    await client.from("admin_offer_campaign_sends").insert({ campaign_id: row.id, user_id: account.id, status, unsubscribe_token: unsubscribe });
  }
  await client.from("admin_offer_campaigns").update({ status: "sent", sent_count: sent, not_sent_count: notSent }).eq("id", row.id);
  return { ok: true as const, audience: audienceIds.length, eligible: eligible.length, sent, notSent };
}

/** Unsubscribe: turns "Send me offers" off (they can turn it back on in Settings). Counts it; never reveals who. */
export async function unsubscribeByToken(client: SupabaseClient, unsubscribeToken: string, now = new Date()) {
  if (!/^[A-Za-z0-9_-]{32,}$/.test(unsubscribeToken)) return false;
  const send = await client.from("admin_offer_campaign_sends").select("id,user_id,campaign_id,status").eq("unsubscribe_token", unsubscribeToken).maybeSingle();
  const row = send.data as { id: string; user_id: string; campaign_id: string; status: string } | null;
  if (send.error || !row) return false;
  await client.from("marketing_preferences").upsert({ user_id: row.user_id, marketing_opt_in: false, updated_at: now.toISOString() }, { onConflict: "user_id" });
  if (row.status !== "unsubscribed") {
    await client.from("admin_offer_campaign_sends").update({ status: "unsubscribed", unsubscribed_at: now.toISOString() }).eq("id", row.id);
    await client.rpc("lf_offer_count_page", { p_token: row.campaign_id, p_kind: "unsubscribe" });
  }
  return true;
}

/** Report figures; any count from 1 to 4 shows as "Fewer than 5". */
export function reportCount(value: number) {
  return value > 0 && value < 5 ? "Fewer than 5" : value.toLocaleString("en-GB");
}

/** Sends one copy of a draft to the admin's own address, marked as a test. Not counted, not tracked as a send. */
export async function sendTestEmail(client: SupabaseClient, input: { campaignId: string; toEmail: string; firstName: string | null }) {
  const campaign = await client.from("admin_offer_campaigns").select("id,subject,content_blocks,preheader,first_name_fallback,page_token,provider_id,heading,body_text,image_path,brand_organisation_id").eq("id", input.campaignId).maybeSingle();
  const row = campaign.data as (Pick<CampaignRow, "id" | "subject" | "content_blocks" | "preheader" | "first_name_fallback" | "page_token" | "provider_id" | "heading" | "body_text" | "image_path" | "brand_organisation_id">) | null;
  if (!row) return { ok: false as const, message: "That campaign wasn't found." };
  if (!isDeliverableAddress(input.toEmail)) return { ok: false as const, message: "Your admin email address can't receive email (test address)." };
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey) return { ok: false as const, message: "Email sending isn't set up on this site." };
  const provider = await loadProvider(client, row.provider_id);
  if (!provider) return { ok: false as const, message: "The provider is missing." };
  const links = ((await client.from("admin_offer_campaign_links").select("label,token,target_url,position").eq("campaign_id", row.id).order("position")).data ?? []) as Array<{ label: string; token: string; target_url: string }>;
  const base = appBaseUrl();
  // Test copies link straight to the provider: tracked links only count (and work) once the campaign is sent.
  const direct = links.map((link) => ({ ...link, token: "" }));
  const message = row.content_blocks
    ? renderDesignedEmail({
      blocks: row.content_blocks, preheader: row.preheader ?? "",
      context: { firstName: input.firstName, fallback: row.first_name_fallback ?? "there", logoUrl: publicImageUrl(provider.logo_path), providerName: provider.name, imageUrl: (path) => publicImageUrl(path), linkHref: (index) => direct[index]?.target_url ?? base, offerPageUrl: `${base}/offers/${row.page_token}`, brand: await loadCampaignBrand(client, row.brand_organisation_id) },
      unsubscribeUrl: `${base}/account/marketing-preference`, settingsUrl: `${base}/account/marketing-preference`,
    })
    : renderOfferEmail({ subject: row.subject, heading: row.heading, body: row.body_text, imageUrl: publicImageUrl(row.image_path), logoUrl: publicImageUrl(provider.logo_path), providerName: provider.name, offerPageUrl: `${base}/offers/${row.page_token}`, links: links.map((link) => ({ label: link.label, href: `${base}/o/${link.token}` })), unsubscribeUrl: `${base}/account/marketing-preference`, settingsUrl: `${base}/account/marketing-preference` });
  const response = await resendFetch({
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? "")), to: [input.toEmail], subject: `[Test] ${row.subject}`, text: message.text, html: message.html }),
  }).catch(() => null);
  return response?.ok ? { ok: true as const } : { ok: false as const, message: "The test email couldn't be sent. Please try again." };
}
