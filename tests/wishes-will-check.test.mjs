import test from "node:test";
import assert from "node:assert/strict";
import { normaliseWillText, willMentionsCharity, willMentionsPerson } from "../lib/wishes/willMatch.ts";
import { CHARITIES, findCharity, searchCharities } from "../lib/wishes/charities.mjs";

const will = normaliseWillText([{ page: 1, source: "pdf_text", text: "I GIVE £5,000 to the British Red Cross Society (registered charity number 220949) and I give my cat Tilly to my friend Brian Alan Cole together with £2,000." }]);

test("charity gifts are found by number or by name", () => {
  assert.equal(willMentionsCharity(will, "British Red Cross", "220949"), true);
  assert.equal(willMentionsCharity(will, "British Red Cross", ""), true);
  assert.equal(willMentionsCharity(will, "Save the Children UK", "213890"), false);
});

test("pet carers are found by full name only", () => {
  assert.equal(willMentionsPerson(will, "Brian Alan Cole"), true);
  assert.equal(willMentionsPerson(will, "Brian"), false);
  assert.equal(willMentionsPerson(will, "Brian Smith"), false);
});

test("charity list has unique keys and plausible numbers", () => {
  assert.equal(new Set(CHARITIES.map((charity) => charity.key)).size, CHARITIES.length);
  for (const charity of CHARITIES) assert.match(charity.number, /^\d{6,8}$/);
  assert.equal(findCharity("220949")?.key, "british-red-cross");
  assert.ok(searchCharities("cancer").length >= 2);
});
