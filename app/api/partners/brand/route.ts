import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { brandForWelcomePage } from "@/lib/partners/referrals";

/**
 * GET ?code=&preview= — a partner's published look for its welcome and sign-up pages. Public: brand details only.
 * A partner kept behind a preview code (owner, 22 Dec 2026) answers { locked: true } until the right code is given.
 */
export async function GET(request: Request) {
  const admin = createSupabaseAdminClient();
  const params = new URL(request.url).searchParams;
  const result = admin ? await brandForWelcomePage(admin, params.get("code"), params.get("preview")).catch(() => ({ brand: null, locked: false })) : { brand: null, locked: false };
  if (result.locked) return NextResponse.json({ ok: false, locked: true }, { status: 403, headers: { "Cache-Control": "no-store" } });
  if (!result.brand) return NextResponse.json({ ok: false }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ ok: true, brand: result.brand }, { headers: { "Cache-Control": "no-store" } });
}
