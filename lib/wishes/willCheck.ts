import type { SupabaseClient } from "@supabase/supabase-js";
import { readDocumentText, EXTRACTION_LIMITS } from "../documents/extraction/readDocumentText";
import { normaliseWillText, willMentionsCharity, willMentionsPerson } from "./willMatch";
import { findCharityGifts, type WillGiftSuggestion } from "./willGifts";

export { normaliseWillText };

/**
 * Checks the owner's Will for each gift to charity and each pet carer (owner, 8 Dec 2026). The Will's text is read
 * in memory only and never stored; each record keeps just "found" or "not found" and the date checked.
 */
export type WillCheckOutcome = { checked: number; found: number; notFound: number; noWill: boolean; unreadable: boolean };

export async function checkWishesAgainstText(admin: SupabaseClient, ownerUserId: string, text: string): Promise<Omit<WillCheckOutcome, "noWill" | "unreadable">> {
  const records = await admin.from("assets").select("id,category_key,title,metadata_json")
    .eq("owner_user_id", ownerUserId).eq("section_key", "personal").in("category_key", ["charity-gifts", "pets"]).is("deleted_at", null).limit(500);
  if (records.error) throw new Error("wishes_unavailable");
  let found = 0; let notFound = 0;
  const now = new Date().toISOString();
  for (const row of records.data ?? []) {
    const metadata = (row.metadata_json ?? {}) as Record<string, unknown>;
    let mentioned: boolean | null = null;
    if (row.category_key === "charity-gifts") mentioned = willMentionsCharity(text, String(metadata.charity_name ?? row.title ?? ""), String(metadata.charity_number ?? ""));
    else {
      const carer = String(metadata.carer_person_id_name ?? "");
      mentioned = carer ? willMentionsPerson(text, carer) : null;
    }
    if (mentioned === null) continue;
    if (mentioned) found += 1; else notFound += 1;
    await admin.from("assets").update({ metadata_json: { ...metadata, will_check: mentioned ? "found" : "not_found", will_checked_at: now } }).eq("id", row.id).eq("owner_user_id", ownerUserId);
  }
  return { checked: found + notFound, found, notFound };
}

/** The owner's Will text (newest Will records first, up to three), read in memory only. */
async function readWillText(admin: SupabaseClient, ownerUserId: string, raw: boolean) {
  const wills = await admin.from("records").select("id,updated_at").eq("owner_user_id", ownerUserId).eq("section_key", "legal").eq("category_key", "wills").is("archived_at", null).order("updated_at", { ascending: false }).limit(3);
  if (wills.error) throw new Error("wills_unavailable");
  const ids = (wills.data ?? []).map((row) => row.id);
  if (!ids.length) return { text: "", noWill: true, unreadable: false };
  const files = await admin.from("attachments").select("id,storage_bucket,storage_path,size_bytes,record_id").eq("owner_user_id", ownerUserId).in("record_id", ids).limit(6);
  if (files.error) throw new Error("wills_unavailable");
  let text = "";
  for (const file of files.data ?? []) {
    if (Number(file.size_bytes ?? 0) > EXTRACTION_LIMITS.maxBytes) continue;
    const download = await admin.storage.from(file.storage_bucket || "vault-docs").download(file.storage_path);
    if (download.error || !download.data) continue;
    const bytes = new Uint8Array(await download.data.arrayBuffer());
    const read = await readDocumentText(bytes);
    bytes.fill(0);
    if (read.ok) text += raw ? `${read.pages.map((page) => page.text).join("\n")}\n` : normaliseWillText(read.pages);
  }
  if (!text.trim()) return { text: "", noWill: !(files.data ?? []).length, unreadable: Boolean((files.data ?? []).length) };
  return { text, noWill: false, unreadable: false };
}

/** Reads the owner's Will files (newest first, up to three) and checks every gift and pet against them. */
export async function checkWishesAgainstWill(admin: SupabaseClient, ownerUserId: string): Promise<WillCheckOutcome> {
  const will = await readWillText(admin, ownerUserId, false);
  if (!will.text) return { checked: 0, found: 0, notFound: 0, noWill: will.noWill, unreadable: will.unreadable };
  const result = await checkWishesAgainstText(admin, ownerUserId, will.text);
  return { ...result, noWill: false, unreadable: false };
}

/**
 * Gifts to charity written in the owner's Will that aren't recorded yet (owner, 8 Dec 2026). Suggestions only:
 * returned to the owner's own browser, never stored, and each is added only when the owner checks and saves it.
 */
export async function findGiftsInWill(admin: SupabaseClient, ownerUserId: string): Promise<{ noWill: boolean; unreadable: boolean; gifts: WillGiftSuggestion[] }> {
  const will = await readWillText(admin, ownerUserId, true);
  if (!will.text) return { noWill: will.noWill, unreadable: will.unreadable, gifts: [] };
  const existing = await admin.from("assets").select("title,metadata_json").eq("owner_user_id", ownerUserId).eq("section_key", "personal").eq("category_key", "charity-gifts").is("deleted_at", null).limit(500);
  if (existing.error) throw new Error("wishes_unavailable");
  const numbers = new Set<string>();
  const names = new Set<string>();
  for (const row of existing.data ?? []) {
    const metadata = (row.metadata_json ?? {}) as Record<string, unknown>;
    if (metadata.charity_number) numbers.add(String(metadata.charity_number).replace(/\D/g, ""));
    names.add(String(metadata.charity_name ?? row.title ?? "").trim().toLowerCase());
  }
  const gifts = findCharityGifts(will.text).filter((gift) => !numbers.has(gift.charity_number) && !names.has(gift.charity_name.toLowerCase()));
  return { noWill: false, unreadable: false, gifts };
}
