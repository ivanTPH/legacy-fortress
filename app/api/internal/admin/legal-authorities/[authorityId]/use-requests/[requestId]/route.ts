import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { applyLegalAuthorityAction, LegalAuthorityActionError } from "@/lib/admin/legalAuthorities";
import { AttorneyRequestError, decideUseRequest } from "@/lib/attorney/useRequests";

/**
 * Review team decides an attorney's request to act (2 Dec 2026). Approving also tries to switch the authority on in
 * the same step, so the reviewer isn't asked twice; activation re-checks the ID check, registration and scope.
 */
export async function POST(request: Request, { params }: { params: Promise<{ authorityId: string; requestId: string }> }) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) return NextResponse.json({ ok: false, message: admin.message, issue: admin.issue ?? null }, { status: admin.status });
  const denied = requireAdminCapability(admin.access, "verification:decide");
  if (denied) return NextResponse.json({ ok: false, message: denied.message, capability: denied.capability }, { status: denied.status });
  const body = (await request.json().catch(() => ({}))) as { decision?: string; reason?: string; messageToAttorney?: string };
  const decision = body.decision === "approve" ? "approved" : body.decision === "decline" ? "declined" : null;
  if (!decision) return NextResponse.json({ ok: false, message: "Choose approve or decline." }, { status: 400 });
  const reason = String(body.reason ?? "").trim();
  if (!reason) return NextResponse.json({ ok: false, message: "Add decision notes first." }, { status: 400 });
  const { authorityId, requestId } = await params;
  const route = "/api/internal/admin/legal-authorities/[authorityId]/use-requests/[requestId]";
  try {
    await decideUseRequest(admin.adminClient, { authorityId, requestId, decision, reviewerUserId: admin.access.user.id, note: String(body.messageToAttorney ?? "") });
  } catch (error) {
    if (error instanceof AttorneyRequestError) {
      await recordAdminAuditEvent(admin.adminClient, admin.access, { category: "admin_review", action: `Attorney request ${decision}`, result: "blocked", resourceType: "verification", resourceId: authorityId, route, metadata: { authority_id: authorityId, request_id: requestId, blocked_reason: error.message } });
      return NextResponse.json({ ok: false, message: error.message }, { status: error.status });
    }
    throw error;
  }
  let activation: { ok: true } | { ok: false; message: string } | null = null;
  if (decision === "approved") {
    try {
      await applyLegalAuthorityAction(admin.adminClient, { authorityId, action: "activate", messageToOwner: "", reviewerUserId: admin.access.user.id });
      activation = { ok: true };
    } catch (error) {
      activation = { ok: false, message: error instanceof LegalAuthorityActionError ? error.message : "The authority couldn't be switched on." };
    }
  }
  await recordAdminAuditEvent(admin.adminClient, admin.access, {
    category: decision === "approved" ? "admin_approval" : "admin_review",
    action: `Attorney request ${decision}`,
    result: decision === "approved" ? "success" : "rejected",
    resourceType: "verification",
    resourceId: authorityId,
    route,
    metadata: { authority_id: authorityId, request_id: requestId, reason, activated: activation?.ok ?? false, ...(activation && !activation.ok ? { activation_blocked: activation.message } : {}) },
  });
  return NextResponse.json({ ok: true, decision, activation });
}
