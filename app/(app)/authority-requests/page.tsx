"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { waitForActiveUser } from "../../../lib/auth/session";
import { supabase } from "../../../lib/supabaseClient";

/**
 * Requests from your attorneys to act (2 Dec 2026). You're told as soon as one arrives. Nothing opens unless our
 * team approves it; if you can still manage your affairs, you can object and it can't be approved.
 */
type Row = { id: string; authority_id: string; attorney_user_id: string; status: string; created_at: string };

export default function AuthorityRequestsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    const user = await waitForActiveUser(supabase);
    if (!user) { setRows([]); return; }
    const requests = await supabase.from("legal_authority_use_requests").select("id,authority_id,attorney_user_id,status,created_at")
      .eq("owner_user_id", user.id).order("created_at", { ascending: false });
    const list = (requests.data ?? []) as Row[];
    const authorities = list.length ? await supabase.from("legal_authorities").select("id,person_id").in("id", [...new Set(list.map((row) => row.authority_id))]) : { data: [] };
    const personIds = ((authorities.data ?? []) as Array<{ id: string; person_id: string }>).map((row) => row.person_id);
    const people = personIds.length ? await supabase.from("contacts").select("id,full_name").in("id", personIds) : { data: [] };
    const personName = new Map(((people.data ?? []) as Array<{ id: string; full_name: string }>).map((row) => [row.id, row.full_name]));
    setNames(Object.fromEntries(((authorities.data ?? []) as Array<{ id: string; person_id: string }>).map((row) => [row.id, personName.get(row.person_id) || "Your attorney"])));
    setRows(list);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function object(row: Row) {
    setBusy(row.id); setNotice("");
    const token = (await supabase.auth.getSession()).data.session?.access_token ?? "";
    const res = await fetch(`/api/authority-requests/${encodeURIComponent(row.id)}/object`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    setBusy("");
    setNotice(res.ok && json.ok ? "Done. The request can’t be approved, and your attorney has been told." : json.error || "That didn’t save. Please try again.");
    await load();
  }

  return <section className="lf-va-nominee">
    <PageHeader title="Requests to act for you" description="When an attorney asks to use your Power of Attorney, it shows here. Nothing opens unless our team approves it." />
    {notice ? <p className="lf-va-muted" role="status">{notice}</p> : null}
    {rows === null ? <p className="lf-va-muted">Loading…</p> : rows.length === 0 ? <div className="lf-va-empty">
      <Icon name="gavel" size={24} />
      <div><strong>No requests</strong><p>Your attorneys haven’t asked to act. <Link className="lf-va-link" href="/people-access">Back to People & access</Link></p></div>
    </div> : rows.map((row) => <article key={row.id} className="lf-va-card">
      <header><Icon name="gavel" size={22} /><div><strong>{names[row.authority_id] ?? "Your attorney"}</strong><small>Asked {new Date(row.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</small></div></header>
      <p>{row.status === "submitted" ? "They sent evidence that you can no longer manage your affairs. Our team is checking it. If you can still manage, object and it can’t be approved."
        : row.status === "objected" ? "You objected, so it can’t be approved."
        : row.status === "approved" ? "Approved. They can see the areas in your Power of Attorney, view only, never your Will. You can withdraw it in Vault access."
        : row.status === "declined" ? "Our team declined it. Nothing was opened."
        : "Withdrawn."}</p>
      {row.status === "submitted" ? <button type="button" className="lf-va-secondary" disabled={busy === row.id} onClick={() => void object(row)}>{busy === row.id ? "Saving…" : "I can still manage: object"}</button> : null}
    </article>)}
  </section>;
}
