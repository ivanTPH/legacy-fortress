"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { useViewerAccess } from "../../../components/access/ViewerAccessContext";
import { supabase } from "../../../lib/supabaseClient";
import { blankExecutorLetter, buildExecutorLetters, executorLetterLines, renderExecutorLetter, type ExecutorLetter, type LetterCapacity, type LetterDetails } from "../../../lib/vault/executorLetters";
import { buildWordDocument, WORD_MIME, wordFileName } from "../../../lib/vault/wordDocument";

/**
 * Letters for the executor (15 Dec 2026): one "notification of death" letter per organisation, filled in from the
 * Vault. Works for the owner (to see what their executor will get) and for the people given the Vault after a death.
 * The details typed here are used only on this screen and never saved. "Download as Word" makes the file on this
 * device (lib/vault/wordDocument.ts); nothing is uploaded. The executor confirms their details before downloading.
 */
type Details = Omit<LetterDetails, "today" | "capacity"> & { executorPhone: string; executorEmail: string; deceasedDateOfBirth: string; capacity: LetterCapacity };
const EMPTY: Details = { executorName: "", executorAddress: "", executorPhone: "", executorEmail: "", relationship: "", capacity: "", dateOfDeath: "", deceasedName: "", deceasedDateOfBirth: "", deceasedAddress: "" };
const BLANK = blankExecutorLetter();

