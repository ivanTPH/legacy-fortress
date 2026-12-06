import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";

/** "Get my offer code" (owner, 6 Dec 2026): counts a claim (never who) and returns the campaign's code. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const token = String(body.token ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const admin = createSupabaseAdminClient();
  if (!admin || token.length < 16) return NextResponse.json({ ok: false }, { status: 404 });
  const campaign = await admin.from("admin_offer_campaigns").select("offer_code,status").eq("page_token", token).maybeSingle();
  const row = campaign.data as { offer_code: string | null; status: string } | null;
  if (!row || row.status !== "sent") return NextResponse.json({ ok: false }, { status: 404 });
  await admin.rpc("lf_offer_count_page", { p_token: token, p_kind: "claim" });
  return NextResponse.json({ ok: true, code: row.offer_code }, { headers: { "cache-control": "no-store" } });
}
