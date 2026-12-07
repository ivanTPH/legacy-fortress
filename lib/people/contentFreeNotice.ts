import type { SupabaseClient } from "@supabase/supabase-js";
import { validateStagingSender } from "../auth/sendEmailHook.ts";
import { isDeliverableAddress } from "../email/deliverable.ts";
import { renderNominationNotice } from "./nominationNotice.ts";
import { resendFetch } from "../email/resendFetch.ts";

/**
 * A content-free "sign in to read it" email to someone who has joined (2 Dec 2026): no names, no records.
 * Same wording as the nomination email. Best effort; the in-app notice is already there.
 */
export async function sendContentFreeNotice(admin: SupabaseClient, recipientUserId: string, idempotencyKey: string, base: string) {
  const user = await admin.auth.admin.getUserById(recipientUserId);
  const email = String(user.data?.user?.email ?? "").trim();
  if (!email || !isDeliverableAddress(email)) return false;
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey) return false;
  const from = validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? ""));
  const message = renderNominationNotice(base);
  const response = await resendFetch({
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ from, to: [email], subject: message.subject, text: message.text, html: message.html }),
  }).catch(() => null);
  return Boolean(response?.ok);
}
