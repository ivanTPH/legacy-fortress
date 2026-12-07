import test from "node:test";
import assert from "node:assert/strict";
import { hashRecoveryCode, newRecoveryCode, normaliseRecoveryCode, renderRecoveryUsedNoticeForTest } from "./helpers/recovery-codes-helper.mjs";

test("codes are easy to read aloud: three groups of four, no 0/O or 1/I", () => {
  for (let i = 0; i < 200; i += 1) {
    const code = newRecoveryCode();
    assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  }
});

test("typing is forgiving about case, spaces and dashes; hashes are per person", () => {
  assert.equal(normaliseRecoveryCode(" abcd efgh-jklm "), "ABCDEFGHJKLM");
  assert.equal(hashRecoveryCode("u1", "abcd-efgh-jklm"), hashRecoveryCode("u1", "ABCDEFGHJKLM"));
  assert.notEqual(hashRecoveryCode("u1", "ABCDEFGHJKLM"), hashRecoveryCode("u2", "ABCDEFGHJKLM"));
});

test("the security notice names no person, record or value", () => {
  const message = renderRecoveryUsedNoticeForTest("https://test.mylegacyfortress.com");
  assert.match(message.text, /recovery code was just used/);
  assert.doesNotMatch(message.text + message.subject, /@|£|\d{4,}/);
});
