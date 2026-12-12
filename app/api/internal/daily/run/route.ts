import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { runSummaryEmails, verifySchedulerRequest } from "@/lib/summaryEmail/service";
import { sweepExpiredIdentityEvidence } from "@/lib/identity-verification/evidenceSweep";
import { purgeRecentlyDeleted } from "@/lib/records/recentlyDeleted";
import { alertStaffForAllWaiting } from "@/lib/admin/staffAlerts";
import { closeOldTestIdChecks } from "@/lib/admin/testIdChecks";
import { runAccessReminders, runEstateNotices } from "@/lib/billing/accessLifecycle";
import { appBaseUrl } from "@/lib/summaryEmail/service";

export const dynamic = "force-dynamic";

/** POST — daily jobs (signed scheduler request): delete expired ID evidence, empty Recently deleted after 30 days, send due summary emails, payment reminders and after-death notices. Counts only. */
export async function POST(request: Request) {
  if (!verifySchedulerRequest(request)) return NextResponse.json({ ok: false }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: "admin_client_unavailable" }, { status: 503 });
  const evidence = await sweepExpiredIdentityEvidence(admin);
  const recentlyDeleted = await purgeRecentlyDeleted(admin);
  const summaries = await runSummaryEmails(admin);
  // TEST only: close ID checks left waiting by release checks, keeping the newest two to review (25 Nov 2026).
  const testIdChecks = await closeOldTestIdChecks(admin);
  // Staff reminder for anything still waiting for a person (23 Nov 2026); counts only, never blocks the run.
  const staff = (await alertStaffForAllWaiting(admin)).map((item) => ({ kind: item.kind, sent: item.sent, skipped: item.skipped ?? null }));
  // Payment reminders and after-death notices (12 Dec 2026); counts only, never block the run.
  const accessReminders = await runAccessReminders(admin, appBaseUrl()).catch(() => ({ ok: false, sent: 0 }));
  const estateNotices = await runEstateNotices(admin, appBaseUrl()).catch(() => ({ ok: false, sent: 0, dueForDeletion: 0 }));
  const ok = evidence.ok && recentlyDeleted.ok && summaries.ok;
  return NextResponse.json({ ok, evidence, recentlyDeleted, summaries, testIdChecks, staff, accessReminders, estateNotices }, { status: ok ? 200 : 503 });
}
