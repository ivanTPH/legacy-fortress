import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { orderTiles, moveTile, togglePin, lastFour } from "../lib/records/tileOrder.ts";
import { normalizeVaultPreferences } from "../lib/vaultPreferences.ts";

const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b", C = "00000000-0000-0000-0000-00000000000c";

test("tiles: starred first, then the owner's order, then as listed (9 Dec 2026)", () => {
  const rows = [{ id: A }, { id: B }, { id: C }];
  assert.deepEqual(orderTiles(rows).map((r) => r.id), [A, B, C]);
  assert.deepEqual(orderTiles(rows, [C, A, B]).map((r) => r.id), [C, A, B]);
  assert.deepEqual(orderTiles(rows, [C, A, B], [B]).map((r) => r.id), [B, C, A]);
  assert.deepEqual(moveTile([A, B, C], C, 0), [C, A, B]);
  assert.deepEqual(moveTile([A, B, C], A, 5), [B, C, A]);
  assert.deepEqual(togglePin([A], A), []);
  assert.deepEqual(togglePin([], B), [B]);
  assert.equal(lastFour("12-34-5678 9542"), "•••• 9542");
  assert.equal(lastFour(""), "");
});

test("order and stars are kept in the owner's preferences, ids only", () => {
  const prefs = normalizeVaultPreferences({ recordOrder: { "finances/bank": [B, "not-an-id", A] }, pinnedRecords: { "finances/bank": [A], "bad key!": [A] } });
  assert.deepEqual(prefs.recordOrder, { "finances/bank": [B, A] });
  assert.deepEqual(prefs.pinnedRecords, { "finances/bank": [A] });
});

