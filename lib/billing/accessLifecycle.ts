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
 *   Payment stopped: locked at once (nothing added or changed; still viewable). Owner reminders 16 and 5 days before
 *   the date; on day 14 a gentle check-in to the people connected to the vault, in case something has happened; on
 *   the date the vault is paused (owner: restart / copy / close; others can't open it, but can still report a death
 *   or show a power of attorney). Final notices 90 and 30 days before it is closed, 15 months after Premium ended,
 *   which a person on the team confirms. Attorneys keep view access. Paying again restores everything.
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

/** Owner emails while payment is stopped. Day 0 is sent by startLapseNotice when Premium ends. */
export function renderAccessReminder(kind: "owner_reminder" | "owner_final_reminder" | "paused" | "closing_90" | "closing_30", base: string, endsAtIso: string): Message {
  const date = formatNoticeDate(endsAtIso);
  const closes = formatNoticeDate(closingDate(endsAtIso));
  const action = { label: "Restart Premium or update your payment details", href: link(base, "/account/billing") };
  if (kind === "paused") {
    return { ...paragraphs([
      "Your Legacy Fortress vault is now paused, because Premium hasn't been restarted.",
      "Everything you saved is kept safe and nothing has been deleted. While it is paused, you and the people you shared it with can't open it. You can still sign in to restart Premium, download a copy of everything, or close your account.",
      "Restarting Premium brings everything back straight away, including the access you gave other people.",
    ], action), subject: "Your Legacy Fortress vault is paused" };
  }
  if (kind === "closing_90" || kind === "closing_30") {
    return { ...paragraphs([
      `Your Legacy Fortress vault has been paused for some time. Unless Premium is restarted, it will be closed and everything in it deleted on ${closes}.`,
      "If you want to keep it, restart Premium. If you'd like a copy first, sign in and download one from Settings.",
    ], action), subject: kind === "closing_90" ? "Your Legacy Fortress vault will be closed in three months" : `Your Legacy Fortress vault will be closed on ${closes}` };
  }
  return { ...paragraphs([
    kind === "owner_reminder" ? "A reminder that your Legacy Fortress Premium has ended, so your vault is locked: nothing can be added or changed." : "Your Legacy Fortress vault will be paused soon.",
    `You and the people you shared it with can still open it until ${date}. After that it will be paused: everything stays safe, but nobody will be able to open it until Premium restarts.`,
  ], action), subject: kind === "owner_reminder" ? "Reminder: restart Premium to unlock your vault" : `Your vault will be paused on ${date}` };
}

/**
 * To the people connected to the vault (named for after a death, executors, attorneys, anyone it was shared with who
 * accepted). Gentle, because the reason may be that the owner has died or lost capacity. Content-free: names no one,
 * says nothing about money beyond "subscription has ended".
 */
