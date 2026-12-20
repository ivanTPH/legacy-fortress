"use client";

import { useEffect, useState } from "react";
import Icon from "../ui/Icon";
import { loadBillingStatus, startCheckout } from "../../lib/billing/client";
import { allowanceMessage, allowanceView, type AllowanceView } from "../../lib/billing/freeAllowance";

// Shown on Home once each sign-in (owner, 20 Dec 2026) to a direct customer using their 10 free records without a card.
const SEEN_KEY = "lf:free-allowance-reminder";

export default function FreeAllowanceReminder() {
  const [view, setView] = useState<AllowanceView>({ kind: "none" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    try { if (window.sessionStorage.getItem(SEEN_KEY)) return; } catch { /* optional */ }
    void loadBillingStatus().then((status) => { if (active) setView(allowanceView(status)); }).catch(() => null);
    return () => { active = false; };
  }, []);
  const message = allowanceMessage(view);
  if (!message) return null;
  const dismiss = () => { try { window.sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* optional */ } setView({ kind: "none" }); };
  const addCard = async () => {
    setBusy(true);
    setError("");
    const problem = await startCheckout("month", "/dashboard");
    if (problem) { setError(problem); setBusy(false); }
  };
  return (
    <aside className="lf-security-nudge lf-free-allowance" aria-labelledby="lf-free-allowance-title">
      <span className="lf-security-nudge-icon" aria-hidden="true"><Icon name="workspace_premium" size={24} /></span>
      <div>
        <strong id="lf-free-allowance-title">{message.title}</strong>
        <p>{message.body}</p>
        {error ? <p role="alert">{error}</p> : null}
        <div className="lf-security-nudge-actions">
          <button type="button" className="lf-primary-btn" onClick={() => void addCard()} disabled={busy}>{busy ? "Opening secure payment…" : "Add a card"}</button>
          <button type="button" className="lf-link-button" onClick={dismiss}>Not now</button>
        </div>
      </div>
    </aside>
  );
}
