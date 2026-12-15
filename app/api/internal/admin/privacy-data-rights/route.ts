import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";

/**
 * Owners' requests about their data and account (owner decision, 15 Dec 2026): "close my account", "a copy of my
 * data", corrections and objections, made from Settings or the paused-vault screen. Staff see the request type, status,
 * dates and the account's email address (needed to check it's them and reply), never anything in the Vault.
 * Every change of status is audited with a reason. Closing or deleting an account is not done from here: this screen
 * records the decision; deletion is a separate, confirmed step.
 */
const NO_STORE = { "Cache-Control": "no-store" };
const OPEN = ["received", "identity_verification_required", "validated", "in_progress", "awaiting_information", "partially_fulfilled"];
const NEXT: Record<string, string[]> = {
  received: ["identity_verification_required", "in_progress", "rejected", "cancelled"],
  identity_verification_required: ["validated", "rejected", "cancelled"],
  validated: ["in_progress", "fulfilled", "rejected"],
  in_progress: ["awaiting_information", "fulfilled", "partially_fulfilled", "rejected"],
  awaiting_information: ["in_progress", "cancelled"],
  partially_fulfilled: ["in_progress", "fulfilled"],
};
const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });

async function gate(request: Request, manage: boolean) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) return { error: NextResponse.json({ ok: false, message: admin.message, issue: admin.issue ?? null }, { status: admin.status }) };
  const denied = requireAdminCapability(admin.access, manage ? "privacy.case.manage" : "privacy.case.review");
  if (denied) return { error: NextResponse.json({ ok: false, message: denied.message, capability: denied.capability }, { status: denied.status }) };
  return { admin };
}

/** GET ?show=open|all — newest first, with the email of the account it's about. */
export async function GET(request: Request) {
  const gated = await gate(request, false);
  if ("error" in gated) return gated.error;
  const { admin } = gated;
  const show = new URL(request.url).searchParams.get("show") === "all" ? "all" : "open";
  let query = admin.adminClient.from("privacy_data_rights_cases")
    .select("id,subject_user_id,request_type,status,identity_verification_status,due_at,created_at,updated_at,closed_at,outcome,scope")
    .order("created_at", { ascending: false }).limit(200);
  if (show === "open") query = query.in("status", OPEN);
  const { data, error } = await query;
  if (error) return fail("Requests couldn't be loaded.", 500);
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const emails = new Map<string, string>();
  for (const id of new Set(rows.map((row) => String(row.subject_user_id)))) {
    const user = await admin.adminClient.auth.admin.getUserById(id).catch(() => null);
    emails.set(id, String(user?.data?.user?.email ?? ""));
  }
  const counts = await admin.adminClient.from("privacy_data_rights_cases").select("status,due_at").in("status", OPEN).limit(5000);
  const openRows = (counts.data ?? []) as Array<{ status: string; due_at: string | null }>;
  const now = Date.now();
  return NextResponse.json({
    ok: true,
    show,
    counts: {
      open: openRows.length,
      overdue: openRows.filter((row) => row.due_at && Date.parse(row.due_at) < now).length,
      checkingId: openRows.filter((row) => row.status === "identity_verification_required").length,
    },
    cases: rows.map((row) => ({
      id: row.id, requestType: row.request_type, status: row.status, identity: row.identity_verification_status,
      dueAt: row.due_at, createdAt: row.created_at, closedAt: row.closed_at, outcome: row.outcome,
      fromPausedVault: (row.scope as { reason?: string } | null)?.reason === "vault_paused",
      overdue: !row.closed_at && Boolean(row.due_at) && Date.parse(String(row.due_at)) < now,
      email: emails.get(String(row.subject_user_id)) ?? "",
      next: NEXT[String(row.status)] ?? [],
    })),
  }, { headers: NO_STORE });
}

/** POST { id, status, reason } — moves a request to its next status. Audited. */
export async function POST(request: Request) {
  const gated = await gate(request, true);
  if ("error" in gated) return gated.error;
  const { admin } = gated;
  const body = await request.json().catch(() => ({})) as { id?: unknown; status?: unknown; reason?: unknown };
  const id = String(body.id ?? "");
  const status = String(body.status ?? "");
  const reason = String(body.reason ?? "").trim().slice(0, 500);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("Choose a request.");
  if (!reason) return fail("Give a reason. It is saved to the audit log.");
  const current = await admin.adminClient.from("privacy_data_rights_cases").select("status,request_type").eq("id", id).maybeSingle();
  if (current.error || !current.data) return fail("That request wasn't found.", 404);
  const from = String((current.data as { status: string }).status);
  if (!(NEXT[from] ?? []).includes(status)) return fail("That step isn't available for this request now.", 409);
  const closing = ["fulfilled", "rejected", "cancelled", "closed"].includes(status);
  const now = new Date().toISOString();
  const update = await admin.adminClient.from("privacy_data_rights_cases").update({
    status, updated_at: now, assigned_admin_user_id: admin.access.user.id,
    ...(status === "validated" ? { identity_verification_status: "verified" } : {}),
    ...(status === "identity_verification_required" ? { identity_verification_status: "required" } : {}),
    ...(closing ? { closed_at: now, outcome: status, decision: reason } : {}),
  }).eq("id", id).eq("status", from);
  if (update.error) return fail("That change couldn't be saved. Try again.", 503);
  await recordAdminAuditEvent(admin.adminClient, admin.access, {
    category: "admin_review", action: "privacy_request_status_changed", result: "success", resourceType: "privacy_case", resourceId: id,
    resourceLabel: "Account request", route: "/api/internal/admin/privacy-data-rights",
    metadata: { from, to: status, requestType: (current.data as { request_type: string }).request_type, reason },
  }).catch(() => null);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
