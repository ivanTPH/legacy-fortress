import { NextResponse } from "next/server";
import { requireIdentityApiAccess } from "@/lib/identity-verification/api";
import { bearerToken, readSessionClaims } from "@/lib/auth/deviceTrust";
import { issueRecoveryCodes, recoveryCodesLeft } from "@/lib/auth/recoveryCodes";

const NO_STORE = { "Cache-Control": "no-store" };

/** GET — how many unused recovery codes the signed-in person has (never the codes themselves). */
export async function GET(request: Request) {
  const access = await requireIdentityApiAccess(request, { allowUnverifiedDevice: true });
  if (!access.ok) return access.response;
  const left = await recoveryCodesLeft(access.admin, access.user.id);
  return NextResponse.json({ ok: left !== null, left: left ?? 0 }, { headers: NO_STORE });
}

/**
 * POST — make ten new codes (replacing any earlier ones) and return them once, for printing.
 * Someone with two-step switched on must have used it in this session: a password alone can't make codes.
 */
export async function POST(request: Request) {
  const access = await requireIdentityApiAccess(request, { allowUnverifiedDevice: true });
  if (!access.ok) return access.response;
  const factors = await access.admin.auth.admin.mfa.listFactors({ userId: access.user.id });
  const hasSecondStep = (factors.data?.factors ?? []).some((factor) => factor.status === "verified");
  if (hasSecondStep && readSessionClaims(bearerToken(request)).aal !== "aal2") {
    return NextResponse.json({ ok: false, message: "Sign in again using your second step, then make new codes." }, { status: 403, headers: NO_STORE });
  }
  try {
    const codes = await issueRecoveryCodes(access.admin, access.user.id);
    return NextResponse.json({ ok: true, codes }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: false, message: "Recovery codes aren’t available right now." }, { status: 503, headers: NO_STORE });
  }
}
