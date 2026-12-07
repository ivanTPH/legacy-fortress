import test from "node:test";
import assert from "node:assert/strict";
import { availableSteps, hasAnySecondStep, normaliseMobile } from "../lib/auth/secondStep.ts";
import { tokenAssurance } from "../lib/admin/access.ts";

const passkey = { id: "p1", factor_type: "webauthn", status: "verified" };
const app = { id: "a1", factor_type: "totp", status: "verified" };
const text = { id: "t1", factor_type: "phone", status: "verified", phone: "+447700900123" };

test("face or fingerprint is offered first, but only where the device can use it", () => {
  assert.deepEqual(availableSteps({ passkeys: [passkey], app, text }, true), ["passkey", "app", "text"]);
  assert.deepEqual(availableSteps({ passkeys: [passkey], app: null, text }, false), ["text"]);
  assert.equal(hasAnySecondStep({ passkeys: [], app: null, text: null }), false);
});

test("UK mobiles are accepted as typed", () => {
  assert.equal(normaliseMobile("07700 900123"), "+447700900123");
  assert.equal(normaliseMobile("+44 7700 900123"), "+447700900123");
  assert.equal(normaliseMobile("0121 496 0000"), null);
  assert.equal(normaliseMobile("12345"), null);
});

function jwt(payload) {
  return `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.y`;
}
const now = () => Math.floor(Date.now() / 1000);

test("staff may use a passkey or an app code, never a text code", () => {
  assert.deepEqual(tokenAssurance(jwt({ aal: "aal2", amr: [{ method: "mfa/webauthn", timestamp: now() - 60 }] })), { aal2: true, fresh: true });
  assert.deepEqual(tokenAssurance(jwt({ aal: "aal2", amr: [{ method: "mfa/totp", timestamp: now() - 60 }] })), { aal2: true, fresh: true });
  assert.deepEqual(tokenAssurance(jwt({ aal: "aal2", amr: [{ method: "mfa/phone", timestamp: now() - 60 }] })), { aal2: true, fresh: false });
});
