import type { SupabaseClient } from "@supabase/supabase-js";

async function authHeader(client: SupabaseClient): Promise<Record<string, string>> {
  const session = (await client.auth.getSession()).data.session;
  return session ? { Authorization: `Bearer ${session.access_token}` } : {};
}

export async function recoveryCodesLeft(client: SupabaseClient) {
  const response = await fetch("/api/auth/recovery-codes", { headers: await authHeader(client), cache: "no-store" }).catch(() => null);
  const json = (await response?.json().catch(() => null)) as { ok?: boolean; left?: number } | null;
  return json?.ok ? Number(json.left ?? 0) : null;
}

export async function makeRecoveryCodes(client: SupabaseClient) {
  const response = await fetch("/api/auth/recovery-codes", { method: "POST", headers: await authHeader(client) }).catch(() => null);
  const json = (await response?.json().catch(() => null)) as { ok?: boolean; codes?: string[]; message?: string } | null;
  if (!json?.ok || !json.codes) throw new Error(json?.message ?? "Recovery codes aren’t available right now.");
  return json.codes;
}

/** After the password, swaps a recovery code for removing the two-step methods. Refreshes the session. */
export async function redeemRecoveryCodeAtSignIn(client: SupabaseClient, code: string) {
  const response = await fetch("/api/auth/recovery-codes/use", {
    method: "POST", headers: { ...(await authHeader(client)), "Content-Type": "application/json" }, body: JSON.stringify({ code }),
  }).catch(() => null);
  const json = (await response?.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
  if (!json?.ok) return { ok: false as const, message: json?.message ?? "Recovery isn’t available right now." };
  await client.auth.refreshSession().catch(() => null);
  return { ok: true as const };
}
