"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { redeemRecoveryCodeAtSignIn } from "../../lib/auth/recoveryCodesClient";
import {
  availableSteps,
  checkAppCode,
  checkCode,
  confirmWithPasskey,
  friendlyStepName,
  mobileEnding,
  sendTextCode,
  type SecondStepKind,
  type SecondSteps,
} from "../../lib/auth/secondStep";

/**
 * The second step at sign-in, in plain words and large targets for older account holders:
 * face or fingerprint first where this device can, otherwise a code. Nothing here times out while they read.
 */
export default function SecondStepPrompt({ client, steps, onDone }: { client: SupabaseClient; steps: SecondSteps; onDone: () => void }) {
  const kinds = availableSteps(steps);
  const [kind, setKind] = useState<SecondStepKind | "recovery" | null>(kinds[0] ?? "recovery");
  const [code, setCode] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function confirmPasskey() {
    setBusy(true); setMessage("");
    try {
      for (const factor of steps.passkeys) {
        const result = await confirmWithPasskey(client, factor.id);
        if (!result.error) { onDone(); return; }
      }
      setMessage("That didn’t work. Try again, or choose another way below.");
    } catch {
      setMessage("That didn’t work. Try again, or choose another way below.");
    } finally { setBusy(false); }
  }

  async function sendText() {
    if (!steps.text) return;
    setBusy(true); setMessage("");
    try {
      const result = await sendTextCode(client, steps.text.id);
      if (result.error || !result.data) { setMessage("We couldn’t send a text just now. Please wait a minute and try again."); return; }
      setChallengeId(result.data.id);
      setMessage("We’ve sent a 6-digit code to your mobile.");
    } finally { setBusy(false); }
  }

  async function submitCode() {
    setBusy(true); setMessage("");
    try {
      const result = kind === "app" && steps.app
        ? await checkAppCode(client, steps.app.id, code)
        : steps.text && challengeId ? await checkCode(client, steps.text.id, challengeId, code) : null;
      if (!result || result.error) {
        setMessage(kind === "app" ? "That code isn’t right. Codes change every 30 seconds; try the current one." : "That code isn’t right. Check the latest text and try again.");
        return;
      }
      onDone();
    } finally { setBusy(false); }
  }

  async function submitRecovery() {
    setBusy(true); setMessage("");
    try {
      const result = await redeemRecoveryCodeAtSignIn(client, code);
      if (!result.ok) { setMessage(result.message); return; }
      onDone();
    } finally { setBusy(false); }
  }

  return <div className="lf-second-step" aria-live="polite">
    <h2 className="lf-second-step-title">One more step</h2>
    {kind === "passkey" ? <>
      <p>Confirm it’s you with your face or fingerprint.</p>
      <button type="button" className="lf-primary-btn lf-second-step-main" disabled={busy} onClick={() => void confirmPasskey()}>{busy ? "Waiting for your device…" : "Use face or fingerprint"}</button>
    </> : null}
    {kind === "app" ? <p>Open your authenticator app and type the 6-digit code for Legacy Fortress.</p> : null}
    {kind === "text" && !challengeId ? <>
      <p>We’ll text a 6-digit code to your mobile ending {mobileEnding(steps.text) || "on file"}.</p>
      <button type="button" className="lf-primary-btn lf-second-step-main" disabled={busy} onClick={() => void sendText()}>{busy ? "Sending…" : "Text me a code"}</button>
    </> : null}
    {kind === "app" || (kind === "text" && challengeId) ? <form onSubmit={(event) => { event.preventDefault(); void submitCode(); }}>
      <label className="lf-second-step-field">6-digit code
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} autoFocus />
      </label>
      <button type="submit" className="lf-primary-btn lf-second-step-main" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Continue"}</button>
      {kind === "text" ? <button type="button" className="lf-link-btn" disabled={busy} onClick={() => void sendText()}>Send a new code</button> : null}
    </form> : null}
    {kind === "recovery" ? <form onSubmit={(event) => { event.preventDefault(); void submitRecovery(); }}>
      <p>Type one of the recovery codes you printed or saved. Each code works once.</p>
      <label className="lf-second-step-field">Recovery code
        <input autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} autoFocus placeholder="ABCD-EFGH-JKLM" />
      </label>
      <button type="submit" className="lf-primary-btn lf-second-step-main" disabled={busy || code.replace(/[^A-Z0-9]/g, "").length < 12}>{busy ? "Checking…" : "Use this code"}</button>
      <p>This switches off your face, fingerprint and code sign-in, so you can set them up again. We’ll email you to let you know.</p>
    </form> : null}
    {message ? <p className="lf-second-step-message" role="status">{message}</p> : null}
    {<div className="lf-second-step-other">
      <p>Or use another way:</p>
      {[...kinds, "recovery" as const].filter((other) => other !== kind).map((other) => <button key={other} type="button" className="lf-secondary-btn" disabled={busy} onClick={() => { setKind(other); setCode(""); setChallengeId(""); setMessage(""); }}>{other === "recovery" ? "Use a recovery code" : friendlyStepName(other)}</button>)}
    </div>}
  </div>;
}
