"use client";

import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { formatDocumentDate } from "../../lib/documents/extraction/documentDates";

export type RoleDoc = { id: string; source_table: "documents" | "attachments"; name: string; created_at: string };
type Role = "original" | "codicil" | "revocation" | "registration_notice" | "disclaimer" | "other";
type Saved = { role: Role | ""; datedOn: string };

const ROLE_LABEL: Record<Role, string> = {
  original: "Original", codicil: "Codicil (a change)", revocation: "Revocation", registration_notice: "Registration notice",
  disclaimer: "Disclaimer by an attorney", other: "Other",
};
const ROLES: Record<"will" | "poa", Role[]> = {
  will: ["original", "codicil", "other"],
  poa: ["original", "registration_notice", "revocation", "disclaimer", "other"],
};

/**
 * What each document on a Will or power of attorney is, and the date on it, shown in date order (owner, 24 Dec 2026).
 * Reads and writes two optional labels only. If they aren't available yet, nothing is shown.
 */
export default function DocumentRoleList({ docs, kind, canEdit, suggestRole }: { docs: RoleDoc[]; kind: "will" | "poa"; canEdit: boolean; suggestRole?: Role | null }) {
  const [saved, setSaved] = useState<Record<string, Saved> | null>(null);
  const [draft, setDraft] = useState<Record<string, Saved>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const key = docs.map((doc) => `${doc.source_table}:${doc.id}`).join(",");

  useEffect(() => {
    let active = true;
    void (async () => {
      const ids = (table: RoleDoc["source_table"]) => docs.filter((doc) => doc.source_table === table).map((doc) => doc.id);
      const read = async (table: RoleDoc["source_table"]) => {
        const list = ids(table);
        if (!list.length) return { ok: true as const, rows: [] as Array<{ id: string; attachment_role: Role | null; dated_on: string | null }> };
        const result = await supabase.from(table).select("id,attachment_role,dated_on").in("id", list);
        return result.error ? { ok: false as const, rows: [] } : { ok: true as const, rows: (result.data ?? []) as Array<{ id: string; attachment_role: Role | null; dated_on: string | null }> };
      };
      const [documents, attachments] = await Promise.all([read("documents"), read("attachments")]);
      if (!active) return;
      if (!documents.ok || !attachments.ok) { setSaved(null); return; }
      const next: Record<string, Saved> = {};
      for (const row of [...documents.rows, ...attachments.rows]) next[row.id] = { role: row.attachment_role ?? "", datedOn: row.dated_on ?? "" };
      setSaved(next);
      setDraft(Object.fromEntries(docs.map((doc) => [doc.id, next[doc.id]?.role ? next[doc.id] : { role: suggestRole ?? next[doc.id]?.role ?? "", datedOn: next[doc.id]?.datedOn ?? "" }])));
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, suggestRole]);

  if (!saved || !docs.length) return null;
  const sorted = [...docs].sort((a, b) => (saved[a.id]?.datedOn || a.created_at.slice(0, 10)).localeCompare(saved[b.id]?.datedOn || b.created_at.slice(0, 10)));
  const today = new Date().toISOString().slice(0, 10);

  async function save(doc: RoleDoc) {
    const value = draft[doc.id] ?? { role: "", datedOn: "" };
    if (value.datedOn && (!/^\d{4}-\d{2}-\d{2}$/.test(value.datedOn) || value.datedOn > today)) { setMessage("The date can\u2019t be in the future."); return; }
    setBusy(doc.id);
    const result = await supabase.from(doc.source_table).update({ attachment_role: value.role || null, dated_on: value.datedOn || null }).eq("id", doc.id).select("id").maybeSingle();
    setBusy(null);
    if (result.error || !result.data) { setMessage("We couldn\u2019t save that. Please try again."); return; }
    setSaved((current) => ({ ...(current ?? {}), [doc.id]: value }));
    setMessage("Saved.");
  }

  return (
    <div className="lf-doc-roles" aria-label="What each document is">
      <p className="lf-doc-roles-intro">{kind === "will" ? "Mark which is the original and any codicils (changes), with their dates." : "Mark the original and any notices, revocations or disclaimers, with their dates."}</p>
      <ul>
        {sorted.map((doc) => {
          const value = draft[doc.id] ?? { role: "", datedOn: "" };
          const current = saved[doc.id];
          const changed = !current || current.role !== value.role || current.datedOn !== value.datedOn;
          return <li key={doc.id}>
            <span className="lf-doc-roles-name">{doc.name}</span>
            {canEdit ? <span className="lf-doc-roles-fields">
              <label><span className="lf-visually-hidden">What this document is</span>
                <select value={value.role} onChange={(event) => setDraft((all) => ({ ...all, [doc.id]: { ...value, role: event.target.value as Role | "" } }))}>
                  <option value="">Choose…</option>
                  {ROLES[kind].map((role) => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
                </select>
              </label>
              <label><span className="lf-visually-hidden">Date on the document</span>
                <input type="date" max={today} value={value.datedOn} onChange={(event) => setDraft((all) => ({ ...all, [doc.id]: { ...value, datedOn: event.target.value } }))} />
              </label>
              {changed ? <button type="button" className="lf-secondary-btn" disabled={busy === doc.id} onClick={() => void save(doc)}>{busy === doc.id ? "Saving…" : "Save"}</button> : null}
            </span> : <span className="lf-doc-roles-read">{current?.role ? ROLE_LABEL[current.role as Role] : "Not labelled"}{current?.datedOn ? ` · ${formatDocumentDate(current.datedOn)}` : ""}</span>}
          </li>;
        })}
      </ul>
      {message ? <p className="lf-doc-roles-message" aria-live="polite">{message}</p> : null}
    </div>
  );
}
