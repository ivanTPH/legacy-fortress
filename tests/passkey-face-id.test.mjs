import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("passkeys ask for the device's own Face ID / fingerprint, not a USB security key (9 Dec 2026)", () => {
  const source = readFileSync("lib/auth/secondStep.ts", "utf8");
  assert.match(source, /authenticatorAttachment: "platform"/);
  assert.match(source, /hints: \["client-device"\]/);
  assert.match(source, /webauthn: relyingParty\(\) \}, PASSKEY_CREATE as never\)/);
  assert.match(source, /webauthn: relyingParty\(\) \}, PASSKEY_REQUEST as never\)/);
});

test("two-step panel opens under its own switch; switch keeps its size on phones", () => {
  const page = readFileSync("app/(app)/account/security/page.tsx", "utf8");
  assert.ok(page.indexOf('open === "two-step"') < page.indexOf('sec-text-codes-label'), "panel sits right after the two-step row");
  assert.match(readFileSync("app/globals.css", "utf8"), /button\.lf-sec-switch \{[^}]*min-height: 32px !important/);
});
