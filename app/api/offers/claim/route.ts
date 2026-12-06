import { NextResponse } from "next/server";

// Relative redirects: behind the hosting proxy request.url carries the internal address, not the public one.
const seeOther = (path: string) => new Response(null, { status: 303, headers: { location: path, "cache-control": "no-store" } });
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";

/**
 * "Get my offer code" (owner, 6 Dec 2026): counts a claim (never who). Works as a plain form, so it also works
 * before the page's scripts have loaded on a slow phone; then shows the code page.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const isForm = (request.headers.get("content-type") ?? "").includes("form");
  const body = isForm ? Object.fromEntries(await request.formData().catch(() => new FormData())) : ((await request.json().catch(() => ({}))) as Record<string, unknown>);
  const token = String(body.token ?? url.searchParams.get("token") ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const admin = createSupabaseAdminClient();
  const row = admin && token.length >= 16
    ? (await admin.from("admin_offer_campaigns").select("offer_code,status").eq("page_token", token).maybeSingle()).data as { offer_code: string | null; status: string } | null
    : null;
  if (!admin || !row || row.status !== "sent") {
    return isForm ? seeOther("/offers/ended") : NextResponse.json({ ok: false }, { status: 404 });
  }
  await admin.rpc("lf_offer_count_page", { p_token: token, p_kind: "claim" });
  if (isForm) return seeOther(`/offers/${token}/code`);
  return NextResponse.json({ ok: true, code: row.offer_code }, { headers: { "cache-control": "no-store" } });
}
