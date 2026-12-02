import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/admin/access";
import { AttorneyRequestError, objectToUseRequest } from "@/lib/attorney/useRequests";
import { createSupabaseAdminClient, getSupabaseAdminConfigIssue } from "@/lib/supabaseAdmin";

/** The owner says they can still manage: the attorney's request can't be approved (2 Dec 2026). */
export async function POST(request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  const requestUser = await getRequestUser(request);
  if (!requestUser.user) return NextResponse.json({ ok: false, error: requestUser.error }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: getSupabaseAdminConfigIssue() ?? "admin_client_unavailable" }, { status: 503 });
  const { requestId } = await params;
  try {
    await objectToUseRequest(admin, { ownerUserId: requestUser.user.id, requestId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AttorneyRequestError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    throw error;
  }
}
