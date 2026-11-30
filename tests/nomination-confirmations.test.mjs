import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderNominationNotice } from "../lib/people/nominationNotice.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("nomination email names no one, no Vault, no records; just sign in", () => {
  const email = renderNominationNotice("https://test.mylegacyfortress.com/");
  assert.equal(email.subject, "You have a new message in Legacy Fortress");
  assert.match(email.text, /https:\/\/test\.mylegacyfortress\.com\/sign-in/);
  assert.match(email.text, /Nothing is shared with you now/);
  assert.doesNotMatch(`${email.subject} ${email.text} ${email.html}`, /\$\{|Vault|nominat|die|death|owner|Bill|Smith|Jacqui/i);
});

test("nomination email: own, active, told, new nominations only; once each; recorded", () => {
  const service = read("lib/people/nominationNotice.ts");
  assert.match(service, /\.eq\("id", nominationId\)\.eq\("owner_user_id", ownerUserId\)/);
  assert.match(service, /row\.status !== "active" \|\| !row\.notify_person/);
  assert.match(service, /FRESH_MS/);
  assert.match(service, /already_sent/);
  assert.match(service, /event_type: NOMINATION_EMAIL_EVENT, payload: \{ contact_id: row\.person_id, nomination_id: nominationId \}/);
  assert.match(service, /validateStagingSender/);
  assert.match(read("app/api/people/nomination-notice/route.ts"), /getRequestUser\(request\)/);
  assert.match(read("components/people-access/VaultAccessWorkspace.tsx"), /if \(notify && nominationId\)[\s\S]{0,200}\/api\/people\/nomination-notice/);
});

test("owner's Inbox confirms their own nominations, from what is really saved", () => {
  const inbox = read("lib/notifications/inboxUpdates.ts");
  assert.match(inbox, /loadOwnNominationUpdates\(user\.id\)/);
  assert.match(inbox, /from\("vault_nominations"\)[\s\S]{0,120}\.eq\("owner_user_id", ownerUserId\)/);
  assert.match(inbox, /You nominated \$\{first\} for after you die/);
  assert.match(inbox, /Nothing is shared now/);
  assert.match(inbox, /hasn't joined yet, so hasn't been told/);
  assert.match(inbox, /You ended \$\{first\}'s nomination/);
});
