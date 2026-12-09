import type { Factor, SupabaseClient } from "@supabase/supabase-js";
import { isPasskeyEnrollmentEnabled, supportsPasskeyBrowser } from "./passkeys.ts";

/**
 * Two-step sign-in for account holders (owner decision, 7 Dec 2026):
 * - first choice: face or fingerprint (a passkey on their own device);
 * - an authenticator-app code;
 * - a text-message code, as a fallback for account holders only (never accepted for admin or partner access,
 *   see tokenAssurance in lib/admin/access.ts).
 * Every verified factor makes the next sign-in ask for one of them.
 */
export type SecondSteps = { passkeys: Factor[]; app: Factor | null; text: Factor | null };
export type SecondStepKind = "passkey" | "app" | "text";

export function textCodesEnabled() {
  return process.env.NEXT_PUBLIC_TEXT_CODES_ENABLED === "true";
}

export async function loadSecondSteps(client: SupabaseClient): Promise<SecondSteps> {
  const factors = await client.auth.mfa.listFactors();
  const verified = (factors.data?.all ?? []).filter((factor) => factor.status === "verified");
  return {
    passkeys: verified.filter((factor) => factor.factor_type === "webauthn"),
    app: verified.find((factor) => factor.factor_type === "totp") ?? null,
    text: verified.find((factor) => factor.factor_type === "phone") ?? null,
  };
}

export function availableSteps(steps: SecondSteps, passkeyBrowser = supportsPasskeyBrowser()): SecondStepKind[] {
  const kinds: SecondStepKind[] = [];
  if (steps.passkeys.length && passkeyBrowser) kinds.push("passkey");
  if (steps.app) kinds.push("app");
  if (steps.text) kinds.push("text");
  return kinds;
}

export function hasAnySecondStep(steps: SecondSteps) {
  return steps.passkeys.length > 0 || Boolean(steps.app) || Boolean(steps.text);
}

function relyingParty() {
  return { rpId: window.location.hostname, rpOrigins: [window.location.origin] };
}

// The Supabase library asks for a USB/NFC "security key" by default, so iPhones showed "Set Up Security Key"
// (owner report, 9 Dec 2026). Ask for the phone's or computer's own Face ID / fingerprint / PIN instead, saved as
// a passkey; the browser still offers other devices under "Other options".
const PASSKEY_CREATE = {
  hints: ["client-device"],
  attestation: "none",
  authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", requireResidentKey: false, userVerification: "required" },
} as const;
const PASSKEY_REQUEST = { hints: ["client-device"], userVerification: "required" } as const;

/** Face or fingerprint: the device shows its own prompt. Must be started by a tap (Safari requires it). */
export async function confirmWithPasskey(client: SupabaseClient, factorId: string) {
  return client.auth.mfa.webauthn.authenticate({ factorId, webauthn: relyingParty() }, PASSKEY_REQUEST as never);
}

export async function addPasskey(client: SupabaseClient, deviceName: string) {
  if (!isPasskeyEnrollmentEnabled()) throw new Error("Face ID and fingerprint sign-in isn’t switched on yet.");
  if (!supportsPasskeyBrowser()) throw new Error("This browser can’t use face or fingerprint sign-in.");
  // A set-up that was cancelled or failed leaves an unfinished entry that blocks the next try ("A factor with the
  // friendly name … already exists", owner report 9 Dec 2026): clear unfinished ones first, and never reuse a name.
  const factors = await client.auth.mfa.listFactors();
  const all = factors.data?.all ?? [];
  for (const factor of all) {
    if (factor.factor_type === "webauthn" && factor.status !== "verified") await client.auth.mfa.unenroll({ factorId: factor.id });
  }
  const base = deviceName.trim() || "This device";
  const taken = new Set(all.filter((factor) => factor.status === "verified").map((factor) => String(factor.friendly_name ?? "")));
  let friendlyName = base;
  for (let n = 2; taken.has(friendlyName); n += 1) friendlyName = `${base} (${n})`;
  const result = await client.auth.mfa.webauthn.register({ friendlyName, webauthn: relyingParty() }, PASSKEY_CREATE as never);
  if (result.error && /NotAllowedError|cancel|timed out/i.test(String(result.error.message ?? ""))) {
    return { ...result, error: { ...result.error, message: "Face ID or fingerprint wasn’t completed. Try again when you’re ready." } } as typeof result;
  }
  return result;
}

/** Sends a 6-digit code by text. Returns the challenge to check the code against. */
export async function sendTextCode(client: SupabaseClient, factorId: string) {
  return client.auth.mfa.challenge({ factorId, channel: "sms" });
}

export async function checkCode(client: SupabaseClient, factorId: string, challengeId: string, code: string) {
  return client.auth.mfa.verify({ factorId, challengeId, code: code.replace(/\D/g, "") });
}

export async function checkAppCode(client: SupabaseClient, factorId: string, code: string) {
  return client.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\D/g, "") });
}

/** UK numbers typed as 07… become +447…; anything else must already start with +. */
export function normaliseMobile(input: string) {
  const digits = input.replace(/[^\d+]/g, "");
  if (/^07\d{9}$/.test(digits)) return `+44${digits.slice(1)}`;
  if (/^\+\d{10,15}$/.test(digits)) return digits;
  return null;
}

/** Starts adding a mobile for text codes: returns the new factor and the code just sent to it. */
export async function startTextCodes(client: SupabaseClient, mobile: string) {
  const phone = normaliseMobile(mobile);
  if (!phone) throw new Error("Enter a mobile number, for example 07700 900123.");
  const factors = await client.auth.mfa.listFactors();
  for (const factor of factors.data?.all ?? []) {
    if (factor.factor_type === "phone" && factor.status !== "verified") await client.auth.mfa.unenroll({ factorId: factor.id });
  }
  const enrolled = await client.auth.mfa.enroll({ factorType: "phone", phone, friendlyName: "Text messages" });
  if (enrolled.error || !enrolled.data) throw new Error("Text codes aren’t available right now.");
  const challenge = await sendTextCode(client, enrolled.data.id);
  if (challenge.error || !challenge.data) throw new Error("We couldn’t send a text just now. Please try again.");
  return { factorId: enrolled.data.id, challengeId: challenge.data.id };
}

export function friendlyStepName(kind: SecondStepKind) {
  return kind === "passkey" ? "Face or fingerprint" : kind === "app" ? "Code from your authenticator app" : "Code sent by text";
}

/** Last three digits of the mobile on a text-code factor, for "mobile ending 123". */
export function mobileEnding(factor: Factor | null) {
  const phone = String((factor as (Factor & { phone?: string }) | null)?.phone ?? "");
  return phone.replace(/\D/g, "").slice(-3);
}
