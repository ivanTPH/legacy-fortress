"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "../ui/Icon";
import { supabase } from "../../lib/supabaseClient";

/**
 * Free plan notice banner (owner, 8 Dec 2026). Shown only to an owner whose 30-day notice has been started and who
 * isn't on Premium: before the date it says when the free plan ends; after it, that their own vault is read-only.
 * Reads only the owner's own plan row; quietly shows nothing if that can't be read.
 */
export default function FreePlanNotice() {
  const [notice, setNotice] = useState<{ endsAt: string; ended: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const userId = auth.user?.id;
      if (!userId) return;
      const res = await supabase.from("billing_profiles").select("account_plan,free_access_ends_at").eq("user_id", userId).maybeSingle();
      if (!active || res.error || !res.data) return;
      const row = res.data as { account_plan?: string | null; free_access_ends_at?: string | null };
      if (row.account_plan !== "premium" && row.free_access_ends_at) setNotice({ endsAt: row.free_access_ends_at, ended: Date.parse(row.free_access_ends_at) <= Date.now() });
    })();
    return () => { active = false; };
  }, []);
  if (!notice) return null;
  const { ended } = notice;
  const date = new Date(notice.endsAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
  return (
    <aside className="lf-plan-notice" aria-labelledby="lf-plan-notice-title">
      <Icon name={ended ? "lock" : "event"} size={24} />
      <div>
        <strong id="lf-plan-notice-title">{ended ? "Your vault is read-only" : `Your free plan ends on ${date}`}</strong>
        <p>{ended
          ? "Everything you saved is safe, and you can still open, download or delete it. Subscribe or start the 14-day free trial to add or change things again."
          : "After that your vault becomes read-only. Everything you've saved stays safe. Premium is £4.95 a month or £49.50 a year, with a 14-day free trial."}</p>
        <Link className="lf-primary-btn" href="/account/billing">{ended ? "Subscribe to Premium" : "See Premium"}</Link>
      </div>
    </aside>
  );
}
