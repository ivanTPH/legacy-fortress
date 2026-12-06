"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminEmptyState, AdminNote, AdminStatusBadge } from "@/components/admin/AdminPrimitives";
import Icon from "@/components/ui/Icon";

/**
 * Offers (owner, 5–6 Dec 2026). Build an audience (one answer per question, all must match), write the email with
 * a picture and links to an approved provider, have a second admin approve, send, and follow the numbers.
 * Counts only: who is in an audience, clicked or claimed is never shown.
 */
type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;
type Question = { label: string; vault: boolean; options: Record<string, string> };
type Segment = { organisationId: string | null; has: string[] } & Record<string, string | string[] | null>;
type Provider = { id: string; name: string; website_url: string; website_host: string; logo_url: string | null; status: string };
type SavedSegment = { id: string; name: string; definition: Segment | null; summary: string };
type Report = { eligible: string; sent: string; notSent: string; opened: string; claimed: string; toProvider: string; unsubscribed: string; links: Array<{ label: string; clicks: string }> };
type Campaign = { id: string; name: string; subject: string; status: string; offerCode: string | null; usesVaultDetails: boolean; provider: string; audience: string; mine: boolean; createdAt: string; sentAt: string | null; report: Report; trackedLinks: Array<{ label: string; url: string }> };
type Count = { summary: string; usesVaultDetails: boolean; audience: { label: string }; consenting: { label: string }; eligible: { label: string }; canSend: boolean };
type Tab = "new" | "campaigns" | "audiences" | "providers";

const STATUS_LABEL: Record<string, string> = { draft: "Draft", awaiting_approval: "Waiting for approval", approved: "Approved, ready to send", sending: "Sending", sent: "Sent", cancelled: "Cancelled" };

