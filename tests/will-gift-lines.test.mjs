import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findCharityGifts, willClauses } from "../lib/wishes/willGifts.ts";

const WILL = `LAST WILL AND TESTAMENT. 1. I revoke all former Wills. 2. I appoint my daughters Ann Smith and Jane Smith to be my executors.
3. I give the sum of £5,000 (five thousand pounds) free of tax to the British Red Cross Society (registered charity No. 220949) for its general purposes.
4. I give £2,500 to The Woodland Trust, registered charity number 294344. 5. I give £10,000 to my grandson Tom Smith.
6. I give 10% of my residuary estate to Cancer Research UK (charity number 1089464). 7. I give my piano to St. Mary's Church Choir.
8. I give the sum of £1,000 to Little Paws Animal Rescue (registered charity number 1123456) absolutely.
9. Subject to the above I give the residue of my estate to my daughters in equal shares.`;

test("gift lines in a Will become charity suggestions; gifts to people never do (8 Dec 2026)", () => {
  const gifts = findCharityGifts(WILL);
  const by = Object.fromEntries(gifts.map((gift) => [gift.charity_number, gift]));
  assert.deepEqual(by["220949"], { charity_name: "British Red Cross", charity_number: "220949", gift_type: "fixed_sum", amount: 5000 });
  assert.equal(by["294344"].amount, 2500);
  assert.deepEqual(by["1089464"], { charity_name: "Cancer Research UK", charity_number: "1089464", gift_type: "residue", percent: 10 });
  assert.equal(by["1123456"].charity_name, "Little Paws Animal Rescue", "an unlisted charity is found by its registered number");
  assert.equal(gifts.length, 4, "the grandson, the daughters and the church choir (no charity number) are left out");
  assert.ok(!gifts.some((gift) => /Smith|daughter|Choir/i.test(gift.charity_name)));
});

test("a share split between charities is left for the owner to fill in", () => {
  const gifts = findCharityGifts("4. I give 20% of my residuary estate to be divided equally between the British Red Cross (charity No. 220949) and Cancer Research UK (charity number 1089464).");
  assert.equal(gifts.length, 2);
  assert.ok(gifts.every((gift) => gift.gift_type === "residue" && gift.percent === undefined));
});

test("clauses don't split on 'No.' or 'St.'", () => {
  assert.equal(willClauses("I give £5 to the RNLI (registered charity No. 209603). I give my car to St. John.").length, 2);
});

test("suggestions only: the Will text is never stored and nothing is saved until the owner adds it", () => {
  const service = readFileSync("lib/wishes/willCheck.ts", "utf8");
  const section = service.slice(service.indexOf("export async function findGiftsInWill"));
  assert.doesNotMatch(section, /\.(insert|update|upsert)\(/);
  assert.match(readFileSync("app/api/wishes/will-gifts/route.ts", "utf8"), /sessionIsTrusted/);
});
