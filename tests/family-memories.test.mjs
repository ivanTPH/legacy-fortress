import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileProblem, memoryPath, memoryProblem, mimeOf, deliveryText, formatBytes, acceptFor } from "../lib/memories/memories.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261217190000_family_memories.sql");
const OWNER = "aaaaaaaa-0000-0000-0000-000000000000";
const ID = "11111111-0000-0000-0000-000000000001";

test("memories: files go in the owner's own folder for that memory, with a safe name", () => {
  assert.equal(memoryPath(OWNER, ID, "Sophia's 18th — Birthday!.MOV"), `users/${OWNER}/memories/${ID}/Sophias-18th-Birthday.mov`);
  assert.equal(memoryPath(OWNER, ID, "../../etc/passwd"), `users/${OWNER}/memories/${ID}/memory.bin`);
  assert.match(migration, /storage_path LIKE 'users\/' \|\| owner_user_id::text \|\| '\/memories\/' \|\| id::text \|\| '\/%'/);
});

test("memories: file checks (type, 250 MB, 2 GB a Vault, 2-minute clips)", () => {
  assert.equal(mimeOf({ name: "IMG_1.HEIC", type: "" }), "image/heic");
  assert.equal(mimeOf({ name: "memo.m4a", type: "audio/m4a" }), "audio/x-m4a");
  assert.equal(fileProblem("photo", { name: "a.jpg", type: "image/jpeg", size: 1000 }), null);
  assert.match(fileProblem("photo", { name: "a.exe", type: "application/x-msdownload", size: 10 }), /Choose a photo/);
  assert.match(fileProblem("video", { name: "a.mp4", type: "video/mp4", size: 300 * 1048576 }), /over 250 MB/);
  assert.match(fileProblem("video", { name: "a.mp4", type: "video/mp4", size: 100 }, 2147483600), /go over your 2 GB/);
  assert.match(fileProblem("video", { name: "a.mp4", type: "video/mp4", size: 100 }, 0, 180), /2 minutes or less/);
  assert.equal(fileProblem("audio", { name: "a.webm", type: "audio/webm", size: 100 }, 0, 120), null);
  assert.equal(acceptFor("letter"), "");
  assert.equal(formatBytes(2147483648), "2 GB");
});

test("memories: saving checks, and 'ready' needs someone chosen", () => {
  const base = { kind: "letter", title: "For Sophia", body: "Dear Sophia", hasFile: false, delivery: "after_death", deliverOn: "", recipients: 1, ready: true, fromName: "Dad" };
  assert.equal(memoryProblem(base, "2026-12-17"), null);
  assert.match(memoryProblem({ ...base, recipients: 0 }, "2026-12-17"), /Choose who it's for/);
  assert.equal(memoryProblem({ ...base, recipients: 0, ready: false }, "2026-12-17"), null, "a draft can have no one yet");
  assert.match(memoryProblem({ ...base, delivery: "on_date", deliverOn: "2026-12-17" }, "2026-12-17"), /date in the future/);
  assert.equal(memoryProblem({ ...base, delivery: "on_date", deliverOn: "2040-06-01" }, "2026-12-17"), null);
  assert.match(memoryProblem({ ...base, kind: "video" }, "2026-12-17"), /Choose a video/);
  assert.equal(deliveryText({ delivery: "on_date", deliver_on: "2040-06-01" }), "After my death, on or after 1 June 2040");
});

test("memories database: delivered only after a verified death, to people chosen by name, ID checked, within the estate window", () => {
  assert.match(migration, /\) = 'ESTATE_LOCKED'/);
  assert.match(migration, /d\.status = 'confirmed'[\s\S]*evidence_type = 'death_certificate'/);
  assert.match(migration, /lf_vault_access_private\.estate_access_open\(p_owner\)/);
  assert.match(migration, /c\.linked_user_id = auth\.uid\(\)/);
  assert.match(migration, /lf_identity_assurance_level\(auth\.uid\(\)\) >= 2/);
  assert.match(migration, /m\.status = 'ready'/);
  assert.match(migration, /m\.delivery = 'on_date' AND m\.deliver_on <= \(timezone\('utc', now\(\)\)\)::date/);
  assert.match(migration, /REVOKE ALL ON public\.family_memories FROM anon;/);
  assert.match(migration, /MEMORY_RECIPIENT_NOT_YOURS/);
  assert.match(migration, /lf_vault_access_private\.enforce_free_access_ended\(\)/, "locked for payment: nothing new");
  assert.match(migration, /storage_used\(auth\.uid\(\)\) < 2147483648/);
  assert.doesNotMatch(migration.replace(/^--.*$/gm, ""), /admin|staff|service_role/i, "Admin and staff get nothing new");
});

test("memories screens: owner adds and deletes with a confirmation; recipients see only what's delivered; linked from the family pack", () => {
  const page = read("app/(app)/memories/page.tsx");
  assert.match(page, /Delete for good\? This can&apos;t be undone\./);
  assert.match(page, /Nothing is given while you&apos;re alive/);
  assert.match(page, /rows\.filter\(\(row\) => row\.owner_user_id !== me\)/);
  assert.match(page, /createSignedUrl\(memory\.storage_path, 900\)/);
  assert.match(read("components/vault/MemoriesForYouCard.tsx"), /\.neq\("owner_user_id", userId\)/);
  assert.match(read("lib/vault/familyPack.ts"), /href: "\/memories"/);
});

test("memories are Premium only (owner, 17 Dec 2026): enforced in the database and explained on the page", () => {
  assert.match(migration, /b\.account_plan = 'premium'/);
  assert.equal((migration.match(/lf_memories_private\.owner_is_premium\(auth\.uid\(\)\)/g) ?? []).length, 4, "add, change, choose people, upload");
  assert.doesNotMatch(migration.match(/family_memories_owner_delete[\s\S]*?;/)[0], /premium/, "deleting never needs Premium");
  const page = read("app/(app)/memories/page.tsx");
  assert.match(page, /Family memories is part of Premium/);
  assert.match(page, /\{!draft && premium \? <button/);
});
