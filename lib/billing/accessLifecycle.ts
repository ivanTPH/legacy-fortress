import type { SupabaseClient } from "@supabase/supabase-js";
import { validateStagingSender } from "../auth/sendEmailHook.ts";
import { isDeliverableAddress } from "../email/deliverable.ts";
import { resendFetch } from "../email/resendFetch.ts";
import { formatNoticeDate } from "./freePlanNotice.ts";

/**
 * Payment stopped, and the period after a death (owner decisions, 12 Dec 2026). The database decides who can see a
 * vault (migration 20261212190000); this module only sends the reminders, from the daily job. Every email is
 * content-free: no names, records or values, and a person helping with a vault is never told why it is unavailable.
 *
 *   Payment stopped: full use for 30 days. Reminders 16 and 5 days before the date, and one on the day the vault is
 *   paused. After the date the owner sees only "restart Premium / get a copy / close", and people they shared with
 *   can't open it. Attorneys and deputies keep access. Paying again restores everything.
 *
 *   After a confirmed death: the people the owner named can use the vault for 3 years, then it is kept unseen until
 *   7 years after the death was confirmed, then it is due for deletion (a person on the team confirms each one).
 *   The named people are told 6 months and 1 month before their access ends, and when it has ended.
 */
export const ESTATE_ACCESS_YEARS = 3;
export const ESTATE_RETAIN_YEARS = 7;
const DAY = 24 * 60 * 60 * 1000;

type Message = { subject: string; text: string; html: string };
const link = (base: string, path: string) => `${base.replace(/\/$/, "")}${path}`;
const paragraphs = (lines: string[], action: { label: string; href: string }): Message & { subject: "" } => ({
  subject: "",
  text: [...lines, `${action.label}: ${action.href}`, "If you have any questions, reply to this email."].join("\n\n"),
  html: `${lines.map((line) => `<p>${line}</p>`).join("")}<p><a href="${action.href}">${action.label}</a></p><p>If you have any questions, reply to this email.</p>`,
});

/** Payment stopped: stage 1 (16 days left), 2 (5 days left), 3 (paused today). */
export function renderAccessReminder(stage: 1 | 2 | 3, base: string, endsAtIso: string): Message {
  const date = formatNoticeDate(endsAtIso);
  const action = { label: "Restart Premium or update your payment details", href: link(base, "/account/billing") };
  if (stage === 3) {
    return { ...paragraphs([
      "Your Legacy Fortress vault is now paused, because Premium hasn't been restarted.",
      "Everything you saved is kept safe and nothing has been deleted. While it is paused, you and the people you shared it with can't open it. You can still sign in to restart Premium, ask for a copy of everything, or close your account.",
      "Restarting Premium brings everything back straight away, including the access you gave other people.",
    ], action), subject: "Your Legacy Fortress vault is paused" };
  }
  return { ...paragraphs([
    stage === 1 ? "A reminder that your Legacy Fortress Premium has ended." : "Your Legacy Fortress vault will be paused soon.",
    `Your vault keeps working as normal until ${date}. After that it will be paused: everything stays safe, but you and the people you shared it with won't be able to open it until Premium restarts.`,
  ], action), subject: stage === 1 ? "Reminder: restart Premium to keep your vault open" : `Your vault will be paused on ${date}` };
}

/** After a death, to each person named for after a death: stage 1 (6 months), 2 (1 month), 3 (ended). */
export function renderEstateNotice(stage: 1 | 2 | 3, base: string, accessEndsIso: string, retainUntilIso: string): Message {
  const ends = formatNoticeDate(accessEndsIso);
  const kept = formatNoticeDate(retainUntilIso);
  const action = { label: "Sign in to Legacy Fortress", href: link(base, "/sign-in") };
  if (stage === 3) {
    return { ...paragraphs([
      "Your access to a vault you were helping with in Legacy Fortress has now ended.",
      `The vault is kept safely, unseen, until ${kept} and is then deleted. If you still need something from it, reply to this email and we'll help.`,
    ], action), subject: "Your access to a Legacy Fortress vault has ended" };
  }
  return { ...paragraphs([
    "You have access to a vault in Legacy Fortress, given to you for after its owner's death.",
    `That access ends on ${ends}, three years after the death was confirmed. Please download or note anything you still need before then. Executors should keep their own copies of estate records: HMRC can ask to see some of them for many years.`,
    "If you need longer, reply to this email before that date.",
  ], action), subject: stage === 1 ? "Access to a Legacy Fortress vault ends in six months" : `Access to a Legacy Fortress vault ends on ${ends}` };
}

