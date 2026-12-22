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
