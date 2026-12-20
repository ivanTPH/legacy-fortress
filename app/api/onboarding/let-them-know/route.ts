import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/admin/access";
import { pickContactIds, sendLetThemKnow } from "@/lib/onboarding/letThemKnow";
import { siteBase } from "@/lib/admin/supportActions";
import { createSupabaseAdminClient, getSupabaseAdminConfigIssue } from "@/lib/supabaseAdmin";

/** End of set-up: a content-free email to the people the owner chose to tell (20 Dec 2026). Never gives access. */
export async function POST(request: Request) {
  const requestUser = await getRequestUser(request);
  if (!requestUser.user) return NextResponse.json({ ok: false, error: requestUser.error }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: getSupabaseAdminConfigIssue() ?? "admin_client_unavailable" }, { status: 503 });
  const body = (await request.json().catch(() => null)) as { contactIds?: unknown } | null;
  const result = await sendLetThemKnow(admin, requestUser.user.id, pickContactIds(body?.contactIds), siteBase());
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
