import type { SupabaseClient } from "@supabase/supabase-js";
import { validateStagingSender } from "./sendEmailHook.ts";
import { isDeliverableAddress } from "../email/deliverable.ts";
import { resendFetch } from "../email/resendFetch.ts";

/** Content-free security notice: a recovery code was used. No names, records or values. Best effort. */
export function renderRecoveryUsedNotice(base: string) {
  const link = `${base.replace(/\/$/, "")}/account/security`;
  const subject = "A recovery code was used on your Legacy Fortress account";
  const text = `A recovery code was just used to reset two-step sign-in on your Legacy Fortress account.\n\nIf this was you, sign in and set up face, fingerprint or codes again: ${link}\n\nIf it wasn't you, change your password straight away and contact us by replying to this email.`;
  const html = `<p>A recovery code was just used to reset two-step sign-in on your Legacy Fortress account.</p><p>If this was you, <a href="${link}">sign in and set up face, fingerprint or codes again</a>.</p><p>If it wasn't you, change your password straight away and contact us by replying to this email.</p>`;
  return { subject, text, html };
}

export async function sendRecoveryUsedNotice(admin: SupabaseClient, userId: string, base: string) {
  const user = await admin.auth.admin.getUserById(userId);
  const email = String(user.data?.user?.email ?? "").trim();
  if (!email || !isDeliverableAddress(email)) return false;
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey) return false;
  const from = validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? ""));
  const message = renderRecoveryUsedNotice(base);
  const response = await resendFetch({
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [email], subject: message.subject, text: message.text, html: message.html }),
  }).catch(() => null);
  return Boolean(response?.ok);
}
