"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { SettingsPageShell } from "../../components/settings/SettingsPrimitives";
import Icon from "../../../../components/ui/Icon";
import { loadBillingStatus, openBillingPortal, startCheckout, type BillingStatus, stayOnFreeAfterPartner } from "../../../../lib/billing/client";
import DocumentAllowanceNote from "../../../../components/billing/DocumentAllowanceNote";
import { PRICE_LABELS, priceLabel } from "../../../../lib/billing/prices";

/**
 * Settings › Billing (plans report, 3 Nov 2026). Shows the plan the server holds; upgrading opens Stripe Checkout
 * and managing opens Stripe's portal. Nothing on this page can change a plan directly.
 */
export default function BillingPage() {
  return <Suspense fallback={null}><BillingPageContent /></Suspense>;
}

function formatDate(value: string | null) {
  return value ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date(value)) : "";
}

function BillingPageContent() {
  const searchParams = useSearchParams();
  const checkout = searchParams.get("checkout");
  const reason = searchParams.get("reason") ?? "";
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Yearly is the suggested option (owner, 9 Dec 2026): 10 months' price, two months free.
  const [interval, setInterval] = useState<"month" | "year">("year");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    let tries = 0;
    const load = async () => {
      const next = await loadBillingStatus();
      if (!active) return;
      setStatus(next); setLoaded(true);
      // Back from Checkout: Stripe confirms to the server a moment later; check again briefly.
      if (checkout === "success" && next?.plan !== "premium" && tries < 6) { tries += 1; window.setTimeout(() => void load(), 2500); }
    };
    void load();
    return () => { active = false; };
  }, [checkout]);

  async function upgrade() {
    setBusy("upgrade"); setMessage("");
    const problem = await startCheckout(interval, "/account/billing");
    if (problem) { setMessage(problem); setBusy(""); }
  }
  async function manage() {
    setBusy("manage"); setMessage("");
    const problem = await openBillingPortal();
    if (problem) { setMessage(problem); setBusy(""); }
  }

  const premium = status?.plan === "premium";
  const partnerPremium = premium && status?.source === "partner";
  async function stayOnFree() {
    setBusy("free"); setMessage("");
    const ok = await stayOnFreeAfterPartner();
    setBusy("");
    if (!ok) { setMessage("That couldn’t be saved. Please try again."); return; }
    setStatus((current) => current ? { ...current, source: "manual" } : current);
    setMessage("You’re staying on Free. You can choose Premium at any time.");
  }
  return (
    <SettingsPageShell title="Billing" subtitle="Your plan and payments." compact>
      {checkout === "success" ? <p className="lf-billing-banner is-good" role="status">{premium ? "Welcome to Premium. Thank you." : "Payment received. Your plan updates in a moment."}</p> : null}
      {checkout === "cancelled" ? <p className="lf-billing-banner" role="status">No payment was taken. You’re still on the free plan.</p> : null}
      {/* Partner licence ended (owner decision 18 Nov 2026): the member chooses Free or Premium. */}
      {status?.source === "partner_ended" && !premium ? <section className="lf-billing-banner is-partner" role="status">
        <strong>Your organisation’s licence has ended</strong>
        <span>Your Vault and everything in it are still yours, and nothing has been deleted. You’re now on the Free plan. Choose Premium below to keep its extra features, or stay on Free.</span>
        <button type="button" className="lf-sg-secondary" disabled={Boolean(busy)} onClick={() => void stayOnFree()}>{busy === "free" ? "Saving…" : "Stay on Free"}</button>
      </section> : null}
      {reason === "plan-limit" && !premium ? <p className="lf-billing-banner" role="status">You’ve reached a free plan limit. Nothing has been lost.</p> : null}
      {status?.mode === "live_blocked" ? <p className="lf-billing-banner is-test" role="note">Payments are switched off on TEST: this server has a live Stripe key. Set a test key (starting sk_test_) to try payments. Nothing can be charged here.</p> : null}
      {status?.mode === "test" ? <p className="lf-billing-banner is-test" role="note">Test payments only. Use card 4242 4242 4242 4242, any future date and any CVC. No money moves.</p> : null}

      <section className="lf-sec-group" aria-labelledby="billing-plan">
        <h2 id="billing-plan">Your plan</h2>
        <div className="lf-sec-card lf-billing-card">
          {!loaded ? <p className="lf-billing-muted" role="status">Loading…</p> : premium ? <>
            <div className="lf-billing-plan"><strong>Premium</strong><span className="lf-billing-chip">{partnerPremium ? "Arranged by your organisation" : status?.status === "trialing" ? "Free trial" : status?.status === "past_due" ? "Payment due" : "Active"}</span></div>
            {partnerPremium ? <p className="lf-billing-muted">Your organisation pays for your Premium, so there’s nothing for you to pay. If its arrangement ends, you’ll be told and can choose Free or Premium; nothing you’ve saved is deleted.</p> : null}
            <p className="lf-billing-muted">
              {status?.status === "trialing" && status.trialEndsAt ? `Your free trial ends on ${formatDate(status.trialEndsAt)}. ` : ""}
              {status?.cancelAtPeriodEnd ? `Premium ends on ${formatDate(status.renewsAt)}. Your vault keeps working for 30 days after that, then becomes read-only. Nothing is deleted.` : status?.renewsAt ? `${priceLabel(status.interval === "year" ? "year" : "month")}, next payment ${formatDate(status.renewsAt)}.` : ""}
            </p>
            {status?.status === "past_due" ? <p className="lf-billing-warn">Your last payment didn’t go through. Update your card to keep Premium.</p> : null}
            {partnerPremium ? null : <button type="button" className="lf-sg-secondary" disabled={Boolean(busy) || !status?.canManage} onClick={() => void manage()}>{busy === "manage" ? "Opening…" : "Manage subscription"}</button>}
            {partnerPremium ? null : <p className="lf-billing-muted">Change card, switch between monthly and yearly, see invoices or cancel.</p>}
          </> : <>
            <div className="lf-billing-plan"><strong>Free – helping someone else</strong></div>
            <ul className="lf-billing-list">
              <li>See and help with the records someone has shared with you, as their executor, attorney or trusted person</li>
              <li>ID checks, two-step sign-in and an audit trail</li>
              <li>Your own vault needs a subscription: {PRICE_LABELS.month}, or {PRICE_LABELS.year} – starting with 14 days free</li>
              <li>Anything you saved before stays yours to see; adding more needs a subscription</li>
            </ul>
          </>}
        </div>
      </section>

      {loaded ? <section className="lf-sec-group" aria-labelledby="billing-documents">
        <h2 id="billing-documents">Documents</h2>
        <DocumentAllowanceNote always />
      </section> : null}

      {loaded && !premium ? <section className="lf-sec-group" aria-labelledby="billing-premium">
        <h2 id="billing-premium">Premium</h2>
        <div className="lf-sec-card lf-billing-card">
          <ul className="lf-billing-list">
            <li>Unlimited records and 100 documents, with more available</li>
            <li>Share chosen records with people now, and nominate as many as you like</li>
            <li>Advisers can suggest documents and changes for you to approve</li>
            <li>Full record history, weekly summaries and priority support</li>
          </ul>
          <div className="lf-premium-options" role="radiogroup" aria-label="Billing period">
            <button type="button" role="radio" aria-checked={interval === "month"} className={interval === "month" ? "is-selected" : ""} onClick={() => setInterval("month")}><span><strong>Monthly</strong><small>{PRICE_LABELS.month}</small></span><span className="lf-premium-dot" aria-hidden="true" /></button>
            <button type="button" role="radio" aria-checked={interval === "year"} className={interval === "year" ? "is-selected" : ""} onClick={() => setInterval("year")}><span><strong>{PRICE_LABELS.yearNote}</strong><small>{PRICE_LABELS.year}</small></span><span className="lf-premium-dot" aria-hidden="true" /></button>
          </div>
          <p className="lf-billing-muted">{status?.trialAvailable ? "14 days free. " : ""}Prices include VAT. Cancel any time.</p>
          <button type="button" className="lf-premium-primary" disabled={Boolean(busy) || status?.mode === "not_configured" || status?.mode === "live_blocked"} onClick={() => void upgrade()}>{busy === "upgrade" ? "Opening secure payment…" : status?.trialAvailable ? "Start free trial" : "Upgrade to Premium"}</button>
          {status?.mode === "not_configured" ? <p className="lf-billing-muted">Payments aren’t switched on yet.</p> : null}
          <p className="lf-premium-safe"><Icon name="lock" size={16} />Payments are handled by Stripe. Your card details never reach Legacy Fortress.</p>
        </div>
      </section> : null}
      {message ? <p className="lf-sec-status" role="alert">{message}</p> : null}
    </SettingsPageShell>
  );
}