export default function AdminOffers({ authFetch }: { authFetch: AuthFetch }) {
  const [tab, setTab] = useState<Tab>("new");
  const [questions, setQuestions] = useState<Record<string, Question>>({});
  const [hasRecorded, setHasRecorded] = useState<Record<string, string>>({});
  const [partners, setPartners] = useState<Array<{ id: string; name: string }>>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [segments, setSegments] = useState<SavedSegment[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [available, setAvailable] = useState(true);
  const [testSite, setTestSite] = useState(false);
  const [copied, setCopied] = useState("");
  const [segment, setSegment] = useState<Segment | null>(null);
  const [count, setCount] = useState<Count | null>(null);
  const [counting, setCounting] = useState(false);
  const [draft, setDraft] = useState({ name: "", subject: "", heading: "", body: "", providerId: "", offerCode: "", offerDetails: "", imagePath: "", imageUrl: "" });
  const [links, setLinks] = useState<Array<{ label: string; url: string }>>([{ label: "", url: "" }]);
  const [preview, setPreview] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState({ name: "", websiteUrl: "", logoPath: "" });
  // In-app confirmation (Admin never uses browser pop-ups for actions).
  const [confirming, setConfirming] = useState<{ text: string; yes: string; run: () => void } | null>(null);
  const [segmentName, setSegmentName] = useState("");

  const post = useCallback(async (payload: Record<string, unknown>) => {
    const res = await authFetch("/api/internal/admin/offers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    return { res, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  }, [authFetch]);

  const load = useCallback(async () => {
    const res = await authFetch("/api/internal/admin/offers");
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "Offers could not be loaded.")); return; }
    setQuestions((json.questions ?? {}) as Record<string, Question>);
    setHasRecorded((json.hasRecorded ?? {}) as Record<string, string>);
    setPartners((json.partners ?? []) as Array<{ id: string; name: string }>);
    setProviders((json.providers ?? []) as Provider[]);
    setSegments((json.segments ?? []) as SavedSegment[]);
    setCampaigns((json.campaigns ?? []) as Campaign[]);
    setAvailable(json.available !== false);
    setTestSite(json.testSite === true);
    setSegment((current) => current ?? (json.emptySegment as Segment));
  }, [authFetch]);

  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);

  const countNow = useCallback(async (next: Segment) => {
    setCounting(true);
    const { res, json } = await post({ action: "count", segment: next });
    setCounting(false);
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "The audience could not be counted.")); setCount(null); return; }
    setCount(json as unknown as Count);
  }, [post]);

  useEffect(() => {
    if (!segment) return;
    const timer = window.setTimeout(() => { void countNow(segment); }, 350);
    return () => window.clearTimeout(timer);
  }, [segment, countNow]);

  const update = (key: string, value: string | null) => setSegment((current) => (current ? { ...current, [key]: value } : current));
  const toggleHas = (key: string) => setSegment((current) => (current ? { ...current, has: current.has.includes(key) ? current.has.filter((item) => item !== key) : [...current.has, key] } : current));

  async function upload(file: File, kind: "campaign" | "provider") {
    const form = new FormData();
    form.set("file", file);
    form.set("kind", kind);
    setBusy(true);
    const res = await authFetch("/api/internal/admin/offers/images", { method: "POST", body: form });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; path?: string; url?: string; message?: string };
    setBusy(false);
    if (!json.ok || !json.path) { setMessage(json.message ?? "The picture could not be uploaded."); return; }
    if (kind === "campaign") setDraft((current) => ({ ...current, imagePath: json.path!, imageUrl: json.url ?? "" }));
    else setProvider((current) => ({ ...current, logoPath: json.path! }));
  }

  const campaignPayload = () => ({ ...draft, segment, links: links.filter((link) => link.label || link.url) });

  async function showPreview() {
    setMessage("");
    const { res, json } = await post({ action: "preview", ...campaignPayload() });
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "The preview could not be made.")); return; }
    setPreview(String(json.html ?? ""));
  }

  async function saveCampaign() {
    setBusy(true); setMessage("");
    const { res, json } = await post({ action: "create", ...campaignPayload() });
    setBusy(false);
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "The campaign could not be saved.")); return; }
    setDraft({ name: "", subject: "", heading: "", body: "", providerId: "", offerCode: "", offerDetails: "", imagePath: "", imageUrl: "" });
    setLinks([{ label: "", url: "" }]);
    setPreview(null);
    setMessage("Saved as a draft. Open Campaigns to send it for approval.");
    setTab("campaigns");
    void load();
  }

  async function act(campaign: Campaign, action: "submit" | "approve" | "cancel" | "send") {
    const questionText: Record<string, string> = {
      submit: `Send "${campaign.name}" to another admin for approval? You won't be able to change it after this.`,
      approve: `Approve "${campaign.name}"? Check the words, links and audience first.`,
      cancel: `Cancel "${campaign.name}"?`,
      send: `Send "${campaign.subject}" now to the people in this audience who chose to receive offers? This can't be undone.`,
    };
    setConfirming({ text: questionText[action], yes: action === "send" ? "Send now" : action === "approve" ? "Approve" : action === "submit" ? "Send for approval" : "Cancel campaign", run: () => void runAction(campaign, action) });
  }

  async function runAction(campaign: Campaign, action: "submit" | "approve" | "cancel" | "send") {
    setConfirming(null);
    setBusy(true); setMessage("");
    const { res, json } = await post({ action, id: campaign.id });
    setBusy(false);
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "That didn't work.")); return; }
    setMessage(action === "send" ? `Sent to ${json.sent}. Not sent: ${json.notSent} (test addresses or delivery problems).` : action === "approve" ? "Approved. It can now be sent." : action === "submit" ? "Sent for approval." : "Cancelled.");
    void load();
  }

  async function saveSegment() {
    const name = segmentName.trim();
    if (!name) { setMessage("Give the audience a name first."); return; }
    const { res, json } = await post({ action: "segment_save", name, segment });
    if (res.ok && json.ok) setSegmentName("");
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "It could not be saved.")); return; }
    setMessage("Audience saved.");
    void load();
  }

  async function addProvider() {
    setBusy(true); setMessage("");
    const { res, json } = await post({ action: "provider_create", ...provider });
    setBusy(false);
    if (!res.ok || !json.ok) { setMessage(String(json.message ?? "The provider could not be saved.")); return; }
    setProvider({ name: "", websiteUrl: "", logoPath: "" });
    setMessage("Provider added.");
    void load();
  }

  const activeProviders = useMemo(() => providers.filter((item) => item.status === "active"), [providers]);
  const chosenProvider = activeProviders.find((item) => item.id === draft.providerId) ?? null;
  const waiting = campaigns.filter((item) => item.status === "awaiting_approval" && !item.mine).length;
  const canSave = Boolean(draft.name.trim() && draft.subject.trim() && draft.body.trim() && draft.providerId && count?.canSend && available);

  if (!segment) return <p className="lf-admin-muted" role="status">Loading offers…</p>;

  return (
    <div className="lf-admin-offers">
      <div className="lf-admin-offers-tabs" role="tablist" aria-label="Offers">
        {([["new", "New campaign"], ["campaigns", `Campaigns${waiting ? ` (${waiting} to approve)` : ""}`], ["audiences", "Saved audiences"], ["providers", "Providers"]] as Array<[Tab, string]>).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-active" : ""} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      {!available ? <p className="lf-admin-offer-message" role="status">Campaigns aren&apos;t switched on yet on this site (the database change is waiting for approval). You can still count audiences.</p> : null}
      {message ? <p role="status" className="lf-admin-offer-message">{message}</p> : null}
      {confirming ? (
        <div className="lf-admin-offer-confirm" role="alertdialog" aria-modal="true" aria-labelledby="offers-confirm-text">
          <p id="offers-confirm-text">{confirming.text}</p>
          <div className="lf-admin-offer-actions">
            <button type="button" className="lf-primary-btn" onClick={confirming.run} autoFocus>{confirming.yes}</button>
            <button type="button" className="lf-admin-row-button" onClick={() => setConfirming(null)}>Go back</button>
          </div>
        </div>
      ) : null}

      {tab === "new" ? (
        <>
          <section className="lf-admin-funnel" aria-labelledby="offers-who">
            <div className="lf-admin-funnel-head"><h2 id="offers-who">1. Who</h2>{segments.length ? (
              <select aria-label="Use a saved audience" value="" onChange={(event) => { const saved = segments.find((item) => item.id === event.target.value); if (saved?.definition) setSegment(saved.definition); }}>
                <option value="">Use a saved audience…</option>
                {segments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            ) : null}</div>
            <div className="lf-admin-segment-grid">
              {partners.length ? (
                <label>Customers of<select value={segment.organisationId ?? ""} onChange={(event) => update("organisationId", event.target.value || null)}>
                  <option value="">All partners and direct</option>
                  {partners.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></label>
              ) : null}
              {Object.entries(questions).map(([key, question]) => (
                <label key={key}><span className="lf-admin-segment-label">{question.label}{question.vault ? <Icon name="lock" size={14} /> : null}</span>
                  <select data-question={key} value={String(segment[key] ?? "any")} onChange={(event) => update(key, event.target.value)}>
                    {Object.entries(question.options).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <fieldset className="lf-admin-offer-filters"><legend>Also has recorded <Icon name="lock" size={14} /></legend>
              {Object.entries(hasRecorded).map(([key, label]) => <label key={key}><input type="checkbox" checked={segment.has.includes(key)} onChange={() => toggleHas(key)} /> {label[0].toUpperCase() + label.slice(1)}</label>)}
            </fieldset>
            <p className="lf-admin-segment-sentence" aria-live="polite"><strong>{count?.summary ?? "Everyone"}</strong></p>
            <div className="lf-admin-offer-counts" role="status" aria-live="polite">
              <span className="lf-admin-offer-count"><strong>{counting ? "…" : count?.audience.label ?? "–"}</strong><span>Match</span></span>
              <span className="lf-admin-offer-count"><strong>{counting ? "…" : count?.consenting.label ?? "–"}</strong><span>Chose to receive offers{count?.usesVaultDetails ? " (and allowed Vault details)" : ""}</span></span>
              <span className="lf-admin-offer-count"><strong>{counting ? "…" : count?.eligible.label ?? "–"}</strong><span>Can be sent now (no offer in 30 days)</span></span>
            </div>
            {count && !count.canSend ? <p className="lf-admin-muted">Fewer than 10 can be sent to now, so this audience can&apos;t be used yet.</p> : null}
            <p className="lf-admin-muted"><Icon name="lock" size={14} /> uses Vault details: only reaches people who allowed it. {testSite ? "On this TEST site, test accounts are included so you can try the whole flow; they are never emailed and show as \u201cnot sent\u201d." : "Test accounts are never included."}</p>
            <div className="lf-admin-offer-actions">
              <input className="lf-admin-offer-inline" aria-label="Name for this audience" placeholder="Name, e.g. No Will, estate over £1m" value={segmentName} maxLength={120} onChange={(event) => setSegmentName(event.target.value)} />
              <button type="button" className="lf-admin-row-button" disabled={!segmentName.trim()} onClick={() => void saveSegment()}>Save this audience</button>
            </div>
          </section>

          <section className="lf-admin-funnel" aria-labelledby="offers-what">
            <div className="lf-admin-funnel-head"><h2 id="offers-what">2. The email</h2></div>
            {activeProviders.length ? (
              <label className="lf-admin-offer-field">Provider<select data-field="provider" value={draft.providerId} onChange={(event) => setDraft({ ...draft, providerId: event.target.value })}>
                <option value="">Choose…</option>
                {activeProviders.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.website_host})</option>)}
              </select></label>
            ) : <p className="lf-admin-muted">Add an approved provider first (Providers tab).</p>}
            <label className="lf-admin-offer-field">Campaign name (only admins see this)<input value={draft.name} maxLength={120} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
            <label className="lf-admin-offer-field">Subject<input value={draft.subject} maxLength={150} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} placeholder="e.g. Making a Will is easier than you think" /></label>
            <label className="lf-admin-offer-field">Heading (optional)<input value={draft.heading} maxLength={150} onChange={(event) => setDraft({ ...draft, heading: event.target.value })} /></label>
            <label className="lf-admin-offer-field">Message<textarea value={draft.body} maxLength={5000} rows={7} onChange={(event) => setDraft({ ...draft, body: event.target.value })} placeholder="Plain words. Don't mention anyone's records or amounts; everyone in the audience gets the same email." /></label>
            <label className="lf-admin-offer-field">Picture (optional, PNG or JPEG up to 2 MB)<input type="file" accept="image/png,image/jpeg" onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file, "campaign"); }} /></label>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {draft.imageUrl ? <img src={draft.imageUrl} alt="" className="lf-admin-offer-image" /> : null}
            <label className="lf-admin-offer-field">Offer code (optional; shown on the offer page when someone presses &ldquo;Get my offer code&rdquo;)<input value={draft.offerCode} maxLength={30} onChange={(event) => setDraft({ ...draft, offerCode: event.target.value.toUpperCase() })} placeholder="e.g. LFWILL12" /></label>
            <label className="lf-admin-offer-field">Offer details (optional, on the offer page)<textarea value={draft.offerDetails} maxLength={1000} rows={3} onChange={(event) => setDraft({ ...draft, offerDetails: event.target.value })} placeholder="e.g. 20% off a single Will until 31 January." /></label>
            <fieldset className="lf-admin-offer-links"><legend>Links to {chosenProvider ? chosenProvider.website_host : "the provider"} (each one is counted)</legend>
              {links.map((link, index) => (
                <div key={index} className="lf-admin-offer-link-row">
                  <input aria-label={`Link ${index + 1} label`} placeholder="Button text, e.g. Book a call" value={link.label} maxLength={60} onChange={(event) => setLinks(links.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)))} />
                  <input aria-label={`Link ${index + 1} address`} placeholder={chosenProvider ? `https://${chosenProvider.website_host}/…` : "https://…"} value={link.url} onChange={(event) => setLinks(links.map((item, i) => (i === index ? { ...item, url: event.target.value } : item)))} />
                  {links.length > 1 ? <button type="button" className="lf-admin-row-button" aria-label={`Remove link ${index + 1}`} onClick={() => setLinks(links.filter((_, i) => i !== index))}><Icon name="close" size={16} /></button> : null}
                </div>
              ))}
              {links.length < 4 ? <button type="button" className="lf-admin-row-button" onClick={() => setLinks([...links, { label: "", url: "" }])}>Add a link</button> : null}
            </fieldset>
            <p className="lf-admin-muted">Every email gets a &ldquo;See the offer&rdquo; button (opens the Legacy Fortress offer page), an unsubscribe link and a link to their choices.</p>
            <div className="lf-admin-offer-actions">
              <button type="button" className="lf-admin-row-button" onClick={() => void showPreview()}>Preview</button>
              <button type="button" className="lf-primary-btn" disabled={!canSave || busy} onClick={() => void saveCampaign()}>Save draft</button>
            </div>
            {preview !== null ? (
              <div className="lf-admin-offer-preview">
                <div className="lf-admin-offer-preview-head"><strong>Preview</strong><button type="button" className="lf-admin-row-button" onClick={() => setPreview(null)}>Close</button></div>
                <iframe title="Email preview" sandbox="" srcDoc={preview} />
              </div>
            ) : null}
          </section>
        </>
      ) : null}

      {tab === "campaigns" ? (
        campaigns.length ? (
          <div className="lf-admin-campaign-list">
            {campaigns.map((item) => (
              <article key={item.id} className="lf-admin-campaign">
                <header>
                  <div><h3>{item.name}</h3><small>{item.subject} · {item.provider}{item.offerCode ? ` · code ${item.offerCode}` : ""}</small></div>
                  <AdminStatusBadge status={item.status === "sent" ? "ok" : item.status === "cancelled" ? "unavailable" : "warning"} label={STATUS_LABEL[item.status] ?? item.status} />
                </header>
                <p className="lf-admin-muted">{item.audience}{item.usesVaultDetails ? " · uses Vault details" : ""}</p>
                {item.status === "sent" ? (
                  <ol className="lf-admin-campaign-report" aria-label="Results">
                    <li><strong>{item.report.sent}</strong><span>Sent</span></li>
                    <li><strong>{item.report.opened}</strong><span>Opened the offer</span></li>
                    <li><strong>{item.report.claimed}</strong><span>Took the code</span></li>
                    <li><strong>{item.report.toProvider}</strong><span>Went to the provider</span></li>
                    <li><strong>{item.report.unsubscribed}</strong><span>Unsubscribed</span></li>
                  </ol>
                ) : null}
                {["approved", "sending", "sent"].includes(item.status) && item.trackedLinks.length ? (
                  <details className="lf-admin-tracked-links">
                    <summary>Tracked links ({item.trackedLinks.length}){item.status === "sent" ? "" : " · count once sent"}</summary>
                    <p className="lf-admin-muted">These links are made for this campaign. Every click on them is counted here, wherever you use them.</p>
                    <ul>{item.trackedLinks.map((link) => (
                      <li key={link.url}><span><strong>{link.label}</strong><code>{link.url}</code></span>
                        <button type="button" className="lf-admin-row-button" onClick={() => { void navigator.clipboard?.writeText(link.url).then(() => { setCopied(link.url); window.setTimeout(() => setCopied(""), 2000); }); }}>{copied === link.url ? "Copied" : "Copy"}</button></li>
                    ))}</ul>
                  </details>
                ) : null}
                {item.status === "sent" && item.report.links.length ? <p className="lf-admin-muted">Clicks: {item.report.links.map((link) => `${link.label} ${link.clicks}`).join(" · ")}{item.report.notSent !== "0" ? ` · Not sent: ${item.report.notSent}` : ""}</p> : null}
                <div className="lf-admin-offer-actions">
                  {item.status === "draft" ? <button type="button" className="lf-admin-row-button" disabled={busy} onClick={() => void act(item, "submit")}>Send for approval</button> : null}
                  {item.status === "awaiting_approval" && !item.mine ? <button type="button" className="lf-admin-row-button" disabled={busy} onClick={() => void act(item, "approve")}>Approve</button> : null}
                  {item.status === "awaiting_approval" && item.mine ? <span className="lf-admin-muted">Waiting for another admin to approve</span> : null}
                  {item.status === "approved" ? <button type="button" className="lf-primary-btn" disabled={busy} onClick={() => void act(item, "send")}>Send now</button> : null}
                  {["draft", "awaiting_approval", "approved"].includes(item.status) ? <button type="button" className="lf-admin-row-button" disabled={busy} onClick={() => void act(item, "cancel")}>Cancel</button> : null}
                  <a href={`/admin/audit?resource=${item.id}`} className="lf-admin-row-button">History</a>
                </div>
              </article>
            ))}
          </div>
        ) : <AdminEmptyState icon="campaign" title="No campaigns yet">Start one in New campaign.</AdminEmptyState>
      ) : null}

      {tab === "audiences" ? (
        segments.length ? (
          <ul className="lf-admin-saved-audiences">
            {segments.map((item) => (
              <li key={item.id}><div><strong>{item.name}</strong><small>{item.summary}</small></div>
                <span className="lf-admin-offer-actions">
                  <button type="button" className="lf-admin-row-button" onClick={() => { if (item.definition) setSegment(item.definition); setTab("new"); }}>Use</button>
                  <button type="button" className="lf-admin-row-button" onClick={() => void post({ action: "segment_archive", id: item.id }).then(() => load())}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
        ) : <AdminEmptyState icon="group" title="No saved audiences">Build one in New campaign and choose Save this audience.</AdminEmptyState>
      ) : null}

      {tab === "providers" ? (
        <>
          <AdminNote>Only approved providers can appear in offers, and links can only go to their website. Use the logo file the provider sends you; never redraw one.</AdminNote>
          <section className="lf-admin-funnel" aria-labelledby="offers-provider-new">
            <div className="lf-admin-funnel-head"><h2 id="offers-provider-new">Add a provider</h2></div>
            <label className="lf-admin-offer-field">Name<input value={provider.name} maxLength={120} onChange={(event) => setProvider({ ...provider, name: event.target.value })} /></label>
            <label className="lf-admin-offer-field">Website<input value={provider.websiteUrl} placeholder="https://www.example.co.uk" onChange={(event) => setProvider({ ...provider, websiteUrl: event.target.value })} /></label>
            <label className="lf-admin-offer-field">Official logo (optional, PNG or JPEG)<input type="file" accept="image/png,image/jpeg" onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file, "provider"); }} /></label>
            <button type="button" className="lf-primary-btn" disabled={busy || !provider.name.trim() || !provider.websiteUrl.trim() || !available} onClick={() => void addProvider()}>Add provider</button>
          </section>
          {providers.length ? (
            <ul className="lf-admin-saved-audiences">
              {providers.map((item) => (
                <li key={item.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {item.logo_url ? <img src={item.logo_url} alt="" className="lf-admin-provider-logo" /> : null}
                  <div><strong>{item.name}</strong><small>{item.website_host}{item.status === "archived" ? " · archived" : ""}</small></div>
                  {item.status === "active" ? <button type="button" className="lf-admin-row-button" onClick={() => void post({ action: "provider_archive", id: item.id }).then(() => load())}>Archive</button> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
