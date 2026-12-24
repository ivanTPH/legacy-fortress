import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { alreadyAdded, missingChoices } from "../lib/vault/addMissing.ts";

const rows = [
  { section_key: "finances", category_key: "bank", status: "active" },
  { section_key: "finances", category_key: "insurance", status: "active", policy_type: "funeral_plan" },
  { section_key: "legal", category_key: "wills", status: "active" },
  { section_key: "personal", category_key: "jewellery", status: "active" },
  { section_key: "finances", category_key: "pensions", status: "archived" },
];

test("Add to my Vault offers only what isn't in the vault yet (owner, 22 Dec 2026)", () => {
  assert.equal(alreadyAdded("/finances/bank?add=1", rows), true);
  assert.equal(alreadyAdded("/legal/wills?add=1", rows), true);
  assert.equal(alreadyAdded("/funeral-wishes/funeral-plan?add=1", rows), true, "a funeral plan is an insurance policy of that type");
  assert.equal(alreadyAdded("/finances/insurance?add=1", rows), false, "a funeral plan alone isn't other insurance");
  assert.equal(alreadyAdded("/vault/personal/records?add=1&possessionCategory=other", rows), true, "jewellery is a possession");
  assert.equal(alreadyAdded("/personal/pets?add=1", rows), false);
  assert.equal(alreadyAdded("/finances/pensions?add=1", rows), false, "archived records don't count");
  const choices = [{ href: "/finances/bank?add=1" }, { href: "/finances/pensions?add=1" }, { href: "/property/documents?add=1" }];
  assert.deepEqual(missingChoices(choices, rows).map((c) => c.href), ["/finances/pensions?add=1", "/property/documents?add=1"]);
  assert.equal(missingChoices(choices, null).length, 3, "until the vault is read, nothing is hidden");
});

test("finished areas leave the page, with a pointer to the list's own Add button", () => {
  const panel = fs.readFileSync("app/(app)/components/dashboard/AddToFortressPanel.tsx", "utf8");
  assert.match(panel, /\.filter\(\(item\) => item\.choices\.length > 0\)/);
  assert.match(panel, /Everything has been started\. To add more, open an area from the menu and use its Add button\./);
  assert.match(panel, /use the Add button on the list you want/);
});

test("a + that opens Add to my Vault shows only while something is missing; list + buttons always show (owner, 24 Dec 2026)", async () => {
  const { addChooserHasMissing, alreadyAdded } = await import("../lib/vault/addMissing.ts");
  const areas = [
    { key: "finances", choices: [{ href: "/finances/bank?add=1" }, { href: "/finances/pensions?add=1" }] },
    { key: "property", choices: [{ href: "/vault/property?add=1" }, { href: "/property/documents?add=1" }] },
  ];
  const done = [
    { section_key: "finances", category_key: "bank" }, { section_key: "finances", category_key: "pensions" },
    { section_key: "property", category_key: "home" },
  ];
  assert.equal(addChooserHasMissing(areas, done, "finances"), false, "Finances complete: its + hides");
  assert.equal(addChooserHasMissing(areas, done, "property"), true, "a property document is still missing");
  assert.equal(addChooserHasMissing(areas, done), true, "something missing somewhere: top bar + shows");
  const withDoc = [...done, { section_key: "property", category_key: "documents" }];
  assert.equal(alreadyAdded("/property/documents?add=1", withDoc), true, "one document is enough");
  assert.equal(addChooserHasMissing(areas, withDoc), false, "everything started: top bar + and menu item hide");
  assert.equal(addChooserHasMissing(areas, null), null, "unknown until read");
  for (const page of ["finances", "legal", "business", "vault/digital", "vault/personal"]) {
    const source = fs.readFileSync(`app/(app)/${page}/page.tsx`, "utf8");
    assert.match(source, /<AddToVaultLink area="/, page);
    assert.doesNotMatch(source, /href="\/add\?area=/, page);
  }
  const shell = fs.readFileSync("app/(app)/layout.tsx", "utf8");
  assert.match(shell, /item\.id !== "add-to-fortress" \|\| addChooserAvailable !== false/);
  assert.match(shell, /!showBackButton && addChooserAvailable && canViewPath\("\/add"/);
});

test("Home area pluses show while that area still has something missing, and open that area (owner, 24 Dec 2026)", () => {
  const home = fs.readFileSync("app/(app)/components/dashboard/V3DashboardOverview.tsx", "utf8");
  assert.match(home, /"\/funeral-wishes": "funeral-wishes", "\/gifts": "gifts"/, "Wishes & care and Gifts open their own area");
  assert.doesNotMatch(home, /area\.title\.toLowerCase\(\)/);
  assert.match(home, /showAdd: missing === null \? area\.count === 0 : missing/);
  const grid = fs.readFileSync("components/vault/VaultSectionGrid.tsx", "utf8");
  assert.match(grid, /\(section\.showAdd \?\? section\.count === 0\) && section\.addHref/);
});
