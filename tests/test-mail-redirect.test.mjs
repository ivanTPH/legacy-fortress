import test from "node:test";
import assert from "node:assert/strict";
import { applyTestMailRedirect, redirectedAddress, testMailRedirectTarget } from "../lib/email/resendFetch.ts";

const inbox = "ivan.testing@gmail.com";

test("redirect is only on for the TEST environment with a real inbox", () => {
  assert.equal(testMailRedirectTarget({ TEST_EMAIL_REDIRECT_TO: inbox }, true), inbox);
  assert.equal(testMailRedirectTarget({ TEST_EMAIL_REDIRECT_TO: inbox }, false), null);
  assert.equal(testMailRedirectTarget({ TEST_EMAIL_REDIRECT_TO: inbox, APP_ENV: "production" }, true), null);
  assert.equal(testMailRedirectTarget({ TEST_EMAIL_REDIRECT_TO: inbox, NEXT_PUBLIC_APP_ENV: "Production" }, true), null);
  assert.equal(testMailRedirectTarget({ TEST_EMAIL_REDIRECT_TO: "someone@example.test" }, true), null);
  assert.equal(testMailRedirectTarget({ TEST_EMAIL_REDIRECT_TO: "not an address" }, true), null);
  assert.equal(testMailRedirectTarget({}, true), null);
});

test("only test-pack addresses are redirected, plus-addressed per person", () => {
  assert.equal(redirectedAddress("margaret.ellison@testpack.example.test", inbox), "ivan.testing+margaret-ellison@gmail.com");
  assert.equal(redirectedAddress("Daniel <daniel.ellison@testpack.example.test>", inbox), "ivan.testing+daniel-ellison@gmail.com");
  assert.equal(redirectedAddress("real.person@gmail.com", inbox), null);
  assert.equal(redirectedAddress("journeys-1-abcdef12-owner@example.test", inbox), null);
  assert.equal(redirectedAddress("x@evil-testpack.example.test", inbox), null);
});

test("payload rewrite keeps real recipients and labels the subject", () => {
  const body = JSON.stringify({ from: "a@b.com", to: ["margaret.ellison@testpack.example.test", "real@gmail.com"], subject: "You have been named" });
  const out = JSON.parse(applyTestMailRedirect(body, inbox));
  assert.deepEqual(out.to, ["ivan.testing+margaret-ellison@gmail.com", "real@gmail.com"]);
  assert.equal(out.subject, "[TEST for margaret.ellison@testpack.example.test] You have been named");
  const untouched = JSON.stringify({ to: "real@gmail.com", subject: "Hi" });
  assert.equal(applyTestMailRedirect(untouched, inbox), untouched);
  assert.equal(applyTestMailRedirect(body, null), body);
});