test("tile markup: owner-only tools, delete asks first, detail header shows the bank's name", () => {
  const source = readFileSync("components/records/UniversalRecordWorkspace.tsx", "utf8");
  assert.match(source, /const canArrange = viewer\.mode !== "linked" && row\.status === "active"/);
  assert.match(source, /onClick=\{\(\) => \{ setTileMenuFor\(null\); void deleteRecord\(row\.id\); \}\}/);
  assert.match(source, /<h1>\{isBankCategory \? \(String\(selectedRecord\.provider_name/);
});

test("tile menu: Edit opens on the list, Add document opens the file picker; empty star is quiet", () => {
  const source = readFileSync("components/records/UniversalRecordWorkspace.tsx", "utf8");
  assert.match(source, /onClick=\{\(\) => \{ setTileMenuFor\(null\); startEdit\(row\); \}\}><Icon name="edit"/);
  assert.match(source, /className="lf-asset-tile-menu-file"><Icon name="note_add" size=\{20\} \/> Add document<input type="file"/);
  assert.match(readFileSync("app/globals.css", "utf8"), /\.lf-asset-tile-star \{ color: var\(--lf-text-secondary\) !important; opacity: \.55; \}/);
});

test("banks header: round + on phones, summary card with total, saved message fades", () => {
  const source = readFileSync("components/records/UniversalRecordWorkspace.tsx", "utf8");
  assert.match(source, /bank: \["account", "accounts"\]/);
  assert.match(source, /className=\{`lf-v52-category-add\$\{useTiles \? " lf-round-add" : ""\}`\}/);
  assert.match(source, /window\.setTimeout\(\(\) => setStatus\(""\), 4000\)/);
});

test("a bottom tab closes the open menu (Home did nothing when already on Home)", () => {
  assert.match(readFileSync("app/(app)/layout.tsx", "utf8"), /onClick=\{\(\) => \{ if \(menuState\.mobileNavOpen\) closeNavigationState\("item_select"\); \}\} className=\{`lf-mobile-bottom-nav-item/);
});

test("bank account page: one page, sections open in place, saving returns to the top of the summary", () => {
  const source = readFileSync("components/records/UniversalRecordWorkspace.tsx", "utf8");
  assert.match(source, /<BankNumbers accountNumber=/);
  for (const key of ["documents", "cards", "payments", "people", "history"]) assert.match(source, new RegExp(`bankSection\\("${key}"`), key);
  assert.match(source, /aria-expanded=\{bankOpen === key\}/);
  assert.match(source, /if \(useTiles && editingId && recordId\) \{ setBankOpen\(null\); router\.push\(recordHref\(recordId\)\); window\.scrollTo\(\{ top: 0 \}\); \}/);
  assert.match(source, /viewer\.mode !== "linked" && !useTiles \? <details className="lf-v52-record-more-actions">/);
  assert.match(readFileSync("components/records/BankNumbers.tsx", "utf8"), /setTimeout\(\(\) => setShown\(false\), 30_000\)/);
  assert.match(readFileSync("app/globals.css", "utf8"), /\.lf-linked-people-add-row::before \{ content: none !important;/);
});

test("cards and the one-page summary apply to every asset type (9 Dec 2026)", () => {
  const source = readFileSync("components/records/UniversalRecordWorkspace.tsx", "utf8");
  assert.match(source, /const useTiles = !isTrustedContacts;/);
  assert.match(source, /part === "people" && peopleRequested && bankOpen === null/);
  assert.match(source, /const bankView = useTiles && detailMode \? "summary" : null/);
  assert.match(source, /Add your \{tileNoun\[1\]\} here so your loved ones can find what’s yours\./);
  assert.match(source, /owed \? "Total owed" : "Total"/);
});

test("the People section stays open after Save, then add a person tidies the address", () => {
  assert.match(readFileSync("components/records/UniversalRecordWorkspace.tsx", "utf8"), /useEffect\(\(\) => \{ if \(addPersonRequested\) setBankOpen\("people"\); \}, \[addPersonRequested\]\);/);
});

test("documents and linked people use the ⋯ button, not a More actions link", () => {
  assert.match(readFileSync("components/documents/AttachmentGallery.tsx", "utf8"), /title="More actions"><Icon name="more_vert" size=\{22\} \/><\/summary>/);
  assert.match(readFileSync("app/globals.css", "utf8"), /\.lf-linked-people-row-menu \{ display: none !important; \}/);
});

test("cross-links stay visible in the new cards and summary (owner, 9 Dec 2026)", () => {
  const source = readFileSync("components/records/UniversalRecordWorkspace.tsx", "utf8");
  // Loan card and loan page say which property it is secured on, linking back to it.
  assert.match(source, /categoryKey === "debts" \? `on \$\{linked\}`/);
  assert.match(source, /categoryKey === "debts" \? <SecuredOnRow metadata=/);
  assert.match(source, /Secured on: <Link href=\{`\/vault\/property\?asset=/);
  // Direct debits and cards keep their account on the card.
  assert.match(source, /isDirectDebits \? `from \$\{linked\}`/);
  assert.match(source, /isCards \? `\$\{linked\} account`/);
  // The property's mortgages open in place in its summary, not below Delete.
  assert.match(source, /bankSection\("loans", "account_balance", "Mortgages and loans"/);
  assert.match(source, /isCanonicalProperty && !useTiles \? <PropertyLoansList/);
});

test("inside a record, adding uses the round black + (owner, 11 Dec 2026)", () => {
  const source = readFileSync("components/records/UniversalRecordWorkspace.tsx", "utf8");
  const ui = readFileSync("components/ui/LFDesignSystem.tsx", "utf8");
  assert.match(ui, /if \(round\) return <label className="lf-section-round-add" title="Add document">/);
  assert.match(source, /<AddDocumentControl round accept=/);
  assert.match(source, /className="lf-section-round-add" aria-label="Add a card"/);
  assert.match(source, /className="lf-section-round-add" aria-label="Add a direct debit"/);
  // No second "Documents" heading inside the open Documents section.
  assert.match(source, /\{bankView \? <div className="lf-section-add-row">/);
});
