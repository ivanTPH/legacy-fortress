import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/admin/access";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { brandForUser, PARTNER_COOKIE, recordReferral } from "@/lib/partners/referrals";
import { inheritPartnerFromInviter } from "@/lib/partners/inheritPartner";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * POST — for the signed-in person: records a partner link they arrived by (from the cookie), or else the partner of
 * the Vault that invited them, then returns the
 * partner look to show them, if any. The cookie is cleared once used.
 */
export async function POST(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: true, brand: null }, { headers: NO_STORE });
  const cookie = request.headers.get("cookie") ?? "";
  const code = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${PARTNER_COOKIE}=`))?.slice(PARTNER_COOKIE.length + 1);
  if (code) await recordReferral(admin, user.id, decodeURIComponent(code)).catch(() => null);
  // Invited people inherit the partner of the Vault that invited them (owner, 17 Dec 2026). A partner link, above, wins.
  else await inheritPartnerFromInviter(admin, user.id).catch(() => null);
  const brand = await brandForUser(admin, user.id).catch(() => null);
  const response = NextResponse.json({ ok: true, brand }, { headers: NO_STORE });
  if (code) response.cookies.set(PARTNER_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}
