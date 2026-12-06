import { NextResponse } from "next/server";
import { includeTestsFrom } from "@/lib/admin/testAccounts";
import { countNewAccounts, lookupUsers } from "@/lib/admin/operations";
import { loadAccounts } from "@/lib/admin/testAccounts";
import { parseSegment, segmentTitle, segmentUserIds } from "@/lib/admin/userSegments";
import { listPartners, organisationMembers } from "@/lib/admin/analytics";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";

export async function GET(request: Request) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) {
    return NextResponse.json({ ok: false, message: admin.message, issue: admin.issue ?? null }, { status: admin.status });
  }
  const denied = requireAdminCapability(admin.access, "users:lookup");
  if (denied) {
    return NextResponse.json({ ok: false, message: denied.message, capability: denied.capability }, { status: denied.status });
  }

  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? "";
  const includeTests = includeTestsFrom(request);
  // ?segment=: the customers behind an Overview chart or tile (who, not what is in their Vault).
  const segment = parseSegment(url.searchParams.get("segment"));
  let segmentIds: string[] | null = null;
  // ?org=: only one partner's members (the Overview's "Viewing" choice).
  const organisationId = /^[0-9a-f-]{36}$/i.test(url.searchParams.get("org") ?? "") ? url.searchParams.get("org") : null;
  let organisationName: string | null = null;
  const weeks = [4, 12, 26, 52].includes(Number(url.searchParams.get("weeks"))) ? Number(url.searchParams.get("weeks")) : 12;
  if (segment) {
    const accounts = await loadAccounts(admin.adminClient);
    const members = organisationId ? await organisationMembers(admin.adminClient, organisationId).catch(() => new Set<string>()) : null;
    if (organisationId) organisationName = (await listPartners(admin.adminClient)).find((item) => item.id === organisationId)?.name ?? "Selected partner";
    const customers = accounts.all.filter((user) => (includeTests || !accounts.testIds.has(user.id)) && (!members || members.has(user.id)));
    segmentIds = await segmentUserIds(admin.adminClient, segment, customers, Date.now(), weeks).catch(() => null);
    if (!segmentIds) return NextResponse.json({ ok: false, message: "That list could not be loaded. Please try again." }, { status: 503 });
  }
  const users = await lookupUsers(admin.adminClient, query, includeTests, segmentIds);
  const newThisWeek = query.trim() || segment ? null : await countNewAccounts(admin.adminClient, 7, Date.now(), includeTests);
  await recordAdminAuditEvent(admin.adminClient, admin.access, {
    category: "admin_review",
    action: "Admin user lookup",
    result: "success",
    resourceType: "access_policy",
    resourceId: null,
    resourceLabel: "User lookup",
    route: "/api/internal/admin/users",
    metadata: { query_present: Boolean(query.trim()), segment: segment ?? null, result_count: users.length, include_tests: includeTests },
  });
  return NextResponse.json({ ok: true, users, newThisWeek, segment: segment ? { key: segment, title: `${segmentTitle(segment, weeks)}${organisationName ? ` · ${organisationName}` : ""}`, total: segmentIds?.length ?? 0 } : null });
}
