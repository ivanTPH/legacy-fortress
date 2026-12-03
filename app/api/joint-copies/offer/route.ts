import { NextResponse } from "next/server";
import { requireIdentityApiAccess } from "@/lib/identity-verification/api";
import { siteBase } from "@/lib/admin/supportActions";
import { sendContentFreeNotice } from "@/lib/people/contentFreeNotice";
import { clientAsUser, friendlyRpcError } from "@/lib/suggestions/service";

/**
 * POST { assetId, personId } — the owner sends a joint holder a copy of one joint record (2 Dec 2026).
 * The database checks the record is the owner's and the person is named on it as a joint holder.
 */
export async function POST(request: Request) {
  const access = await requireIdentityApiAccess(request);
  if (!access.ok) return access.response;
  const body = (await request.json().catch(() => ({}))) as { assetId?: string; personId?: string; kind?: string };
  const assetId = String(body.assetId ?? ""); const personId = String(body.personId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(assetId) || !/^[0-9a-f-]{36}$/i.test(personId)) return NextResponse.json({ ok: false, message: "Choose a record and a person." }, { status: 400 });
  // Investments, cards and loans are records (3 Dec 2026); bank accounts, property and business are assets.
  const offered = body.kind === "record"
    ? await clientAsUser(request).rpc("lf_offer_joint_record_copy", { p_record_id: assetId, p_person_id: personId })
    : await clientAsUser(request).rpc("lf_offer_joint_copy", { p_asset_id: assetId, p_person_id: personId });
  if (offered.error || !offered.data) return NextResponse.json({ ok: false, message: friendlyRpcError(offered.error?.message) }, { status: 403 });
  const person = await access.admin.from("contacts").select("linked_user_id").eq("id", personId).eq("owner_user_id", access.user.id).maybeSingle();
  const linked = (person.data as { linked_user_id?: string | null } | null)?.linked_user_id ?? null;
  const emailed = linked ? await sendContentFreeNotice(access.admin, linked, `lf-joint-copy/${offered.data}`, siteBase()).catch(() => false) : false;
  return NextResponse.json({ ok: true, offerId: offered.data, joined: Boolean(linked), emailed });
}
