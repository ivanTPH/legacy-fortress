import { NextResponse } from "next/server";
import { sessionIsTrusted } from "@/lib/auth/deviceTrust";
import { getRequestUser } from "@/lib/admin/access";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { checkWishesAgainstWill } from "@/lib/wishes/willCheck";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
const NO_STORE = { "Cache-Control": "private, no-store" };

/** POST — check the signed-in owner's gifts to charity and pet carers against their own Will. */
export async function POST(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ ok: false, error: "sign_in_required" }, { status: 401, headers: NO_STORE });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503, headers: NO_STORE });
  if (!(await sessionIsTrusted(admin, request, user.id))) return NextResponse.json({ ok: false, error: "device_not_verified" }, { status: 403, headers: NO_STORE });
  try {
    const outcome = await checkWishesAgainstWill(admin, user.id);
    return NextResponse.json({ ok: true, ...outcome }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
}
