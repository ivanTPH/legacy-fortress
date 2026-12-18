import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { includeTestsFrom } from "@/lib/admin/testAccounts";
import { loadRevenueAccounts, loadRevenueMonth, parseMonth } from "@/lib/admin/revenueReport";

const NO_STORE = { "Cache-Control": "private, no-store" };
const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });

/**
 * GET ?month=YYYY-MM[&accounts=1] — the month's plans, revenue and partner rebates (owner, 18 Dec 2026).
 * Money is company-sensitive, so this needs the platform owner level. The account list (emails) is audited.
 */
export async function GET(request: Request) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) return fail(admin.message, admin.status);
  const denied = requireAdminCapability(admin.access, "admin_users:manage");
  if (denied) return fail(denied.message, denied.status);
  const url = new URL(request.url);
  const month = parseMonth(url.searchParams.get("month"));
  if (!month) return fail("Choose a month.");
  const includeTests = includeTestsFrom(request);
  try {
    if (url.searchParams.get("accounts") === "1") {
      const accounts = await loadRevenueAccounts(admin.adminClient, month, includeTests);
      await recordAdminAuditEvent(admin.adminClient, admin.access, {
        category: "admin_review", action: "revenue_accounts_downloaded", result: "success", resourceType: "report", resourceId: month,
        resourceLabel: `Revenue by account, ${month}`, route: "/api/internal/admin/revenue", metadata: { month, rows: accounts.length, includeTests },
      }).catch(() => null);
      return NextResponse.json({ ok: true, month, accounts }, { headers: NO_STORE });
    }
    return NextResponse.json({ ok: true, ...(await loadRevenueMonth(admin.adminClient, month, includeTests)) }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: false, pendingSchema: true, message: "The revenue report isn’t switched on yet on this site (the database change is waiting for approval)." }, { status: 503, headers: NO_STORE });
  }
}
