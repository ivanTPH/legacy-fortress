import { createHmac, timingSafeEqual } from "node:crypto";
import { resendFetch } from "../email/resendFetch.ts";

export const STAGING_APP_ORIGIN = "https://test.mylegacyfortress.com";
export const STAGING_SUPABASE_ORIGIN = "https://supabase-test.mylegacyfortress.com";
export const SEND_EMAIL_ACTIONS = new Set(["signup", "recovery", "invite", "magiclink"]);

const ALLOWED_REDIRECT_PATHS = new Set(["/auth/callback", "/reset-password"]);
const DEFAULT_SIGNATURE_TOLERANCE_SECONDS = 300;

type HookHeaders = { get(name: string): string | null };

export type SendEmailHookPayload = {
  user?: { id?: unknown; email?: unknown };
  email_data?: {
    token?: unknown;
    token_hash?: unknown;
    redirect_to?: unknown;
    site_url?: unknown;
    email_action_type?: unknown;
  };
};

export type VerifiedEmailEvent = {
  eventId: string;
  actionType: "signup" | "recovery" | "invite" | "magiclink";
  invitation: boolean;
  recipient: string;
  tokenHash: string;
  redirectTo: string;
  verificationUrl: string;
  /** The 6-digit code Supabase also issued (shown for sign-in codes on a new device). */
  code?: string | null;
};

