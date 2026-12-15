import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildExecutorLetters, renderExecutorLetter } from "../lib/vault/executorLetters.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const blank = { executorName: "", executorAddress: "", relationship: "", dateOfDeath: "", deceasedName: "", deceasedAddress: "", today: "15 December 2026" };

test("executor letters: one letter per organisation, the right kind, deleted rows left out", () => {
  const letters = buildExecutorLetters([
    { section_key: "finances", category_key: "bank", title: "Current account", provider_name: "Northbank", metadata_json: { account_number: "12345678", sort_code: "10-20-30" } },
    { section_key: "finances", category_key: "bank", title: "Savings", provider_name: "northbank", metadata_json: {} },
    { section_key: "finances", category_key: "pensions", title: "Work pension", metadata_json: { pension_provider: "Example Pensions" } },
    { section_key: "finances", category_key: "bank", title: "Old", provider_name: "Gone Bank", deleted_at: "2026-01-01" },
    { section_key: "personal", category_key: "pets", title: "Rex", provider_name: "Vet" },
    { section_key: "finances", category_key: "bank", title: "No provider" },
  ]);
  assert.deepEqual(letters.map((l) => l.organisation), ["Example Pensions", "Northbank"]);
  const bank = letters.find((l) => l.organisation === "Northbank");
  assert.equal(bank.kind, "bank");
  assert.equal(bank.items.length, 2, "both Northbank accounts go in one letter");
  assert.ok(bank.items[0].reference.some((r) => r.includes("12345678")));
  assert.equal(letters.find((l) => l.organisation === "Example Pensions").kind, "pension");
});

test("executor letters: anything not filled in is left as a [placeholder], never invented", () => {
  const [letter] = buildExecutorLetters([{ section_key: "finances", category_key: "bank", title: "Current account", provider_name: "Northbank" }]);
  const text = renderExecutorLetter(letter, blank);
  assert.match(text, /\[your name\]/);
  assert.match(text, /\[full name of the person who died\]/);
  assert.match(text, /Northbank/);
  const filled = renderExecutorLetter(letter, { ...blank, executorName: "Sam Example", deceasedName: "Alex Example" });
  assert.match(filled, /Sam Example/);
  assert.doesNotMatch(filled, /\[your name\]/);
});

test("executor letters page: details typed in are not saved; reachable from Settings, the pack and Legal", () => {
  const page = read("app/(app)/executor-letters/page.tsx");
  assert.doesNotMatch(page, /\.(insert|update|upsert)\(/, "the letters page never writes");
  assert.match(page, /\.is\("deleted_at", null\)/);
  assert.match(read("app/(app)/settings/page.tsx"), /href: "\/executor-letters"/);
  assert.match(read("app/(app)/account/executor-pack/page.tsx"), /href="\/executor-letters"/);
  assert.match(read("app/(app)/legal/page.tsx"), /href="\/executor-letters"/);
});

test("executor sees everything by default: whole Vault is the main choice, executors with less are flagged", () => {
  const ws = read("components/people-access/VaultAccessWorkspace.tsx");
  assert.match(ws, /function ExecutorCheck\(/);
  assert.match(ws, /scope: "whole_vault"/);
  assert.match(ws, /More options: keep some records out, or choose records/);
  assert.match(read("lib/vaultAccess/vaultAccess.ts"), /contact_role/);
  assert.doesNotMatch(ws, /auto(matic)?Grant|grantAll\(/, "nothing is granted without the owner pressing the button");
});

test("who to contact: each area lists people by role, and adding one opens the right form", () => {
  const who = read("components/vault/WhoToContact.tsx");
  for (const area of ["legal", "finances", "business", "digital", "possessions", "wishes"]) assert.match(who, new RegExp(`${area}: \\{`));
  assert.match(who, /\.eq\("owner_user_id", /, "only this Vault's own contacts");
  assert.match(who, /role=\$\{/);
  for (const page of ["legal/page.tsx", "finances/page.tsx", "business/page.tsx", "vault/personal/page.tsx", "funeral-wishes/page.tsx", "vault/digital/page.tsx"]) {
    assert.match(read(`app/(app)/${page}`), /<WhoToContact area="/, page);
  }
  assert.match(read("components/contacts/ContactsNetworkWorkspace.tsx"), /presetRoleFromLink\(searchParams\.get\("role"\)\)/);
});

test("in an emergency: on Home for the owner only, links to their own areas, stores nothing", () => {
  const card = read("components/vault/EmergencyCard.tsx");
  for (const href of ["/identity-documents", "/finances/bank", "/finances/insurance", "/contacts?view=people&group=family"]) assert.ok(card.includes(`"${href}"`), href);
  assert.doesNotMatch(card, /supabase|fetch\(/);
  assert.match(read("app/(app)/dashboard/page.tsx"), /viewer\.mode === "owner" && !loading \? <EmergencyCard \/>/);
});
