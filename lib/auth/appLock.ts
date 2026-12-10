/**
 * Face ID / fingerprint unlock when the app is opened again (owner request, 10 Dec 2026), like a banking app.
 *
 * This is a privacy screen on this device, not a new sign-in: the session stays as it is underneath, and the
 * unlock uses the passkey the account holder already set up as their second step. It is on by default once a
 * passkey exists, and can be switched off for this device on the Security page.
 */
export const APP_LOCK_AFTER_MS = 5 * 60 * 1000;
const SETTING_KEY = "lf-app-lock";
const LAST_ACTIVE_KEY = "lf-app-last-active";
const UNLOCKED_KEY = "lf-app-unlocked";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function local(): Store | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}
function session(): Store | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}

/** Off only when the account holder switched it off on this device. */
export function appLockSwitchedOn(store: Store | null = local()) {
  return store?.getItem(SETTING_KEY) !== "off";
}
export function setAppLockSwitchedOn(on: boolean, store: Store | null = local()) {
  if (on) store?.removeItem(SETTING_KEY); else store?.setItem(SETTING_KEY, "off");
}

export function markActive(now = Date.now(), store: Store | null = local()) {
  store?.setItem(LAST_ACTIVE_KEY, String(now));
}
export function markUnlocked(now = Date.now(), stores: { local?: Store | null; session?: Store | null } = {}) {
  (stores.session === undefined ? session() : stores.session)?.setItem(UNLOCKED_KEY, "1");
  markActive(now, stores.local === undefined ? local() : stores.local);
}

/**
 * Should the lock show? Yes when the app was opened fresh (nothing unlocked in this tab yet) or after more than
 * five minutes away; never when it is switched off or there is no passkey to unlock with.
 */
export function shouldLock({
  now = Date.now(),
  hasPasskey,
  switchedOn,
  unlockedThisSession,
  lastActive,
}: { now?: number; hasPasskey: boolean; switchedOn: boolean; unlockedThisSession: boolean; lastActive: number | null }) {
  if (!hasPasskey || !switchedOn) return false;
  if (!unlockedThisSession) return true;
  if (!lastActive) return false;
  return now - lastActive > APP_LOCK_AFTER_MS;
}

export function readLockState(stores: { local?: Store | null; session?: Store | null } = {}) {
  const l = stores.local === undefined ? local() : stores.local;
  const s = stores.session === undefined ? session() : stores.session;
  const last = Number(l?.getItem(LAST_ACTIVE_KEY) ?? "");
  return {
    switchedOn: appLockSwitchedOn(l),
    unlockedThisSession: s?.getItem(UNLOCKED_KEY) === "1",
    lastActive: Number.isFinite(last) && last > 0 ? last : null,
  };
}

/** Signing out clears the unlock so the next person to open the app starts at the sign-in page. */
export function clearUnlock(store: Store | null = session()) {
  store?.removeItem(UNLOCKED_KEY);
}
