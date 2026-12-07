import { isUatEnvironment } from "../environment/appEnvironment.ts";

/**
 * Every email the app sends goes through here.
 *
 * TEST-only mail redirect: synthetic test-pack people use addresses @testpack.example.test, which can't receive
 * mail. When the TEST site has TEST_EMAIL_REDIRECT_TO set to a real inbox, email to those addresses is sent to that
 * inbox instead, plus-addressed (inbox+margaret-ellison@…) so each synthetic person can be filtered, and the subject
 * starts with the synthetic address. Nothing else is redirected: real addresses and every other test address are
 * left exactly as they were. Off whenever anything says production, and off outside the TEST environment.
 */
export const RESEND_EMAILS_URL = "https://api.resend.com/emails";
export const TEST_PACK_DOMAIN = "testpack.example.test";

type Env = Record<string, string | undefined>;

export function testMailRedirectTarget(env: Env = process.env, uat = isUatEnvironment()): string | null {
  const markers = [env.APP_ENV, env.LEGACY_FORTRESS_ENV, env.VERCEL_ENV, env.NEXT_PUBLIC_APP_ENV].map((value) => String(value ?? "").trim().toLowerCase());
  if (markers.includes("production") || !uat) return null;
  const target = String(env.TEST_EMAIL_REDIRECT_TO ?? "").trim().toLowerCase();
  if (!/^[a-z0-9._%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(target) || target.endsWith(".test")) return null;
  return target;
}

function addressOf(value: string) {
  const match = value.match(/<([^>]+)>\s*$/);
  return (match ? match[1] : value).trim().toLowerCase();
}

export function redirectedAddress(value: string, target: string): string | null {
  const address = addressOf(value);
  if (!address.endsWith(`@${TEST_PACK_DOMAIN}`)) return null;
  const tag = address.slice(0, -(TEST_PACK_DOMAIN.length + 1)).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "testpack";
  const [local, domain] = target.split("@");
  return `${local.split("+")[0]}+${tag}@${domain}`;
}

export function applyTestMailRedirect(body: unknown, target: string | null): unknown {
  if (!target || typeof body !== "string") return body;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(body);
  } catch {
    return body;
  }
  if (!payload || typeof payload !== "object") return body;
  const originals: string[] = [];
  for (const field of ["to", "cc", "bcc"] as const) {
    const value = payload[field];
    if (value == null) continue;
    const list = Array.isArray(value) ? value.map(String) : [String(value)];
    const next = list.map((entry) => {
      const redirected = redirectedAddress(entry, target);
      if (redirected) originals.push(addressOf(entry));
      return redirected ?? entry;
    });
    payload[field] = Array.isArray(value) ? next : next[0];
  }
  if (!originals.length) return body;
  payload.subject = `[TEST for ${[...new Set(originals)].join(", ")}] ${String(payload.subject ?? "")}`.trim();
  return JSON.stringify(payload);
}

export function resendFetch(init: RequestInit, fetchImpl: typeof fetch = fetch) {
  return fetchImpl(RESEND_EMAILS_URL, { ...init, body: applyTestMailRedirect(init.body, testMailRedirectTarget()) as BodyInit | null | undefined });
}