export function renderLovedOnesNotice(kind: "loved_ones_check_in" | "paused" | "closing_90" | "closing_30", base: string, endsAtIso: string): Message {
  const date = formatNoticeDate(endsAtIso);
  const closes = formatNoticeDate(closingDate(endsAtIso));
  const action = { label: "Sign in to Legacy Fortress", href: link(base, "/sign-in") };
  const help = "If something has happened, for example if they have passed away or can no longer manage their own affairs, please let us know. We can keep the vault available and help you with what comes next. You can tell us from your account, or simply reply to this email.";
  if (kind === "loved_ones_check_in") {
    return { ...paragraphs([
      "We've been trying to reach the owner of a Legacy Fortress vault you're connected to, and their subscription has ended.",
      "If everything is fine, there's nothing you need to do.",
      help,
      `Unless the subscription restarts, the vault will be paused on ${date}.`,
    ], action), subject: "About a Legacy Fortress vault you're connected to" };
  }
  if (kind === "paused") {
    return { ...paragraphs([
      "A Legacy Fortress vault you're connected to is now paused, because its subscription has ended. Nothing in it has been deleted.",
      help,
    ], action), subject: "A Legacy Fortress vault you're connected to is paused" };
  }
  return { ...paragraphs([
    `A Legacy Fortress vault you're connected to has been paused for some time. Unless something changes, it will be closed and everything in it deleted on ${closes}.`,
    help,
  ], action), subject: "A Legacy Fortress vault you're connected to will be closed" };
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

/** A paused vault that nobody restarts is closed 15 months after Premium ended (14 months after it was paused). */
export function closingDate(endsAtIso: string) {
  const date = new Date(endsAtIso);
  date.setUTCMonth(date.getUTCMonth() + 14);
  return date.toISOString();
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

export type AccessNoticeKind = "owner_reminder" | "owner_final_reminder" | "loved_ones_check_in" | "paused" | "closing_90" | "closing_30";

/** Which emails are due now for a vault whose notice ends at endsAtIso. Each is sent once. */
export function dueAccessNotices(endsAtIso: string, now = new Date()): AccessNoticeKind[] {
  const left = new Date(endsAtIso).getTime() - now.getTime();
  const toClose = new Date(closingDate(endsAtIso)).getTime() - now.getTime();
  const due: AccessNoticeKind[] = [];
  if (left <= 16 * DAY) due.push("owner_reminder", "loved_ones_check_in");
  if (left <= 5 * DAY) due.push("owner_final_reminder");
  if (left <= 0) due.push("paused");
  if (toClose <= 90 * DAY) due.push("closing_90");
  if (toClose <= 30 * DAY) due.push("closing_30");
  // Only the latest owner reminder matters once a later one is due.
  if (due.includes("owner_final_reminder") || due.includes("paused")) due.splice(due.indexOf("owner_reminder"), 1);
  if (due.includes("paused") && due.includes("owner_final_reminder")) due.splice(due.indexOf("owner_final_reminder"), 1);
  return due;
}

/** Everyone connected to the vault who should hear: accepted shared access, attorneys, executors, named people who know. */
async function lovedOnesFor(client: SupabaseClient, ownerUserId: string) {
  const emails = new Set<string>();
  const userIds = new Set<string>();
  const grants = await client.from("account_access_grants").select("linked_user_id").eq("owner_user_id", ownerUserId).in("activation_status", ["verified", "active"]);
  for (const row of (grants.data ?? []) as Array<{ linked_user_id: string | null }>) if (row.linked_user_id) userIds.add(row.linked_user_id);
  const nominations = await client.from("vault_nominations").select("person_id").eq("owner_user_id", ownerUserId).eq("status", "active").eq("notify_person", true);
  const people = ((nominations.data ?? []) as Array<{ person_id: string | null }>).map((row) => row.person_id).filter(Boolean) as string[];
  if (people.length) {
    const contacts = await client.from("contacts").select("linked_user_id,email").eq("owner_user_id", ownerUserId).in("id", people);
    for (const row of (contacts.data ?? []) as Array<{ linked_user_id: string | null; email: string | null }>) {
      if (row.linked_user_id) userIds.add(row.linked_user_id); else if (row.email) emails.add(row.email.trim().toLowerCase());
    }
  }
  userIds.delete(ownerUserId);
  for (const id of userIds) {
    const user = await client.auth.admin.getUserById(id).catch(() => null);
    const email = String(user?.data?.user?.email ?? "").trim().toLowerCase();
    if (email) emails.add(email);
  }
  return Array.from(emails).filter((email) => isDeliverableAddress(email));
}

async function emailAddress(email: string, message: Message) {
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey || !isDeliverableAddress(email)) return false;
  const response = await resendFetch({
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? "")), to: [email], subject: message.subject, text: message.text, html: message.html }),
  }).catch(() => null);
  return Boolean(response?.ok);
}

/**
 * Daily: emails for vaults whose payment stopped. Loved ones only hear about vaults that had been paid for (Stripe or
 * a partner), never about an old free plan running out; nobody hears anything while a death is being handled.
 */
