import type { SupabaseClient } from "@supabase/supabase-js";
import { validateStagingSender } from "../auth/sendEmailHook.ts";
import { isDeliverableAddress } from "../email/deliverable.ts";
import { resendFetch } from "../email/resendFetch.ts";

/**
 * 30-day notice for accounts already on the free plan (owner decision, 8 Dec 2026). Admin starts it once: every
 * owner still on the old free limits gets free_access_ends_at = now + 30 days and a content-free email. After the
 * date their vault is paused (12 Dec 2026): shared access stops in the database and the owner sees only the restart / copy /
 * close screen, until they subscribe or start the trial. Nothing is deleted. Admin sees counts only.
 */
export const NOTICE_DAYS = 30;

/** Old free-plan accounts: not Premium and still holding free limits (new accounts have none). */
const legacyFree = (query: any) => query.neq("account_plan", "premium").or("record_limit.gt.0,invitation_limit.gt.0"); // eslint-disable-line @typescript-eslint/no-explicit-any

export function formatNoticeDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
}

export async function freePlanNoticeStatus(client: SupabaseClient, now = new Date()) {
  const count = async (apply: (query: any) => any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const res = await apply(legacyFree(client.from("billing_profiles").select("user_id", { count: "exact", head: true })));
    if (res.error) throw new Error("plan_notice_unavailable");
    return res.count ?? 0;
  };
  const nowIso = now.toISOString();
  const [notYet, running, ended, latest] = await Promise.all([
    count((query) => query.is("free_access_ends_at", null)),
    count((query) => query.gt("free_access_ends_at", nowIso)),
    count((query) => query.lte("free_access_ends_at", nowIso)),
    legacyFree(client.from("billing_profiles").select("free_access_ends_at")).not("free_access_ends_at", "is", null).order("free_access_ends_at", { ascending: false }).limit(1),
  ]);
  return { notYet, running, ended, endsAt: (latest.data?.[0]?.free_access_ends_at as string | undefined) ?? null };
}

/** Content-free: no names, records or values. */
export function renderFreePlanNotice(base: string, endsAtIso: string) {
  const date = formatNoticeDate(endsAtIso);
  const link = `${base.replace(/\/$/, "")}/account/billing`;
  const subject = "A change to your Legacy Fortress plan";
  const text = [
    "Legacy Fortress is moving to a single plan, Premium, at £4.95 a month or £49.50 a year.",
    `Your free plan continues until ${date}. After that your vault will be paused: everything you've saved stays safe, but you and the people you've shared it with won't be able to open it until you start Premium. You can still sign in to start Premium, ask for a copy of everything, or close your account.`,
    "Helping with someone else's vault stays free.",
    `See Premium or start a 14-day free trial: ${link}`,
    "If you have any questions, reply to this email.",
  ].join("\n\n");
  const html = `<p>Legacy Fortress is moving to a single plan, Premium, at £4.95 a month or £49.50 a year.</p><p>Your free plan continues until <strong>${date}</strong>. After that your vault will be paused: everything you've saved stays safe, but you and the people you've shared it with won't be able to open it until you start Premium. You can still sign in to start Premium, ask for a copy of everything, or close your account.</p><p>Helping with someone else's vault stays free.</p><p><a href="${link}">See Premium or start a 14-day free trial</a></p><p>If you have any questions, reply to this email.</p>`;
  return { subject, text, html };
}

async function sendNotice(client: SupabaseClient, userId: string, base: string, endsAtIso: string) {
  const user = await client.auth.admin.getUserById(userId).catch(() => null);
  const email = String(user?.data?.user?.email ?? "").trim();
  if (!email || !isDeliverableAddress(email)) return false;
  const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
  if (!apiKey) return false;
  const message = renderFreePlanNotice(base, endsAtIso);
  const response = await resendFetch({
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? "")), to: [email], subject: message.subject, text: message.text, html: message.html }),
  }).catch(() => null);
  return Boolean(response?.ok);
}

/** Starts the notice for everyone on the old free plan who hasn't had it. Returns counts only. */
export async function startFreePlanNotice(client: SupabaseClient, base: string, now = new Date()) {
  const endsAt = new Date(now.getTime() + NOTICE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const ids: string[] = [];
  for (let from = 0; from < 200_000; from += 1000) {
    const res = await legacyFree(client.from("billing_profiles").select("user_id")).is("free_access_ends_at", null).order("user_id").range(from, from + 999);
    if (res.error) throw new Error("plan_notice_unavailable");
    const rows = (res.data ?? []) as Array<{ user_id: string }>;
    ids.push(...rows.map((row) => row.user_id));
    if (rows.length < 1000) break;
  }
  let noticed = 0;
  let emailed = 0;
  for (let start = 0; start < ids.length; start += 200) {
    const chunk = ids.slice(start, start + 200);
    const saved = await client.from("billing_profiles").update({ free_access_ends_at: endsAt }).in("user_id", chunk).is("free_access_ends_at", null).select("user_id");
    if (saved.error) throw new Error("plan_notice_unavailable");
    const done = ((saved.data ?? []) as Array<{ user_id: string }>).map((row) => row.user_id);
    noticed += done.length;
    for (let index = 0; index < done.length; index += 5) {
      const results = await Promise.all(done.slice(index, index + 5).map((userId) => sendNotice(client, userId, base, endsAt)));
      emailed += results.filter(Boolean).length;
    }
  }
  return { noticed, emailed, endsAt };
}

/**
 * Premium ended (owner, 9 Dec 2026): payment stopped after Stripe's retries (card or Direct Debit failed or expired)
 * or the subscription was cancelled. The vault stays fully usable for 30 days, then is paused (12 Dec 2026). Nothing is
 * deleted. Content-free email. Runs as the server; tolerates the notice column not existing yet.
 */
export function renderLapseNotice(base: string, endsAtIso: string) {
  const date = formatNoticeDate(endsAtIso);
  const link = `${base.replace(/\/$/, "")}/account/billing`;
  const subject = "Your Legacy Fortress Premium has ended";
  const text = [
    "Your Premium subscription has ended, usually because a payment didn't go through or the card or Direct Debit has expired.",
    `Your vault keeps working as normal until ${date}. After that it will be paused: everything you've saved stays safe, but you and the people you've shared it with won't be able to open it until Premium restarts. Nothing is deleted.`,
    `Restart Premium or update your payment details: ${link}`,
    "If you think this is a mistake, reply to this email.",
  ].join("\n\n");
  const html = `<p>Your Premium subscription has ended, usually because a payment didn't go through or the card or Direct Debit has expired.</p><p>Your vault keeps working as normal until <strong>${date}</strong>. After that it will be paused: everything you've saved stays safe, but you and the people you've shared it with won't be able to open it until Premium restarts. Nothing is deleted.</p><p><a href="${link}">Restart Premium or update your payment details</a></p><p>If you think this is a mistake, reply to this email.</p>`;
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
