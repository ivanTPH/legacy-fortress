import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { applyDeathReportAction, normalizeDeathReportAction } from "@/lib/estate-lifecycle/service";
import { closeCaseChecks } from "@/lib/identity-verification/service";
import { EstateReleaseError, releaseNominations } from "@/lib/admin/estateRelease";

export async function POST(request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) {
    return NextResponse.json({ ok: false, message: admin.message, issue: admin.issue ?? null }, { status: admin.status });
  }
  const denied = requireAdminCapability(admin.access, "verification:decide");
  if (denied) return NextResponse.json({ ok: false, message: denied.message, capability: denied.capability }, { status: denied.status });

  const body = (await request.json().catch(() => ({}))) as { action?: string; reason?: string };
  const action = normalizeDeathReportAction(body.action);
  if (!action) return NextResponse.json({ ok: false, message: "A valid death report action is required." }, { status: 400 });
  const reason = String(body.reason ?? "").trim();
  if (!reason) return NextResponse.json({ ok: false, message: "A reason is required for estate security actions." }, { status: 400 });
  const { reportId } = await params;
  const report = await applyDeathReportAction(admin.adminClient, {
    reportId,
    action,
    actorUserId: admin.access.user.id,
    actorType: "admin",
    reason,
  });
  // A rejected or closed report no longer needs the reporter's fresh ID photos.
  if (action === "reject" || action === "close") await closeCaseChecks(admin.adminClient, "death_report", [reportId], false).catch(() => null);
  // Death confirmed from a death certificate: nominees see their records (not the Will) and executors named on
  // the Will see it, view only, once their ID is checked (owner, 30 Nov 2026). The Will reaches nominees at probate.
  let release: { released: number; waitingForId: number; notJoined: number } | { refused: string } | null = null;
  if (action === "confirm_death") {
    try {
      release = await releaseNominations(admin.adminClient, { ownerUserId: report.owner_user_id, reviewerUserId: admin.access.user.id, probateCaseId: null });
    } catch (error) {
      release = { refused: error instanceof EstateReleaseError ? error.message : "release_failed" };
    }
    await recordAdminAuditEvent(admin.adminClient, admin.access, {
      category: "admin_approval",
      action: "refused" in release ? "Access on death not released" : "Access on death released",
      result: "refused" in release ? "blocked" : "success",
      resourceType: "verification",
      resourceId: report.id,
      route: "/api/internal/admin/estate-cases/death-reports/[reportId]/actions",
      metadata: { death_report_id: report.id, owner_user_id: report.owner_user_id, stage: "death_confirmed", ...("refused" in release ? { blocked_reason: release.refused } : { released: release.released, waiting_for_id: release.waitingForId, not_joined: release.notJoined }) },
    });
  }
  await recordAdminAuditEvent(admin.adminClient, admin.access, {
    category: "admin_review",
    action: `Estate death report ${action.replace(/_/g, " ")}`,
    result: action.includes("reject") ? "rejected" : "success",
    resourceType: "verification",
    resourceId: report.id,
    resourceLabel: report.status,
    route: "/api/internal/admin/estate-cases/death-reports/[reportId]/actions",
    metadata: {
      death_report_id: report.id,
      owner_user_id: report.owner_user_id,
      action,
      reason_present: true,
    },
  });
  return NextResponse.json({ ok: true, report: { id: report.id, status: report.status }, release });
}
