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
const PASSKEY_KEY = "lf-app-lock-passkey";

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
  // Unlocked (Face ID, or just signed in): nothing left for the page to hide.
  try { if (typeof document !== "undefined") document.documentElement.removeAttribute("data-lf-lock"); } catch { /* not in a browser */ }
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

/**
 * Remember on this device whether the account has Face ID / fingerprint set up, so the lock can be decided before
 * the Vault is drawn (owner, 16 Dec 2026: "why do I see my Vault and then Face ID?"). It holds no key, only "1".
 */
export function rememberPasskeyOnDevice(has: boolean, store: Store | null = local()) {
  if (has) store?.setItem(PASSKEY_KEY, "1"); else store?.removeItem(PASSKEY_KEY);
}
export function passkeyRememberedOnDevice(store: Store | null = local()) {
  return store?.getItem(PASSKEY_KEY) === "1";
}

/**
 * Runs in the page head before anything is drawn. If this device would lock, it marks the page so the Vault stays
 * hidden (CSS: html[data-lf-lock] .lf-shell) until AppLock decides. Mirrors shouldLock(); fails open to no mark.
 */
export const APP_LOCK_EARLY_SCRIPT = `try{var l=localStorage,s=sessionStorage;if(l.getItem("${PASSKEY_KEY}")==="1"&&l.getItem("${SETTING_KEY}")!=="off"){var a=Number(l.getItem("${LAST_ACTIVE_KEY}"));if(s.getItem("${UNLOCKED_KEY}")!=="1"||(a>0&&Date.now()-a>${APP_LOCK_AFTER_MS}))document.documentElement.setAttribute("data-lf-lock","pending")}}catch(e){}`;

/** Is a Supabase session stored on this device? (Only the key name is read, never the token.) */
export function hasStoredSession(store: Store & { length?: number; key?: (index: number) => string | null } | null = local()) {
  try {
    if (!store || typeof store.length !== "number" || !store.key) return false;
    for (let i = 0; i < store.length; i += 1) if (/^sb-.+-auth-token$/.test(store.key(i) ?? "")) return true;
  } catch { /* storage unavailable */ }
  return false;
}
