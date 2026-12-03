"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { waitForActiveUser } from "../../../lib/auth/session";
import { planLimitReason, showPremiumSheet } from "../../../lib/billing/client";
import { acceptJointCopy, declineJointCopy, loadOffersForMe, type JointCopyOffer } from "../../../lib/jointCopies/client";
import { supabase } from "../../../lib/supabaseClient";

/**
 * Joint records offered to you (2 Dec 2026). Someone you hold an account or property with sent you a copy of that
 * one record. Adding it creates your own record in your own Vault; nothing else of theirs is shared, now or later.
 */
export default function JointRecordsPage() {
  const [userId, setUserId] = useState("");
  const [offers, setOffers] = useState<JointCopyOffer[] | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    const user = await waitForActiveUser(supabase);
    if (!user) { setOffers([]); return; }
    setUserId(user.id);
    setOffers(await loadOffersForMe(supabase, user.id));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function accept(offer: JointCopyOffer) {
    setBusy(offer.id); setNotice("");
    try {
      await acceptJointCopy(supabase, userId, offer);
      setNotice(`Added to your Vault as your own record. ${(offer.owner_name || "They").split(/\s+/)[0]} has been told.`);
    } catch (error) {
      const limit = planLimitReason(error);
      if (limit) { showPremiumSheet(limit === "type" ? "type" : "records"); setNotice("Your free plan is full. Your other records are safe."); }
      else setNotice(error instanceof Error ? error.message : "That didn’t work. Try again.");
    }
    setBusy("");
    await load();
  }
  async function decline(offer: JointCopyOffer) {
    setBusy(offer.id); setNotice("");
    const problem = await declineJointCopy(supabase, offer.id);
    setBusy("");
    setNotice(problem ?? "Declined. Nothing was added.");
    await load();
  }

  return <section className="lf-va-nominee">
    <PageHeader title="Joint records" description="Copies of records you hold jointly with someone. Adding one makes it your own record; nothing else of theirs is shared." />
    {notice ? <p className="lf-va-muted" role="status">{notice}</p> : null}
    {offers === null ? <p className="lf-va-muted">Loading…</p> : offers.length === 0 ? <div className="lf-va-empty">
      <Icon name="group" size={24} />
      <div><strong>No joint records</strong><p>If someone sends you a copy of a record you hold together, it shows here once your ID is checked. <Link className="lf-va-link" href="/dashboard">Back to My Vault</Link></p></div>
    </div> : offers.map((offer) => {
      const value = typeof offer.snapshot.value_minor === "number" && offer.snapshot.value_minor ? new Intl.NumberFormat("en-GB", { style: "currency", currency: offer.snapshot.currency_code || "GBP" }).format(offer.snapshot.value_minor / 100) : "";
      return <article key={offer.id} className="lf-va-card">
        <header><Icon name="group" size={22} /><div><strong>{offer.snapshot.title || "Joint record"}</strong><small>{[offer.snapshot.provider_name, value].filter(Boolean).join(" · ")}{offer.owner_name ? ` · from ${offer.owner_name}` : ""}</small></div></header>
        {offer.status === "accepted" ? <p>In your Vault as your own record. Changes either of you make stay in your own Vault.</p> : <>
          <p>Add it to your Vault as your own record. You’ll be able to change it, and it counts towards your plan. Account numbers and other sensitive details aren’t copied.</p>
          <div className="lf-va-actions">
            <button type="button" className="lf-va-primary" disabled={busy === offer.id} onClick={() => void accept(offer)}>{busy === offer.id ? "Adding…" : "Add to my Vault"}</button>
            <button type="button" className="lf-va-secondary" disabled={busy === offer.id} onClick={() => void decline(offer)}>No thanks</button>
          </div>
        </>}
      </article>;
    })}
  </section>;
}