export default function ExecutorLettersPage() {
  const { viewer } = useViewerAccess();
  const [letters, setLetters] = useState<ExecutorLetter[] | null>(null);
  const [details, setDetailsState] = useState<Details>(EMPTY);
  const [confirmed, setConfirmed] = useState(false);
  const setDetails = (next: Details) => { setDetailsState(next); setConfirmed(false); };
  const [copied, setCopied] = useState("");
  const [printKey, setPrintKey] = useState<string | "all" | "">("");
  const today = useMemo(() => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" }), []);

  useEffect(() => {
    let active = true;
    const owner = viewer.targetOwnerUserId;
    if (!owner) return;
    void Promise.all([
      supabase.from("assets").select("*").eq("owner_user_id", owner).is("deleted_at", null).limit(2000),
      supabase.from("records").select("*").eq("owner_user_id", owner).limit(2000),
    ]).then(([assets, records]) => {
      if (!active) return;
      setLetters(buildExecutorLetters([...(assets.data ?? []), ...(records.data ?? [])] as Array<Record<string, unknown>>));
    });
    return () => { active = false; };
  }, [viewer.targetOwnerUserId]);

  useEffect(() => {
    if (!printKey) return;
    const done = () => setPrintKey("");
    window.addEventListener("afterprint", done, { once: true });
    const timer = window.setTimeout(() => window.print(), 50);
    return () => { window.clearTimeout(timer); window.removeEventListener("afterprint", done); };
  }, [printKey]);

  const full = { ...details, deceasedName: details.deceasedName || (viewer.mode === "linked" ? viewer.accountHolderName : ""), today };
  const field = (key: Exclude<keyof Details, "capacity">, label: string, placeholder: string, multiline = false) => (
    <label className="lf-letters-field">
      <span>{label}</span>
      {multiline
        ? <textarea rows={3} value={details[key]} placeholder={placeholder} onChange={(event) => setDetails({ ...details, [key]: event.target.value })} />
        : <input value={details[key]} placeholder={placeholder} onChange={(event) => setDetails({ ...details, [key]: event.target.value })} />}
    </label>
  );
  const copy = async (letter: ExecutorLetter) => {
    await navigator.clipboard?.writeText(renderExecutorLetter(letter, full)).catch(() => null);
    setCopied(letter.key);
    window.setTimeout(() => setCopied(""), 2500);
  };
  const downloadWord = (chosen: ExecutorLetter[], title: string) => {
    if (!confirmed || !chosen.length) return;
    const bytes = buildWordDocument(chosen.map((letter) => executorLetterLines(letter, full)));
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: WORD_MIME }));
    const link = document.createElement("a");
    link.href = url;
    link.download = wordFileName(title);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const shown = [...(letters ?? []), ...(letters ? [BLANK] : [])];
  const wordButton = (letter: ExecutorLetter) => (
    <button type="button" className="lf-sg-secondary" disabled={!confirmed} title={confirmed ? undefined : "Confirm your details first"}
      onClick={() => downloadWord([letter], letter.blank ? "Blank letter" : `Letter to ${letter.organisation}`)}><Icon name="description" size={18} />Word</button>
  );

  // Letters about a death are for the owner (to preview) and for executors after a death, never for someone the owner
  // is sharing with while alive (17 Dec 2026).
  if (viewer.mode === "linked" && viewer.grantSource !== "estate_release") {
    return (
      <section className="lf-v3-area-page lf-letters">
        <PageHeader title="Letters for the executor" description="These letters become available to an executor after a death." />
        <p><Link href="/dashboard">Back to Home</Link></p>
      </section>
    );
  }

  return (
    <section className={`lf-v3-area-page lf-letters${printKey ? " is-printing" : ""}`}>
      <PageHeader title="Letters for your executor" description="A ready-to-send letter for each bank, pension, insurer and lender in this Vault, with the account details filled in." />
      <div className="lf-letters-intro lf-letters-no-print">
        <Icon name="info" size={20} />
        <p>The usual process doesn&apos;t change: each organisation still needs a copy of the death certificate, and later the grant of probate. These letters save the searching and the typing. You may also be able to tell several banks at once through the Death Notification Service, and government departments through Tell Us Once.</p>
      </div>
      <fieldset className="lf-letters-details lf-letters-no-print">
        <legend>Fill in once, used in every letter (not saved)</legend>
        {field("executorName", "Your name", "e.g. Alex Smith")}
        <label className="lf-letters-field">
          <span>You are</span>
          <span className="lf-v4-select-wrap">
            <select value={details.capacity} onChange={(event) => setDetails({ ...details, capacity: event.target.value as LetterCapacity })}>
              <option value="">Choose…</option>
              <option value="executor">An executor named in the will</option>
              <option value="administrator">The administrator (there is no will)</option>
            </select>
            <span className="lf-v4-select-chevron"><Icon name="expand_more" size={20} /></span>
          </span>
        </label>
        {field("executorAddress", "Your address", "Where replies should go")}
        {field("executorPhone", "Your phone", "Optional")}
        {field("executorEmail", "Your email", "Optional")}
        {field("deceasedName", "Their full name", viewer.mode === "linked" ? viewer.accountHolderName : "Full name of the person who died")}
        {field("deceasedDateOfBirth", "Their date of birth", "Helps the organisation find the right records")}
        {field("deceasedAddress", "Their last address", "Optional")}
        {field("dateOfDeath", "Date of death", "e.g. 3 March 2027")}
      </fieldset>
      <label className="lf-letters-confirm lf-letters-no-print">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        <span>I confirm these details are correct and I am dealing with this estate. <small>Needed before downloading Word files. Anything left blank stays highlighted in [square brackets] for you to fill in.</small></span>
      </label>
      {letters === null ? <p role="status">Preparing letters…</p> : null}
      {letters && !letters.length ? (
        <div className="lf-letters-empty lf-letters-no-print"><Icon name="mail" size={22} /><p>No letters yet. Letters appear for each bank, pension, insurer or lender recorded in Money, Property or Business, once the provider&apos;s name is added. <Link href="/finances">Go to Finances</Link></p></div>
      ) : null}
      {letters?.length ? (
        <div className="lf-letters-toolbar lf-letters-no-print">
          <span>{letters.length} letter{letters.length === 1 ? "" : "s"}</span>
          <button type="button" className="lf-sg-secondary" disabled={!confirmed} title={confirmed ? undefined : "Confirm your details first"} onClick={() => downloadWord(letters, "Letters for the executor")}><Icon name="description" size={18} />Download all as Word</button>
          <button type="button" className="lf-sg-secondary" onClick={() => setPrintKey("all")}><Icon name="print" size={18} />Print all</button>
        </div>
      ) : null}
      <ol className="lf-letters-list">
        {shown.map((letter) => (
          <li key={letter.key} className={`lf-letter${letter.blank ? " lf-letter-blank" : ""}${printKey && (printKey === "all" ? letter.blank : printKey !== letter.key) ? " lf-letters-no-print" : ""}`}>
            <div className="lf-letter-head lf-letters-no-print">
              <strong>{letter.blank ? "Blank letter, for anyone not listed above" : letter.organisation}</strong>
              <span className="lf-letter-actions">
                {wordButton(letter)}
                <button type="button" className="lf-sg-secondary" onClick={() => void copy(letter)}><Icon name="content_copy" size={18} />{copied === letter.key ? "Copied" : "Copy"}</button>
                <button type="button" className="lf-sg-secondary" onClick={() => setPrintKey(letter.key)}><Icon name="print" size={18} />Print</button>
              </span>
            </div>
            <pre className="lf-letter-body">{renderExecutorLetter(letter, full)}</pre>
          </li>
        ))}
      </ol>
    </section>
  );
}
