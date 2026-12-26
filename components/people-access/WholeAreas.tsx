"use client";

import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { loadGrantAreas, saveGrantAreas, SHAREABLE_AREAS, suggestedAreasForRole, type ShareableArea } from "../../lib/vaultAccess/areaSharing";

/**
 * Whole areas for one person (owner, 26 Dec 2026): every record in the chosen areas, including ones added later.
 * Nothing changes until the owner presses Save.
 */
export default function WholeAreas({ ownerId, grantId, name, role, onChanged }: { ownerId: string; grantId: string; name: string; role: string | null; onChanged: (message: string) => Promise<void> }) {
  const [saved, setSaved] = useState<{ areas: ShareableArea[]; suggest: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [areas, setAreas] = useState<ShareableArea[]>([]);
  const [suggest, setSuggest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void loadGrantAreas(supabase, ownerId, grantId).then((value) => { if (active) setSaved(value ?? { areas: [], suggest: false }); });
    return () => { active = false; };
  }, [ownerId, grantId]);
  if (!saved) return null;
  const label = (key: string) => SHAREABLE_AREAS.find((a) => a.key === key)?.label ?? key;

  function start() {
    setAreas(saved!.areas.length ? saved!.areas : suggestedAreasForRole(role));
    setSuggest(saved!.suggest);
    setError("");
    setOpen(true);
  }
  async function save() {
    setBusy(true); setError("");
    try {
      await saveGrantAreas(supabase, ownerId, grantId, areas, suggest && areas.length > 0, role);
      setSaved({ areas, suggest: suggest && areas.length > 0 });
      setOpen(false);
      await onChanged(areas.length ? `${name} now has ${areas.map(label).join(" and ")}, including records you add later.` : `${name} no longer has whole areas.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn’t save.");
    } finally { setBusy(false); }
  }

  if (!open) {
    return <div className="lf-va-areas">
      <p>{saved.areas.length ? <><strong>Whole areas:</strong> {saved.areas.map(label).join(", ")}{saved.suggest ? " · can suggest documents" : ""}</> : "Only the records you picked."}</p>
      <button type="button" className="lf-va-action-row" onClick={start}>{saved.areas.length ? "Change whole areas" : "Give whole areas"}</button>
    </div>;
  }
  return <fieldset className="lf-va-step lf-va-areas-edit">
    <legend>Which areas can {name} see?</legend>
    <p className="lf-va-muted">Every record in these areas, including ones you add later. Untick an area to take its records away.</p>
    <div className="lf-va-areas-grid">
      {SHAREABLE_AREAS.map((area) => <label key={area.key}><input type="checkbox" checked={areas.includes(area.key)} onChange={(event) => setAreas((current) => event.target.checked ? [...current, area.key] : current.filter((k) => k !== area.key))} />{area.label}</label>)}
    </div>
    <label className="lf-va-areas-suggest"><input type="checkbox" checked={suggest} disabled={!areas.length} onChange={(event) => setSuggest(event.target.checked)} /><span><strong>Let {name} suggest documents</strong><small>Each one waits for your approval before it goes into your Vault.</small></span></label>
    {error ? <p className="lf-va-error" role="alert">{error}</p> : null}
    <div className="lf-va-dialog-footer">
      <button type="button" className="lf-va-secondary" onClick={() => setOpen(false)}>Cancel</button>
      <button type="button" className="lf-va-primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
    </div>
  </fieldset>;
}
