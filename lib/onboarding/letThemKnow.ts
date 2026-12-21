/**
 * "Let them know" (owner, 20 Dec 2026: people-first set-up). At the end of set-up the owner can let the adults they
 * added know. Like every email we send it names nobody and holds no records or Vault details; it says what they've
 * been asked to do (executor, helper, family) and invites them to register. It never gives access: that stays a
 * separate choice in People.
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

export type NoticeRole = "executor" | "helper" | "family";

/** Which wording a contact gets, from the role saved on the contact (never from the browser). */
export function noticeRole(contactRole: string | null | undefined): NoticeRole {
  const role = String(contactRole ?? "").toLowerCase();
  if (role.includes("executor")) return "executor";
  if (role === "trusted_contact" || role.includes("adviser") || role.includes("advisor")) return "helper";
  return "family";
}

// Owner, 20 Dec 2026: no name, but say what they have been asked to do and why it matters, and ask them to register.
const OPENING: Record<NoticeRole, { subject: string; lines: string[] }> = {
  executor: {
    subject: "You've been named as an executor in Legacy Fortress",
    lines: [
      "Someone you know has named you as an executor in their Will and recorded this in Legacy Fortress, where they keep their important records and wishes safe.",
      "An executor sorts out someone's affairs after they die, so this matters. Registering now means you'll be ready to receive what they choose to share with you, when they choose to.",
    ],
  },
  helper: {
    subject: "Someone has asked you to help them in Legacy Fortress",
    lines: [
      "Someone you know has asked you to help if something happens to them, and recorded this in Legacy Fortress, where they keep their important records and wishes safe.",
      "Registering now means you'll be ready to receive what they choose to share with you, when they choose to.",
    ],
  },
  family: {
    subject: "Someone in your family has added you in Legacy Fortress",
    lines: [
      "Someone in your family has added you as one of their important people in Legacy Fortress, where they keep their important records and wishes safe.",
      "Registering now means you'll be ready to receive what they choose to share with you, when they choose to.",
    ],
  },
};

export function renderLetThemKnow(base: string, role: NoticeRole = "family") {
  const site = base.replace(/\/$/, "");
  const signUp = `${site}/sign-up?from=notice&next=${encodeURIComponent("/onboarding?from=notice")}`;
  const { subject, lines } = OPENING[role];
  const rest = [
    "Nothing has been shared with you yet, and registering is free.",
    "Use the email address this message was sent to.",
    "We will never ask for your password or bank details by email. If you weren't expecting this, you can ignore it.",
  ];
  const text = [...lines, `Register for free: ${signUp}`, ...rest].join("\n\n");
  const html = [
    ...lines.map((line) => `<p>${line}</p>`),
    `<p><a href="${signUp}">Register for free</a></p>`,
    ...rest.map((line) => `<p>${line}</p>`),
  ].join("");
  return { subject, text, html };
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
  const contacts = await admin.from("contacts").select("id,email,contact_role").eq("owner_user_id", ownerUserId).in("id", contactIds);
  if (contacts.error) return { ok: false, status: 500, error: "We couldn't load those people. Please try again." };
  const already = await admin.from("audit_events").select("resource_id")
    .eq("actor_user_id", ownerUserId).eq("action", LET_THEM_KNOW_ACTION).in("resource_id", contactIds);
  const told = new Set((already.data ?? []).map((row) => String((row as { resource_id?: string }).resource_id ?? "")));

  const from = validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? ""));
  let sent = 0;
  for (const row of (contacts.data ?? []) as Array<{ id: string; email: string | null; contact_role: string | null }>) {
    const role = noticeRole(row.contact_role);
    const message = renderLetThemKnow(base, role);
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
      policy_decision: "allowed", metadata: { content_free: true, wording: role }, created_at: now.toISOString(),
    });
  }
  return { ok: true, sent, skipped: contactIds.length - sent };
}