export async function runAccessReminders(client: SupabaseClient, base: string, now = new Date()) {
  const rows = await client.from("billing_profiles").select("user_id,free_access_ends_at,plan_source").neq("account_plan", "premium").not("free_access_ends_at", "is", null).limit(2000);
  if (rows.error) return { ok: false, owners: 0, lovedOnes: 0 };
  let owners = 0;
  let lovedOnes = 0;
  for (const row of (rows.data ?? []) as Array<{ user_id: string; free_access_ends_at: string; plan_source: string | null }>) {
    const due = dueAccessNotices(row.free_access_ends_at, now);
    if (!due.length) continue;
    const wallet = await client.from("wallets").select("vault_lifecycle_state").eq("owner_user_id", row.user_id).eq("status", "active").order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (String((wallet.data as { vault_lifecycle_state?: string } | null)?.vault_lifecycle_state ?? "OWNER_ACTIVE") !== "OWNER_ACTIVE") continue;
    const sent = await client.from("lf_access_notices").select("kind").eq("user_id", row.user_id).eq("ends_at", row.free_access_ends_at);
    if (sent.error) return { ok: false, owners, lovedOnes };
    const done = new Set(((sent.data ?? []) as Array<{ kind: string }>).map((item) => item.kind));
    const paidBefore = row.plan_source === "stripe" || row.plan_source === "partner_ended";
    for (const kind of due) {
      if (done.has(kind)) continue;
      const wantsLovedOnes = paidBefore && kind !== "owner_reminder" && kind !== "owner_final_reminder";
      const wantsOwner = kind !== "loved_ones_check_in";
      if (!wantsOwner && !wantsLovedOnes) continue;
      // Record first, so a retry never sends the same email twice.
      const recipients = wantsLovedOnes ? await lovedOnesFor(client, row.user_id) : [];
      const saved = await client.from("lf_access_notices").insert({ user_id: row.user_id, ends_at: row.free_access_ends_at, kind, recipients: recipients.length });
      if (saved.error) continue;
      if (wantsOwner && await emailUser(client, row.user_id, renderAccessReminder(kind as Exclude<AccessNoticeKind, "loved_ones_check_in">, base, row.free_access_ends_at))) owners += 1;
      for (const email of recipients) if (await emailAddress(email, renderLovedOnesNotice(kind as Exclude<AccessNoticeKind, "owner_reminder" | "owner_final_reminder">, base, row.free_access_ends_at))) lovedOnes += 1;
    }
  }
  return { ok: true, owners, lovedOnes };
}

/** Which after-death notice is due now (0 = none). */
export function estateNoticeStage(accessEndsIso: string, now = new Date()): 0 | 1 | 2 | 3 {
  const left = new Date(accessEndsIso).getTime() - now.getTime();
  if (left <= 0) return 3;
  if (left <= 31 * DAY) return 2;
  if (left <= 183 * DAY) return 1;
  return 0;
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

/** Admin, counts only: vaults whose Premium ended, by stage. A vault whose owner's death is being handled is left out. */
export async function lapsedVaultCounts(client: SupabaseClient, now = new Date()) {
  const rows = await client.from("billing_profiles").select("user_id,free_access_ends_at").neq("account_plan", "premium").in("plan_source", ["stripe", "partner_ended"]).not("free_access_ends_at", "is", null).limit(5000);
  if (rows.error) throw new Error("lapsed_counts_unavailable");
  const counts = { locked: 0, paused: 0, closingSoon: 0, dueToClose: 0 };
  for (const row of (rows.data ?? []) as Array<{ free_access_ends_at: string }>) {
    const ends = Date.parse(row.free_access_ends_at);
    const closes = Date.parse(closingDate(row.free_access_ends_at));
    if (ends > now.getTime()) counts.locked += 1;
    else if (closes <= now.getTime()) counts.dueToClose += 1;
    else if (closes - now.getTime() <= 90 * DAY) counts.closingSoon += 1;
    else counts.paused += 1;
  }
  return counts;
}
