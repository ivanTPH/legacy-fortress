"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useViewerAccess } from "../access/ViewerAccessContext";
import { PageHeader } from "../ui/V3Primitives";
import Icon from "../ui/Icon";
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

export type WishRow = { id: string; title: string; metadata: Record<string, unknown> };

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
  renderCardTop: (row: WishRow, people: Map<string, string>) => ReactNode;
  renderSummary?: (rows: WishRow[]) => ReactNode;
  formExtras?: (form: Record<string, string>, setValue: (key: string, value: string) => void) => ReactNode;
  validate?: (form: Record<string, string>) => string | null;
  /** Extra tools above the list, e.g. "Find gifts in my Will"; startAddWith opens the add form filled in. */
  tools?: (startAddWith: (values: Record<string, string>) => void) => ReactNode;
};

export default function WishesRecordsWorkspace(props: Props) {
  const { viewer } = useViewerAccess();
  const readOnly = viewer.mode === "linked";
  const [rows, setRows] = useState<WishRow[]>([]);
  const [people, setPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [userId, setUserId] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState("");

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
      fetchCanonicalAssets(supabase, { userId: owner, walletId: wallet.walletId, sectionKey: "personal", categoryKey: props.categorySlug, select: "id,title,metadata_json,created_at" }),
      readOnly ? Promise.resolve([]) : loadCanonicalContactsForOwner(supabase, owner),
    ]);
    setRows(((assets.data ?? []) as unknown as Array<{ id: string; title: string | null; metadata_json: Record<string, unknown> | null }>)
      .map((row) => ({ id: row.id, title: String(row.title ?? ""), metadata: row.metadata_json ?? {} })));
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

  const peopleById = useMemo(() => new Map(people.map((person) => [person.id, person.name])), [people]);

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
  }
  const setValue = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const visible = (field: WishField) => !("showWhen" in field) || !field.showWhen || field.showWhen.in.includes(form[field.showWhen.key] ?? "");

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
      if (editing === "new") await createAsset(supabase, { userId, categorySlug: props.categorySlug, title, metadata });
      else if (editing) await updateAsset(supabase, { assetId: editing, userId, categorySlug: props.categorySlug, title, metadata });
      setEditing(null);
      await load();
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
    await load();
  }

  return <section className="lf-wishes-page">
    <PageHeader title={props.title} description={props.description}
      action={readOnly || editing ? undefined : <button type="button" className="lf-primary-btn" onClick={startAdd}><Icon name="add" size={18} /> {props.addLabel}</button>} />
    <div className="lf-wishes-guidance">{props.guidance}</div>
    {props.renderSummary && rows.length ? props.renderSummary(rows) : null}
    {!readOnly && !editing && props.tools ? props.tools(startAddWith) : null}
    {!readOnly && rows.length ? <div className="lf-wishes-check"><button type="button" className="lf-secondary-btn" disabled={checking} onClick={() => void checkWill()}>{checking ? "Checking your Will…" : "Check against my Will"}</button>{checkNote ? <span role="status">{checkNote}</span> : null}</div> : null}

    {editing ? <form className="lf-wishes-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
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
        {editing !== "new" ? <button type="button" className="lf-link-btn lf-wishes-remove" onClick={() => void remove(editing)} disabled={busy}>Remove</button> : null}
      </div>
      {message ? <p className="lf-wishes-message" role="alert">{message}</p> : null}
    </form> : null}

    {loading ? <p className="lf-muted-note">Loading…</p>
      : !rows.length && !editing ? <div className="lf-wishes-empty"><p>{props.emptyText}</p>{readOnly ? null : <button type="button" className="lf-primary-btn" onClick={startAdd}>{props.addLabel}</button>}</div>
      : <ul className="lf-wishes-list">{rows.map((row) => {
        const status = willStatusLine(row.metadata);
        return <li key={row.id} className="lf-wishes-card">
          <div className="lf-wishes-card-main">{props.renderCardTop(row, peopleById)}</div>
          <p className={`lf-wishes-will lf-wishes-will-${status.tone}`}><Icon name={status.tone === "ok" ? "check_circle" : status.tone === "warn" ? "error" : "help"} size={16} /> {status.text}</p>
          {readOnly ? null : <button type="button" className="lf-secondary-btn" onClick={() => startEdit(row)}>Edit</button>}
        </li>;
      })}</ul>}
  </section>;
}
