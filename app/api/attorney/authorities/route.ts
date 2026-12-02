import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/admin/access";
import { listAttorneyAuthorities } from "@/lib/attorney/useRequests";
import { createSupabaseAdminClient, getSupabaseAdminConfigIssue } from "@/lib/supabaseAdmin";

/** Powers of Attorney that name the signed-in person (2 Dec 2026). No records, only the authority's state. */
export async function GET(request: Request) {
  const requestUser = await getRequestUser(request);
  if (!requestUser.user) return NextResponse.json({ ok: false, error: requestUser.error }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: getSupabaseAdminConfigIssue() ?? "admin_client_unavailable" }, { status: 503 });
  const authorities = await listAttorneyAuthorities(admin, requestUser.user.id);
  return NextResponse.json({ ok: true, authorities }, { headers: { "Cache-Control": "no-store" } });
}
