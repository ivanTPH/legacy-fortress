import { screenSource } from "./helpers/screenSource.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { familyPackItems, FAMILY_PACK_OWNER } from "../lib/vault/familyPack.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("family pack: the owner sees everything; an executor after a death sees the letters; nobody else sees letters", () => {
  assert.deepEqual(familyPackItems({ mode: "owner" }).map((item) => item.key), ["estate-summary", "executor-pack", "executor-letters", "memories", "my-records"]);
  assert.deepEqual(familyPackItems({ mode: "linked", grantSource: "estate_release" }).map((item) => item.key), ["executor-letters"]);
  assert.deepEqual(familyPackItems({ mode: "linked", grantSource: "owner_grant" }), []);
  assert.deepEqual(familyPackItems({ mode: "linked", grantSource: "legal_authority" }), []);
  const letters = read("app/(app)/executor-letters/page.tsx");
  assert.match(letters, /viewer\.mode === "linked" && viewer\.grantSource !== "estate_release"/, "the letters page itself refuses sharing-while-alive viewers");
  for (const item of FAMILY_PACK_OWNER) assert.ok(item.href.startsWith("/"));
});

test("family pack: one item in Settings instead of three, a card on Home, the executor's starting point", () => {
  const settings = read("app/(app)/settings/page.tsx");
  assert.match(settings, /href: "\/family-pack"/);
  for (const moved of ["/estate-summary", "/account/executor-pack", "/executor-letters"]) assert.doesNotMatch(settings, new RegExp(`href: "${moved}"`), moved);
  assert.match(settings, /href: "\/settings\/my-records"/, "Download my records stays in Settings too, as a data right");
  const home = screenSource("app/(app)/dashboard/page.tsx");
  assert.match(home, /viewer\.mode === "owner" && !loading \? <FamilyPackCard items=\{familyPackItems\(viewer\)\} \/>/);
  assert.match(home, /viewer\.mode === "linked" && viewer\.grantSource === "estate_release" \? <FamilyPackCard items=\{familyPackItems\(viewer\)\} forExecutor/);
  assert.match(read("app/(app)/family-pack/page.tsx"), /Notifications and suggestions stay in your <Link href="\/actions">Inbox<\/Link>/);
});
