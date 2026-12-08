import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { activeCode, PARTNER_COOKIE } from "@/lib/partners/referrals";

export const dynamic = "force-dynamic";

/**
 * A partner's link, e.g. /p/coop (owner, 8 Dec 2026). Remembers the partner in a first-party cookie for 90 days and
 * opens the partner's welcome page. Nothing about the visitor is stored until they sign in.
 */
export async function GET(_request: Request, context: { params: Promise<{ code: string }> }) {
  const { code: raw } = await context.params;
  const admin = createSupabaseAdminClient();
  const code = admin ? await activeCode(admin, raw).catch(() => null) : null;
  if (!code) return new NextResponse(null, { status: 307, headers: { Location: "/" } });
  const response = new NextResponse(null, { status: 307, headers: { Location: `/join/${code.code}` } });
  response.cookies.set(PARTNER_COOKIE, code.code, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 90 });
  return response;
}
