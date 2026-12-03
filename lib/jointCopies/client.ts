import type { SupabaseClient } from "@supabase/supabase-js";
import { createAsset, type CanonicalAssetCategorySlug } from "../assets/createAsset.ts";

/** Joint assets: "Send them a copy" (2 Dec 2026). Browser helpers; the database checks every step. */
export type JointCopyOffer = {
  id: string; owner_user_id: string; asset_id: string; person_id: string; role: string; owner_name: string | null;
  snapshot: { title?: string; category_slug?: string; provider_name?: string | null; provider_key?: string | null; currency_code?: string | null; value_minor?: number | null; metadata?: Record<string, unknown> };
  status: "offered" | "accepted" | "declined" | "withdrawn"; created_at: string; decided_at: string | null;
};

const COPYABLE: CanonicalAssetCategorySlug[] = ["bank-accounts", "property", "business-interests"];
export const canCopyCategory = (slug: string | null | undefined) => COPYABLE.includes(String(slug ?? "") as CanonicalAssetCategorySlug);
export const isJointRole = (role: string | null | undefined) => /^joint/i.test(String(role ?? "").trim());

async function authHeaders(client: SupabaseClient): Promise<Record<string, string>> {
  const token = (await client.auth.getSession()).data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function offerJointCopy(client: SupabaseClient, assetId: string, personId: string) {
  const response = await fetch("/api/joint-copies/offer", { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeaders(client)) }, body: JSON.stringify({ assetId, personId }) }).catch(() => null);
  const json = (await response?.json().catch(() => ({}))) as { ok?: boolean; message?: string; joined?: boolean } | undefined;
  return { ok: Boolean(response?.ok && json?.ok), message: json?.message ?? "That didn’t work. Try again.", joined: Boolean(json?.joined) };
}

export async function loadOffersForAsset(client: SupabaseClient, ownerUserId: string, assetId: string): Promise<JointCopyOffer[]> {
  const { data } = await client.from("joint_record_copies").select("*").eq("owner_user_id", ownerUserId).eq("asset_id", assetId).order("created_at", { ascending: false });
  return (data ?? []) as JointCopyOffer[];
}

export async function withdrawJointCopy(client: SupabaseClient, offerId: string) {
  const { error } = await client.rpc("lf_withdraw_joint_copy", { p_id: offerId });
  return error ? error.message : null;
}

export async function loadOffersForMe(client: SupabaseClient, userId: string): Promise<JointCopyOffer[]> {
  const { data } = await client.from("joint_record_copies").select("*").neq("owner_user_id", userId).order("created_at", { ascending: false });
  return (data ?? []) as JointCopyOffer[];
}

/** The joint holder adds the copy to their own Vault (their own record, their own plan), then records the answer. */
export async function acceptJointCopy(client: SupabaseClient, userId: string, offer: JointCopyOffer) {
  const slug = String(offer.snapshot.category_slug ?? "");
  if (!canCopyCategory(slug)) throw new Error("This kind of record can’t be copied yet.");
  const meta = offer.snapshot.metadata ?? {};
  const metadata: Record<string, unknown> = {
    ...meta,
    provider_name: offer.snapshot.provider_name ?? meta["provider_name"] ?? "",
    provider_key: offer.snapshot.provider_key ?? meta["provider_key"] ?? "",
    currency: offer.snapshot.currency_code ?? "GBP",
    joint_with: offer.owner_name ?? "",
    copied_from_joint_record_at: new Date().toISOString(),
  };
  const created = await createAsset(client, { userId, categorySlug: slug as CanonicalAssetCategorySlug, title: String(offer.snapshot.title ?? "Joint record"), metadata });
  const { error } = await client.rpc("lf_answer_joint_copy", { p_id: offer.id, p_accept: true, p_copy_asset_id: created.id });
  if (error) throw new Error(error.message);
  return created.id;
}

export async function declineJointCopy(client: SupabaseClient, offerId: string) {
  const { error } = await client.rpc("lf_answer_joint_copy", { p_id: offerId, p_accept: false, p_copy_asset_id: null });
  return error ? error.message : null;
}
