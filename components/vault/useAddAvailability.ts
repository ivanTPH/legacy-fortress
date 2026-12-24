"use client";

import { useEffect, useState } from "react";
import { useViewerAccess } from "../access/ViewerAccessContext";
import { supabase } from "../../lib/supabaseClient";
import { ADD_AREAS } from "../../lib/vault/addAreas";
import { addChooserHasMissing, type VaultRow } from "../../lib/vault/addMissing";

/**
 * What's already in the owner's vault, for Add to my Vault and the + buttons that open it (owner, 22 and 24 Dec 2026).
 * Read once and shared for a few seconds so every + on a page asks once. A failed read hides nothing.
 */
const FRESH_MS = 15_000;
let cache: { ownerId: string; at: number; promise: Promise<VaultRow[] | null> } | null = null;

async function readRows(ownerId: string): Promise<VaultRow[] | null> {
  const [records, assets, documents] = await Promise.all([
    supabase.from("records").select("section_key,category_key,status,policy_type:metadata->>policy_type").eq("owner_user_id", ownerId).limit(5000),
    supabase.from("assets").select("section_key,category_key,status,policy_type:metadata_json->>policy_type").eq("owner_user_id", ownerId).is("deleted_at", null).is("archived_at", null).limit(5000),
    supabase.from("documents").select("assets!inner(section_key)").eq("owner_user_id", ownerId).is("deleted_at", null).limit(2000),
  ]);
  if (records.error || assets.error) return null;
  const docs = documents.error ? [] : ((documents.data ?? []) as Array<{ assets: { section_key?: string | null } | Array<{ section_key?: string | null }> | null }>).map((row) => {
    const asset = Array.isArray(row.assets) ? row.assets[0] : row.assets;
    return { section_key: asset?.section_key ?? null, category_key: "documents", status: "active" } satisfies VaultRow;
  });
  return [...((records.data ?? []) as VaultRow[]), ...((assets.data ?? []) as VaultRow[]), ...docs];
}

function rowsFor(ownerId: string) {
  if (!cache || cache.ownerId !== ownerId || Date.now() - cache.at > FRESH_MS) {
    cache = { ownerId, at: Date.now(), promise: readRows(ownerId).catch(() => null) };
  }
  return cache.promise;
}

export function useVaultRowsForAdd() {
  const { viewer } = useViewerAccess();
  return useVaultRowsForOwner(viewer.mode === "linked" ? "" : viewer.sessionUserId);
}

/** The same, for the app shell, which knows the owner but sits above the viewer context. "" = not the owner's vault. */
export function useVaultRowsForOwner(ownerId: string) {
  const [state, setState] = useState<{ rows: VaultRow[] | null; checked: boolean }>({ rows: null, checked: false });
  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    void rowsFor(ownerId).then((rows) => { if (active) setState({ rows, checked: true }); });
    return () => { active = false; };
  }, [ownerId]);
  return state;
}

/** true: show the +; false: everything there has been started, hide it; null: still checking (hidden, to avoid a flash). */
export function useAddChooserAvailable(areaKey?: string | null) {
  return availability(useVaultRowsForAdd(), areaKey);
}

export function useAddChooserAvailableForOwner(ownerId: string) {
  return availability(useVaultRowsForOwner(ownerId), null);
}

function availability({ rows, checked }: { rows: VaultRow[] | null; checked: boolean }, areaKey?: string | null) {
  if (!checked) return null;
  if (!rows) return true; // couldn't read the vault: never hide by mistake
  return addChooserHasMissing(ADD_AREAS, rows, areaKey);
}
