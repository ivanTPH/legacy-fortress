import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";

/** A tracked offer link (owner, 6 Dec 2026): counts the click (never who) and goes to the provider. */
export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const safe = String(token ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const admin = createSupabaseAdminClient();
  const res = admin && safe.length >= 16 ? await admin.rpc("lf_offer_count_click", { p_token: safe }) : null;
  const target = typeof res?.data === "string" && res.data.startsWith("https://") ? res.data : null;
  if (!target) return new Response(null, { status: 302, headers: { location: "/offers/ended", "cache-control": "no-store" } });
  return NextResponse.redirect(target, { status: 302, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
