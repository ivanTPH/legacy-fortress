"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { waitForActiveUser } from "../../../lib/auth/session";
import { supabase } from "../../../lib/supabaseClient";

/**
 * Powers of Attorney that name you (2 Dec 2026). If the authority can only be used when the owner lacks capacity,
 * you ask to act here with evidence of need. Our team decides; the owner is told and can object. If approved you
 * see the areas in the authority, view only, so you can deal with banks and others in the normal way.
 */
type Item = {
  id: string; ownerName: string; authorityType: string; usableWhen: "with_consent" | "lacks_capacity_only"; status: string; active: boolean;
  latestRequest: { id: string; status: string; createdAt: string; reviewNote: string | null } | null; canRequest: boolean;
};

const TYPE: Record<string, string> = {
  lpa_property_finance: "Lasting Power of Attorney (property and financial affairs)",
  lpa_health_welfare: "Lasting Power of Attorney (health and welfare)",
  enduring_poa: "Enduring Power of Attorney",
  general_poa: "General Power of Attorney",
  other: "Power of Attorney",
};

async function authHeaders() {
  const token = (await supabase.auth.getSession()).data.session?.access_token ?? "";
  return { Authorization: `Bearer ${token}` };
}

export default function AttorneyPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [asking, setAsking] = useState("");
  const load = useCallback(async () => {
    const user = await waitForActiveUser(supabase);
    if (!user) { setItems([]); return; }
    const res = await fetch("/api/attorney/authorities", { headers: await authHeaders() });
    const json = (await res.json().catch(() => ({}))) as { authorities?: Item[] };
    setItems(json.authorities ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const item = items?.find((entry) => entry.id === asking);
  if (item) return <AskToAct item={item} onDone={async () => { setAsking(""); await load(); }} />;
  return <section className="lf-va-nominee">
    <PageHeader title="Acting as attorney" description="Powers of Attorney that name you. You can see nothing until one is in effect, and then only what it covers, view only." />
    {items === null ? <p className="lf-va-muted">Loading…</p> : items.length === 0 ? <div className="lf-va-empty">
      <Icon name="gavel" size={24} />
      <div><strong>No Powers of Attorney</strong><p>If someone records you as their attorney, it shows here. <Link className="lf-va-link" href="/dashboard">Back to My Vault</Link></p></div>
    </div> : items.map((entry) => <AuthorityCard key={entry.id} item={entry} onAsk={() => setAsking(entry.id)} />)}
  </section>;
}

function AuthorityCard({ item, onAsk }: { item: Item; onAsk: () => void }) {
  const first = item.ownerName.split(/\s+/)[0] || item.ownerName;
  const request = item.latestRequest;
  const state = item.active ? `In effect. You can see the areas ${first} chose, view only, in the Vault switcher.`
    : item.status !== "confirmed" ? "Our team is checking the document."
    : item.usableWhen === "with_consent" ? `This one is used with ${first}’s agreement. Our team switches it on once your ID is checked.`
    : request?.status === "submitted" ? `Your request is with our team. ${first} has been told.`
    : request?.status === "objected" ? `${first} said they can still manage, so your request wasn’t approved.`
    : request?.status === "declined" ? `Our team declined your request.${request.reviewNote ? ` ${request.reviewNote}` : ""}`
    : request?.status === "approved" ? "Approved. Our team is finishing the last checks."
    : `It can only be used if ${first} can no longer manage their affairs. Ask to act when that happens.`;
  return <article className="lf-va-card">
    <header><Icon name="gavel" size={22} /><div><strong>{item.ownerName}</strong><small>{TYPE[item.authorityType] ?? "Power of Attorney"}</small></div></header>
    <p>{state}</p>
    {item.canRequest ? <button type="button" className="lf-va-primary" onClick={onAsk}>Ask to act, with evidence</button> : null}
  </article>;
}

function AskToAct({ item, onDone }: { item: Item; onDone: () => Promise<void> }) {
  const first = item.ownerName.split(/\s+/)[0] || item.ownerName;
  const [statement, setStatement] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send() {
    if (!statement.trim() || !file) { setError("Say briefly why, and add your evidence."); return; }
    setBusy(true); setError("");
    const form = new FormData();
    form.set("statement", statement.trim());
    form.set("file", file);
    const res = await fetch(`/api/attorney/authorities/${encodeURIComponent(item.id)}/request`, { method: "POST", headers: await authHeaders(), body: form });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    setBusy(false);
    if (!res.ok || !json.ok) { setError(json.error || "That didn’t send. Please try again."); return; }
    await onDone();
  }
  return <section className="lf-va-nominee">
    <PageHeader title={`Ask to act for ${first}`} description={`Send evidence that ${first} can no longer manage their affairs, for example a letter from their doctor. Our team checks it, and ${first} is told straight away and can object.`} />
    <label className="lf-va-field">Why access is needed now
      <textarea value={statement} onChange={(event) => setStatement(event.target.value)} rows={4} maxLength={1000} placeholder="What has happened, in a sentence or two" />
    </label>
    <label className="lf-va-field">Evidence (PDF or photo, up to 15 MB)
      <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
    </label>
    <p className="lf-va-muted">If approved you’ll see the areas the Power of Attorney covers, view only, never the Will. You deal with banks and others in the usual way, using the Power of Attorney.</p>
    {error ? <p className="lf-va-error" role="alert">{error}</p> : null}
    <div className="lf-va-actions">
      <button type="button" className="lf-va-primary" disabled={busy} onClick={() => void send()}>{busy ? "Sending…" : "Send request"}</button>
      <button type="button" className="lf-va-secondary" disabled={busy} onClick={() => void onDone()}>Cancel</button>
    </div>
  </section>;
}
