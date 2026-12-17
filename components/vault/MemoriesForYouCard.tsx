"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "../ui/Icon";
import { supabase } from "../../lib/supabaseClient";

/**
 * "Memories left for you" on Home (owner, 17 Dec 2026). Shows only when someone's family memories have been delivered
 * to the person signed in: the database decides (death verified, chosen by name, ID checked). Otherwise nothing.
 */
export default function MemoriesForYouCard({ userId }: { userId: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void supabase.from("family_memories").select("id", { count: "exact", head: true }).neq("owner_user_id", userId).is("deleted_at", null)
      .then(({ count: found, error }) => { if (active && !error) setCount(found ?? 0); });
    return () => { active = false; };
  }, [userId]);
  if (!count) return null;
  return (
    <Link className="lf-memories-for-you" href="/memories">
      <Icon name="favorite" size={24} />
      <span><strong>{count === 1 ? "A memory has been left for you" : `${count} memories have been left for you`}</strong><small>Letters, photos or recordings, given to you after a death. Open them when you&apos;re ready.</small></span>
      <Icon name="chevron_right" size={20} />
    </Link>
  );
}
