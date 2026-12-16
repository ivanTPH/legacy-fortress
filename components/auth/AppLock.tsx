"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabaseClient";
import { isPasskeyEnrollmentEnabled, supportsPasskeyBrowser } from "../../lib/auth/passkeys";
import { confirmWithPasskey, loadSecondSteps } from "../../lib/auth/secondStep";
import { clearUnlock, markActive, markUnlocked, readLockState, rememberPasskeyOnDevice, shouldLock } from "../../lib/auth/appLock";
import Icon from "../ui/Icon";

/**
 * Asks for Face ID or fingerprint when the app is opened again after five minutes away (owner request,
 * 10 Dec 2026). The Vault behind it is hidden from view and from screen readers until it is unlocked.
 */
export default function AppLock() {
  const router = useRouter();
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const passkeys = useRef<string[]>([]);
  const tried = useRef(false);

  const evaluate = useCallback(() => {
    const state = readLockState();
    const lock = shouldLock({ hasPasskey: passkeys.current.length > 0, ...state });
    if (lock) setLocked(true);
    else {
      if (!state.unlockedThisSession && passkeys.current.length === 0) markUnlocked();
      setLocked(false);
    }
  }, []);

  // The page head already decided this device should lock (APP_LOCK_EARLY_SCRIPT): show the lock straight away,
  // before the Vault is drawn, rather than after the passkey check comes back from the server.
  useLayoutEffect(() => {
    if (document.documentElement.hasAttribute("data-lf-lock")) setLocked(true);
  }, []);

  // Keep the page mark in step: the Vault stays hidden while locked.
  useEffect(() => {
    if (locked) document.documentElement.setAttribute("data-lf-lock", "locked");
    else document.documentElement.removeAttribute("data-lf-lock");
  }, [locked]);

  useEffect(() => {
    if (!isPasskeyEnrollmentEnabled() || !supportsPasskeyBrowser()) { rememberPasskeyOnDevice(false); setLocked(false); return; }
    let active = true;
    void Promise.all([loadSecondSteps(supabase), supabase.auth.getUser()]).then(([steps, user]) => {
      if (!active) return;
      passkeys.current = steps.passkeys.map((factor) => factor.id);
      rememberPasskeyOnDevice(passkeys.current.length > 0);
      // Signed in a moment ago by any route (password, link, new-device code): that counts as unlocked.
      const signedInAt = Date.parse(String(user.data.user?.last_sign_in_at ?? ""));
      if (Number.isFinite(signedInAt) && Date.now() - signedInAt < 2 * 60 * 1000) markUnlocked();
      evaluate();
    }).catch(() => undefined); // Could not check: a lock already showing stays, with "Sign in with your password instead".
    const onVisibility = () => {
      if (document.visibilityState === "hidden") markActive();
      else evaluate();
    };
    const onActivity = () => { if (!document.hidden) markActive(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onActivity);
    const timer = window.setInterval(onActivity, 30_000);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onActivity);
      window.clearInterval(timer);
    };
  }, [evaluate]);

  // Hide the Vault from assistive technology and keyboard while locked.
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>(".lf-shell");
    if (!shell) return;
    if (locked) shell.setAttribute("inert", ""); else shell.removeAttribute("inert");
    return () => shell.removeAttribute("inert");
  }, [locked]);

  async function unlock() {
    setBusy(true); setMessage("");
    try {
      for (const factorId of passkeys.current) {
        const result = await confirmWithPasskey(supabase, factorId);
        if (!result.error) { markUnlocked(); setLocked(false); tried.current = false; return; }
      }
      setMessage("That didn’t work. Try again, or sign in with your password.");
    } catch {
      setMessage("That didn’t work. Try again, or sign in with your password.");
    } finally { setBusy(false); }
  }

  async function signInWithPassword() {
    clearUnlock();
    await supabase.auth.signOut();
    router.replace("/signin");
  }

  if (!locked) return null;
  return (
    <div className="lf-app-lock" role="dialog" aria-modal="true" aria-labelledby="lf-app-lock-title">
      <div className="lf-app-lock-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="lf-app-lock-brand" src="/brand/logo.svg" alt="Legacy Fortress" />
        <h1 id="lf-app-lock-title">Welcome back</h1>
        <p>Unlock your Vault with Face ID or your fingerprint.</p>
        <button type="button" className="lf-primary-btn lf-app-lock-main" disabled={busy} onClick={() => void unlock()} autoFocus>
          <Icon name="face" size={22} /> {busy ? "Waiting for your device…" : "Unlock"}
        </button>
        {message ? <p className="lf-app-lock-message" role="alert">{message}</p> : null}
        <button type="button" className="lf-link-btn" onClick={() => void signInWithPassword()}>Sign in with your password instead</button>
      </div>
    </div>
  );
}
