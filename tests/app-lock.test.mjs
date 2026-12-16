import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP_LOCK_AFTER_MS, shouldLock, readLockState, markUnlocked, setAppLockSwitchedOn, appLockSwitchedOn } from "../lib/auth/appLock.ts";

function memory() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

test("Face ID unlock: asks on a fresh open and after five minutes away, never without a passkey (10 Dec 2026)", () => {
  const now = Date.parse("2026-12-10T22:00:00Z");
  assert.equal(APP_LOCK_AFTER_MS, 5 * 60 * 1000);
  assert.equal(shouldLock({ now, hasPasskey: true, switchedOn: true, unlockedThisSession: false, lastActive: null }), true);
  assert.equal(shouldLock({ now, hasPasskey: true, switchedOn: true, unlockedThisSession: true, lastActive: now - 60_000 }), false);
  assert.equal(shouldLock({ now, hasPasskey: true, switchedOn: true, unlockedThisSession: true, lastActive: now - 6 * 60_000 }), true);
  assert.equal(shouldLock({ now, hasPasskey: false, switchedOn: true, unlockedThisSession: false, lastActive: null }), false);
  assert.equal(shouldLock({ now, hasPasskey: true, switchedOn: false, unlockedThisSession: false, lastActive: null }), false);
});

test("Face ID unlock: the setting and the unlock are per device and per tab", () => {
  const local = memory(); const session = memory();
  assert.equal(appLockSwitchedOn(local), true);
  setAppLockSwitchedOn(false, local);
  assert.equal(appLockSwitchedOn(local), false);
  setAppLockSwitchedOn(true, local);
  markUnlocked(1000, { local, session });
  assert.deepEqual(readLockState({ local, session }), { switchedOn: true, unlockedThisSession: true, lastActive: 1000 });
});

test("Face ID unlock is wired in: lock screen over the Vault, sign-in counts as unlocked, sign-out clears it", () => {
  const layout = readFileSync("app/(app)/layout.tsx", "utf8");
  const lock = readFileSync("components/auth/AppLock.tsx", "utf8");
  const signIn = readFileSync("components/auth/SignInForm.tsx", "utf8");
  assert.match(layout, /<AppLock \/>/);
  assert.match(layout, /clearUnlock\(\);\n\s+const \{ error \} = await supabase\.auth\.signOut\(\);/);
  assert.match(signIn, /\(await import\("\.\.\/\.\.\/lib\/auth\/appLock"\)\)\.markUnlocked\(\);/);
  assert.match(lock, /shell\.setAttribute\("inert", ""\)/);
  assert.match(lock, /confirmWithPasskey\(supabase, factorId\)/);
  assert.match(lock, /Sign in with your password instead/);
});

import { APP_LOCK_EARLY_SCRIPT, hasStoredSession, rememberPasskeyOnDevice, passkeyRememberedOnDevice } from "../lib/auth/appLock.ts";

function memoryStore(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k),
    get length() { return data.size; }, key: (i) => [...data.keys()][i] ?? null,
  };
}
function runEarly(localItems, sessionItems) {
  const attrs = {};
  const documentStub = { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } };
  new Function("localStorage", "sessionStorage", "document", APP_LOCK_EARLY_SCRIPT)(memoryStore(localItems), memoryStore(sessionItems), documentStub);
  return attrs["data-lf-lock"] ?? null;
}

test("Face ID is decided before the Vault is drawn: the head script hides the Vault only when it would lock", () => {
  assert.equal(runEarly({ "lf-app-lock-passkey": "1" }, {}), "pending", "app opened fresh with Face ID set up");
  assert.equal(runEarly({ "lf-app-lock-passkey": "1", "lf-app-last-active": String(Date.now()) }, { "lf-app-unlocked": "1" }), null, "still in use");
  assert.equal(runEarly({ "lf-app-lock-passkey": "1", "lf-app-last-active": String(Date.now() - 6 * 60 * 1000) }, { "lf-app-unlocked": "1" }), "pending", "back after 6 minutes");
  assert.equal(runEarly({}, {}), null, "no Face ID set up");
  assert.equal(runEarly({ "lf-app-lock-passkey": "1", "lf-app-lock": "off" }, {}), null, "switched off on this device");
  const store = memoryStore();
  rememberPasskeyOnDevice(true, store); assert.equal(passkeyRememberedOnDevice(store), true);
  rememberPasskeyOnDevice(false, store); assert.equal(passkeyRememberedOnDevice(store), false);
  assert.equal(hasStoredSession(memoryStore({ "sb-supabase-test-auth-token": "x" })), true);
  assert.equal(hasStoredSession(memoryStore({ other: "x" })), false);
});

test("sign-in order: an existing session shows 'Opening your Vault…' not the email form; the lock shows while loading", () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(read("app/layout.tsx"), /__html: APP_LOCK_EARLY_SCRIPT/);
  assert.match(read("app/globals.css"), /html\[data-lf-lock\] \.lf-shell \{ visibility: hidden; \}/);
  assert.match(read("components/auth/PublicAuthEntry.tsx"), /Opening your Vault…/);
  assert.match(read("components/auth/PublicAuthEntry.tsx"), /\{signedInAs \|\| opening \? null : <>/);
  const layout = read("app/(app)/layout.tsx");
  assert.match(layout, /<>\n\s+<AppLock \/>\n\s+<div className="lf-shell lf-shell-loading"/);
});
