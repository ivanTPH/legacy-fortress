"use client";

import { useCallback, useEffect, useState } from "react";
import AdminDataTable, { AdminEmptyState, AdminNote, AdminStatusBadge } from "@/components/admin/AdminPrimitives";
import Icon from "@/components/ui/Icon";

/**
 * Offers (owner, 5 Dec 2026): choose an audience from fixed filters, see counts only, write the email and send it
 * to the people in that audience who said "Send me offers". Who receives it is never shown.
 */
type Filter = { key: string; label: string; vault: boolean };
type Campaign = { id: string; name: string; subject: string; status: string; uses_vault_details: boolean; audience_count: string; eligible_count: string; sent_count: number; suppressed_count: number; created_at: string; sent_at: string | null };
type Count = { audience: { label: string }; eligible: { label: string }; usesVaultDetails: boolean; canSend: boolean };
type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;

export default function AdminOffers({ authFetch }: { authFetch: AuthFetch }) {
  const [partners, setPartners] = useState<Array<{ id: string; name: string }>>([]);
  const [filters, setFilters] = useState<Filter[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [available, setAvailable] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const [organisationId, setOrganisationId] = useState("");
  const [count, setCount] = useState<Count | null>(null);
  const [counting, setCounting] = useState(false);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await authFetch("/api/internal/admin/offers");
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; available?: boolean; filters?: Filter[]; campaigns?: Campaign[]; partners?: Array<{ id: string; name: string }>; message?: string };
    if (!res.ok || !json.ok) { setMessage(json.message ?? "Offers could not be loaded."); return; }
    setFilters(json.filters ?? []);
    setPartners(json.partners ?? []);
    setCampaigns(json.campaigns ?? []);
    setAvailable(json.available !== false);
  }, [authFetch]);

  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);

  const audience = { organisationId: organisationId || null, filters: chosen };
  const post = async (payload: Record<string, unknown>) => {
    const res = await authFetch("/api/internal/admin/offers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    return { res, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };

  async function countNow(next = chosen, org = organisationId) {
    setCounting(true);
    setCount(null);
    const { res, json } = await post({ action: "count", audience: { organisationId: org || null, filters: next } });
    setCounting(false);
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "The audience could not be counted.")); return; }
    setCount(json as unknown as Count);
  }

  function toggle(key: string) {
    const next = chosen.includes(key) ? chosen.filter((item) => item !== key) : [...chosen, key];
    setChosen(next);
    void countNow(next);
  }

  async function saveDraft() {
    setBusy(true); setMessage("");
    const { res, json } = await post({ action: "create", audience, name, subject, body });
    setBusy(false);
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "The campaign could not be saved.")); return; }
    setName(""); setSubject(""); setBody("");
    setMessage("Draft saved. Check it, then choose Send.");
    void load();
  }

  async function act(campaign: Campaign, action: "send" | "cancel") {
    const question = action === "send"
      ? `Send "${campaign.subject}" now to the people in this audience who said "Send me offers"? This can't be undone.`
      : `Cancel the draft "${campaign.name}"?`;
    if (!window.confirm(question)) return;
    setBusy(true); setMessage("");
    const { res, json } = await post({ action, campaignId: campaign.id });
    setBusy(false);
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "That didn't work.")); return; }
    setMessage(action === "send" ? `Sent to ${json.sent} ${json.sent === 1 ? "person" : "people"}${Number(json.notSent) ? `; ${json.notSent} not sent (test addresses or delivery problems)` : ""}.` : "Draft cancelled.");
    void load();
  }

  const accountFilters = filters.filter((filter) => !filter.vault);
  const vaultFilters = filters.filter((filter) => filter.vault);
  const canSave = Boolean(name.trim() && subject.trim() && body.trim() && count?.canSend);

  return (
    <div className="lf-admin-offers">
      <AdminNote>Counts only. Who is in an audience is never shown. Only people who chose &ldquo;Send me offers&rdquo; receive anything; filters marked <Icon name="lock" size={14} /> use Vault details and only reach people who also allowed that. Test accounts are never emailed.</AdminNote>
      {!available ? <p className="lf-admin-muted" role="status">Sending isn&apos;t switched on yet on this site. You can still count audiences.</p> : null}
      <section className="lf-admin-funnel" aria-labelledby="offers-audience-title">
        <div className="lf-admin-funnel-head"><h2 id="offers-audience-title">1. Choose who</h2></div>
        {partners.length ? (
          <label className="lf-admin-viewing"><span>Customers of</span>
            <select value={organisationId} onChange={(event) => { setOrganisationId(event.target.value); void countNow(chosen, event.target.value); }}>
              <option value="">All partners and direct</option>
              {partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
            </select>
          </label>
        ) : null}
        <fieldset className="lf-admin-offer-filters"><legend>Account</legend>
          {accountFilters.map((filter) => <label key={filter.key}><input type="checkbox" checked={chosen.includes(filter.key)} onChange={() => toggle(filter.key)} /> {filter.label}</label>)}
        </fieldset>
        <fieldset className="lf-admin-offer-filters"><legend>Vault details <Icon name="lock" size={14} /></legend>
          {vaultFilters.map((filter) => <label key={filter.key}><input type="checkbox" checked={chosen.includes(filter.key)} onChange={() => toggle(filter.key)} /> {filter.label}</label>)}
        </fieldset>
        <div className="lf-admin-today" role="status" aria-live="polite">
          <span className="lf-admin-offer-count"><strong>{counting ? "…" : count?.audience.label ?? "–"}</strong><span>In this audience</span></span>
          <span className="lf-admin-offer-count"><strong>{counting ? "…" : count?.eligible.label ?? "–"}</strong><span>Can receive offers</span></span>
        </div>
        {count && !count.canSend ? <p className="lf-admin-muted">Fewer than 10 people can receive offers, so this audience can&apos;t be sent to.</p> : null}
        {!count && !counting ? <button type="button" className="lf-admin-row-button" onClick={() => void countNow()}>Count everyone</button> : null}
      </section>
      <section className="lf-admin-funnel" aria-labelledby="offers-message-title">
        <div className="lf-admin-funnel-head"><h2 id="offers-message-title">2. Write the email</h2></div>
        <label className="lf-admin-offer-field">Name (only you see this)<input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} placeholder="e.g. Will writers, no Will yet" /></label>
        <label className="lf-admin-offer-field">Subject<input value={subject} maxLength={150} onChange={(event) => setSubject(event.target.value)} placeholder="e.g. Making a Will is easier than you think" /></label>
        <label className="lf-admin-offer-field">Message<textarea value={body} maxLength={5000} rows={8} onChange={(event) => setBody(event.target.value)} placeholder="Plain words. Don't mention anyone's records or amounts; the same email goes to everyone in the audience." /></label>
        <p className="lf-admin-muted">An unsubscribe link and a link to their choices are added to every email.</p>
        <button type="button" className="lf-primary-btn" disabled={!canSave || busy || !available} onClick={() => void saveDraft()}>Save draft</button>
      </section>
      {message ? <p role="status" className="lf-admin-offer-message">{message}</p> : null}
      <section aria-labelledby="offers-campaigns-title">
        <h2 id="offers-campaigns-title" className="lf-admin-offers-heading">3. Campaigns</h2>
        <div className="lf-admin-table-card">
          <AdminDataTable
            caption="Offer campaigns"
            columns={[
              { key: "name", header: "Campaign", render: (item) => <><span className="lf-admin-cell-title">{item.name}</span><small>{item.subject}{item.uses_vault_details ? " · uses Vault details" : ""}</small></> },
              { key: "audience", header: "Audience", render: (item) => <>{item.eligible_count} can receive<small>{item.audience_count} in audience</small></> },
              { key: "status", header: "Status", render: (item) => <AdminStatusBadge status={item.status === "sent" ? "ok" : item.status === "cancelled" ? "unavailable" : "warning"} label={item.status === "sent" ? `Sent to ${item.sent_count}` : item.status[0].toUpperCase() + item.status.slice(1)} /> },
              { key: "actions", header: "", render: (item) => item.status === "draft" ? <span className="lf-admin-offer-actions"><button type="button" className="lf-admin-row-button" disabled={busy} onClick={() => void act(item, "send")}>Send</button><button type="button" className="lf-admin-row-button" disabled={busy} onClick={() => void act(item, "cancel")}>Cancel</button></span> : null },
            ]}
            rows={campaigns}
            getRowKey={(item) => item.id}
            emptyState={<AdminEmptyState icon="campaign" title="No campaigns yet">Choose an audience and write the email above.</AdminEmptyState>}
          />
        </div>
      </section>
    </div>
  );
}
