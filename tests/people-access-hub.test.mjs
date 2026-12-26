import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { roleGroupOf, ROLE_GROUPS } from "../lib/contacts/peopleGroups.ts";
import { summariseWhoHelps, whoHelpsLine, initialsOf } from "../lib/people/whoHelps.ts";

const read = (p) => fs.readFileSync(p, "utf8");

test("People & access groups people by how they help (owner, 26 Dec 2026)", () => {
  assert.deepEqual(ROLE_GROUPS.map((g) => g.label), ["Executors & attorneys", "Loved ones", "Professionals"]);
  assert.equal(roleGroupOf({ contact_role: "executor" }), "legal");
  assert.equal(roleGroupOf({ contact_role: "power_of_attorney" }), "legal");
  assert.equal(roleGroupOf({ contact_role: "trustee" }), "legal");
  assert.equal(roleGroupOf({ contact_role: "lawyer" }), "professionals");
  assert.equal(roleGroupOf({ contact_role: "financial_advisor" }), "professionals");
  assert.equal(roleGroupOf({ contact_role: "friend_or_family", relationship: "Daughter" }), "loved_ones");
  assert.equal(roleGroupOf({ contact_role: "friend_or_family" }, { isAttorney: true, isNominee: false }), "legal");
});

test("Who helps you: counts only, plain words", () => {
  const counts = summariseWhoHelps([
    { id: "1", name: "Peter Hughes", role: "executor", relationship: null },
    { id: "2", name: "Sarah", role: "friend_or_family", relationship: "Daughter" },
    { id: "3", name: "Tom", role: null, relationship: "Son" },
    { id: "4", name: "Daniel Price", role: "lawyer", relationship: null },
  ]);
  assert.deepEqual(counts, { legal: 1, loved_ones: 2, professionals: 1 });
  assert.equal(whoHelpsLine(counts), "1 executor or attorney · 2 loved ones · 1 professional");
  assert.equal(initialsOf("Peter Hughes"), "PH");
});

test("ways into People & access: menu name and badge, Home card, Shared with on records; no invites from records", () => {
  assert.match(read("config/routeManifest.tsx"), /label: "People & access",/);
  const shell = read("app/(app)/layout.tsx");
  assert.match(shell, /item\.id === "people-contacts" \? \{ \.\.\.item, badge: peopleWaiting > 0/);
  assert.match(shell, /href === "\/people-access" && peopleWaiting > 0/);
  assert.match(read("app/(app)/dashboard/page.tsx"), /<WhoHelpsYouCard ownerId=\{viewer\.sessionUserId\} \/>/);
  assert.match(read("components/records/UniversalRecordWorkspace.tsx"), /<SharedWithLine ownerId=\{viewer\.sessionUserId\} itemId=\{row\.id\} \/>/);
  assert.match(read("components/records/UniversalRecordWorkspace.tsx"), /const AUTO_INVITE_FROM_RECORDS = false;/);
  const shared = read("components/people-access/SharedWithLine.tsx");
  assert.match(shared, /grantIsOpen\(g\)/, "only open grants count as shared now");
});

test("Home order (owner, 26 Dec 2026): value summary first on phones, Who helps you below the areas", () => {
  const css = read("app/v3-screens.css");
  assert.match(css, /\.lf-v3-screen-overview > \.lf-readiness-card \{ order: 2; \}/);
  assert.match(css, /\.lf-v3-screen-overview > \.lf-who-helps \{ order: 4; \}/);
  const home = read("app/(app)/components/dashboard/V3DashboardOverview.tsx");
  assert.ok(home.indexOf("{whoHelps}") > home.indexOf('className="lf-v3-vault-overview"'), "after the areas");
  assert.match(read("components/vault/VaultSectionGrid.tsx"), /section\.value\.replace\(\/\\s\+held\$\/, ""\)/, "no \"held held\"");
});

test("People never loads forever, and labels aren't looked up as records (owner report 26 Dec 2026)", () => {
  const w = read("components/contacts/ContactsNetworkWorkspace.tsx");
  assert.match(w, /window\.setTimeout\(\(\) => setSlowLoad\(true\), 20_000\)/);
  assert.match(w, /This is taking longer than usual\. <button type="button" className="lf-link-button" onClick=\{\(\) => void loadContacts\(\)\}>Try again<\/button>/);
  assert.match(w, /\.filter\(\(id\) => UUID_PATTERN\.test\(id\)\)/);
});
