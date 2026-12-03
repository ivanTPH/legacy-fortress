import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Release a deceased owner's nominations (server only; admin client = service role).
 * The database function re-checks everything: the estate is locked, the probate case is
 * approved with the grant of probate, and each nominee's ID is verified.
 */

export type ReleaseReadiness = {
  activeNominations: number; releasedNominations: number; idVerified: number; notJoined: number;
  /** Executors named on the Will (3 Dec 2026): counted so the reviewer sees who gets the Will on death. */
  executors: { named: number; joined: number; idVerified: number; released: number };
};

/** Executors named on the owner's Will: how many, joined, ID-verified, and already released (counts only). */
async function loadExecutorReadiness(client: SupabaseClient, ownerUserId: string) {
  const empty = { named: 0, joined: 0, idVerified: 0, released: 0 };
  const wills = await client.from("records").select("id").eq("owner_user_id", ownerUserId).eq("section_key", "legal").eq("category_key", "wills").is("archived_at", null);
  const willIds = (wills.data ?? []).map((row) => row.id as string);
  if (!willIds.length) return empty;
  const links = await client.from("record_links").select("person_id,role").eq("owner_user_id", ownerUserId).eq("record_type", "record").in("record_id", willIds).is("removed_at", null);
  const personIds = [...new Set(((links.data ?? []) as Array<{ person_id: string; role: string }>).filter((row) => /executor/i.test(row.role)).map((row) => row.person_id))];
  if (!personIds.length) return empty;
  const people = await client.from("contacts").select("id,linked_user_id").eq("owner_user_id", ownerUserId).in("id", personIds);
  const linked = ((people.data ?? []) as Array<{ id: string; linked_user_id: string | null }>).map((row) => row.linked_user_id).filter(Boolean) as string[];
  const levels = await Promise.all(linked.map(async (userId) => Number((await client.rpc("lf_identity_assurance_level", { p_user_id: userId })).data ?? 0)));
  const grants = linked.length ? await client.from("account_access_grants").select("linked_user_id,permissions_override").eq("owner_user_id", ownerUserId).eq("source", "estate_release").eq("activation_status", "active").in("linked_user_id", linked) : { data: [] };
  const released = ((grants.data ?? []) as Array<{ permissions_override: { executor_of_will?: boolean } | null }>).filter((row) => row.permissions_override?.executor_of_will).length;
  return { named: personIds.length, joined: linked.length, idVerified: levels.filter((level) => level >= 2).length, released };
}

export async function loadReleaseReadiness(client: SupabaseClient, ownerUserId: string): Promise<ReleaseReadiness> {
  const { data, error } = await client.rpc("lf_release_readiness", { p_owner_user_id: ownerUserId });
  const row = Array.isArray(data) ? data[0] : null;
  const executors = await loadExecutorReadiness(client, ownerUserId).catch(() => ({ named: 0, joined: 0, idVerified: 0, released: 0 }));
  if (error || !row) return { activeNominations: 0, releasedNominations: 0, idVerified: 0, notJoined: 0, executors };
  return {
    executors,
    activeNominations: Number(row.active_nominations ?? 0),
    releasedNominations: Number(row.released_nominations ?? 0),
    idVerified: Number(row.id_verified ?? 0),
    notJoined: Number(row.not_joined ?? 0),
  };
}

export class EstateReleaseError extends Error {
  status: number;
  constructor(message: string, status = 409) { super(message); this.name = "EstateReleaseError"; this.status = status; }
}

/**
 * Two stages (owner, 30 Nov 2026): with no probate case, on a confirmed death with a death certificate,
 * nominees get their records except the Will and executors named on the Will get the Will; with an approved
 * probate case and the grant, nominees whose scope includes the Will get it too. The database re-checks both.
 */
export async function releaseNominations(client: SupabaseClient, input: { ownerUserId: string; reviewerUserId: string; probateCaseId: string | null }) {
  const { data, error } = await client.rpc("lf_release_vault_nominations", {
    p_owner_user_id: input.ownerUserId,
    p_reviewer_user_id: input.reviewerUserId,
    p_probate_case_id: input.probateCaseId,
  });
  if (error) throw new EstateReleaseError(error.message.replace(/^.*?:\s*/, ""));
  await notifyReleasedExecutors(client, input.ownerUserId).catch(() => undefined);
  const row = Array.isArray(data) ? data[0] : null;
  return { released: Number(row?.released ?? 0), waitingForId: Number(row?.waiting_for_id ?? 0), notJoined: Number(row?.not_joined ?? 0) };
}

/**
 * Executors who aren't nominees get no notice from the nomination trigger, so tell them here when the Will opens to
 * them (3 Dec 2026). Once per grant: only grants this release just touched, and only if not told already.
 */
async function notifyReleasedExecutors(client: SupabaseClient, ownerUserId: string) {
  const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const grants = await client.from("account_access_grants").select("linked_user_id,permissions_override,updated_at")
    .eq("owner_user_id", ownerUserId).eq("source", "estate_release").eq("activation_status", "active").gte("updated_at", since);
  const executors = ((grants.data ?? []) as Array<{ linked_user_id: string; permissions_override: { executor_of_will?: boolean; nomination_id?: string | null } | null }>)
    .filter((row) => row.permissions_override?.executor_of_will && !row.permissions_override?.nomination_id).map((row) => row.linked_user_id);
  if (!executors.length) return;
  const profile = await client.from("user_profiles").select("display_name").eq("user_id", ownerUserId).maybeSingle();
  const ownerName = String((profile.data as { display_name?: string | null } | null)?.display_name ?? "").trim().slice(0, 120) || null;
  for (const recipient of executors) {
    const already = await client.from("user_notifications").select("id").eq("recipient_user_id", recipient).eq("kind", "release_approved").gte("created_at", since).limit(1);
    if (already.data?.length) continue;
    await client.from("user_notifications").insert({ recipient_user_id: recipient, kind: "release_approved", owner_display_name: ownerName, link: "/dashboard" });
  }
}
