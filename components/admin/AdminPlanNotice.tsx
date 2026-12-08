"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminNote } from "@/components/admin/AdminPrimitives";

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;
type Status = { notYet: number; running: number; ended: number; endsAt: string | null; pendingSchema?: boolean };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

/** Free plan notice (owner, 8 Dec 2026): counts only, one audited action to start the 30-day notice. */
export default function AdminPlanNotice({ authFetch }: { authFetch: AuthFetch }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await authFetch("/api/internal/admin/plan-notice");
    const json = await response.json().catch(() => ({}));
    if (json?.ok) setStatus(json as Status); else setMessage(json?.message ?? "The notice status couldn’t be loaded.");
  }, [authFetch]);
  useEffect(() => { void load(); }, [load]);

  const start = async () => {
    setBusy(true);
    const response = await authFetch("/api/internal/admin/plan-notice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "START", reason }) });
    const json = await response.json().catch(() => ({}));
    setBusy(false);
    setConfirming(false);
    setReason("");
    setMessage(json?.ok ? `Notice started for ${json.noticed} customer${json.noticed === 1 ? "" : "s"}; ${json.emailed} email${json.emailed === 1 ? "" : "s"} sent. Read-only from ${day(json.endsAt)}.` : json?.message ?? "The notice couldn’t be started.");
    void load();
  };

  return (
    <div className="lf-admin-plan-notice">
      <AdminNote>Own vaults need Premium from 8 December 2026. Customers already on the free plan keep it until you start their 30-day notice. After the notice their vault is read-only: nothing is hidden or removed, and they can still open, download or delete everything. Helping with someone else’s vault stays free.</AdminNote>
      {status?.pendingSchema ? <p role="status" className="lf-admin-offer-message">The notice isn’t switched on yet on this site (the database change is waiting for approval).</p> : null}
      {message ? <p role="status" className="lf-admin-offer-message">{message}</p> : null}
      {status && !status.pendingSchema ? (
        <dl className="lf-admin-plan-notice-counts">
          <div><dt>On the free plan, not told yet</dt><dd>{status.notYet}</dd></div>
          <div><dt>Notice running</dt><dd>{status.running}{status.running && status.endsAt ? ` (until ${day(status.endsAt)})` : ""}</dd></div>
          <div><dt>Read-only now</dt><dd>{status.ended}</dd></div>
        </dl>
      ) : null}
      {status && !status.pendingSchema && status.notYet > 0 && !confirming ? (
        <div className="lf-admin-offer-actions"><button type="button" className="lf-primary-btn" onClick={() => setConfirming(true)}>Start the 30-day notice</button></div>
      ) : null}
      {confirming ? (
        <div className="lf-admin-offer-confirm" role="alertdialog" aria-modal="true" aria-labelledby="plan-notice-confirm">
          <p id="plan-notice-confirm">This emails {status?.notYet ?? 0} customer{status?.notYet === 1 ? "" : "s"} now and makes their vault read-only in 30 days unless they subscribe. It can’t be undone from here.</p>
          <label className="lf-admin-offer-field">Reason (saved to the audit log)<textarea rows={2} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <div className="lf-admin-offer-actions">
            <button type="button" className="lf-primary-btn" disabled={busy || !reason.trim()} onClick={() => void start()} autoFocus>{busy ? "Starting…" : "Email them and start"}</button>
            <button type="button" className="lf-admin-row-button" onClick={() => setConfirming(false)}>Go back</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
