import { NextResponse } from "next/server";
import { includeTestsFrom, loadAccounts, withoutTests } from "@/lib/admin/testAccounts";
import { loadAdminDashboardSummary, loadAdminFunnel } from "@/lib/admin/dashboardSummary";
import { loadAdminAnalytics, organisationMembers } from "@/lib/admin/analytics";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";

export async function GET(request: Request) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) {
    return NextResponse.json({ ok: false, message: admin.message, issue: admin.issue ?? null }, { status: admin.status });
  }

  const denied = requireAdminCapability(admin.access, "admin.dashboard.read");
  if (denied) {
    return NextResponse.json({ ok: false, message: denied.message, capability: denied.capability }, { status: denied.status });
  }

  // ?part=funnel: the sign-up funnel alone, fetched after the Overview has shown (counts only).
  const url = new URL(request.url);
  const organisationId = /^[0-9a-f-]{36}$/i.test(url.searchParams.get("org") ?? "") ? url.searchParams.get("org") : null;
  if (url.searchParams.get("part") === "funnel") {
    const members = organisationId ? await organisationMembers(admin.adminClient, organisationId).catch(() => new Set<string>()) : null;
    const weeks = [4, 12, 26, 52].includes(Number(url.searchParams.get("weeks"))) ? Number(url.searchParams.get("weeks")) : 12;
    return NextResponse.json({ ok: true, funnel: await loadAdminFunnel(admin.adminClient, { includeTests: includeTestsFrom(request), onlyIds: members, windowWeeks: weeks }) });
  }
  // ?part=analytics: counts across all customers or one partner's members; values only as bands (10+ customers).
  if (url.searchParams.get("part") === "analytics") {
    const accounts = await loadAccounts(admin.adminClient);
    const customers = withoutTests(accounts.all, accounts.testIds, includeTestsFrom(request), (user) => user.id);
    const analytics = await loadAdminAnalytics(admin.adminClient, customers, organisationId).catch(() => null);
    if (!analytics) return NextResponse.json({ ok: false, message: "Analytics could not be loaded. Please try again." }, { status: 503 });
    await recordAdminAuditEvent(admin.adminClient, admin.access, {
      category: "admin_review", action: "Admin analytics opened", result: "success", resourceType: "access_policy",
      resourceLabel: "Admin analytics", route: "/api/internal/admin/dashboard-summary",
      metadata: { organisation_filter: Boolean(organisationId), customers: analytics.scope.customers, values_shown: Boolean(analytics.values) },
    }).catch(() => null);
    return NextResponse.json({ ok: true, analytics });
  }
  const summary = await loadAdminDashboardSummary(admin.adminClient, admin.access, { includeTests: includeTestsFrom(request) });
  await recordAdminAuditEvent(admin.adminClient, admin.access, {
    category: "admin_review",
    action: "Admin dashboard summary opened",
    result: "success",
    resourceType: "access_policy",
    resourceLabel: "Admin dashboard summary",
    route: "/api/internal/admin/dashboard-summary",
    metadata: {
      metric_count: summary.metrics.length,
      unavailable_count: summary.metrics.filter((metric) => !metric.available).length,
    },
  }).catch(() => null);

  return NextResponse.json({ ok: true, summary });
}
