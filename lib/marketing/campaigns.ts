import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isDeliverableAddress } from "../email/deliverable.ts";
import { validateStagingSender } from "../auth/sendEmailHook.ts";
import { appBaseUrl } from "../summaryEmail/service.ts";
import { MIN_GROUP } from "../admin/analytics.ts";
import { resolveAudience, usesVaultDetails, type AudienceDefinition } from "./audience.ts";

/**
 * Offer campaigns (owner, 5 Dec 2026). Admin writes the words and picks the audience; the server alone knows who
 * receives it. Plain text from Admin (no merge fields, so no record details can be inserted), an unsubscribe link
 * in every email, test addresses never emailed, and every step audited by the caller.
 */
export const UNSUBSCRIBE_PATH = "/api/offers/unsubscribe";

export function renderOfferEmail(input: { subject: string; body: string; unsubscribeUrl: string; settingsUrl: string }) {
  const footer = `You're receiving this because you chose "Send me offers" in Legacy Fortress.\nUnsubscribe: ${input.unsubscribeUrl}\nChange your choices: ${input.settingsUrl}`;
  const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const paragraphs = input.body.split(/\n{2,}/).map((part) => `<p style="margin:0 0 14px">${escape(part).replace(/\n/g, "<br>")}</p>`).join("");
  return {
    subject: input.subject,
    text: `${input.body}\n\n—\n${footer}`,
    html: `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#1F1A17">${paragraphs}<hr style="border:0;border-top:1px solid #EBE4DE;margin:20px 0"><p style="font-size:12px;color:#6B625C">You're receiving this because you chose "Send me offers" in Legacy Fortress.<br><a href="${escape(input.unsubscribeUrl)}">Unsubscribe</a> · <a href="${escape(input.settingsUrl)}">Change your choices</a></p></div>`,
    headers: { "List-Unsubscribe": `<${input.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

type Account = { id: string; email?: string | null; created_at?: string | null };

export async function countAudience(client: SupabaseClient, accounts: Account[], definition: AudienceDefinition) {
  const { audienceIds, eligible } = await resolveAudience(client, accounts, definition);
  return { audience: audienceIds.length, eligible: eligible.length, usesVaultDetails: usesVaultDetails(definition), canSend: eligible.length >= MIN_GROUP };
}

/** Sends a draft campaign once. Returns counts only. */
export async function sendCampaign(client: SupabaseClient, accounts: Account[], input: { campaignId: string; adminUserId: string; now?: Date }) {
  const now = input.now ?? new Date();
  const campaign = await client.from("admin_offer_campaigns").select("id,subject,body_text,audience,status").eq("id", input.campaignId).maybeSingle();
  if (campaign.error || !campaign.data) return { ok: false as const, reason: "not_found" };
  const row = campaign.data as { id: string; subject: string; body_text: string; audience: AudienceDefinition; status: string };
  if (row.status !== "draft") return { ok: false as const, reason: "already_sent" };
  const { audienceIds, eligible } = await resolveAudience(client, accounts, row.audience);
  if (eligible.length < MIN_GROUP) return { ok: false as const, reason: "too_small" };
  // Claim the campaign first so a second press can't send twice.
  const claim = await client.from("admin_offer_campaigns").update({ status: "sending", sent_at: now.toISOString(), sent_by: input.adminUserId, audience_count: audienceIds.length, eligible_count: eligible.length })
    .eq("id", row.id).eq("status", "draft").select("id").maybeSingle();
  if (claim.error || !claim.data) return { ok: false as const, reason: "already_sent" };
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  const from = apiKey ? validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? "")) : "";
  let sent = 0;
  let suppressed = 0;
  for (const account of eligible) {
    const token = randomBytes(24).toString("base64url");
    const deliverable = isDeliverableAddress(account.email) && Boolean(apiKey);
    let status: "sent" | "failed" | "suppressed_test" = deliverable ? "failed" : "suppressed_test";
    if (deliverable) {
      const message = renderOfferEmail({ subject: row.subject, body: row.body_text, unsubscribeUrl: `${appBaseUrl()}${UNSUBSCRIBE_PATH}?token=${token}`, settingsUrl: `${appBaseUrl()}/account/marketing-preference` });
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `lf-offer/${row.id}/${account.id}` },
        body: JSON.stringify({ from, to: [account.email], subject: message.subject, text: message.text, html: message.html, headers: message.headers }),
      }).catch(() => null);
      status = response?.ok ? "sent" : "failed";
    }
    if (status === "sent") sent += 1; else suppressed += 1;
    await client.from("admin_offer_campaign_sends").insert({ campaign_id: row.id, user_id: account.id, status, unsubscribe_token: token });
  }
  await client.from("admin_offer_campaigns").update({ status: "sent", sent_count: sent, suppressed_count: suppressed }).eq("id", row.id);
  return { ok: true as const, audience: audienceIds.length, eligible: eligible.length, sent, suppressed };
}

/** One-click unsubscribe: turns "Send me offers" off (they can turn it back on in Settings). Never reveals who the token was. */
export async function unsubscribeByToken(client: SupabaseClient, token: string, now = new Date()) {
  if (!/^[A-Za-z0-9_-]{32,}$/.test(token)) return false;
  const send = await client.from("admin_offer_campaign_sends").select("id,user_id").eq("unsubscribe_token", token).maybeSingle();
  const row = send.data as { id: string; user_id: string } | null;
  if (send.error || !row) return false;
  await client.from("marketing_preferences").upsert({ user_id: row.user_id, marketing_opt_in: false, updated_at: now.toISOString() }, { onConflict: "user_id" });
  await client.from("admin_offer_campaign_sends").update({ status: "unsubscribed", unsubscribed_at: now.toISOString() }).eq("id", row.id);
  return true;
}
