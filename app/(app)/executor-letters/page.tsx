"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { useViewerAccess } from "../../../components/access/ViewerAccessContext";
import { supabase } from "../../../lib/supabaseClient";
import { buildExecutorLetters, renderExecutorLetter, type ExecutorLetter, type LetterDetails } from "../../../lib/vault/executorLetters";

/**
 * Letters for the executor (15 Dec 2026): one "notification of death" letter per organisation, filled in from the
 * Vault. Works for the owner (to see what their executor will get) and for the people given the Vault after a death.
 * The details typed here are used only on this screen and never saved.
 */
export default function ExecutorLettersPage() {
  const { viewer } = useViewerAccess();
  const [letters, setLetters] = useState<ExecutorLetter[] | null>(null);
  const [details, setDetails] = useState<Omit<LetterDetails, "today">>({ executorName: "", executorAddress: "", relationship: "", dateOfDeath: "", deceasedName: "", deceasedAddress: "" });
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
  const field = (key: keyof typeof details, label: string, placeholder: string, multiline = false) => (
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
        {field("relationship", "You are", "e.g. an executor of their estate")}
        {field("executorAddress", "Your address", "Where replies should go", true)}
        {field("deceasedName", "Their full name", viewer.mode === "linked" ? viewer.accountHolderName : "Full name of the person who died")}
        {field("deceasedAddress", "Their last address", "Optional")}
        {field("dateOfDeath", "Date of death", "e.g. 3 March 2027")}
      </fieldset>
      {letters === null ? <p role="status">Preparing letters…</p> : null}
      {letters && !letters.length ? (
        <div className="lf-letters-empty lf-letters-no-print"><Icon name="mail" size={22} /><p>No letters yet. Letters appear for each bank, pension, insurer or lender recorded in Money, Property or Business, once the provider&apos;s name is added. <Link href="/finances">Go to Finances</Link></p></div>
      ) : null}
      {letters?.length ? (
        <div className="lf-letters-toolbar lf-letters-no-print">
          <span>{letters.length} letter{letters.length === 1 ? "" : "s"}</span>
          <button type="button" className="lf-sg-secondary" onClick={() => setPrintKey("all")}><Icon name="print" size={18} />Print all</button>
        </div>
      ) : null}
      <ol className="lf-letters-list">
        {(letters ?? []).map((letter) => (
          <li key={letter.key} className={`lf-letter${printKey && printKey !== "all" && printKey !== letter.key ? " lf-letters-no-print" : ""}`}>
            <div className="lf-letter-head lf-letters-no-print">
              <strong>{letter.organisation}</strong>
              <span className="lf-letter-actions">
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
