import { NextResponse } from "next/server";
import { requireIdentityApiAccess } from "@/lib/identity-verification/api";
import { cleanSuggestedChanges } from "@/lib/suggestions/changeFields";
import { clientAsUser, friendlyRpcError, sendSuggestionEmail } from "@/lib/suggestions/service";

/**
 * POST { assetId, changes, note } — suggest changes to a record's values (2 Dec 2026). The database decides whether
 * the signed-in person may suggest for this record and which details can be suggested; nothing changes until the
 * owner approves.
 */
export async function POST(request: Request) {
  const access = await requireIdentityApiAccess(request);
  if (!access.ok) return access.response;
  const body = (await request.json().catch(() => ({}))) as { assetId?: string; changes?: Record<string, unknown>; note?: string };
  const assetId = String(body.assetId ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(assetId)) return NextResponse.json({ ok: false, message: "Choose a record." }, { status: 400 });
  const changes = cleanSuggestedChanges(body.changes ?? {});
  if (!Object.keys(changes).length) return NextResponse.json({ ok: false, message: "Suggest at least one change." }, { status: 400 });
  const asPerson = clientAsUser(request);
  const targets = await asPerson.rpc("lf_suggestion_targets");
  const target = ((targets.data ?? []) as Array<{ asset_id: string; owner_user_id: string }>).find((row) => row.asset_id === assetId);
  if (targets.error || !target) return NextResponse.json({ ok: false, message: "You can’t suggest changes for this record." }, { status: 403 });
  const created = await asPerson.rpc("lf_create_change_suggestion", { p_asset_id: assetId, p_changes: changes, p_note: String(body.note ?? "").trim().slice(0, 1000) || null });
  if (created.error || !created.data) return NextResponse.json({ ok: false, message: friendlyRpcError(created.error?.message) }, { status: 403 });
  const emailed = await sendSuggestionEmail(access.admin, target.owner_user_id, "review", `lf-suggestion/${created.data}`).catch(() => false);
  return NextResponse.json({ ok: true, suggestionId: created.data, emailed });
}
