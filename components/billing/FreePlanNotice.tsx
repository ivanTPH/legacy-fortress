"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "../ui/Icon";
import { supabase } from "../../lib/supabaseClient";
import { loadPaymentHealth, openBillingPortal, type PaymentHealth } from "../../lib/billing/client";

/**
 * Free plan notice banner (owner, 8 Dec 2026). Shown only to an owner whose 30-day notice has been started and who
 * isn't on Premium: before the date it says when the vault will be paused; after it the VaultPausedGate takes over.
 * Reads only the owner's own plan row; quietly shows nothing if that can't be read.
 */
export default function FreePlanNotice() {
  const [notice, setNotice] = useState<{ endsAt: string; ended: boolean; paidBefore: boolean } | null>(null);
  const [payment, setPayment] = useState<PaymentHealth>({ state: "ok" });
  const [portalMessage, setPortalMessage] = useState("");
  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const userId = auth.user?.id;
      if (!userId) return;
      const res = await supabase.from("billing_profiles").select("account_plan,plan_source,free_access_ends_at").eq("user_id", userId).maybeSingle();
      if (!active || res.error || !res.data) return;
      const row = res.data as { account_plan?: string | null; plan_source?: string | null; free_access_ends_at?: string | null };
      if (row.account_plan !== "premium" && row.free_access_ends_at) {
        setNotice({ endsAt: row.free_access_ends_at, ended: Date.parse(row.free_access_ends_at) <= Date.now(), paidBefore: row.plan_source === "stripe" });
      } else if (row.account_plan === "premium" && row.plan_source === "stripe") {
        const health = await loadPaymentHealth();
        if (active) setPayment(health);
      }
    })();
    return () => { active = false; };
  }, []);
  const updatePayment = async () => { const problem = await openBillingPortal(); if (problem) setPortalMessage(problem); };
  if (!notice && payment.state !== "ok") {
    const failed = payment.state === "failed";
    return (
      <aside className="lf-plan-notice" aria-labelledby="lf-payment-notice-title" role={failed ? "alert" : undefined}>
        <Icon name={failed ? "credit_card_off" : "credit_card"} size={24} />
        <div>
          <strong id="lf-payment-notice-title">{failed ? "Your last payment didn't go through" : `Your card expires ${payment.expires ? `(${payment.expires}) ` : ""}before your next payment`}</strong>
          <p>{failed
            ? "Premium carries on while we try again. Please update your card or Direct Debit so your vault keeps working. If payment can't be taken, Premium ends: your vault is locked, then paused 30 days later. Nothing is deleted."
            : "Add your new card details now so Premium carries on without a break."}</p>
          <button type="button" className="lf-primary-btn" onClick={() => void updatePayment()}>Update payment details</button>
          {portalMessage ? <p role="status">{portalMessage}</p> : null}
        </div>
      </aside>
    );
  }
  if (!notice) return null;
  const { ended } = notice;
  const date = new Date(notice.endsAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
  return (
    <aside className="lf-plan-notice" aria-labelledby="lf-plan-notice-title">
      <Icon name={ended ? "lock" : "event"} size={24} />
      <div>
        <strong id="lf-plan-notice-title">{ended ? "Your vault is paused" : notice.paidBefore ? `Premium has ended. Your vault is locked, and will be paused on ${date}` : `Your free plan ends on ${date}`}</strong>
        <p>{ended
          ? "Everything you saved is safe and nothing has been deleted. Restart Premium to open it again, for you and the people you shared it with."
          : notice.paidBefore
            ? "This usually means a payment didn't go through or the card or Direct Debit expired. You can still open your vault, but nothing can be added or changed. After that date it's paused, and nobody can open it until Premium restarts. Nothing is deleted."
            : "After that your vault will be paused until you start Premium. Everything you've saved stays safe. Premium is £4.95 a month or £49.50 a year, with a 14-day free trial."}</p>
        <Link className="lf-primary-btn" href="/account/billing">{ended || notice.paidBefore ? "Restart Premium" : "See Premium"}</Link>
      </div>
    </aside>
  );
}
