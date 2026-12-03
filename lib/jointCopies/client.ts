import type { SupabaseClient } from "@supabase/supabase-js";
import { createAsset, type CanonicalAssetCategorySlug } from "../assets/createAsset.ts";

/** Joint assets: "Send them a copy" (2 Dec 2026). Browser helpers; the database checks every step. */
export type JointCopyOffer = {
  id: string; owner_user_id: string; asset_id: string | null; record_id?: string | null; person_id: string; role: string; owner_name: string | null;
  snapshot: { title?: string; category_slug?: string; section_key?: string; category_key?: string; summary?: string | null; provider_name?: string | null; provider_key?: string | null; currency_code?: string | null; value_minor?: number | null; metadata?: Record<string, unknown> };
  status: "offered" | "accepted" | "declined" | "withdrawn"; created_at: string; decided_at: string | null;
};

const COPYABLE: CanonicalAssetCategorySlug[] = ["bank-accounts", "property", "business-interests"];
export const canCopyCategory = (slug: string | null | undefined) => COPYABLE.includes(String(slug ?? "") as CanonicalAssetCategorySlug);
export const isJointRole = (role: string | null | undefined) => /^joint/i.test(String(role ?? "").trim());

async function authHeaders(client: SupabaseClient): Promise<Record<string, string>> {
  const token = (await client.auth.getSession()).data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Investments, cards and loans live in the records table (3 Dec 2026). */
export const COPYABLE_RECORD_CATEGORIES = ["investments", "cards", "debts"];

export async function offerJointCopy(client: SupabaseClient, assetId: string, personId: string, kind: "asset" | "record" = "asset") {
  const response = await fetch("/api/joint-copies/offer", { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeaders(client)) }, body: JSON.stringify({ assetId, personId, kind }) }).catch(() => null);
  const json = (await response?.json().catch(() => ({}))) as { ok?: boolean; message?: string; joined?: boolean } | undefined;
  return { ok: Boolean(response?.ok && json?.ok), message: json?.message ?? "That didn’t work. Try again.", joined: Boolean(json?.joined) };
}

export async function loadOffersForAsset(client: SupabaseClient, ownerUserId: string, assetId: string, kind: "asset" | "record" = "asset"): Promise<JointCopyOffer[]> {
  const { data } = await client.from("joint_record_copies").select("*").eq("owner_user_id", ownerUserId).eq(kind === "record" ? "record_id" : "asset_id", assetId).order("created_at", { ascending: false });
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
  if (offer.record_id) {
    // A record (investment, card, loan): the joint holder's own new record in the same section and category.
    const snap = offer.snapshot;
    const inserted = await client.from("records").insert({
      owner_user_id: userId, section_key: snap.section_key ?? "finances", category_key: snap.category_key ?? "investments",
      title: snap.title ?? "Joint record", provider_name: snap.provider_name ?? null, provider_key: snap.provider_key ?? null,
      summary: snap.summary ?? null, value_minor: Math.max(0, Number(snap.value_minor ?? 0)), currency_code: snap.currency_code ?? "GBP",
      metadata: { ...(snap.metadata ?? {}), joint_with: offer.owner_name ?? "", copied_from_joint_record_at: new Date().toISOString() },
    }).select("id").single();
    if (inserted.error || !inserted.data) throw new Error(inserted.error?.message ?? "That didn’t work. Try again.");
    const { error } = await client.rpc("lf_answer_joint_copy", { p_id: offer.id, p_accept: true, p_copy_asset_id: inserted.data.id });
    if (error) throw new Error(error.message);
    return inserted.data.id as string;
  }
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
