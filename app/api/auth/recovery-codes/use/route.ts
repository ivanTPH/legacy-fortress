import { NextResponse } from "next/server";
import { requireIdentityApiAccess } from "@/lib/identity-verification/api";
import { redeemRecoveryCode } from "@/lib/auth/recoveryCodes";
import { sendRecoveryUsedNotice } from "@/lib/auth/recoveryNotice";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * POST { code } — after their password, someone who can't use their second step types a recovery code.
 * A correct code is used up and their two-step methods are removed, so they can set them up again.
 * They're emailed straight away, without any details, in case it wasn't them.
 */
export async function POST(request: Request) {
  const access = await requireIdentityApiAccess(request, { allowUnverifiedDevice: true });
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => ({})) as { code?: unknown };
  const code = typeof body.code === "string" ? body.code.slice(0, 40) : "";
  if (!code.trim()) return NextResponse.json({ ok: false, message: "Type one of your recovery codes." }, { status: 400, headers: NO_STORE });
  const result = await redeemRecoveryCode(access.admin, access.user.id, code);
  if (!result.ok) {
    const message = result.reason === "locked" ? "Too many wrong codes. Please wait an hour and try again, or contact support."
      : result.reason === "wrong" ? "That code isn’t right, or it has already been used."
      : "Recovery isn’t available right now. Please try again shortly.";
    return NextResponse.json({ ok: false, message }, { status: result.reason === "unavailable" ? 503 : result.reason === "locked" ? 429 : 400, headers: NO_STORE });
  }
  await sendRecoveryUsedNotice(access.admin, access.user.id, new URL(request.url).origin).catch(() => false);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
