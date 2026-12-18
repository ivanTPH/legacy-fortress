import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Invited people inherit the partner of the Vault that invited them (owner, 17 Dec 2026).
 * - Helping with someone else's Vault is free; their own Vault is Premium (owner, 8 and 18 Dec 2026).
 * - If they subscribe, they're a Legacy Fortress customer, unless the Vault that invited them belongs to a white-labelled
 *   partner's customer or member: then they're recorded as that partner's customer, "pending" until they first pay,
 *   when the existing payment hook locks it ("attributed"). After that only Admin can move them, with a reason.
 * - Never changes anyone already tagged, and never tags someone already paying Legacy Fortress directly.
 * Server only (service role); reads no record contents.
 */
export type InviterPartner = { ownerUserId: string; organisationId: string };

/** The partner to inherit: the earliest invitation whose Vault belongs to a partner (a referral first, then a seat). */
export function pickInheritedPartner(
  ownersInOrder: string[],
  referralOrgByOwner: Map<string, string>,
  seatOrgByOwner: Map<string, string>,
): InviterPartner | null {
  for (const ownerUserId of ownersInOrder) {
    const organisationId = referralOrgByOwner.get(ownerUserId) ?? seatOrgByOwner.get(ownerUserId);
    if (organisationId) return { ownerUserId, organisationId };
  }
  return null;
}

export async function inheritPartnerFromInviter(admin: SupabaseClient, userId: string) {
  const [existing, billing] = await Promise.all([
    admin.from("partner_referrals").select("user_id").eq("user_id", userId).maybeSingle(),
    admin.from("billing_profiles").select("account_plan").eq("user_id", userId).maybeSingle(),
  ]);
  if (existing.error || existing.data) return null;
  if (billing.error || (billing.data as { account_plan?: string } | null)?.account_plan === "premium") return null;

  // The Vaults that invited this person, earliest accepted first.
  const invitations = await admin.from("contact_invitations").select("owner_user_id,accepted_at")
    .eq("accepted_user_id", userId).not("accepted_at", "is", null).order("accepted_at", { ascending: true }).limit(20);
  if (invitations.error) return null;
  const owners = [...new Set(((invitations.data ?? []) as Array<{ owner_user_id: string }>).map((row) => row.owner_user_id))].filter((id) => id && id !== userId);
  if (!owners.length) return null;

  const [referrals, seats] = await Promise.all([
    admin.from("partner_referrals").select("user_id,organisation_id").in("user_id", owners),
    admin.from("enterprise_seats").select("user_id,organisation_id").in("user_id", owners).eq("seat_status", "active"),
  ]);
  if (referrals.error || seats.error) return null;
  const referralOrg = new Map(((referrals.data ?? []) as Array<{ user_id: string; organisation_id: string }>).map((row) => [row.user_id, row.organisation_id]));
  const seatOrg = new Map(((seats.data ?? []) as Array<{ user_id: string; organisation_id: string }>).map((row) => [row.user_id, row.organisation_id]));
  const picked = pickInheritedPartner(owners, referralOrg, seatOrg);
  if (!picked) return null;

  const inserted = await admin.from("partner_referrals").insert({
    user_id: userId, organisation_id: picked.organisationId, code_id: null, status: "pending", referred_at: new Date().toISOString(),
  });
  // A unique clash means another request got there first: fine.
  return inserted.error ? null : picked;
}
