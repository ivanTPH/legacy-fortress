import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Attorneys asking for access with evidence of need (owner, 30 Nov and 2 Dec 2026). Server only: the client passed
 * in is the service-role client, and every function re-checks that the signed-in attorney is the person named.
 *
 * An attorney whose Power of Attorney is "only if I lack capacity" sends a short statement and evidence (for
 * example a doctor's letter). The review team decides; the owner is told at once and can object. Approving is
 * what lets the review team switch the authority on, and lf_activate_legal_authority re-checks it: view only,
 * the areas in the authority, never the Will.
 */
export const AUTHORITY_EVIDENCE_BUCKET = "estate-administration-evidence";
const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const MAX_BYTES = 15 * 1024 * 1024;

export class AttorneyRequestError extends Error {
  status: number;
  constructor(message: string, status = 409) { super(message); this.name = "AttorneyRequestError"; this.status = status; }
}

export type AttorneyAuthority = {
  id: string;
  ownerName: string;
  authorityType: string;
  usableWhen: "with_consent" | "lacks_capacity_only";
  status: string;
  active: boolean;
  latestRequest: { id: string; status: string; createdAt: string; reviewNote: string | null } | null;
  canRequest: boolean;
};

const TYPE_LABEL: Record<string, string> = {
  lpa_property_finance: "Lasting Power of Attorney (property and financial affairs)",
  lpa_health_welfare: "Lasting Power of Attorney (health and welfare)",
  enduring_poa: "Enduring Power of Attorney",
  general_poa: "General Power of Attorney",
  other: "Power of Attorney",
};
export const authorityTypeLabel = (type: string) => TYPE_LABEL[type] ?? "Power of Attorney";

/** Authorities that name the signed-in person as attorney. Nothing about the owner's records. */
export async function listAttorneyAuthorities(admin: SupabaseClient, attorneyUserId: string): Promise<AttorneyAuthority[]> {
  const people = await admin.from("contacts").select("id,owner_user_id").eq("linked_user_id", attorneyUserId);
  const personIds = (people.data ?? []).map((row) => row.id as string);
  if (!personIds.length) return [];
  const authorities = await admin.from("legal_authorities")
    .select("id,owner_user_id,person_id,authority_type,usable_when,status,activated_at")
    .in("person_id", personIds).in("status", ["pending_check", "confirmed", "needs_attention"]).order("created_at", { ascending: false });
  const rows = (authorities.data ?? []) as Array<{ id: string; owner_user_id: string; person_id: string; authority_type: string; usable_when: "with_consent" | "lacks_capacity_only"; status: string; activated_at: string | null }>;
  if (!rows.length) return [];
  const [profiles, requests] = await Promise.all([
    admin.from("user_profiles").select("user_id,display_name").in("user_id", [...new Set(rows.map((row) => row.owner_user_id))]),
    admin.from("legal_authority_use_requests").select("id,authority_id,status,created_at,review_note").eq("attorney_user_id", attorneyUserId)
      .in("authority_id", rows.map((row) => row.id)).order("created_at", { ascending: false }),
  ]);
  const names = new Map((profiles.data ?? []).map((row) => [row.user_id as string, String(row.display_name ?? "").trim()]));
  const latest = new Map<string, { id: string; status: string; createdAt: string; reviewNote: string | null }>();
  for (const row of (requests.data ?? []) as Array<{ id: string; authority_id: string; status: string; created_at: string; review_note: string | null }>) {
    if (!latest.has(row.authority_id)) latest.set(row.authority_id, { id: row.id, status: row.status, createdAt: row.created_at, reviewNote: row.review_note });
  }
  return rows.map((row) => {
    const request = latest.get(row.id) ?? null;
    return {
      id: row.id,
      ownerName: names.get(row.owner_user_id) || "The Vault owner",
      authorityType: row.authority_type,
      usableWhen: row.usable_when,
      status: row.status,
      active: Boolean(row.activated_at),
      latestRequest: request,
      canRequest: row.status === "confirmed" && !row.activated_at && row.usable_when === "lacks_capacity_only" && request?.status !== "submitted" && request?.status !== "approved",
    };
  });
}

export function validateEvidenceFile(file: File) {
  if (!ALLOWED_TYPES.includes(file.type)) throw new AttorneyRequestError("Choose a PDF or a photo (JPEG or PNG).", 400);
  if (file.size <= 0 || file.size > MAX_BYTES) throw new AttorneyRequestError("The file must be under 15 MB.", 400);
}

/** The attorney asks to act, with evidence. Re-checks that they are the named attorney and the authority can take it. */
export async function submitUseRequest(admin: SupabaseClient, input: { attorneyUserId: string; authorityId: string; statement: string; file: File }) {
  const statement = input.statement.trim().slice(0, 1000);
  if (!statement) throw new AttorneyRequestError("Say briefly why access is needed now.", 400);
  validateEvidenceFile(input.file);
  const authority = await admin.from("legal_authorities").select("id,owner_user_id,person_id,usable_when,status,activated_at")
    .eq("id", input.authorityId).maybeSingle();
  const row = authority.data as { id: string; owner_user_id: string; person_id: string; usable_when: string; status: string; activated_at: string | null } | null;
  if (!row) throw new AttorneyRequestError("We couldn't find that Power of Attorney.", 404);
  const person = await admin.from("contacts").select("linked_user_id").eq("id", row.person_id).eq("owner_user_id", row.owner_user_id).maybeSingle();
  if ((person.data as { linked_user_id?: string | null } | null)?.linked_user_id !== input.attorneyUserId) {
    throw new AttorneyRequestError("We couldn't find that Power of Attorney.", 404);
  }
  if (row.status !== "confirmed") throw new AttorneyRequestError("Our team hasn't finished checking this Power of Attorney yet.");
  if (row.activated_at) throw new AttorneyRequestError("This Power of Attorney is already in effect.");
  if (row.usable_when !== "lacks_capacity_only") throw new AttorneyRequestError("This Power of Attorney is used with the owner's agreement, so no evidence is needed.");

  const created = await admin.from("legal_authority_use_requests")
    .insert({ authority_id: row.id, owner_user_id: row.owner_user_id, attorney_user_id: input.attorneyUserId, statement })
    .select("id").single();
  if (created.error || !created.data) {
    if (/one_open|duplicate/i.test(created.error?.message ?? "")) throw new AttorneyRequestError("You already have a request waiting for our team.");
    throw new AttorneyRequestError("We couldn't send your request. Please try again.", 500);
  }
  const requestId = (created.data as { id: string }).id;
  const buffer = Buffer.from(await input.file.arrayBuffer());
  const safeName = String(input.file.name || "evidence").replace(/[/\\?%*:|"<>]/g, "-").replace(/\s+/g, " ").trim().slice(0, 140) || "evidence";
  const path = `users/${input.attorneyUserId}/authority-use/${requestId}/${Date.now()}-${safeName}`;
  const upload = await admin.storage.from(AUTHORITY_EVIDENCE_BUCKET).upload(path, buffer, { contentType: input.file.type, upsert: false });
  const evidence = upload.error ? { error: upload.error } : await admin.from("legal_authority_use_evidence").insert({
    request_id: requestId, uploaded_by_user_id: input.attorneyUserId, storage_bucket: AUTHORITY_EVIDENCE_BUCKET, storage_path: path,
    file_name: safeName, mime_type: input.file.type, size_bytes: input.file.size, sha256_hash: crypto.createHash("sha256").update(buffer).digest("hex"),
  });
  if (evidence.error) {
    // No request without its evidence.
    if (!upload.error) await admin.storage.from(AUTHORITY_EVIDENCE_BUCKET).remove([path]);
    await admin.from("legal_authority_use_requests").delete().eq("id", requestId);
    throw new AttorneyRequestError("We couldn't upload your evidence. Please try again.", 500);
  }
  return { requestId };
}

/** The owner says they can still manage: the request can no longer be approved. */
export async function objectToUseRequest(admin: SupabaseClient, input: { ownerUserId: string; requestId: string }) {
  const update = await admin.from("legal_authority_use_requests")
    .update({ status: "objected", owner_objected_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", input.requestId).eq("owner_user_id", input.ownerUserId).eq("status", "submitted").select("id");
  if (update.error) throw new AttorneyRequestError("We couldn't record that. Please try again.", 500);
  if (!update.data?.length) throw new AttorneyRequestError("This request has already been answered. If access is in effect, withdraw the Power of Attorney in Vault access.");
}

/** Review team decision. Approving doesn't open anything by itself; activation re-checks everything. */
export async function decideUseRequest(admin: SupabaseClient, input: { authorityId: string; requestId: string; decision: "approved" | "declined"; reviewerUserId: string; note: string }) {
  const update = await admin.from("legal_authority_use_requests")
    .update({ status: input.decision, reviewed_by: input.reviewerUserId, reviewed_at: new Date().toISOString(), review_note: input.note.trim().slice(0, 500) || null, updated_at: new Date().toISOString() })
    .eq("id", input.requestId).eq("authority_id", input.authorityId).eq("status", "submitted").select("id");
  if (update.error) throw new AttorneyRequestError(update.error.message, 500);
  if (!update.data?.length) throw new AttorneyRequestError("This request isn't waiting for a decision (the owner may have objected). Refresh and try again.");
}

export async function createUseEvidenceUrl(admin: SupabaseClient, input: { authorityId: string; requestId: string; evidenceId: string }) {
  const request = await admin.from("legal_authority_use_requests").select("id").eq("id", input.requestId).eq("authority_id", input.authorityId).maybeSingle();
  if (!request.data) throw new AttorneyRequestError("Not found.", 404);
  const evidence = await admin.from("legal_authority_use_evidence").select("storage_bucket,storage_path,file_name").eq("id", input.evidenceId).eq("request_id", input.requestId).maybeSingle();
  const row = evidence.data as { storage_bucket: string; storage_path: string; file_name: string } | null;
  if (!row) throw new AttorneyRequestError("Not found.", 404);
  const signed = await admin.storage.from(row.storage_bucket).createSignedUrl(row.storage_path, 60);
  if (signed.error || !signed.data?.signedUrl) throw new AttorneyRequestError("We couldn't open the file.", 500);
  return { fileName: row.file_name, signedUrl: signed.data.signedUrl, expiresInSeconds: 60 };
}

export type UseRequestForReview = { id: string; status: string; statement: string; createdAt: string; ownerObjectedAt: string | null; reviewNote: string | null; evidence: Array<{ id: string; fileName: string }> };

export async function loadUseRequestsForReview(admin: SupabaseClient, authorityIds: string[]): Promise<Map<string, UseRequestForReview[]>> {
  const map = new Map<string, UseRequestForReview[]>();
  if (!authorityIds.length) return map;
  const requests = await admin.from("legal_authority_use_requests").select("id,authority_id,status,statement,created_at,owner_objected_at,review_note")
    .in("authority_id", authorityIds).order("created_at", { ascending: false });
  const rows = (requests.data ?? []) as Array<{ id: string; authority_id: string; status: string; statement: string; created_at: string; owner_objected_at: string | null; review_note: string | null }>;
  const evidence = rows.length ? await admin.from("legal_authority_use_evidence").select("id,request_id,file_name").in("request_id", rows.map((row) => row.id)) : { data: [] };
  for (const row of rows) {
    const list = map.get(row.authority_id) ?? [];
    list.push({ id: row.id, status: row.status, statement: row.statement, createdAt: row.created_at, ownerObjectedAt: row.owner_objected_at, reviewNote: row.review_note,
      evidence: ((evidence.data ?? []) as Array<{ id: string; request_id: string; file_name: string }>).filter((item) => item.request_id === row.id).map((item) => ({ id: item.id, fileName: item.file_name })) });
    map.set(row.authority_id, list);
  }
  return map;
}
