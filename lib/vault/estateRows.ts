import type { SupabaseClient } from "@supabase/supabase-js";
import type { DashboardAssetRow } from "../dashboard/summary.ts";
import { loadFinanceDashboardRows } from "../dashboard/financeRows.ts";

/**
 * Everything the estate figures need, read the same way as Home (owner report 18 Dec 2026: the estate summary showed
 * less than Home and "you owe £0", because older finance records – pensions, investments, debts – are kept in the
 * records table and only Home read it). Finance comes from both tables; everything else from assets.
 */
export const ESTATE_SELECT = "id,section_key,category_key,status,archived_at,deleted_at,created_at,updated_at,title,provider_name,provider_key,value_minor,currency_code,metadata_json";

export async function loadEstateRows(client: SupabaseClient, ownerUserId: string) {
  const [assets, finance] = await Promise.all([
    client.from("assets").select(ESTATE_SELECT).eq("owner_user_id", ownerUserId).is("deleted_at", null).limit(3000),
    loadFinanceDashboardRows(client, { userId: ownerUserId }),
  ]);
  if (assets.error && finance.error) return { rows: [] as Array<DashboardAssetRow & { id: string }>, error: assets.error };
  const nonFinance = ((assets.data ?? []) as unknown as Array<DashboardAssetRow & { id: string }>)
    .filter((row) => String(row.section_key ?? "") !== "finances");
  return {
    rows: [...nonFinance, ...((finance.data ?? []) as Array<DashboardAssetRow & { id: string }>)],
    error: null,
  };
}
