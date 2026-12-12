import { NextResponse } from "next/server";
import { requireIdentityApiAccess } from "@/lib/identity-verification/api";
import { buildMyRecords, renderMyRecordsPdf, type SourceRow } from "@/lib/vault/myRecordsPdf";

export const dynamic = "force-dynamic";

/**
 * GET — a complete PDF of the signed-in owner's own records (owner request, 12 Dec 2026). Only ever the caller's own
 * Vault: every query is filtered to their user ID, never a vault shared with them. Needs a confirmed device, like every
 * other account API. Works while the vault is locked or paused, so a copy is always available. Nothing is stored.
 */
export async function GET(request: Request) {
  const access = await requireIdentityApiAccess(request);
  if (!access.ok) return access.response;
  const { admin, user } = access;
  const own = (table: string, column = "owner_user_id") => admin.from(table).select("*").eq(column, user.id).limit(5000);
  const [assets, records, entries, contacts, documents, attachments, grants, nominations, profile] = await Promise.all([
    own("assets"), own("records"), own("section_entries", "user_id"), own("contacts"),
    admin.from("documents").select("asset_id,file_name,deleted_at").eq("owner_user_id", user.id).limit(10000),
    admin.from("attachments").select("record_id,file_name").eq("owner_user_id", user.id).limit(10000),
    admin.from("account_access_grants").select("contact_id,assigned_role,activation_status,source,ends_at").eq("owner_user_id", user.id).limit(1000),
    admin.from("vault_nominations").select("person_id,status").eq("owner_user_id", user.id).limit(1000),
    admin.from("user_profiles").select("display_name").eq("user_id", user.id).maybeSingle(),
  ]);
  if (assets.error && records.error) return NextResponse.json({ ok: false, error: "records_unavailable" }, { status: 503 });
  const rows = (result: { data: unknown; error: unknown }) => (result.error ? [] : ((result.data ?? []) as SourceRow[]));
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const ownerName = String((profile.data as { display_name?: string } | null)?.display_name ?? meta.full_name ?? meta.name ?? "");
  const data = buildMyRecords({
    ownerName, ownerEmail: String(user.email ?? ""),
    assets: rows(assets), records: rows(records), entries: rows(entries), contacts: rows(contacts),
    documents: rows(documents), attachments: rows(attachments), grants: rows(grants), nominations: rows(nominations),
  });
  const bytes = await renderMyRecordsPdf(data);
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="legacy-fortress-my-records-${day}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
