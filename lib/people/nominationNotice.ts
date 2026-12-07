/**
 * Nomination email (owner, 30 Nov 2026). When the owner nominates someone for later and chooses to tell them, the
 * person already gets an in-app notice; this adds a short email so they know to sign in. Content-free like every
 * email we send: no names, no Vault, no records. Once per nomination; recorded in invitation_events.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { validateStagingSender } from "../auth/sendEmailHook.ts";
import { isDeliverableAddress } from "../email/deliverable.ts";
import { resendFetch } from "../email/resendFetch.ts";

export const NOMINATION_EMAIL_EVENT = "nomination_email_sent";
const FRESH_MS = 30 * 60 * 1000;

export function renderNominationNotice(base: string) {
  const signIn = `${base.replace(/\/$/, "")}/sign-in`;
  return {
    subject: "You have a new message in Legacy Fortress",
    text: `Someone has made an arrangement in Legacy Fortress that includes you. Nothing is shared with you now.\n\nSign in to read it: ${signIn}\nUse the email address this message was sent to.\n\nIf you weren't expecting this, you can ignore it.`,
    html: `<p>Someone has made an arrangement in Legacy Fortress that includes you. Nothing is shared with you now.</p><p><a href="${signIn}">Sign in to read it</a><br>Use the email address this message was sent to.</p><p>If you weren’t expecting this, you can ignore it.</p>`,
  };
}

type Result = { ok: true; sent: boolean; reason?: string } | { ok: false; status: number; error: string };

export async function sendNominationNotice(admin: SupabaseClient, ownerUserId: string, nominationId: string, base: string, now = new Date()): Promise<Result> {
  const nomination = await admin.from("vault_nominations").select("id,owner_user_id,person_id,status,notify_person,created_at")
    .eq("id", nominationId).eq("owner_user_id", ownerUserId).maybeSingle();
  const row = nomination.data as { person_id: string; status: string; notify_person: boolean; created_at: string } | null;
  if (nomination.error || !row) return { ok: false, status: 404, error: "We couldn't find that nomination." };
  // Only a new, active nomination the owner chose to tell the person about.
  if (row.status !== "active" || !row.notify_person) return { ok: true, sent: false, reason: "not_told" };
  if (now.getTime() - Date.parse(row.created_at) > FRESH_MS) return { ok: true, sent: false, reason: "not_new" };
  const already = await admin.from("invitation_events").select("id").eq("owner_user_id", ownerUserId).eq("event_type", NOMINATION_EMAIL_EVENT)
    .contains("payload", { nomination_id: nominationId }).limit(1);
  if (already.data?.length) return { ok: true, sent: false, reason: "already_sent" };

  const contact = await admin.from("contacts").select("linked_user_id").eq("id", row.person_id).eq("owner_user_id", ownerUserId).maybeSingle();
  const linkedUserId = String((contact.data as { linked_user_id?: string | null } | null)?.linked_user_id ?? "");
  if (!linkedUserId) return { ok: true, sent: false, reason: "not_joined" };
  const user = await admin.auth.admin.getUserById(linkedUserId);
  const email = String(user.data?.user?.email ?? "").trim();
  if (!email || !isDeliverableAddress(email)) return { ok: true, sent: false, reason: "no_address" };

  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey) return { ok: true, sent: false, reason: "email_not_set_up" };
  const from = validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? ""));
  const message = renderNominationNotice(base);
  const response = await resendFetch({
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `lf-nomination-notice/${nominationId}` },
    body: JSON.stringify({ from, to: [email], subject: message.subject, text: message.text, html: message.html }),
  }).catch(() => null);
  if (!response?.ok) return { ok: false, status: 502, error: "We couldn't send the email. They've still been told in the app." };

  const invitation = await admin.from("contact_invitations").select("id").eq("owner_user_id", ownerUserId).eq("contact_id", row.person_id)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  await admin.from("invitation_events").insert({ owner_user_id: ownerUserId, invitation_id: (invitation.data as { id?: string } | null)?.id ?? null, event_type: NOMINATION_EMAIL_EVENT, payload: { contact_id: row.person_id, nomination_id: nominationId } });
  return { ok: true, sent: true };
}
