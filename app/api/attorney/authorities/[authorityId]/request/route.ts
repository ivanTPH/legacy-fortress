import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/admin/access";
import { AttorneyRequestError, submitUseRequest } from "@/lib/attorney/useRequests";
import { createSupabaseAdminClient, getSupabaseAdminConfigIssue } from "@/lib/supabaseAdmin";

/** The attorney asks to act under a Power of Attorney, with evidence of need (2 Dec 2026). */
export async function POST(request: Request, { params }: { params: Promise<{ authorityId: string }> }) {
  const requestUser = await getRequestUser(request);
  if (!requestUser.user) return NextResponse.json({ ok: false, error: requestUser.error }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: getSupabaseAdminConfigIssue() ?? "admin_client_unavailable" }, { status: 503 });
  const { authorityId } = await params;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Add your evidence, for example a doctor's letter." }, { status: 400 });
  try {
    const result = await submitUseRequest(admin, { attorneyUserId: requestUser.user.id, authorityId, statement: String(form?.get("statement") ?? ""), file });
    return NextResponse.json({ ok: true, requestId: result.requestId });
  } catch (error) {
    if (error instanceof AttorneyRequestError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    throw error;
  }
}
