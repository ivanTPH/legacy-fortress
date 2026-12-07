"use client";

import { useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { makeRecoveryCodes } from "../../lib/auth/recoveryCodesClient";

/** Settings › Security: make ten printable recovery codes. Shown once; making new ones cancels the old. */
export default function RecoveryCodesPanel({ left, onChanged, onClose }: { left: number | null; onChanged: () => Promise<void>; onClose: () => void }) {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function make() {
    setBusy(true); setMessage("");
    try {
      setCodes(await makeRecoveryCodes(supabase));
      await onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Recovery codes aren’t available right now.");
    } finally { setBusy(false); }
  }

  function print() {
    if (!codes) return;
    const page = window.open("", "_blank", "width=600,height=700");
    if (!page) { setMessage("Your browser blocked the print window. Write the codes down instead."); return; }
    const list = codes.map((code) => `<li>${code}</li>`).join("");
    page.document.write(`<!doctype html><title>Legacy Fortress recovery codes</title><body style="font-family:system-ui,sans-serif;padding:32px;font-size:18px"><h1 style="font-size:24px">Legacy Fortress recovery codes</h1><p>Keep these with your Will or other important papers. Each code works once, if you can't use your face, fingerprint or usual code to sign in.</p><ol style="font-family:ui-monospace,monospace;font-size:22px;line-height:1.8">${list}</ol><p>Made ${new Date().toLocaleDateString("en-GB")}. Making new codes cancels these.</p></body>`);
    page.document.close();
    page.focus();
    page.print();
  }

  if (codes) return <div className="lf-sec-stack">
    <p><strong>Your recovery codes.</strong> Print them or write them down now – you won’t see them again. Keep them with your Will or other important papers.</p>
    <ol className="lf-recovery-codes">{codes.map((code) => <li key={code}>{code}</li>)}</ol>
    <div className="lf-sec-buttons"><button type="button" className="lf-primary-btn" onClick={print}>Print</button><button type="button" className="lf-sec-action" onClick={() => { setCodes(null); onClose(); }}>I’ve kept them safe</button></div>
    {message ? <p className="lf-sec-status" role="status">{message}</p> : null}
  </div>;

  return <div className="lf-sec-stack">
    <p>Recovery codes let you sign in if you lose your phone or can’t use your face or fingerprint. Each code works once.</p>
    {left ? <p>You have {left} unused {left === 1 ? "code" : "codes"}. Making new codes cancels them.</p> : null}
    <div className="lf-sec-buttons"><button type="button" className="lf-primary-btn" disabled={busy} onClick={() => void make()}>{busy ? "Making codes…" : left ? "Make new codes" : "Make my codes"}</button><button type="button" className="lf-sec-action" onClick={onClose}>Cancel</button></div>
    {message ? <p className="lf-sec-status" role="alert">{message}</p> : null}
  </div>;
}
