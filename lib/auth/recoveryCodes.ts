import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Printable recovery codes (7 Dec 2026). Ten single-use codes, e.g. "K7QM-4TZP-9XWD", stored only as hashes.
 * A correct code removes the person's two-step methods so they can sign in with their password and set up
 * face, fingerprint, app or text codes again. Five wrong codes in an hour locks recovery for that hour.
 */
export const RECOVERY_CODE_COUNT = 10;
export const MAX_FAILED_PER_HOUR = 5;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I: easy to read aloud and type

export function newRecoveryCode() {
  const bytes = randomBytes(12);
  const chars = Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

export function normaliseRecoveryCode(input: string) {
  return String(input ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashRecoveryCode(userId: string, code: string) {
  return createHash("sha256").update(`lf-recovery:${userId}:${normaliseRecoveryCode(code)}`).digest("hex");
}

/** Replaces any earlier codes with ten new ones and returns them once, for printing. */
export async function issueRecoveryCodes(admin: SupabaseClient, userId: string) {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
  const removed = await admin.from("account_recovery_codes").delete().eq("user_id", userId);
  if (removed.error) throw new Error("recovery_codes_unavailable");
  const saved = await admin.from("account_recovery_codes").insert(codes.map((code) => ({ user_id: userId, code_hash: hashRecoveryCode(userId, code) })));
  if (saved.error) throw new Error("recovery_codes_unavailable");
  return codes;
}

export async function recoveryCodesLeft(admin: SupabaseClient, userId: string) {
  const result = await admin.from("account_recovery_codes").select("id", { count: "exact", head: true }).eq("user_id", userId).is("used_at", null);
  return result.error ? null : result.count ?? 0;
}

export type RecoveryResult = { ok: true } | { ok: false; reason: "locked" | "wrong" | "unavailable" };

/** Checks a code; on success marks it used and removes every two-step method on the account. */
export async function redeemRecoveryCode(admin: SupabaseClient, userId: string, code: string, now = new Date()): Promise<RecoveryResult> {
  const since = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const attempts = await admin.from("account_recovery_attempts").select("id", { count: "exact", head: true }).eq("user_id", userId).gte("attempted_at", since);
  if (attempts.error) return { ok: false, reason: "unavailable" };
  if ((attempts.count ?? 0) >= MAX_FAILED_PER_HOUR) return { ok: false, reason: "locked" };
  const used = await admin.from("account_recovery_codes").update({ used_at: now.toISOString() })
    .eq("user_id", userId).eq("code_hash", hashRecoveryCode(userId, code)).is("used_at", null).select("id");
  if (used.error) return { ok: false, reason: "unavailable" };
  if (!used.data?.length) {
    await admin.from("account_recovery_attempts").insert({ user_id: userId });
    return { ok: false, reason: "wrong" };
  }
  const factors = await admin.auth.admin.mfa.listFactors({ userId });
  for (const factor of factors.data?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ userId, id: factor.id });
  await admin.from("account_recovery_attempts").delete().eq("user_id", userId);
  return { ok: true };
}
