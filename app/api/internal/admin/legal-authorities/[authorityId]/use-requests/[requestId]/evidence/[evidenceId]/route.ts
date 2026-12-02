import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { AttorneyRequestError, createUseEvidenceUrl } from "@/lib/attorney/useRequests";

export async function GET(request: Request, { params }: { params: Promise<{ authorityId: string; requestId: string; evidenceId: string }> }) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) return NextResponse.json({ ok: false, message: admin.message, issue: admin.issue ?? null }, { status: admin.status });
  const denied = requireAdminCapability(admin.access, "verification:review");
  if (denied) return NextResponse.json({ ok: false, message: denied.message, capability: denied.capability }, { status: denied.status });
  const { authorityId, requestId, evidenceId } = await params;
  try {
    const result = await createUseEvidenceUrl(admin.adminClient, { authorityId, requestId, evidenceId });
    await recordAdminAuditEvent(admin.adminClient, admin.access, { category: "admin_review", action: "Attorney evidence viewed", result: "success", resourceType: "document", resourceId: authorityId, resourceLabel: result.fileName, route: "/api/internal/admin/legal-authorities/[authorityId]/use-requests/[requestId]/evidence/[evidenceId]", metadata: { authority_id: authorityId, request_id: requestId, expires_in_seconds: result.expiresInSeconds } });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AttorneyRequestError) return NextResponse.json({ ok: false, message: error.message }, { status: error.status });
    throw error;
  }
}
