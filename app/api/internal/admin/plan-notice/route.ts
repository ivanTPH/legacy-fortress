import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { freePlanNoticeStatus, startFreePlanNotice } from "@/lib/billing/freePlanNotice";
import { lapsedVaultCounts } from "@/lib/billing/accessLifecycle";

const NO_STORE = { "Cache-Control": "private, no-store" };
const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });

async function gate(request: Request, write: boolean) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) return { error: fail(admin.message, admin.status) } as const;
  // Starting the notice emails every old free-plan customer, so only the platform owner level may do it.
  const denied = requireAdminCapability(admin.access, write ? "admin_users:manage" : "users:lookup");
  if (denied) return { error: fail(denied.message, denied.status) } as const;
  return { admin } as const;
}

/** GET — counts only: not told yet, notice running, paused now, the end date; and paid vaults that stopped, by stage. */
export async function GET(request: Request) {
  const gated = await gate(request, false);
  if ("error" in gated) return gated.error;
  try {
    const lapsed = await lapsedVaultCounts(gated.admin.adminClient).catch(() => null);
    return NextResponse.json({ ok: true, ...(await freePlanNoticeStatus(gated.admin.adminClient)), lapsed }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: true, pendingSchema: true, notYet: 0, running: 0, ended: 0, endsAt: null }, { headers: NO_STORE });
  }
}

/** POST { confirm: "START", reason } — starts the 30-day notice and sends the emails. Audited. */
export async function POST(request: Request) {
  const gated = await gate(request, true);
  if ("error" in gated) return gated.error;
  const { admin } = gated;
  const body = await request.json().catch(() => ({})) as { confirm?: unknown; reason?: unknown };
  const reason = String(body.reason ?? "").trim().slice(0, 500);
  if (body.confirm !== "START") return fail("Confirm to start the notice.");
  if (!reason) return fail("Give a reason. It is saved to the audit log.");
  const base = new URL(request.url).origin;
  try {
    const result = await startFreePlanNotice(admin.adminClient, base);
    await recordAdminAuditEvent(admin.adminClient, admin.access, {
      category: "admin_review", action: "free_plan_notice_started", result: "success", resourceType: "access_policy", resourceId: "free-plan-notice",
      resourceLabel: "Free plan notice", route: "/api/internal/admin/plan-notice", metadata: { reason, noticed: result.noticed, emailed: result.emailed, endsAt: result.endsAt },
    }).catch(() => null);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch {
    return fail("The notice couldn’t be started. Nothing was sent. Try again.", 503);
  }
}
