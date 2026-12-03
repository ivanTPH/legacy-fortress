"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import DeathReportEvidence from "@/components/admin/DeathReportEvidence";

/**
 * Probate case › Release to nominees. Nominees and executors were released when the death was confirmed
 * (Will held back); this step, once the case is approved with the grant of probate, adds the Will for nominees
 * and releases anyone still waiting. Only ID-verified people are released; the rest wait.
 */
type Readiness = { activeNominations: number; releasedNominations: number; idVerified: number; notJoined: number; executors?: { named: number; joined: number; idVerified: number; released: number } };

export default function ProbateReleasePanel({ caseId, canDecide }: { caseId: string; canDecide: boolean }) {
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [hasGrant, setHasGrant] = useState(false);
  const [deathReports, setDeathReports] = useState<Array<{ id: string; status: string; role: string; submittedAt: string | null }>>([]);
  const [evidenceChecked, setEvidenceChecked] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const call = useCallback(async (init?: RequestInit) => {
    const { data } = await supabase.auth.getSession();
    const headers = new Headers(init?.headers ?? {});
    headers.set("authorization", `Bearer ${data.session?.access_token ?? ""}`);
    if (init?.body) headers.set("content-type", "application/json");
    const res = await fetch(`/api/internal/admin/probate-cases/${encodeURIComponent(caseId)}/release`, { ...init, headers });
    return { res, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  }, [caseId]);

  const load = useCallback(async () => {
    const { res, json } = await call();
    if (res.ok && json.ok) { setReadiness(json.readiness as Readiness); setHasGrant(Boolean(json.hasGrantOfProbate)); setDeathReports((json.deathReports as typeof deathReports) ?? []); }
  }, [call]);

  useEffect(() => { void load(); }, [load]);

  async function release() {
    setBusy(true); setMessage("");
    const { res, json } = await call({ method: "POST", body: JSON.stringify({ reason }) });
    setBusy(false);
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "The release didn’t go through.")); return; }
    const released = Number(json.released ?? 0);
    const waiting = Number(json.waitingForId ?? 0);
    setMessage(`${released} nominee${released === 1 ? "" : "s"} released.${waiting ? ` ${waiting} waiting for their ID check.` : ""}`);
    setReason("");
    await load();
  }

  if (!readiness) return null;
  const total = readiness.activeNominations + readiness.releasedNominations;
  const executors = readiness.executors ?? { named: 0, joined: 0, idVerified: 0, released: 0 };
  return <section className="lf-admin-table-card lf-admin-form-card" aria-label="Release to nominees">
    <h2>Release to nominees</h2>
    <p className="lf-admin-muted">Only a person can release a Vault. Look at the death certificate and the reporter’s fresh ID check first. If anything worries you, ask for more evidence; nothing unlocks until you release.</p>
    {deathReports.length ? <div className="lf-admin-death-reports">{deathReports.map((report) => <DeathReportEvidence key={report.id} report={report} canDecide={canDecide} />)}</div> : <p className="lf-admin-muted">No death report has been made for this Vault yet.</p>}
    {executors.named ? <dl className="lf-admin-keyvalues" aria-label="Executors named on the Will">
      <div><dt>Executors on the Will</dt><dd>{executors.named}</dd></div>
      <div><dt>Joined</dt><dd>{executors.joined}</dd></div>
      <div><dt>ID verified</dt><dd>{executors.idVerified}</dd></div>
      <div><dt>Can see the Will</dt><dd>{executors.released}</dd></div>
    </dl> : null}
    {total === 0 ? <p className="lf-admin-muted">{executors.named ? "The owner didn’t nominate anyone for later. Executors get the Will once the death is confirmed and their ID is checked." : "The owner didn’t nominate anyone for later."}</p> : <>
      <dl className="lf-admin-keyvalues">
        <div><dt>Nominated</dt><dd>{total}</dd></div>
        <div><dt>Released</dt><dd>{readiness.releasedNominations}</dd></div>
        <div><dt>Ready (ID verified)</dt><dd>{readiness.idVerified}</dd></div>
        <div><dt>Not joined yet</dt><dd>{readiness.notJoined}</dd></div>
      </dl>
      {!hasGrant ? <p className="lf-admin-muted">Nominees already see their records (not the Will) since the death was confirmed. Adding the Will waits for the grant of probate: add it to this case’s evidence first.</p> : null}
      {message ? <p className="lf-admin-muted" role="status">{message}</p> : null}
      {canDecide && (readiness.activeNominations > 0 || (hasGrant && readiness.releasedNominations > 0)) ? <>
        <label className="lf-admin-field">Decision notes (required)
          <textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="What you checked before releasing" />
        </label>
        <label className="lf-admin-field lf-admin-check"><input type="checkbox" checked={evidenceChecked} onChange={(event) => setEvidenceChecked(event.target.checked)} />{hasGrant ? "I’ve looked at the death certificate, the grant of probate and the reporter’s ID check, and I’m satisfied" : "I’ve looked at the death certificate and the reporter’s ID check, and I’m satisfied"}</label>
        <button type="button" className="lf-admin-primary-button" disabled={busy || !reason.trim() || !evidenceChecked || (readiness.idVerified === 0 && !(hasGrant && readiness.releasedNominations > 0))} onClick={() => void release()}>
          {busy ? "Releasing…" : hasGrant ? "Release, including the Will" : `Release to ${readiness.idVerified} nominee${readiness.idVerified === 1 ? "" : "s"} (Will held until probate)`}
        </button>
        {readiness.idVerified < readiness.activeNominations ? <p className="lf-admin-muted">Nominees without a verified ID stay locked. Run the release again once they’ve verified.</p> : null}
      </> : null}
    </>}
  </section>;
}
