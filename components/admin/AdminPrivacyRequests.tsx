"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminEmptyState, AdminNote, AdminStatusBadge } from "@/components/admin/AdminPrimitives";

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;
type Request = {
  id: string; requestType: string; status: string; identity: string; dueAt: string | null; createdAt: string; closedAt: string | null;
  outcome: string | null; fromPausedVault: boolean; overdue: boolean; email: string; next: string[];
};
type Payload = { counts: { open: number; overdue: number; checkingId: number }; cases: Request[] };

const TYPE: Record<string, string> = {
  erasure: "Close my account", portability: "Copy of my data", subject_access: "What you hold about me", rectification: "Correct my details",
  restriction: "Limit use of my data", objection: "Object to use of my data", marketing_objection: "Stop offers", other_privacy_enquiry: "Other question",
};
const STEP: Record<string, string> = {
  identity_verification_required: "Ask them to confirm it's them", validated: "Identity confirmed", in_progress: "Start working on it",
  awaiting_information: "Waiting for them", partially_fulfilled: "Partly done", fulfilled: "Done", rejected: "Decline", cancelled: "Cancelled by them",
};
const STATUS: Record<string, string> = {
  received: "New", identity_verification_required: "Checking it's them", validated: "Identity confirmed", in_progress: "In progress",
  awaiting_information: "Waiting for them", partially_fulfilled: "Partly done", fulfilled: "Done", rejected: "Declined", cancelled: "Cancelled", closed: "Closed",
};
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" }) : "–");

/**
 * Account requests (owner decision, 15 Dec 2026): owners' "close my account", "copy of my data" and other data-rights
 * requests, from Settings or the paused-vault screen. One month to answer under UK GDPR. Staff see the type, status,
 * dates and email (to check it's them and reply), never the Vault. Each step needs a reason and is audited. Deleting an
 * account is a separate, confirmed step and is not done from here.
 */
export default function AdminPrivacyRequests({ authFetch }: { authFetch: AuthFetch }) {
  const [show, setShow] = useState<"open" | "all">("open");
  const [data, setData] = useState<Payload | null>(null);
  const [message, setMessage] = useState("");
  const [acting, setActing] = useState<{ id: string; status: string } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await authFetch(`/api/internal/admin/privacy-data-rights?show=${show}`);
    const json = await response.json().catch(() => ({})) as Payload & { ok?: boolean; message?: string };
    if (!response.ok || !json.ok) { setMessage(json.message ?? "Requests couldn't be loaded."); return; }
    setData(json);
  }, [authFetch, show]);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!acting) return;
    setBusy(true); setMessage("");
    const response = await authFetch("/api/internal/admin/privacy-data-rights", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...acting, reason }) });
    const json = await response.json().catch(() => ({})) as { ok?: boolean; message?: string };
    setBusy(false);
    if (!response.ok || !json.ok) { setMessage(json.message ?? "That change couldn't be saved."); return; }
    setActing(null); setReason(""); setMessage("Saved, and recorded in the audit log.");
    await load();
  };

  return (
    <div className="lf-admin-requests">
      <section className="lf-admin-stat-strip" aria-label="Account requests">
        <div><span>Open</span><strong>{data?.counts.open ?? "–"}</strong></div>
        <div><span>Past the one-month deadline</span><strong>{data?.counts.overdue ?? "–"}</strong></div>
        <div><span>Checking it&apos;s them</span><strong>{data?.counts.checkingId ?? "–"}</strong></div>
      </section>
      <div className="lf-admin-requests-toggle" role="tablist" aria-label="Which requests">
        <button type="button" role="tab" aria-selected={show === "open"} onClick={() => setShow("open")}>Open</button>
        <button type="button" role="tab" aria-selected={show === "all"} onClick={() => setShow("all")}>All, including closed</button>
      </div>
      <AdminNote icon="shield_lock">Check it&apos;s really them before doing anything: reply only to the account&apos;s own email address. Answer within one month. Closing an account here records the decision; deleting the account is a separate, confirmed step.</AdminNote>
      {message ? <p className="lf-admin-muted" role="status">{message}</p> : null}
      {data && !data.cases.length ? <AdminEmptyState title={show === "open" ? "No open requests" : "No requests yet"} icon="inbox">When an owner asks to close their account or for a copy of their data, it appears here.</AdminEmptyState> : null}
      <ul className="lf-admin-request-list">
        {(data?.cases ?? []).map((item) => {
          const overdue = item.overdue;
          return (
            <li key={item.id} className="lf-admin-request">
              <div className="lf-admin-request-head">
                <strong>{TYPE[item.requestType] ?? item.requestType}</strong>
                <AdminStatusBadge status={item.status} label={STATUS[item.status] ?? item.status} />
              </div>
              <p className="lf-admin-request-meta">
                {item.email || "Account email unavailable"} · received {day(item.createdAt)} · {item.closedAt ? `closed ${day(item.closedAt)}` : <span className={overdue ? "lf-admin-request-overdue" : undefined}>answer by {day(item.dueAt)}</span>}
                {item.fromPausedVault ? " · from a paused vault" : ""}
              </p>
              {item.next.length ? (
                <div className="lf-admin-request-actions">
                  {item.next.map((status) => (
                    <button key={status} type="button" className={status === "rejected" ? "lf-admin-danger-button" : "lf-admin-row-button"} onClick={() => { setActing({ id: item.id, status }); setReason(""); }}>{STEP[status] ?? status}</button>
                  ))}
                </div>
              ) : null}
              {acting?.id === item.id ? (
                <div className="lf-admin-request-confirm">
                  <label>
                    <span>Reason for “{STEP[acting.status] ?? acting.status}” (saved to the audit log)</span>
                    <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} maxLength={500} />
                  </label>
                  <div className="lf-admin-request-actions">
                    <button type="button" className="lf-admin-primary-button" disabled={busy || !reason.trim()} onClick={() => void save()}>{busy ? "Saving…" : "Confirm"}</button>
                    <button type="button" className="lf-admin-link-button" onClick={() => setActing(null)}>Cancel</button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
