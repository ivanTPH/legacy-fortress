/**
 * "Let them know" (owner, 20 Dec 2026: people-first set-up). At the end of set-up the owner can let the adults they
 * added know that they use Legacy Fortress. Like every email we send it is content-free: no names, no records, no
 * Vault details, and no sign-in link to follow. It never gives access: access stays a separate choice in People.
 *
 * Guard rails: only the owner's own contacts, only once per contact, at most 12 a request and 20 a day per account,
 * and every send recorded in audit_events (contact id only; the address is not stored again).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { validateStagingSender } from "../auth/sendEmailHook.ts";
import { isDeliverableAddress } from "../email/deliverable.ts";
import { resendFetch } from "../email/resendFetch.ts";

export const LET_THEM_KNOW_ACTION = "let_them_know_sent";
export const LET_THEM_KNOW_PER_REQUEST = 12;
export const LET_THEM_KNOW_PER_DAY = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function renderLetThemKnow(base: string) {
  const site = base.replace(/\/$/, "");
  const text = [
    "Someone you know uses Legacy Fortress to keep their important records and wishes in one safe place, and has added you as one of their people.",
    "Nothing has been shared with you, and you don't need to do anything. If they choose to share something with you in future, we'll email you then.",
    "We will never ask for your password or bank details by email.",
    `Find out about Legacy Fortress: ${site}`,
    "If you weren't expecting this, you can ignore it.",
  ].join("\n\n");
  const html = [
    "<p>Someone you know uses Legacy Fortress to keep their important records and wishes in one safe place, and has added you as one of their people.</p>",
    "<p>Nothing has been shared with you, and you don't need to do anything. If they choose to share something with you in future, we'll email you then.</p>",
    "<p>We will never ask for your password or bank details by email.</p>",
    `<p>Find out about Legacy Fortress: <a href="${site}">${site.replace(/^https?:\/\//, "")}</a></p>`,
    "<p>If you weren't expecting this, you can ignore it.</p>",
  ].join("");
  return { subject: "You've been added as someone's contact in Legacy Fortress", text, html };
}

/** Clean the requested ids: real ids only, no repeats, at most one request's worth. */
export function pickContactIds(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [];
  return [...new Set(list.map((item) => String(item ?? "").trim()).filter((item) => UUID.test(item)))].slice(0, LET_THEM_KNOW_PER_REQUEST);
}

type Outcome = { ok: true; sent: number; skipped: number; reason?: string } | { ok: false; status: number; error: string };

export async function sendLetThemKnow(admin: SupabaseClient, ownerUserId: string, contactIds: string[], base: string, now = new Date()): Promise<Outcome> {
  if (!contactIds.length) return { ok: true, sent: 0, skipped: 0 };
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey) return { ok: true, sent: 0, skipped: contactIds.length, reason: "email_not_set_up" };

  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const today = await admin.from("audit_events").select("id", { count: "exact", head: true })
    .eq("actor_user_id", ownerUserId).eq("action", LET_THEM_KNOW_ACTION).gte("created_at", dayAgo);
  let allowance = Math.max(0, LET_THEM_KNOW_PER_DAY - (today.count ?? 0));
  if (!allowance) return { ok: true, sent: 0, skipped: contactIds.length, reason: "daily_limit" };

  // The owner's own contacts only.
  const contacts = await admin.from("contacts").select("id,email").eq("owner_user_id", ownerUserId).in("id", contactIds);
  if (contacts.error) return { ok: false, status: 500, error: "We couldn't load those people. Please try again." };
  const already = await admin.from("audit_events").select("resource_id")
    .eq("actor_user_id", ownerUserId).eq("action", LET_THEM_KNOW_ACTION).in("resource_id", contactIds);
  const told = new Set((already.data ?? []).map((row) => String((row as { resource_id?: string }).resource_id ?? "")));

  const from = validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? ""));
  const message = renderLetThemKnow(base);
  let sent = 0;
  for (const row of (contacts.data ?? []) as Array<{ id: string; email: string | null }>) {
    const email = String(row.email ?? "").trim();
    if (!allowance || told.has(row.id) || !email || !isDeliverableAddress(email)) continue;
    const response = await resendFetch({
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `lf-let-them-know/${row.id}` },
      body: JSON.stringify({ from, to: [email], subject: message.subject, text: message.text, html: message.html }),
    }).catch(() => null);
    if (!response?.ok) continue;
    sent += 1;
    allowance -= 1;
    await admin.from("audit_events").insert({
      category: "consent_grant", action: LET_THEM_KNOW_ACTION, result: "success", actor_user_id: ownerUserId, actor_role: "owner",
      resource_type: "contact", resource_id: row.id, resource_label: "Let them know", route: "/onboarding",
      policy_decision: "allowed", metadata: { content_free: true }, created_at: now.toISOString(),
    });
  }
  return { ok: true, sent, skipped: contactIds.length - sent };
}
