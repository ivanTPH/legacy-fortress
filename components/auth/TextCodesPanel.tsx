"use client";

import { useState } from "react";
import type { Factor } from "@supabase/supabase-js";
import { supabase } from "../../lib/supabaseClient";
import { checkCode, startTextCodes } from "../../lib/auth/secondStep";

/**
 * Settings › Security: text-message codes as a second step, for account holders without a passkey or an
 * authenticator app. Never accepted for admin or partner access.
 */
export default function TextCodesPanel({ factor, onChanged, onCancel }: { factor: Factor | null; onChanged: () => Promise<void>; onCancel: () => void }) {
  const [mobile, setMobile] = useState("");
  const [pending, setPending] = useState<{ factorId: string; challengeId: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function send() {
    setBusy(true); setMessage("");
    try {
      setPending(await startTextCodes(supabase, mobile));
      setMessage("We’ve sent a 6-digit code to that number.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We couldn’t send a text just now.");
    } finally { setBusy(false); }
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true); setMessage("");
    try {
      const result = await checkCode(supabase, pending.factorId, pending.challengeId, code);
      if (result.error) { setMessage("That code isn’t right. Check the latest text and try again."); return; }
      setPending(null); setCode(""); setMobile("");
      await onChanged();
    } finally { setBusy(false); }
  }

  async function turnOff() {
    if (!factor) return;
    setBusy(true); setMessage("");
    try {
      const result = await supabase.auth.mfa.unenroll({ factorId: factor.id });
      if (result.error) { setMessage("To turn this off, sign out and sign in again using your second step first."); return; }
      await onChanged();
    } finally { setBusy(false); }
  }

  if (factor) return <div className="lf-sec-stack">
    <p><strong>Stop sending codes by text?</strong> You’ll use your other second step instead, if you have one.</p>
    <div className="lf-sec-buttons"><button type="button" className="lf-sec-danger" disabled={busy} onClick={() => void turnOff()}>{busy ? "Turning off…" : "Turn off"}</button><button type="button" className="lf-sec-action" onClick={onCancel}>Keep it on</button></div>
    {message ? <p className="lf-sec-status" role="status">{message}</p> : null}
  </div>;

  if (!pending) return <div className="lf-sec-stack">
    <p>We’ll text you a 6-digit code each time you sign in on a new device. Face or fingerprint is safer and quicker where your device has it.</p>
    <label className="lf-sec-field">Mobile number<input type="tel" inputMode="tel" autoComplete="tel" value={mobile} onChange={(event) => setMobile(event.target.value)} placeholder="07700 900123" /></label>
    <div className="lf-sec-buttons"><button type="button" className="lf-primary-btn" disabled={busy || mobile.trim().length < 10} onClick={() => void send()}>{busy ? "Sending…" : "Send a code"}</button><button type="button" className="lf-sec-action" onClick={onCancel}>Cancel</button></div>
    {message ? <p className="lf-sec-status" role="alert">{message}</p> : null}
  </div>;

  return <div className="lf-sec-stack">
    <label className="lf-sec-field">6-digit code<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} autoFocus /></label>
    <div className="lf-sec-buttons"><button type="button" className="lf-primary-btn" disabled={busy || code.length !== 6} onClick={() => void confirm()}>{busy ? "Checking…" : "Turn on"}</button><button type="button" className="lf-sec-action" disabled={busy} onClick={() => void send()}>Send a new code</button></div>
    {message ? <p className="lf-sec-status" role="status">{message}</p> : null}
  </div>;
}
