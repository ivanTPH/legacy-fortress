"use client";

import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { loadOpenEarlyAccessRequests, loadVaultAccess, type VaultAccessSnapshot } from "../../lib/vaultAccess/vaultAccess";

/**
 * People & access at a glance (owner, 26 Dec 2026): who helps you, and how many things wait for your decision.
 * Read once and shared for half a minute. Fails quietly: nothing is shown rather than something wrong.
 */
export type PeopleSummary = { snapshot: VaultAccessSnapshot; waiting: number };
const FRESH_MS = 30_000;
let cache: { ownerId: string; at: number; promise: Promise<PeopleSummary | null> } | null = null;

async function read(ownerId: string): Promise<PeopleSummary | null> {
  const [snapshot, early, verification] = await Promise.all([
    loadVaultAccess(supabase, ownerId).catch(() => null),
    loadOpenEarlyAccessRequests(supabase, ownerId).catch(() => []),
    supabase.from("verification_requests").select("id,request_type").eq("owner_user_id", ownerId).in("request_status", ["pending", "submitted"]),
  ]);
  if (!snapshot) return null;
  const pendingVerification = verification.error ? 0 : (verification.data ?? []).filter((row) => row.request_type !== "death_certificate").length;
  return { snapshot, waiting: early.length + pendingVerification };
}

export function usePeopleSummary(ownerId: string) {
  const [summary, setSummary] = useState<PeopleSummary | null>(null);
  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    if (!cache || cache.ownerId !== ownerId || Date.now() - cache.at > FRESH_MS) cache = { ownerId, at: Date.now(), promise: read(ownerId).catch(() => null) };
    void cache.promise.then((value) => { if (active) setSummary(value); });
    return () => { active = false; };
  }, [ownerId]);
  return summary;
}
