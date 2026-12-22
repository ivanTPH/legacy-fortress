"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminEmptyState, AdminNote, AdminStatusBadge } from "@/components/admin/AdminPrimitives";
import Icon from "@/components/ui/Icon";
import { brandCssVariables, contrastRatio, PARTNER_COMPANIONS, PARTNER_SCENES, textOn, validateBrand } from "@/lib/partners/branding";

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;
type Code = { id: string; code: string; label: string | null; status: string };
type Brand = { display_name: string; logo_path: string | null; logo_url: string | null; primary_color: string; accent_color: string; icon_style: string; support_email: string | null; support_phone: string | null; welcome_text: string | null; status: string; scene?: string | null; companion?: string | null; preview_code_hash?: string | null };
type Partner = { id: string; name: string; brand: Brand | null; codes: Code[] };
type ReportRow = { organisationId: string; name: string; pending: number; customers: number; paying: number; monthlyRevenue: number; monthlyCommission: number };

const money = (value: number) => `£${value.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const EMPTY = { displayName: "", logoPath: "", logoUrl: "", primaryColor: "#8C4A32", accentColor: "#8C4A32", iconStyle: "rounded", supportEmail: "", supportPhone: "", welcomeText: "", scene: "", companion: "", previewCode: "", clearPreviewCode: false };

/**
 * Partners › Branding (owner, 8 Dec 2026). Set a partner's logo, colours and icon style, with a live preview,
 * the partner's links and a counts-only report. Branding changes the look only, never data or functions.
 */
export default function AdminPartnerBranding({ authFetch }: { authFetch: AuthFetch }) {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [report, setReport] = useState<ReportRow[]>([]);
  const [pendingSchema, setPendingSchema] = useState(false);
  const [selected, setSelected] = useState("");
  const [form, setForm] = useState({ ...EMPTY });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [newCode, setNewCode] = useState("");
  const [move, setMove] = useState({ email: "", reason: "" });

  const load = useCallback(async () => {
    const response = await authFetch("/api/internal/admin/partner-branding");
    const json = await response.json().catch(() => null) as { ok?: boolean; partners?: Partner[]; report?: ReportRow[]; pendingSchema?: boolean; message?: string } | null;
    if (!json?.ok) { setMessage(json?.message ?? "Partners couldn’t be loaded."); return; }
    setPartners(json.partners ?? []); setReport(json.report ?? []); setPendingSchema(Boolean(json.pendingSchema));
    setSelected((current) => current || json.partners?.[0]?.id || "");
  }, [authFetch]);
  useEffect(() => { void load(); }, [load]);

  const partner = partners.find((row) => row.id === selected) ?? null;
  useEffect(() => {
    const brand = partner?.brand;
    setForm(brand ? {
      displayName: brand.display_name, logoPath: brand.logo_path ?? "", logoUrl: brand.logo_url ?? "", primaryColor: brand.primary_color, accentColor: brand.accent_color,
      iconStyle: brand.icon_style, supportEmail: brand.support_email ?? "", supportPhone: brand.support_phone ?? "", welcomeText: brand.welcome_text ?? "",
      scene: brand.scene ?? "", companion: brand.companion ?? "", previewCode: "", clearPreviewCode: false,
    } : { ...EMPTY, displayName: partner?.name ?? "" });
    setMessage("");
  }, [partner]);

  const checked = useMemo(() => validateBrand(form), [form]);
  const set = (key: keyof typeof EMPTY, value: string) => setForm((current) => ({ ...current, [key]: value }));

  async function post(payload: Record<string, unknown>, done: string) {
    setBusy(true); setMessage("");
    try {
      const response = await authFetch("/api/internal/admin/partner-branding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organisationId: selected, ...payload }) });
      const json = await response.json().catch(() => null) as { ok?: boolean; message?: string } | null;
      setMessage(json?.ok ? done : json?.message ?? "That didn’t work. Please try again.");
      if (json?.ok) await load();
      return Boolean(json?.ok);
    } finally { setBusy(false); }
  }

  async function uploadLogo(file: File) {
    setBusy(true); setMessage("");
    try {
      const data = new FormData(); data.append("file", file); data.append("kind", "partner");
      const response = await authFetch("/api/internal/admin/offers/images", { method: "POST", body: data });
      const json = await response.json().catch(() => null) as { ok?: boolean; path?: string; url?: string; message?: string } | null;
      if (!json?.ok || !json.path) { setMessage(json?.message ?? "The logo couldn’t be uploaded."); return; }
      setForm((current) => ({ ...current, logoPath: json.path ?? "", logoUrl: json.url ?? "" }));
      setMessage("Logo uploaded. Save to keep it.");
    } finally { setBusy(false); }
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const previewVars = checked.ok || (/^#[0-9A-Fa-f]{6}$/.test(form.primaryColor) && /^#[0-9A-Fa-f]{6}$/.test(form.accentColor))
    ? brandCssVariables({ primaryColor: form.primaryColor, accentColor: form.accentColor }) : {};
  const iconFont = form.iconStyle === "outlined" ? "Material Symbols Outlined" : "Material Symbols Rounded";

  if (!partners.length) return <AdminEmptyState title="No partners yet">Add a partner under Partners › Organisations first, then set its branding here.</AdminEmptyState>;

  return <div className="lf-admin-partner-branding">
    {pendingSchema ? <AdminNote icon="warning">Branding and links need the approved database change before they can be saved.</AdminNote> : null}
    <label className="lf-pb-field lf-pb-partner">Partner
      <select value={selected} onChange={(event) => setSelected(event.target.value)}>
        {partners.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>
    </label>

    <div className="lf-pb-grid">
      <section className="lf-pb-form" aria-label="Branding">
        <h2>Look and feel {partner?.brand ? <AdminStatusBadge status={partner.brand.status === "published" ? "active" : "draft"} label={partner.brand.status === "published" ? "Live" : "Draft"} /> : null}</h2>
        <label className="lf-pb-field">Name customers see<input value={form.displayName} onChange={(event) => set("displayName", event.target.value)} placeholder="e.g. Co-op Funeralcare" /></label>
        <div className="lf-pb-field">Logo
          <div className="lf-pb-logo">
            {form.logoUrl ? <img src={form.logoUrl} alt="" /> : <span className="lf-pb-logo-empty">No logo</span>}
            <label className="lf-secondary-btn">Upload PNG or JPEG<input type="file" accept="image/png,image/jpeg" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadLogo(file); event.target.value = ""; }} /></label>
            {form.logoUrl ? <button type="button" className="lf-link-btn" onClick={() => setForm((current) => ({ ...current, logoPath: "", logoUrl: "" }))}>Remove</button> : null}
          </div>
          <small>Use the partner’s own official logo file, ideally on a transparent or white background.</small>
        </div>
        {(["primaryColor", "accentColor"] as const).map((key) => <label key={key} className="lf-pb-field">{key === "primaryColor" ? "Main colour (buttons)" : "Accent colour (links, icons, focus)"}
          <span className="lf-pb-colour"><input type="color" value={/^#[0-9A-Fa-f]{6}$/.test(form[key]) ? form[key] : "#8C4A32"} onChange={(event) => set(key, event.target.value.toUpperCase())} aria-label={`${key === "primaryColor" ? "Main" : "Accent"} colour picker`} />
            <input value={form[key]} onChange={(event) => set(key, event.target.value.trim())} maxLength={7} />
            {/^#[0-9A-Fa-f]{6}$/.test(form[key]) ? <small>{key === "primaryColor" ? `Text on it: ${contrastRatio(form[key], textOn(form[key])).toFixed(1)}:1` : `On white: ${contrastRatio(form[key], "#FFFFFF").toFixed(1)}:1`} (needs 4.5)</small> : null}
          </span>
        </label>)}
        <fieldset className="lf-pb-field"><legend>Icon style</legend>
          {(["rounded", "outlined"] as const).map((style) => <label key={style} className="lf-pb-radio"><input type="radio" name="icon-style" checked={form.iconStyle === style} onChange={() => set("iconStyle", style)} />
            <span className="lf-pb-icon-sample" style={{ fontFamily: style === "outlined" ? "Material Symbols Outlined" : "Material Symbols Rounded" }} aria-hidden="true">home</span>{style === "rounded" ? "Rounded (Legacy Fortress)" : "Outlined"}</label>)}
        </fieldset>
        <label className="lf-pb-field">Welcome message on the partner’s sign-up page<textarea rows={3} maxLength={400} value={form.welcomeText} onChange={(event) => set("welcomeText", event.target.value)} /></label>
        <label className="lf-pb-field">Picture on the welcome page and Home
          <select value={form.scene} onChange={(event) => set("scene", event.target.value)}>
            <option value="">No picture</option>
            {PARTNER_SCENES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          {form.scene ? <img className="lf-pb-art" src={`/partner-art/${form.scene}.svg`} alt="" /> : null}
          <small>Legacy Fortress’s own illustrations, free for every partner to use.</small>
        </label>
        <label className="lf-pb-field">Small companion in the corner
          <select value={form.companion} onChange={(event) => set("companion", event.target.value)}>
            <option value="">None</option>
            {PARTNER_COMPANIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label className="lf-pb-field">Preview code (keeps the welcome page hidden until launch)
          <input value={form.previewCode} onChange={(event) => set("previewCode", event.target.value.trim())} maxLength={20} autoComplete="off" placeholder={partner?.brand?.preview_code_hash ? "A code is set: type a new one to change it" : "e.g. pc5454"} />
          {partner?.brand?.preview_code_hash ? <span className="lf-pb-radio"><input type="checkbox" checked={Boolean(form.clearPreviewCode)} onChange={(event) => setForm((current) => ({ ...current, clearPreviewCode: event.target.checked }))} />Remove the preview code (make the page public)</span> : null}
          <small>This only hides the welcome page. It doesn’t protect anyone’s data.</small>
        </label>
        <label className="lf-pb-field">Support email<input type="email" value={form.supportEmail} onChange={(event) => set("supportEmail", event.target.value)} /></label>
        <label className="lf-pb-field">Support phone<input value={form.supportPhone} onChange={(event) => set("supportPhone", event.target.value)} /></label>
        {!checked.ok ? <ul className="lf-pb-problems">{checked.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul> : null}
        <div className="lf-pb-actions">
          <button type="button" className="lf-primary-btn" disabled={busy || !checked.ok} onClick={() => void post({ action: "save_brand", ...form }, "Branding saved.")}>Save</button>
          {partner?.brand ? <button type="button" className="lf-secondary-btn" disabled={busy}
            onClick={() => { const live = partner.brand?.status === "published"; if (window.confirm(live ? "Take this branding down? Customers will see the standard Legacy Fortress look." : "Publish this branding? The partner’s customers will see it straight away.")) void post({ action: "set_status", status: live ? "draft" : "published" }, live ? "Branding taken down." : "Branding is live."); }}>
            {partner.brand.status === "published" ? "Take down" : "Publish"}</button> : null}
        </div>
        {message ? <p className="lf-pb-message" role="status">{message}</p> : null}
      </section>

      <section className="lf-pb-preview" aria-label="Preview" style={previewVars as React.CSSProperties}>
        <h2>Preview</h2>
        <div className="lf-pb-mock">
          <aside className="lf-pb-mock-side">
            <div className="lf-pb-mock-brand">Legacy Fortress</div>
            {form.logoUrl || form.displayName ? <div className="lf-pb-mock-partner">{form.logoUrl ? <img src={form.logoUrl} alt="" /> : null}<span>with <strong>{form.displayName}</strong></span></div> : null}
            {["home", "account_balance", "gavel", "pets", "volunteer_activism"].map((name) => <div key={name} className="lf-pb-mock-nav"><span style={{ fontFamily: iconFont }} aria-hidden="true">{name}</span>{name === "home" ? "Home" : name === "account_balance" ? "Finances" : name === "gavel" ? "Legal" : name === "pets" ? "Pets" : "Gifts to charity"}</div>)}
          </aside>
          <div className="lf-pb-mock-main">
            <strong>Good morning</strong>
            <p>Your vault is 60% ready. <a>See what’s next</a></p>
            <button type="button" className="lf-pb-mock-button">Add a record</button>
          </div>
        </div>
        <p className="lf-pb-preview-note">Only the look changes. Every customer has the same records, sharing and security.</p>
      </section>
    </div>

    <section className="lf-pb-links" aria-label="Partner links">
      <h2>Links</h2>
      <p>Anyone who signs up through one of these links becomes this partner’s customer. The link in place when they first pay is final.</p>
      {partner?.codes.length ? <ul>{partner.codes.map((code) => <li key={code.id}>
        <code>{origin}/p/{code.code}</code>
        <AdminStatusBadge status={code.status === "active" ? "active" : "paused"} label={code.status === "active" ? "Active" : "Paused"} />
        <button type="button" className="lf-link-btn" onClick={() => void navigator.clipboard?.writeText(`${origin}/p/${code.code}`)}><Icon name="content_copy" size={16} /> Copy</button>
        <button type="button" className="lf-link-btn" disabled={busy} onClick={() => void post({ action: "set_code_status", codeId: code.id, status: code.status === "active" ? "paused" : "active" }, "Link updated.")}>{code.status === "active" ? "Pause" : "Resume"}</button>
      </li>)}</ul> : <p className="lf-muted-note">No links yet.</p>}
      <div className="lf-pb-add-code"><span>{origin}/p/</span><input value={newCode} onChange={(event) => setNewCode(event.target.value.toLowerCase())} placeholder="coop" maxLength={40} />
        <button type="button" className="lf-secondary-btn" disabled={busy || newCode.length < 3} onClick={() => void post({ action: "add_code", code: newCode }, "Link created.").then((ok) => { if (ok) setNewCode(""); })}>Add link</button></div>
    </section>

    <section className="lf-pb-report" aria-label="Partner customers">
      <h2>Customers and commission</h2>
      <p>Counts only. Revenue is after VAT; commission uses the bands (20% on the first 20,000 paying customers, then 25%, 30%, 35%, 40%, and 50% above 100,000).</p>
      {report.length ? <table><thead><tr><th>Partner</th><th>Joined, not paid yet</th><th>Customers</th><th>Paying</th><th>Revenue a month</th><th>Commission a month</th></tr></thead>
        <tbody>{report.map((row) => <tr key={row.organisationId}><td>{row.name}</td><td>{row.pending}</td><td>{row.customers}</td><td>{row.paying}</td><td>{money(row.monthlyRevenue)}</td><td>{money(row.monthlyCommission)}</td></tr>)}</tbody></table>
        : <p className="lf-muted-note">No partner customers yet.</p>}
    </section>

    <section className="lf-pb-move" aria-label="Move a customer">
      <h2>Move a customer to this partner</h2>
      <p>Only for corrections. The reason is kept in the audit trail.</p>
      <label className="lf-pb-field">Customer’s email<input type="email" value={move.email} onChange={(event) => setMove((current) => ({ ...current, email: event.target.value }))} /></label>
      <label className="lf-pb-field">Reason<input value={move.reason} onChange={(event) => setMove((current) => ({ ...current, reason: event.target.value }))} maxLength={500} /></label>
      <button type="button" className="lf-secondary-btn" disabled={busy || !move.email.includes("@") || move.reason.trim().length < 5}
        onClick={() => { if (window.confirm(`Move this customer to ${partner?.name ?? "this partner"}? Their commission will count for this partner from now on.`)) void post({ action: "reassign", ...move }, "Customer moved.").then((ok) => { if (ok) setMove({ email: "", reason: "" }); }); }}>Move customer</button>
    </section>
  </div>;
}
