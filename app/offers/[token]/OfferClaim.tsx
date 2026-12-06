"use client";

import { useState } from "react";

export default function OfferClaim({ token, hasCode, providerName, links }: { token: string; hasCode: boolean; providerName: string; links: Array<{ label: string; href: string }> }) {
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function claim() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/offers/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { ok?: boolean; code?: string | null }) : {};
    setBusy(false);
    if (!json.ok) { setError("This offer isn't available any more."); return; }
    setCode(json.code ?? "");
  }
  return (
    <div className="lf-offer-actions">
      {hasCode ? (code !== null ? (
        <p className="lf-offer-code" role="status">Your offer code: <strong>{code}</strong></p>
      ) : <button type="button" className="lf-offer-primary" disabled={busy} onClick={() => void claim()}>{busy ? "Getting your code…" : "Get my offer code"}</button>) : null}
      {links.map((link) => <a key={link.href} className="lf-offer-secondary" href={link.href} rel="noopener noreferrer">{link.label || `Go to ${providerName}`}</a>)}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
