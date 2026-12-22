import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isNewSignUpFacts } from "../lib/partners/referrals.ts";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse("2026-12-22T17:00:00Z");

test("a partner link joins only a new sign-up to the partner (owner report 22 Dec 2026)", () => {
  assert.equal(isNewSignUpFacts(new Date(now - 60_000).toISOString(), false, now), true, "brand-new account still setting up");
  assert.equal(isNewSignUpFacts(new Date(now - 60_000).toISOString(), true, now), false, "set-up finished: an existing customer");
  assert.equal(isNewSignUpFacts(new Date(now - 31 * DAY).toISOString(), false, now), false, "older than 30 days");
  assert.equal(isNewSignUpFacts(null, false, now), false, "unknown: fail closed");
  const source = fs.readFileSync("lib/partners/referrals.ts", "utf8");
  assert.match(source, /if \(!\(await isNewSignUp\(admin, userId\)\)\) return \{ recorded: false as const, reason: "existing_account" \};/);
});