async function emailUser(client: SupabaseClient, userId: string, message: Message) {
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey) return false;
  const user = await client.auth.admin.getUserById(userId).catch(() => null);
  const email = String(user?.data?.user?.email ?? "").trim();
  if (!email || !isDeliverableAddress(email)) return false;
  const response = await resendFetch({
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? "")), to: [email], subject: message.subject, text: message.text, html: message.html }),
  }).catch(() => null);
  return Boolean(response?.ok);
}

/** Which payment reminder is due now (0 = none). */
export function accessReminderStage(endsAtIso: string, now = new Date()): 0 | 1 | 2 | 3 {
  const left = new Date(endsAtIso).getTime() - now.getTime();
  if (left <= 0) return 3;
  if (left <= 5 * DAY) return 2;
  if (left <= 16 * DAY) return 1;
  return 0;
}

/** Which after-death notice is due now (0 = none). */
export function estateNoticeStage(accessEndsIso: string, now = new Date()): 0 | 1 | 2 | 3 {
  const left = new Date(accessEndsIso).getTime() - now.getTime();
  if (left <= 0) return 3;
  if (left <= 31 * DAY) return 2;
  if (left <= 183 * DAY) return 1;
  return 0;
}

/** Daily: payment reminders. Each stage is sent once per notice period; a later stage skips the earlier ones. Counts only. */
export async function runAccessReminders(client: SupabaseClient, base: string, now = new Date()) {
  const rows = await client.from("billing_profiles").select("user_id,free_access_ends_at").neq("account_plan", "premium").not("free_access_ends_at", "is", null).limit(2000);
  if (rows.error) return { ok: false, sent: 0 };
  let sent = 0;
  for (const row of (rows.data ?? []) as Array<{ user_id: string; free_access_ends_at: string }>) {
    const due = accessReminderStage(row.free_access_ends_at, now);
    if (!due) continue;
    const seen = await client.from("lf_access_notices").select("stage").eq("user_id", row.user_id).eq("ends_at", row.free_access_ends_at).maybeSingle();
    if (seen.error) return { ok: false, sent };
    if (Number((seen.data as { stage?: number } | null)?.stage ?? 0) >= due) continue;
    // Record first, so a retry never sends the same stage twice.
    const saved = await client.from("lf_access_notices").upsert({ user_id: row.user_id, ends_at: row.free_access_ends_at, stage: due, updated_at: now.toISOString() }, { onConflict: "user_id,ends_at" });
    if (saved.error) return { ok: false, sent };
    if (await emailUser(client, row.user_id, renderAccessReminder(due, base, row.free_access_ends_at))) sent += 1;
  }
  return { ok: true, sent };
}

/** Daily: after-death notices to the people named for after a death, and a count of vaults due for deletion. */
export async function runEstateNotices(client: SupabaseClient, base: string, now = new Date()) {
  const rows = await client.from("lf_estate_retention").select("owner_user_id,access_ends_at,retain_until,notice_stage").lt("notice_stage", 3).limit(2000);
  if (rows.error) return { ok: false, sent: 0, dueForDeletion: 0 };
  let sent = 0;
  for (const row of (rows.data ?? []) as Array<{ owner_user_id: string; access_ends_at: string; retain_until: string; notice_stage: number }>) {
    const due = estateNoticeStage(row.access_ends_at, now);
    if (!due || due <= row.notice_stage) continue;
    const saved = await client.from("lf_estate_retention").update({ notice_stage: due, updated_at: now.toISOString() }).eq("owner_user_id", row.owner_user_id).lt("notice_stage", due);
    if (saved.error) return { ok: false, sent, dueForDeletion: 0 };
    const grants = await client.from("account_access_grants").select("linked_user_id").eq("owner_user_id", row.owner_user_id).eq("source", "estate_release").in("activation_status", ["verified", "active"]);
    const people = Array.from(new Set(((grants.data ?? []) as Array<{ linked_user_id: string | null }>).map((grant) => String(grant.linked_user_id ?? "")).filter(Boolean)));
    for (const userId of people) if (await emailUser(client, userId, renderEstateNotice(due, base, row.access_ends_at, row.retain_until))) sent += 1;
  }
  const deletion = await client.from("lf_estate_retention").select("owner_user_id", { count: "exact", head: true }).lte("retain_until", now.toISOString());
  return { ok: true, sent, dueForDeletion: deletion.count ?? 0 };
}
