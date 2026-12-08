import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { brandForCode } from "@/lib/partners/referrals";

/** GET ?code= — a partner's published look for its welcome and sign-up pages. Public: brand details only. */
export async function GET(request: Request) {
  const admin = createSupabaseAdminClient();
  const code = new URL(request.url).searchParams.get("code");
  const brand = admin ? await brandForCode(admin, code).catch(() => null) : null;
  if (!brand) return NextResponse.json({ ok: false }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ ok: true, brand }, { headers: { "Cache-Control": "public, max-age=300" } });
}
