"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useViewerAccess } from "../access/ViewerAccessContext";
import Icon from "../ui/Icon";
import { loadVaultPreferences, saveVaultPreferences, type VaultPreferences } from "../../lib/vaultPreferences";
import { moveTile, orderTiles, togglePin } from "../../lib/records/tileOrder";
import { supabase } from "../../lib/supabaseClient";
import { waitForActiveUser } from "../../lib/auth/session";
import { createAsset, updateAsset } from "../../lib/assets/createAsset";
import { fetchCanonicalAssets } from "../../lib/assets/fetchCanonicalAssets";
import { resolveWalletContextForRead } from "../../lib/canonicalPersistence";
import { loadCanonicalContactsForOwner } from "../../lib/contacts/canonicalContacts";

/**
 * Pets and Gifts to charity (owner, 8 Dec 2026): small structured records under Personal wishes.
 * Saved as ordinary assets (section "personal"), so access, sharing, recently deleted and the executor
 * pack work as for any other record. Each record asks whether the Will says the same, because neither
 * a pet carer nor a charity gift is binding unless the Will says so.
 */
export type WishField =
  | { key: string; label: string; kind: "text" | "textarea" | "number" | "date"; required?: boolean; placeholder?: string; help?: string; showWhen?: { key: string; in: string[] } }
  | { key: string; label: string; kind: "select"; options: Array<{ value: string; label: string }>; required?: boolean; help?: string; showWhen?: { key: string; in: string[] } }
  | { key: string; label: string; kind: "person"; help?: string };

export type WishRow = { id: string; title: string; metadata: Record<string, unknown>; updated_at?: string | null };

export const WILL_STATUS_OPTIONS = [
  { value: "yes", label: "Yes, my Will says this" },
  { value: "no", label: "No, not yet" },
  { value: "not_sure", label: "I’m not sure" },
];

export function willStatusLine(metadata: Record<string, unknown>) {
  const check = String(metadata.will_check ?? "");
  if (check === "found") return { tone: "ok" as const, text: "Found in your Will" };
  if (check === "not_found") return { tone: "warn" as const, text: "Not found in your Will – speak to your will-writer" };
  const stated = String(metadata.in_will ?? "");
  if (stated === "yes") return { tone: "ok" as const, text: "You say your Will includes this" };
  if (stated === "no") return { tone: "warn" as const, text: "Not in your Will yet – this is a wish, not binding" };
  return { tone: "muted" as const, text: "Check your Will includes this" };
}

type Props = {
  categorySlug: "pets" | "charity-gifts";
  title: string;
  description: string;
  addLabel: string;
  emptyText: string;
  guidance: ReactNode;
  fields: WishField[];
  titleFrom: (form: Record<string, string>) => string;
  /** "pet" / "pets": the summary card says "2 pets". */
  noun: [string, string];
  /** One line under the count on the summary card. */
  summaryHelp: string;
  /** The total on the right of the summary card, e.g. charity fixed sums. */
  summaryTotal?: (rows: WishRow[]) => { label: string; value: string } | null;
  /** The small logo on a card and on the summary page. */
  renderLogo: (row: WishRow) => ReactNode;
  /** The grey line under the name on a card. */
  cardLine: (row: WishRow, people: Map<string, string>) => string;
  /** The figure bottom-right on a card (e.g. £2,000). */
  cardAmount?: (row: WishRow) => string | null;
  /** Extra lines on the summary page, under the details (e.g. a link to the charity register). */
  detailExtras?: (row: WishRow) => ReactNode;
  /** Extra notes under the summary card, e.g. the 36% Inheritance Tax note. */
  renderSummary?: (rows: WishRow[]) => ReactNode;
  formExtras?: (form: Record<string, string>, setValue: (key: string, value: string) => void) => ReactNode;
  validate?: (form: Record<string, string>) => string | null;
  /** Extra tools above the list, e.g. "Find gifts in my Will"; startAddWith opens the add form filled in. */
  tools?: (startAddWith: (values: Record<string, string>) => void) => ReactNode;
};

