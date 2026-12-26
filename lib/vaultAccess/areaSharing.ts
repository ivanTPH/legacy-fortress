/**
 * Sharing whole areas (owner, 26 Dec 2026). Today's records in the chosen areas are added to the person's explicit
 * list; the approved database change adds future ones. Access checks still read only the explicit list.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildScopedPermissionPayload, normalizeContactPermissionsOverride } from "../contacts/contactPermissions.ts";

export const SHAREABLE_AREAS = [
  { key: "finances", label: "Finances" },
  { key: "legal", label: "Legal" },
  { key: "property", label: "Property" },
  { key: "business", label: "Business" },
  { key: "digital", label: "Digital" },
] as const;
export type ShareableArea = (typeof SHAREABLE_AREAS)[number]["key"];

/** Same mapping as the database: funeral wishes belong to Wishes & care, employment to Business. */
export function areaOfItem(sectionKey: string | null | undefined, categoryKey: string | null | undefined): ShareableArea | null {
  const section = String(sectionKey ?? "");
  if (section === "finances") return "finances";
  if (section === "legal") return String(categoryKey ?? "") === "funeral-wishes" ? null : "legal";
  if (section === "property") return "property";
  if (section === "business" || section === "employment") return "business";
  if (section === "digital") return "digital";
  return null;
}

export function suggestedAreasForRole(role: string | null | undefined): ShareableArea[] {
  const r = String(role ?? "").toLowerCase();
  if (/lawyer|solicitor/.test(r)) return ["legal", "property"];
  if (/accountant/.test(r)) return ["finances", "business"];
  if (/financial|adviser|advisor/.test(r)) return ["finances"];
  return [];
}

export async function loadGrantAreas(client: SupabaseClient, ownerUserId: string, grantId: string) {
  const { data, error } = await client.from("account_access_grants").select("permissions_override").eq("owner_user_id", ownerUserId).eq("id", grantId).maybeSingle();
  if (error || !data) return null;
  const p = normalizeContactPermissionsOverride((data.permissions_override ?? null) as Record<string, unknown> | null);
  return { areas: p.shared_areas.filter((a): a is ShareableArea => SHAREABLE_AREAS.some((x) => x.key === a)), suggest: p.suggest_in_areas };
}

/** Saves the areas: adds today's records in newly chosen areas, takes away records of areas no longer chosen. */
export async function saveGrantAreas(client: SupabaseClient, ownerUserId: string, grantId: string, areas: ShareableArea[], suggest: boolean, assignedRole?: string | null) {
  const [grant, assets, records] = await Promise.all([
    client.from("account_access_grants").select("permissions_override").eq("owner_user_id", ownerUserId).eq("id", grantId).maybeSingle(),
    client.from("assets").select("id,section_key,category_key").eq("owner_user_id", ownerUserId).is("deleted_at", null).limit(5000),
    client.from("records").select("id,section_key,category_key").eq("owner_user_id", ownerUserId).limit(5000),
  ]);
  if (grant.error || !grant.data || assets.error || records.error) throw new Error("We couldn’t read your records. Please try again.");
  const current = normalizeContactPermissionsOverride((grant.data.permissions_override ?? null) as Record<string, unknown> | null);
  const chosen = new Set<string>(areas);
  const removed = new Set(current.shared_areas.filter((a) => !chosen.has(a)));
  const pick = (rows: Array<{ id: string; section_key: string | null; category_key: string | null }>, keep: string[]) => {
    const next = new Set(keep);
    for (const row of rows) {
      const area = areaOfItem(row.section_key, row.category_key);
      if (!area) continue;
      if (chosen.has(area)) next.add(row.id);
      else if (removed.has(area)) next.delete(row.id);
    }
    return [...next];
  };
  const assetRows = (assets.data ?? []) as Array<{ id: string; section_key: string | null; category_key: string | null }>;
  const assetIds = pick(assetRows, current.asset_ids);
  const recordIds = pick((records.data ?? []) as Array<{ id: string; section_key: string | null; category_key: string | null }>, current.record_ids);
  const payload = buildScopedPermissionPayload({
    allowedSections: current.allowed_sections, assetIds, recordIds, editableAssetIds: [], editableRecordIds: [],
    ownerNotes: current.owner_notes, assignedRole, sharedAreas: areas, suggestInAreas: suggest,
  });
  const update = await client.from("account_access_grants").update({ permissions_override: areas.length ? payload : { ...payload, shared_areas: [], suggest_in_areas: false }, updated_at: new Date().toISOString() }).eq("owner_user_id", ownerUserId).eq("id", grantId);
  if (update.error) throw new Error(/PLAN_LIMIT_SHARING/.test(update.error.message) ? "Sharing records now needs Premium." : "That didn’t save. Please try again.");
  // Suggesting documents (an existing, owner-approved feature) for records in the chosen areas.
  const areaAssetIds = assetRows.filter((row) => { const a = areaOfItem(row.section_key, row.category_key); return a && chosen.has(a); }).map((row) => row.id);
  if (suggest && areaAssetIds.length) {
    const existing = await client.from("record_suggestion_permissions").select("asset_id").eq("owner_user_id", ownerUserId).eq("grant_id", grantId);
    const have = new Set(((existing.data ?? []) as Array<{ asset_id: string }>).map((row) => row.asset_id));
    const rows = areaAssetIds.filter((id) => !have.has(id)).map((asset_id) => ({ owner_user_id: ownerUserId, grant_id: grantId, asset_id }));
    if (rows.length) {
      const inserted = await client.from("record_suggestion_permissions").insert(rows);
      if (inserted.error) throw new Error(/PLAN_LIMIT/.test(inserted.error.message) ? "Areas saved. Suggesting documents needs Premium." : "Areas saved, but suggesting documents couldn’t be turned on. Please try again.");
    }
  }
  return { assetCount: assetIds.length, recordCount: recordIds.length };
}
