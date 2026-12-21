import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const setup = read("app/onboarding/OnboardingPageClient.tsx");

test("partner customers see their firm through set-up, with Powered by Legacy Fortress (owner, 21 Dec 2026)", () => {
  assert.match(setup, /loadPartnerBrandOnce\(\)/);
  assert.match(setup, /applyPartnerTheme\(partnerBrand\)/);
  assert.match(setup, /Set up with <strong>\{brand\.displayName\}<\/strong>/);
  assert.match(setup, /Powered by Legacy Fortress/);
});

test("the partner's firm is offered on Who helps, saved only if chosen", () => {
  assert.match(setup, /Add as someone to help with your finances/);
  assert.match(setup, /function addAdviser\(\)[\s\S]*newPerson\("helper", "Financial adviser"\)/);
  assert.doesNotMatch(setup, /addAdviser\(\);\s*\}, \[/, "never added automatically");
});

test("someone registering from a Let them know email gets a short welcome; their own Vault stays optional", () => {
  assert.match(read("lib/onboarding/letThemKnow.ts"), /sign-up\?from=notice&next=\$\{encodeURIComponent\("\/onboarding\?from=notice"\)\}/);
  assert.match(read("components/auth/PublicSignUpEntry.tsx"), /Someone you know has added you\./);
  assert.match(setup, /setStep\(fromNotice \? "noticed" : "family"\)/);
  assert.match(setup, /Set up my own Vault too/);
});

test("linked welcome: two screens once, no change to access", () => {
  const welcome = read("app/welcome/LinkedWelcomeClient.tsx");
  assert.match(welcome, /has asked you to help with their Vault\./);
  assert.match(welcome, /You’ll only see what each person chooses to share with you, and you can’t change their records\./);
  assert.match(welcome, /Helping someone is free\./);
  assert.match(welcome, /Want a Vault of your own\? Set it up/);
  assert.doesNotMatch(welcome, /account_access_grants|record_links|\.insert\(|\.upsert\(/, "reads summaries only; grants nothing");
  const layout = read("app/(app)/layout.tsx");
  assert.match(layout, /if \(onboardingCompleted && !user\.user_metadata\?\.linked_welcome_seen_at\) \{[\s\S]*router\.replace\("\/welcome"\)/);
});
