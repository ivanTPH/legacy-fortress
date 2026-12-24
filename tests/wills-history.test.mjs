import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { replacedMetadata, splitWills, WILL_INTENTS } from "../lib/legal/willHistory.ts";

const read = (path) => fs.readFileSync(path, "utf8");

test("a replaced Will is kept, date-ordered, under Earlier Wills (owner, 24 Dec 2026)", () => {
  const rows = [
    { id: "a", metadata: { will_signed_on: "2015-04-01", will_status: "replaced", replaced_on: "2024-06-01" } },
    { id: "b", metadata: { will_signed_on: "2024-06-01" } },
    { id: "c", metadata: { will_signed_on: "2010-01-01", will_status: "replaced" } },
    { id: "d", metadata: { will_signed_on: "2022-01-01", will_status: "current" } },
  ];
  const { current, earlier } = splitWills(rows);
  assert.deepEqual(current.map((r) => r.id), ["b", "d"]);
  assert.deepEqual(earlier.map((r) => r.id), ["a", "c"], "newest first");
  assert.deepEqual(replacedMetadata("b", new Date(2026, 11, 24)), { will_status: "replaced", replaced_on: "2026-12-24", replaced_by: "b" });
  assert.deepEqual(WILL_INTENTS.map((i) => i.value), ["replace", "extra", "change"]);
});

test("adding a Will when one exists asks first; replacing marks the old one; nothing is deleted", () => {
  const w = read("components/records/UniversalRecordWorkspace.tsx");
  assert.match(w, /if \(isWillsWorkspace && \(willGroups\?\.current\.length \?\? 0\) > 0 && !formVisible\) \{ setWillChooserOpen\(true\); return; \}/);
  assert.match(w, /const ok = await setWillReplaced\(replaced, recordId\);/);
  assert.match(w, /Earlier Wills \(\{willGroups\.earlier\.length\}\) · not current/);
  assert.match(w, /Make this my current Will/);
  assert.match(read("lib/vault/executorPack.ts"), /" \(replaced, not current\)"/);
});

test("documents on Wills and powers of attorney say what they are and their date", () => {
  const sql = read("supabase/migrations/20261224090000_document_role_and_date.sql");
  assert.match(sql, /attachment_role IN \('original', 'codicil', 'revocation', 'registration_notice', 'disclaimer', 'other'\)/);
  assert.doesNotMatch(sql, /POLICY|GRANT/i, "no access changes");
  const list = read("components/legal/DocumentRoleList.tsx");
  assert.match(list, /will: \["original", "codicil", "other"\]/);
  assert.match(list, /if \(!documents\.ok \|\| !attachments\.ok\) \{ setSaved\(null\); return; \}/, "hidden if the labels aren't available");
});

test("funeral wishes and a funeral plan are edited, not added again", () => {
  const w = read("components/records/UniversalRecordWorkspace.tsx");
  assert.match(w, /const isSingleRecordWorkspace = \(sectionKey === "legal" && categoryKey === "funeral-wishes"\) \|\| defaultPolicyType === "funeral_plan";/);
  assert.match(w, /\{canAddAnother \? <button ref=\{addRecordButtonRef\}/);
  assert.match(w, /if \(isSingleRecordWorkspace && listedRecords\.length > 0\) \{ router\.replace\(recordHref\(listedRecords\[0\]\.id\)\); return; \}/);
});
