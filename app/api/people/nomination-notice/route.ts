import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/admin/access";
import { sendNominationNotice } from "@/lib/people/nominationNotice";
import { siteBase } from "@/lib/admin/supportActions";
import { createSupabaseAdminClient, getSupabaseAdminConfigIssue } from "@/lib/supabaseAdmin";

/** After the owner nominates someone and chooses to tell them: a content-free email to that person (30 Nov 2026). */
export async function POST(request: Request) {
  const requestUser = await getRequestUser(request);
  if (!requestUser.user) return NextResponse.json({ ok: false, error: requestUser.error }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: getSupabaseAdminConfigIssue() ?? "admin_client_unavailable" }, { status: 503 });
  const body = (await request.json().catch(() => null)) as { nominationId?: string } | null;
  const nominationId = String(body?.nominationId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(nominationId)) return NextResponse.json({ ok: false, error: "We couldn't find that nomination." }, { status: 400 });
  const result = await sendNominationNotice(admin, requestUser.user.id, nominationId, siteBase());
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