export default function WishesRecordsWorkspace(props: Props) {
  const { viewer } = useViewerAccess();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selectedId = searchParams.get("record") || "";
  const readOnly = viewer.mode === "linked";
  const [rows, setRows] = useState<WishRow[]>([]);
  const [people, setPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState("");
  const [userId, setUserId] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<VaultPreferences | null>(null);
  const tileKey = `personal/${props.categorySlug}`;

  async function checkWill() {
    setChecking(true); setCheckNote("");
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const response = await fetch("/api/wishes/will-check", { method: "POST", headers: session ? { Authorization: `Bearer ${session.access_token}` } : {} });
      const json = (await response.json().catch(() => null)) as { ok?: boolean; noWill?: boolean; unreadable?: boolean; found?: number; notFound?: number; error?: string } | null;
      if (!json?.ok) setCheckNote(json?.error === "device_not_verified" ? "Confirm this device first (we emailed you a code), then try again." : "We couldn’t check your Will just now.");
      else if (json.noWill) setCheckNote("Add your Will under Legal › Wills, then check again.");
      else if (json.unreadable) setCheckNote("We couldn’t read your Will file. A clear PDF or photo works best.");
      else setCheckNote(`Checked: ${json.found ?? 0} found in your Will, ${json.notFound ?? 0} not found.`);
      await load();
    } finally { setChecking(false); }
  }

  const load = useCallback(async () => {
    const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
    const owner = viewer.targetOwnerUserId || user?.id;
    if (!owner) { setLoading(false); return; }
    setUserId(user?.id ?? "");
    const wallet = await resolveWalletContextForRead(supabase, owner);
    const [assets, contacts] = await Promise.all([
      fetchCanonicalAssets(supabase, { userId: owner, walletId: wallet.walletId, sectionKey: "personal", categoryKey: props.categorySlug, select: "id,title,metadata_json,created_at,updated_at" }),
      readOnly ? Promise.resolve([]) : loadCanonicalContactsForOwner(supabase, owner),
    ]);
    setRows(((assets.data ?? []) as unknown as Array<{ id: string; title: string | null; metadata_json: Record<string, unknown> | null; updated_at?: string | null }>)
      .map((row) => ({ id: row.id, title: String(row.title ?? ""), metadata: row.metadata_json ?? {}, updated_at: row.updated_at ?? null })));
    setPeople(((contacts ?? []) as Array<{ id: string; full_name?: string | null }>)
      .map((contact) => ({ id: String(contact.id), name: String(contact.full_name ?? "").trim() }))
      .filter((person) => person.name)
      .sort((a, b) => a.name.localeCompare(b.name)));
    setLoading(false);
  }, [props.categorySlug, readOnly, viewer.targetOwnerUserId]);

  useEffect(() => { void load(); }, [load]);
  // "+" on a hub tile opens straight into adding one.
  useEffect(() => {
    if (readOnly || typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("add") === "1") { setForm({}); setEditing("new"); }
  }, [readOnly]);
  // The owner's star and order, kept in their vault preferences like the asset cards (owner, 10 Dec 2026).
  useEffect(() => {
    if (readOnly) return;
    let active = true;
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const loaded = await loadVaultPreferences(supabase, data.user.id).catch(() => null);
      if (active && loaded) setPrefs(loaded);
    });
    return () => { active = false; };
  }, [readOnly]);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(""), 4000);
    return () => window.clearTimeout(timer);
  }, [saved]);

  const peopleById = useMemo(() => new Map(people.map((person) => [person.id, person.name])), [people]);
  const ordered = useMemo(() => orderTiles(rows, prefs?.recordOrder?.[tileKey], prefs?.pinnedRecords?.[tileKey]), [rows, prefs, tileKey]);
  const selected = selectedId ? rows.find((row) => row.id === selectedId) ?? null : null;

  async function saveOrder(change: { order?: string[]; pinned?: string[] }) {
    if (!prefs || readOnly) return;
    const next: VaultPreferences = {
      ...prefs,
      recordOrder: change.order ? { ...(prefs.recordOrder ?? {}), [tileKey]: change.order } : prefs.recordOrder,
      pinnedRecords: change.pinned ? { ...(prefs.pinnedRecords ?? {}), [tileKey]: change.pinned } : prefs.pinnedRecords,
    };
    setPrefs(next);
    const { data } = await supabase.auth.getUser();
    if (data.user) await saveVaultPreferences(supabase, data.user.id, next).catch(() => setMessage("Your order couldn’t be saved just now. Try again."));
  }
  function moveBy(id: string, delta: number) {
    const ids = ordered.map((row) => row.id);
    void saveOrder({ order: moveTile(ids, id, ids.indexOf(id) + delta) });
  }

  function startAdd() {
    setForm({}); setEditing("new"); setMessage("");
  }
  function startAddWith(values: Record<string, string>) {
    setForm(values); setEditing("new"); setMessage("");
  }
  function startEdit(row: WishRow) {
    const values: Record<string, string> = {};
    for (const field of props.fields) values[field.key] = String(row.metadata[field.key] ?? "");
    setForm(values); setEditing(row.id); setMessage("");
    window.scrollTo({ top: 0 });
  }
  const setValue = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const visible = (field: WishField) => !("showWhen" in field) || !field.showWhen || field.showWhen.in.includes(form[field.showWhen.key] ?? "");
  const visibleFor = (field: WishField, metadata: Record<string, unknown>) => !("showWhen" in field) || !field.showWhen || field.showWhen.in.includes(String(metadata[field.showWhen.key] ?? ""));

  function valueText(field: WishField, metadata: Record<string, unknown>) {
    const raw = metadata[field.key];
    if (raw === null || raw === undefined || String(raw).trim() === "") return "";
    if (field.kind === "person") return peopleById.get(String(raw)) ?? String(metadata[`${field.key}_name`] ?? "");
    if (field.kind === "select") return field.options.find((option) => option.value === raw)?.label ?? String(raw);
    if (field.kind === "number" && /£/.test(field.label)) return `£${Number(raw).toLocaleString("en-GB")}`;
    return String(raw);
  }

  async function save() {
    for (const field of props.fields) {
      if ("required" in field && field.required && visible(field) && !String(form[field.key] ?? "").trim()) { setMessage(`${field.label} is required.`); return; }
    }
    const problem = props.validate?.(form);
    if (problem) { setMessage(problem); return; }
    setBusy(true); setMessage("");
    try {
      const metadata: Record<string, unknown> = {};
      for (const field of props.fields) {
        if (!visible(field)) continue;
        const value = String(form[field.key] ?? "").trim();
        metadata[field.key] = field.kind === "number" ? (value ? Number(value) : null) : value || null;
        if (field.kind === "person" && value) metadata[`${field.key}_name`] = peopleById.get(value) ?? null;
      }
      // A changed record needs checking against the Will again.
      metadata.will_check = null;
      const title = props.titleFrom(form).trim() || props.addLabel;
      const wasNew = editing === "new";
      if (wasNew) await createAsset(supabase, { userId, categorySlug: props.categorySlug, title, metadata });
      else if (editing) await updateAsset(supabase, { assetId: editing, userId, categorySlug: props.categorySlug, title, metadata });
      setEditing(null);
      setSaved(wasNew ? "Added." : "Changes saved.");
      await load();
      // Editing from the summary comes back to the top of that summary (owner, 9 Dec 2026).
      window.scrollTo({ top: 0 });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn’t save. Please try again.");
    } finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this record? You can restore it from Recently deleted for 30 days.")) return;
    setBusy(true);
    const now = new Date().toISOString();
    const result = await supabase.from("assets").update({ deleted_at: now, updated_at: now }).eq("id", id).eq("owner_user_id", userId).is("deleted_at", null);
    setBusy(false);
    if (result.error) { setMessage("That couldn’t be removed just now."); return; }
    setEditing(null);
    if (selectedId === id) router.push(pathname);
    await load();
  }

  const formView = editing ? <form className="lf-wishes-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <h2>{editing === "new" ? props.addLabel : "Edit"}</h2>
    {props.formExtras?.(form, setValue)}
    {props.fields.filter(visible).map((field) => <label key={field.key} className="lf-wishes-field">
      <span>{field.label}{"required" in field && field.required ? <em> Required</em> : null}</span>
      {field.kind === "textarea" ? <textarea rows={4} value={form[field.key] ?? ""} placeholder={field.placeholder} onChange={(event) => setValue(field.key, event.target.value)} />
        : field.kind === "select" ? <select value={form[field.key] ?? ""} onChange={(event) => setValue(field.key, event.target.value)}>
          <option value="">Choose…</option>
          {field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        : field.kind === "person" ? <select value={form[field.key] ?? ""} onChange={(event) => setValue(field.key, event.target.value)}>
          <option value="">{people.length ? "Choose from your people…" : "Add them under People first"}</option>
          {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
        : <input type={field.kind === "number" ? "number" : field.kind === "date" ? "date" : "text"} inputMode={field.kind === "number" ? "decimal" : undefined}
          value={form[field.key] ?? ""} placeholder={field.kind === "text" || field.kind === "number" ? field.placeholder : undefined} onChange={(event) => setValue(field.key, event.target.value)} />}
      {"help" in field && field.help ? <small>{field.help}</small> : null}
    </label>)}
    <div className="lf-wishes-actions">
      <button type="submit" className="lf-primary-btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      <button type="button" className="lf-secondary-btn" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
    </div>
    {message ? <p className="lf-wishes-message" role="alert">{message}</p> : null}
  </form> : null;

  // Cards show the short form ("Not in your Will yet"); the summary page gives the full line.
  const statusBadge = (row: WishRow, short = false) => {
    const status = willStatusLine(row.metadata);
    return <span className={`lf-wishes-will lf-wishes-will-${status.tone}`}><Icon name={status.tone === "ok" ? "check_circle" : status.tone === "warn" ? "error" : "help"} size={16} /> {short ? status.text.split(" – ")[0] : status.text}</span>;
  };

  // One-page summary of a record (owner, 9 Dec 2026): details, the Will check, then Delete at the bottom.
  if (selectedId) {
    return <section className="lf-wishes-page lf-v52-record-page" aria-label="Record detail">
      <div className="lf-v52-record-page-nav">
        <Link href={pathname} className="lf-v52-record-page-back"><Icon name="chevron_left" size={20} /> {props.title}</Link>
        {selected && !readOnly && !editing ? <button type="button" className="lf-v52-record-page-edit" onClick={() => startEdit(selected)}><Icon name="edit" size={18} /> Edit</button> : null}
      </div>
      {saved ? <p className="lf-wishes-saved" role="status">{saved}</p> : null}
      {loading ? <p className="lf-muted-note">Loading…</p> : !selected ? <p className="lf-muted-note">This record isn’t available. It may have been removed.</p> : editing ? formView : <>
        <div className="lf-v52-record-page-heading">
          <span className="lf-wishes-detail-logo">{props.renderLogo(selected)}</span>
          <div><h1>{selected.title || "Untitled"}</h1><p>{[props.cardLine(selected, peopleById), selected.updated_at ? `Updated ${formatDay(selected.updated_at)}` : null].filter(Boolean).join(" · ")}</p></div>
        </div>
        <section className="lf-v52-account-details lf-wishes-details">
          <h2>Details</h2>
          <dl className="lf-v52-account-rows">
            {props.fields.filter((field) => field.key !== "in_will" && visibleFor(field, selected.metadata)).map((field) => {
              const text = valueText(field, selected.metadata);
              return text ? <div key={field.key}><dt>{field.label.replace(/\s*\(£\)$/, "")}</dt><dd>{text}</dd></div> : null;
            })}
            <div><dt>Your Will</dt><dd>{statusBadge(selected)}</dd></div>
          </dl>
          {props.detailExtras?.(selected) ? <p className="lf-wishes-detail-extra">{props.detailExtras(selected)}</p> : null}
        </section>
        {!readOnly ? <button type="button" className="lf-bank-delete" disabled={busy} onClick={() => void remove(selected.id)}><Icon name="delete" size={22} /><span>Delete</span></button> : null}
        {message ? <p className="lf-wishes-message" role="alert">{message}</p> : null}
      </>}
    </section>;
  }

  const total = props.summaryTotal?.(rows) ?? null;
  return <section className="lf-wishes-page">
    <div className="lf-v52-category-heading">
      <Link href="/funeral-wishes" className="lf-v52-record-page-back"><Icon name="chevron_left" size={20} /> Funeral &amp; wishes</Link>
      <div className="lf-v52-category-title-row"><h1>{props.title}</h1>
        {readOnly || editing ? null : <button type="button" className="lf-v52-category-add lf-round-add" onClick={startAdd} aria-label={props.addLabel}><Icon name="add" size={20} /> <span className="lf-add-label-wide">{props.addLabel}</span></button>}
      </div>
      {/* The same white summary card as the asset pages (owner, 9 Dec 2026). */}
      <div className="lf-asset-summary">
        <div><strong>{rows.length} {rows.length === 1 ? props.noun[0] : props.noun[1]}</strong><small>{props.summaryHelp}</small></div>
        {total ? <span className="lf-asset-summary-total"><small>{total.label}</small><strong>{total.value}</strong></span> : null}
      </div>
    </div>
    {saved ? <p className="lf-wishes-saved" role="status">{saved}</p> : null}
    {formView}
    {!editing ? <details className="lf-wishes-guidance"><summary>How this works</summary>{props.guidance}</details> : null}
    {props.renderSummary && rows.length && !editing ? props.renderSummary(rows) : null}
    {!readOnly && !editing && props.tools ? props.tools(startAddWith) : null}
    {!readOnly && rows.length && !editing ? <div className="lf-wishes-check"><button type="button" className="lf-secondary-btn" disabled={checking} onClick={() => void checkWill()}>{checking ? "Checking your Will…" : "Check against my Will"}</button>{checkNote ? <span role="status">{checkNote}</span> : null}</div> : null}

    {loading ? <p className="lf-muted-note">Loading…</p>
      : !rows.length && !editing ? <div className="lf-wishes-empty"><p>{props.emptyText}</p>{readOnly ? null : <button type="button" className="lf-primary-btn" onClick={startAdd}>{props.addLabel}</button>}</div>
      : editing ? null : <ul className="lf-wishes-list lf-asset-tiles">{ordered.map((row, position) => {
        const pinned = (prefs?.pinnedRecords?.[tileKey] ?? []).includes(row.id);
        const amount = props.cardAmount?.(row) ?? null;
        const line = props.cardLine(row, peopleById);
        return <li key={row.id} className="lf-asset-tile" data-tile-id={row.id}>
          <button type="button" className="lf-asset-tile-main" onClick={() => { setMenuFor(null); router.push(`${pathname}?record=${encodeURIComponent(row.id)}`); }} aria-label={`${row.title}${line ? `, ${line}` : ""}. Open`}>
            <span className="lf-asset-tile-logo">{props.renderLogo(row)}</span>
            <span className="lf-asset-tile-type">{row.title || "Untitled"}</span>
            {line ? <span className="lf-asset-tile-ref">{line}</span> : null}
            <span className="lf-asset-tile-foot">
              {statusBadge(row, true)}
              {amount ? <strong className="lf-asset-tile-value">{amount}</strong> : null}
            </span>
          </button>
          {readOnly ? null : <div className="lf-asset-tile-tools">
            <button type="button" className={`lf-asset-tile-star${pinned ? " is-on" : ""}`} aria-pressed={pinned} aria-label={pinned ? `Unpin ${row.title} from the top` : `Pin ${row.title} to the top`} onClick={() => void saveOrder({ pinned: togglePin(prefs?.pinnedRecords?.[tileKey] ?? [], row.id) })}>
              <Icon name="star" size={22} filled={pinned} />
            </button>
            <button type="button" className="lf-asset-tile-more" aria-haspopup="menu" aria-expanded={menuFor === row.id} aria-label={`More for ${row.title}`} onClick={() => setMenuFor(menuFor === row.id ? null : row.id)}>
              <Icon name="more_vert" size={22} />
            </button>
          </div>}
          {menuFor === row.id ? <div className="lf-asset-tile-menu" role="menu" aria-label={`${row.title} actions`}>
            <button type="button" role="menuitem" onClick={() => { setMenuFor(null); startEdit(row); }}><Icon name="edit" size={20} /> Edit</button>
            <button type="button" role="menuitem" disabled={position <= 0} onClick={() => { setMenuFor(null); moveBy(row.id, -position); }}><Icon name="vertical_align_top" size={20} /> Move to the top</button>
            <button type="button" role="menuitem" disabled={position <= 0} onClick={() => { setMenuFor(null); moveBy(row.id, -1); }}><Icon name="arrow_upward" size={20} /> Move up</button>
            <button type="button" role="menuitem" disabled={position >= ordered.length - 1} onClick={() => { setMenuFor(null); moveBy(row.id, 1); }}><Icon name="arrow_downward" size={20} /> Move down</button>
            <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenuFor(null); void remove(row.id); }}><Icon name="delete" size={20} /> Delete</button>
          </div> : null}
        </li>;
      })}</ul>}
    {message && !editing ? <p className="lf-wishes-message" role="alert">{message}</p> : null}
  </section>;
}

function formatDay(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