export type ResendConfig = {
  apiKey: string;
  from: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

export type DeliveryResult = { providerId: string | null };

export type RedirectDiagnostic = {
  parseable: boolean;
  protocol: "https" | "http" | "other" | "none";
  origin: "staging" | "production" | "other" | "none";
  path: "reset-password" | "auth-callback" | "root" | "other" | "none";
  trailingSlash: boolean;
  hasQuery: boolean;
  hasHash: boolean;
};

const seenWebhookIds = new Map<string, number>();

function headerValue(headers: HookHeaders, name: string) {
  return headers.get(name) ?? headers.get(name.toLowerCase()) ?? "";
}

function decodeSecret(secret: string) {
  const value = secret.trim();
  const encoded = value.startsWith("v1,whsec_") ? value.slice("v1,whsec_".length) : "";
  if (!encoded) throw new Error("invalid_hook_secret");
  const decoded = Buffer.from(encoded, "base64");
  if (decoded.length < 16) throw new Error("invalid_hook_secret");
  return decoded;
}

function safeEqual(left: Buffer, right: Buffer) {
  return left.length === right.length && timingSafeEqual(left, right);
}

export function classifyStagingRedirect(value: string): RedirectDiagnostic {
  try {
    const redirect = new URL(value);
    const normalizedPath = redirect.pathname.replace(/\/+$/, "") || "/";
    return {
      parseable: true,
      protocol: redirect.protocol === "https:" ? "https" : redirect.protocol === "http:" ? "http" : "other",
      origin: redirect.origin === STAGING_APP_ORIGIN
        ? "staging"
        : redirect.origin === "https://legacy-fortress.vercel.app" ? "production" : "other",
      path: normalizedPath === "/reset-password" ? "reset-password"
        : normalizedPath === "/auth/callback" ? "auth-callback"
          : normalizedPath === "/" ? "root" : "other",
      trailingSlash: redirect.pathname.length > 1 && redirect.pathname.endsWith("/"),
      hasQuery: Boolean(redirect.search),
      hasHash: Boolean(redirect.hash),
    };
  } catch {
    return {
      parseable: false,
      protocol: "none",
      origin: "none",
      path: "none",
      trailingSlash: false,
      hasQuery: false,
      hasHash: false,
    };
  }
}

function verifySignature(body: string, headers: HookHeaders, secret: string, nowSeconds: number) {
  const eventId = headerValue(headers, "webhook-id");
  const timestamp = headerValue(headers, "webhook-timestamp");
  const signatures = headerValue(headers, "webhook-signature").split(" ").filter(Boolean);
  const timestampSeconds = Number(timestamp);

  if (!eventId || !timestamp || !Number.isInteger(timestampSeconds)) throw new Error("invalid_hook_headers");
  if (Math.abs(nowSeconds - timestampSeconds) > DEFAULT_SIGNATURE_TOLERANCE_SECONDS) throw new Error("stale_hook");
  if (seenWebhookIds.has(eventId)) throw new Error("replayed_hook");

  const signedContent = `${eventId}.${timestamp}.${body}`;
  const valid = secret.split("|").some((candidate) => signatures.some((signature) => {
    const [version, encoded] = signature.split(",", 2);
    if (version !== "v1" || !encoded) return false;
    return safeEqual(
      createHmac("sha256", decodeSecret(candidate)).update(signedContent).digest(),
      Buffer.from(encoded, "base64"),
    );
  }));
  if (!valid) throw new Error("invalid_hook_signature");

  seenWebhookIds.set(eventId, nowSeconds + DEFAULT_SIGNATURE_TOLERANCE_SECONDS);
  for (const [id, expiry] of seenWebhookIds) {
    if (expiry < nowSeconds) seenWebhookIds.delete(id);
  }
  return eventId;
}

function requireStagingEnvironment(env: NodeJS.ProcessEnv) {
  const appEnv = String(env.APP_ENV ?? env.LEGACY_FORTRESS_ENV ?? env.VERCEL_ENV ?? "").trim().toLowerCase();
  if (appEnv !== "staging") throw new Error("staging_only");
  if (String(env.NODE_ENV ?? "").trim().toLowerCase() === "production" && appEnv !== "staging") {
    throw new Error("production_refused");
  }
}

function hasInvitationContinuation(redirectTo: string) {
  try {
    const next = new URL(redirectTo).searchParams.get("next") ?? "";
    return next === "/invite/accept" || next.startsWith("/invite/accept?");
  } catch {
    return false;
  }
}

export function buildVerificationUrl(supabaseOrigin: string, tokenHash: string, actionType: string, redirectTo: string) {
  const origin = new URL(supabaseOrigin);
  if (origin.protocol !== "https:") throw new Error("invalid_auth_origin");
  const url = new URL("/auth/v1/verify", origin);
  url.searchParams.set("token", tokenHash);
  url.searchParams.set("type", actionType);
  url.searchParams.set("redirect_to", redirectTo);
  return url.toString();
}

export function validateStagingRedirect(value: string) {
  const redirect = new URL(value);
  const normalizedPath = redirect.pathname.replace(/\/+$/, "") || "/";
  if (redirect.origin !== STAGING_APP_ORIGIN || !ALLOWED_REDIRECT_PATHS.has(normalizedPath)) {
    throw new Error("invalid_staging_redirect");
  }
  return redirect.toString();
}

export function parseAndVerifyHook(
  body: string,
  headers: HookHeaders,
  env: NodeJS.ProcessEnv,
  options: { nowSeconds?: number } = {},
): VerifiedEmailEvent {
  requireStagingEnvironment(env);
  const secret = String(env.SEND_EMAIL_HOOK_SECRET ?? "").trim();
  if (!secret) throw new Error("hook_secret_missing");

  const eventId = verifySignature(body, headers, secret, options.nowSeconds ?? Math.floor(Date.now() / 1000));
  let payload: SendEmailHookPayload;
  try {
    payload = JSON.parse(body) as SendEmailHookPayload;
  } catch {
    throw new Error("invalid_hook_json");
  }

  const recipient = typeof payload.user?.email === "string" ? payload.user.email.trim() : "";
  const tokenHash = typeof payload.email_data?.token_hash === "string" ? payload.email_data.token_hash.trim() : "";
  const redirectTo = typeof payload.email_data?.redirect_to === "string" ? payload.email_data.redirect_to.trim() : "";
  const actionType = typeof payload.email_data?.email_action_type === "string" ? payload.email_data.email_action_type.trim() : "";
  const code = typeof payload.email_data?.token === "string" && /^\d{6,10}$/.test(payload.email_data.token.trim()) ? payload.email_data.token.trim() : null;
  if (!recipient || !tokenHash || !redirectTo || !SEND_EMAIL_ACTIONS.has(actionType)) throw new Error("invalid_email_event");

  let verifiedRedirect: string;
  try {
    verifiedRedirect = validateStagingRedirect(redirectTo);
  } catch {
    const error = new Error("invalid_staging_redirect") as Error & { redirectDiagnostic?: RedirectDiagnostic };
    error.redirectDiagnostic = classifyStagingRedirect(redirectTo);
    throw error;
  }
  return {
    eventId,
    actionType: actionType as VerifiedEmailEvent["actionType"],
    invitation: actionType === "invite" || hasInvitationContinuation(verifiedRedirect),
    recipient,
    tokenHash,
    redirectTo: verifiedRedirect,
    verificationUrl: buildVerificationUrl(STAGING_SUPABASE_ORIGIN, tokenHash, actionType, verifiedRedirect),
    code,
  };
}

export function renderAuthEmail(event: VerifiedEmailEvent, senderName = "Legacy Fortress Staging") {
  const subjects: Record<VerifiedEmailEvent["actionType"], string> = {
    recovery: "Reset your Legacy Fortress password",
    signup: "Confirm your Legacy Fortress account",
    invite: "You have been invited to Legacy Fortress",
    magiclink: "Sign in to Legacy Fortress",
  };
  const actionText: Record<VerifiedEmailEvent["actionType"], string> = {
    recovery: "Use the secure link below to reset your password.",
    signup: "Use the secure link below to confirm your account.",
    invite: "Use the secure link below to accept your invitation.",
    magiclink: "Use the secure link below to sign in.",
  };
  // Sign-in code on a new device (4 Nov 2026): the code is the main thing, in large type.
  if (event.actionType === "magiclink" && !event.invitation && event.code) {
    const spaced = event.code.length === 6 ? `${event.code.slice(0, 3)} ${event.code.slice(3)}` : event.code;
    const help = "If you didn't just try to sign in, someone may know your password. Change it in Settings › Security.";
    return {
      subject: `Your Legacy Fortress code: ${event.code}`,
      text: `Your Legacy Fortress sign-in code is ${spaced}.\n\nType it on the screen that asked for it. It works once and expires soon.\n\n${help}\n\n${senderName}`,
      html: `<p>Your Legacy Fortress sign-in code is</p><p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:12px 0">${spaced}</p><p>Type it on the screen that asked for it. It works once and expires soon.</p><p>${help}</p><p>${senderName}</p>`,
    };
  }
  const subject = event.invitation ? "You have been invited to Legacy Fortress" : subjects[event.actionType];
  const body = event.invitation
    ? "Someone has invited you to connect with their Legacy Fortress. If you do not already have an account, create one with this email address before reviewing the invitation. If you already have an account, sign in to continue."
    : actionText[event.actionType];
  const escapedUrl = event.verificationUrl.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return {
    subject,
    text: event.invitation
      ? `${body}\n\nAccepting the invitation does not by itself give you access to the owner's private Vault while they are alive.\n\n${event.verificationUrl}\n\nIf you did not expect this invitation, you can ignore this email.`
      : `${body}\n\n${event.verificationUrl}\n\nIf you didn't ask for this, you can ignore this email.`,
    html: event.invitation
      ? `<p>${body}</p><p>Accepting the invitation does not by itself give you access to the owner's private Vault while they are alive.</p><p><a href="${escapedUrl}">Review invitation</a></p><p>If you did not expect this invitation, you can ignore this email.</p><p>${senderName}</p>`
      : `<p>${body}</p><p><a href="${escapedUrl}">${event.actionType === "recovery" ? "Reset your password" : event.actionType === "signup" ? "Confirm your account" : "Sign in"}</a></p><p>If you didn't ask for this, you can ignore this email.</p><p>${senderName}</p>`,
  };
}

export function validateStagingSender(from: string) {
  const normalized = from.trim().toLowerCase();
  const address = normalized.match(/<([^<>]+)>$/)?.[1] ?? normalized;
  const at = address.lastIndexOf("@");
  if (!address || at <= 0 || address.slice(at + 1) !== "mail.mylegacyfortress.com" || address.includes(",")) {
    throw new Error("invalid_staging_sender");
  }
  return from.trim();
}

export async function deliverWithResend(event: VerifiedEmailEvent, config: ResendConfig): Promise<DeliveryResult> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs ?? 8000);
  try {
    const message = renderAuthEmail(event);
    const response = await resendFetch({
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `legacy-fortress-auth-hook/${event.eventId}`,
      },
      body: JSON.stringify({ from: config.from, to: [event.recipient], subject: message.subject, text: message.text, html: message.html }),
    }, fetchImpl);
    if (!response.ok) throw new Error(`resend_http_${response.status}`);
    let providerId: string | null = null;
    try {
      const responseBody = (await response.json()) as { id?: unknown };
      providerId = typeof responseBody.id === "string" ? responseBody.id : null;
    } catch {
      providerId = null;
    }
    return { providerId };
  } finally {
    clearTimeout(timeout);
  }
}
