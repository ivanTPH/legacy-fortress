import type { SupabaseClient } from "@supabase/supabase-js";
import { validateStagingSender } from "../auth/sendEmailHook.ts";
import { isDeliverableAddress } from "../email/deliverable.ts";
import { resendFetch } from "../email/resendFetch.ts";

/**
 * 30-day notice when Premium ends (9 and 12 Dec 2026): free_access_ends_at = now + 30 days and a content-free email;
 * locked at once, paused on the date, until they subscribe again. Nothing is deleted.
 * The old "free plan ends" notice was retired on 18 Dec 2026: the free plan (10 records and invitations) continues.
 */
export const NOTICE_DAYS = 30;

export function formatNoticeDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
}

export function renderLapseNotice(base: string, endsAtIso: string) {
  const date = formatNoticeDate(endsAtIso);
  const link = `${base.replace(/\/$/, "")}/account/billing`;
  const subject = "Your Legacy Fortress Premium has ended";
  const lines = [
    "Your Premium subscription has ended, usually because a payment didn't go through or the card or Direct Debit has expired.",
    "Your vault is now locked: everything you've saved stays safe and you can still open it, but nothing can be added or changed until Premium restarts.",
    `If Premium hasn't restarted by ${date}, the vault will be paused: you and the people you shared it with won't be able to open it. Nothing is deleted.`,
  ];
  const text = [...lines, `Restart Premium or update your payment details: ${link}`, "If you think this is a mistake, reply to this email."].join("\n\n");
  const html = `${lines.map((line) => `<p>${line.replace(date, `<strong>${date}</strong>`)}</p>`).join("")}<p><a href="${link}">Restart Premium or update your payment details</a></p><p>If you think this is a mistake, reply to this email.</p>`;
  return { subject, text, html };
}

export async function startLapseNotice(client: SupabaseClient, userId: string, base: string, now = new Date()) {
  const endsAt = new Date(now.getTime() + NOTICE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const saved = await client.from("billing_profiles").update({ free_access_ends_at: endsAt }).eq("user_id", userId).is("free_access_ends_at", null).neq("account_plan", "premium").select("user_id");
  if (saved.error || !(saved.data ?? []).length) return { started: false };
  const user = await client.auth.admin.getUserById(userId).catch(() => null);
  const email = String(user?.data?.user?.email ?? "").trim();
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  if (email && apiKey && isDeliverableAddress(email)) {
    const message = renderLapseNotice(base, endsAt);
    await resendFetch({
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? "")), to: [email], subject: message.subject, text: message.text, html: message.html }),
    }).catch(() => null);
  }
  return { started: true, endsAt };
}

/** Back on Premium: any notice is cleared at once. */
export async function clearAccessNotice(client: SupabaseClient, userId: string) {
  await client.from("billing_profiles").update({ free_access_ends_at: null }).eq("user_id", userId).not("free_access_ends_at", "is", null);
}
