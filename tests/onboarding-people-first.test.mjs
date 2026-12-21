import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { KEEP_AREAS, canBeTold, nextStepsFor, personRole } from "../lib/onboarding/peopleFirst.ts";
import { LET_THEM_KNOW_PER_DAY, LET_THEM_KNOW_PER_REQUEST, noticeRole, pickContactIds, renderLetThemKnow } from "../lib/onboarding/letThemKnow.ts";

const read = (path) => fs.readFileSync(path, "utf8");
const page = read("app/onboarding/OnboardingPageClient.tsx");

test("people-first set-up (owner, 20 Dec 2026): five screens in order, each skippable", () => {
  assert.match(page, /const ORDER: Step\[\] = \["you", "family", "helpers", "keep", "ready"\];/);
  assert.match(page, /Who’s in your family\?/);
  assert.match(page, /Who should help if something happens to you\?/);
  assert.match(page, /Named as an executor in my Will/);
  assert.match(page, /Your Vault is ready/);
  assert.match(page, /I’m not sure yet/);
  assert.equal((page.match(/>Skip this step</g) ?? []).length, 2);
});

test("screen 1 asks for mobile and date of birth, both optional, with the reason shown", () => {
  assert.match(page, /Mobile number <small>\(optional\)<\/small>/);
  assert.match(page, /So we can send you a security code\. We never share it\./);
  assert.match(page, /Date of birth <small>\(optional\)<\/small>/);
  assert.match(page, /mobile_number: mobile\.trim\(\), date_of_birth: birthDate/);
});

test("people are saved as contacts only; nobody is told until Ready, and telling never gives access", () => {
  assert.match(page, /syncCanonicalContact\(supabase/);
  assert.match(page, /const toTell = tell \? people\.filter\(\(person\) => person\.tell && canBeTold\(person\)/);
  assert.doesNotMatch(page, /vault_nominations|record_links|contact_invitations|sendInvitation/);
  assert.equal(personRole({ kind: "child", executor: false }), "friend_or_family");
  assert.equal(personRole({ kind: "child", executor: true }), "executor");
  assert.equal(personRole({ kind: "helper", executor: false }), "trusted_contact");
  assert.equal(canBeTold({ name: "Tom", email: "tom@example.test", under18: true }), false, "never children under 18");
  assert.equal(canBeTold({ name: "Ann", email: "", under18: false }), false);
  assert.equal(canBeTold({ name: "Ann", email: "ann@example.test", under18: false }), true);
});

test("the Let them know email is content-free and limited", () => {
  const executor = renderLetThemKnow("https://test.mylegacyfortress.com/", "executor");
  assert.match(executor.subject, /named as an executor/);
  assert.match(executor.text, /An executor sorts out someone's affairs after they die, so this matters\./);
  assert.match(executor.text, /Register for free: https:\/\/test\.mylegacyfortress\.com\/sign-up\?from=notice&next=%2Fonboarding%3Ffrom%3Dnotice/);
  for (const role of ["executor", "helper", "family"]) {
    const message = renderLetThemKnow("https://test.mylegacyfortress.com/", role);
    assert.match(message.text, /Nothing has been shared with you yet/);
    assert.doesNotMatch(message.text + message.html, /\$\{|£|your Vault/, "names nobody, shows nothing");
  }
  assert.equal(noticeRole("executor"), "executor");
  assert.equal(noticeRole("trusted_contact"), "helper");
  assert.equal(noticeRole("friend_or_family"), "family");
  assert.match(read("lib/onboarding/letThemKnow.ts"), /select\("id,email,contact_role"\)/, "wording from the saved role, not the browser");
  assert.equal(LET_THEM_KNOW_PER_REQUEST, 12);
  assert.equal(LET_THEM_KNOW_PER_DAY, 20);
  const ids = pickContactIds(["x", "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000001", ...Array.from({ length: 20 }, (_, i) => `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`)]);
  assert.equal(ids.length, 12);
  const lib = read("lib/onboarding/letThemKnow.ts");
  assert.match(lib, /\.eq\("owner_user_id", ownerUserId\)\.in\("id", contactIds\)/, "only the owner's own contacts");
  assert.match(lib, /told\.has\(row\.id\)/, "once per person");
});

test("the 8 areas, in Home's order, become Ready's next steps", () => {
  assert.deepEqual(KEEP_AREAS.map((area) => area.title), ["Finances", "Legal", "Property", "Business", "Digital", "Possessions", "Wishes & care", "Gifts & legacies"]);
  assert.deepEqual(nextStepsFor([]).map((item) => item.href), ["/finances/bank?add=1", "/vault/property?add=1", "/add"]);
  assert.equal(nextStepsFor(["gifts", "legal", "digital", "business"]).length, 4, "three areas, then Something else");
});

test("the trial note shows only to direct customers who can still start one", () => {
  assert.match(page, /billing\.plan === "free" && billing\.source !== "partner" && billing\.trialAvailable/);
});
