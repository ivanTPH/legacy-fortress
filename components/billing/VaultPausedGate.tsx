"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import Icon from "../ui/Icon";
import { supabase } from "../../lib/supabaseClient";

/**
 * Paused vault (owner decisions, 12 Dec 2026).
 *
 *  Owner: 30 days after Premium ends (payment stopped, cancelled, or a partner arrangement ended) the vault is paused.
 *  Only Billing, Security, Settings, Terms and Help still open; every other page shows this screen with three
 *  choices: restart Premium, download a copy of everything (UK GDPR: a copy is always available), or close the account.
 *  The owner's own changes are also refused by the database, and people they shared with are refused by the database.
 *
 *  Someone the vault was shared with: "This vault isn't available at the moment", and a gentle "has something
 *  happened?" with ways to report a death, show a power of attorney or contact us.
 */
const OPEN_WHEN_PAUSED = ["/settings/my-records", "/account/billing", "/account/security", "/settings", "/account/terms", "/help", "/support", "/contact", "/profile"];

export function isOpenWhenPaused(pathname: string) {
  return OPEN_WHEN_PAUSED.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

async function askForPrivacyRequest(requestType: "erasure") {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return false;
  const response = await fetch("/api/privacy/data-rights", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requestType, scope: { reason: "vault_paused" } }),
  }).catch(() => null);
  return Boolean(response?.ok);
}

export function OwnerVaultPaused() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"" | "close">("");
  const request = async (kind: "close") => {
    setBusy(kind); setMessage("");
    const ok = await askForPrivacyRequest("erasure");
    setBusy("");
    setMessage(ok ? "Thanks. We'll check it's you and confirm with you before anything is deleted." : "That couldn't be sent. Please try again, or reply to any email from us.");
  };
  return (
    <section className="lf-vault-paused" aria-labelledby="lf-vault-paused-title">
      <Icon name="pause_circle" size={32} />
      <h1 id="lf-vault-paused-title">Your vault is paused</h1>
      <p>Premium has ended, so your vault is paused. Everything you saved is kept safe and nothing has been deleted. While it&apos;s paused, you and the people you shared it with can&apos;t open it.</p>
      <p>Restarting Premium brings everything back straight away, including the access you gave other people.</p>
      <div className="lf-vault-paused-actions">
        <Link className="lf-primary-btn" href="/account/billing">Restart Premium</Link>
        <Link className="lf-sg-secondary" href="/settings/my-records">Download a copy of everything</Link>
        <button type="button" className="lf-link-btn" disabled={Boolean(busy)} onClick={() => void request("close")}>{busy === "close" ? "Sending…" : "Close my account"}</button>
      </div>
      {message ? <p role="status" className="lf-vault-paused-status">{message}</p> : null}
    </section>
  );
}

/**
 * Someone the vault was shared with, while it's paused. Gentle: the reason may be that the owner has died or can no
 * longer manage their affairs. Reporting a death and showing a power of attorney still work (they run on the server
 * and don't depend on payment).
 */
export function LinkedVaultUnavailable({ ownerName, onReturn }: { ownerName: string; onReturn: () => void }) {
  return (
    <section className="lf-vault-paused" aria-labelledby="lf-vault-unavailable-title">
      <Icon name="lock_clock" size={32} />
      <h1 id="lf-vault-unavailable-title">This vault isn&apos;t available at the moment</h1>
      <p>{ownerName ? `${ownerName}'s vault` : "This vault"} is paused, so it can&apos;t be opened right now. Nothing in it has been deleted, and nothing you were given access to has been removed.</p>
      <h2 className="lf-vault-paused-sub">Has something happened?</h2>
      <p>If they have passed away or can no longer manage their own affairs, please let us know. We can keep the vault available and help you with what comes next.</p>
      <div className="lf-vault-paused-actions">
        <Link className="lf-primary-btn" href="/estate/report-death">Tell us about a death</Link>
        <Link className="lf-sg-secondary" href="/attorney">Show a power of attorney</Link>
        <Link className="lf-link-btn" href="/help">Contact us</Link>
      </div>
      <button type="button" className="lf-link-btn" onClick={onReturn}>Return to my Vault</button>
    </section>
  );
}

/** Owner side: reads only the owner's own plan row. Shows the paused screen on pages that aren't open while paused. */
export default function VaultPausedGate({ ownerUserId, children }: { ownerUserId: string | null; children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    let active = true;
    if (!ownerUserId) return;
    void supabase.from("billing_profiles").select("account_plan,free_access_ends_at").eq("user_id", ownerUserId).maybeSingle().then(({ data, error }) => {
      if (!active || error || !data) return;
      const row = data as { account_plan?: string | null; free_access_ends_at?: string | null };
      setPaused(row.account_plan !== "premium" && Boolean(row.free_access_ends_at) && Date.parse(String(row.free_access_ends_at)) <= Date.now());
    });
    return () => { active = false; };
  }, [ownerUserId, pathname]);
  if (ownerUserId && paused && !isOpenWhenPaused(pathname)) return <OwnerVaultPaused />;
  return <>{children}</>;
}
