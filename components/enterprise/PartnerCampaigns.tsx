"use client";

import { useCallback, useEffect, useState } from "react";
import Icon from "@/components/ui/Icon";
import { AdminEmptyState, AdminStatFilter } from "@/components/admin/AdminPrimitives";

/**
 * Campaigns sent in this partner's name (owner, 11 Dec 2026: "Partner approves"). Legacy Fortress writes them for
 * the partner's own customers; the partner sees exactly what will be sent, in its brand, and approves or declines
 * with a note. Counts only: who receives an offer is never shown.
 */
type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;
type Campaign = { id: string; name: string; subject: string; status: string; provider: string; audience: string; partnerApproval: string; partnerNote: string | null; decidedAt: string | null; sentAt: string | null; mine: boolean; report: { sent: number; opened: number; claimed: number }; preview: string | null };
type Filter = "all" | "waiting" | "approved" | "sent";

export default function PartnerCampaigns({ authFetch }: { authFetch: AuthFetch }) {
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [canDecide, setCanDecide] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await authFetch("/api/internal/enterprise/campaigns");
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; campaigns?: Campaign[]; canDecide?: boolean; message?: string };
    if (!res.ok || !json.ok) { setMessage(json.message ?? "Campaigns couldn’t be loaded."); setCampaigns([]); return; }
    setCampaigns(json.campaigns ?? []);
    setCanDecide(json.canDecide === true);
  }, [authFetch]);
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);

  async function decide(id: string, decision: "approve" | "decline") {
    setBusy(true); setMessage("");
    const res = await authFetch("/api/internal/enterprise/campaigns", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, decision, note }) });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
    setBusy(false);
    if (!res.ok || !json.ok) { setMessage(json.message ?? "That didn’t work. Try again."); return; }
    setMessage(decision === "approve" ? "Approved. Legacy Fortress can now send it." : "Declined and sent back with your note.");
    setDeclining(null); setNote("");
    void load();
  }

  if (!campaigns) return <p className="lf-admin-muted" role="status">Loading campaigns…</p>;
  const group = (item: Campaign): Exclude<Filter, "all"> => item.status === "sent" || item.status === "sending" ? "sent" : item.partnerApproval === "waiting" ? "waiting" : "approved";
  const count = (key: Exclude<Filter, "all">) => campaigns.filter((item) => group(item) === key).length;
  const shown = filter === "all" ? campaigns : campaigns.filter((item) => group(item) === filter);
  const waiting = count("waiting");

  return (
    <div className="lf-partner-campaigns">
      <section className="lf-admin-home-summary">
        <strong>{waiting ? `${waiting} ${waiting === 1 ? "campaign needs" : "campaigns need"} your approval` : "Nothing to approve"}</strong>
        <small>Offers Legacy Fortress would send to your customers in your name. Nothing is sent until you approve it. You see counts only, never who.</small>
      </section>
      {message ? <p className="lf-admin-offer-message" role="status">{message}</p> : null}
      {campaigns.length ? <AdminStatFilter<Filter> label="Campaigns" value={filter} onChange={setFilter} allKey="all" allCount={campaigns.length} items={[
        { key: "waiting", label: "To approve", value: waiting },
        { key: "approved", label: "Approved", value: count("approved") },
        { key: "sent", label: "Sent", value: count("sent") },
      ]} /> : null}
      {!campaigns.length ? <AdminEmptyState icon="campaign" title="No campaigns yet">When Legacy Fortress prepares an offer for your customers, it appears here for you to approve.</AdminEmptyState> : (
        <div className="lf-admin-campaign-list">
          {shown.map((item) => (
            <article key={item.id} className="lf-admin-campaign">
              <header>
                <div><h3>{item.subject}</h3><small>{item.provider ? `Offer from ${item.provider}` : ""}</small></div>
                <span className={`lf-partner-campaign-state is-${group(item)}`}>{group(item) === "waiting" ? "Needs your approval" : group(item) === "sent" ? "Sent" : "Approved"}</span>
              </header>
              <p className="lf-admin-muted">{item.audience}</p>
              {item.status === "sent" ? <ol className="lf-admin-campaign-report" aria-label="Results">
                <li><strong>{item.report.sent}</strong><span>Sent</span></li>
                <li><strong>{item.report.opened}</strong><span>Opened the offer</span></li>
                <li><strong>{item.report.claimed}</strong><span>Took the code</span></li>
              </ol> : null}
              {item.preview ? (
                <details className="lf-partner-campaign-preview" open={open === item.id} onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open ? item.id : null)}>
                  <summary><Icon name="visibility" size={18} /> See the email, as your customers will</summary>
                  {open === item.id ? <iframe title={`Email preview: ${item.subject}`} sandbox="" srcDoc={item.preview} /> : null}
                </details>
              ) : null}
              {group(item) === "waiting" && canDecide && !item.mine ? (
                declining === item.id ? (
                  <div className="lf-partner-campaign-decline">
                    <label className="lf-admin-offer-field">What should change?<textarea rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></label>
                    <div className="lf-admin-offer-actions">
                      <button type="button" className="lf-primary-btn" disabled={busy || !note.trim()} onClick={() => void decide(item.id, "decline")}>Send back</button>
                      <button type="button" className="lf-admin-row-button" onClick={() => { setDeclining(null); setNote(""); }}>Go back</button>
                    </div>
                  </div>
                ) : (
                  <div className="lf-admin-offer-actions">
                    <button type="button" className="lf-primary-btn" disabled={busy} onClick={() => void decide(item.id, "approve")}>Approve</button>
                    <button type="button" className="lf-admin-row-button" disabled={busy} onClick={() => { setDeclining(item.id); setNote(""); }}>Decline</button>
                  </div>
                )
              ) : null}
              {group(item) === "waiting" && !canDecide ? <p className="lf-admin-muted">An admin at your organisation can approve this.</p> : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
