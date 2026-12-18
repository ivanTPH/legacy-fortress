import { screenSource } from "./helpers/screenSource.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("back links (accountant feedback, 15 Dec 2026): no menu item is its own parent; Pets goes back to Funeral & wishes (18 Dec 2026)", () => {
  const manifest = read("config/routeManifest.tsx");
  for (const match of manifest.matchAll(/path: "([^"]+)",[\s\S]*?children: \[([\s\S]*?)\n    \]/g)) {
    for (const child of match[2].matchAll(/path: "([^"]+)"/g)) assert.notEqual(child[1], match[1], `${match[1]} lists itself as a child`);
  }
  assert.doesNotMatch(read("app/(app)/vault/personal/page.tsx"), /\/personal\/pets/, "pets moved to Funeral & wishes");
  assert.match(read("lib/navigation/defaultBack.ts"), /"\/personal\/pets": \{ path: "\/funeral-wishes", label: "Funeral & wishes" \}/);
  const layout = read("app/(app)/layout.tsx");
  assert.match(layout, /possessions: \{ path: "\/vault\/personal", label: "Possessions" \}/, "only known places are accepted");
  assert.match(layout, /if \(cameFrom\) \{ router\.push\(cameFrom\.path\); return; \}/);
  assert.match(read("components/wishes/WishesRecordsWorkspace.tsx"), /\?record=\$\{encodeURIComponent\(row\.id\)\}\$\{fromSuffix\}/);
  assert.match(screenSource("app/(app)/dashboard/page.tsx"), /title: "Funeral & wishes", icon: "local_florist", href: "\/funeral-wishes"/);
});

test("Admin › Account requests: review to see, manage to change, a reason for every step, audited", () => {
  const route = read("app/api/internal/admin/privacy-data-rights/route.ts");
  assert.match(route, /manage \? "privacy\.case\.manage" : "privacy\.case\.review"/);
  assert.match(route, /if \(!reason\) return fail\(/);
  assert.match(route, /if \(!\(NEXT\[from\] \?\? \[\]\)\.includes\(status\)\) return fail\(/, "only the next allowed step");
  assert.match(route, /\.eq\("id", id\)\.eq\("status", from\)/, "no change if someone else moved it first");
  assert.match(route, /action: "privacy_request_status_changed"/);
  assert.doesNotMatch(route, /from\("(assets|records|documents|section_entries)"\)/, "never reads the Vault");
  assert.doesNotMatch(route, /deleteUser|\.delete\(\)/, "deleting an account is a separate step");
  const nav = read("components/admin/adminNavigation.ts");
  assert.match(nav, /\{ key: "requests", label: "Account requests", href: "\/admin\/requests", capability: "privacy\.case\.review" \}/);
  assert.match(read("lib/admin/staffAlerts.ts"), /account_request: \{ capability: "privacy\.case\.review"/);
  assert.match(read("app/api/privacy/data-rights/route.ts"), /alertStaff\(access\.admin, "account_request"/);
});

import { DEFAULT_BACK } from "../lib/navigation/defaultBack.ts";
import { existsSync } from "node:fs";

test("back links: pages reached from Settings or Possessions go back there, and every target is a real page", () => {
  assert.equal(DEFAULT_BACK["/executor-letters"].path, "/family-pack");
  assert.equal(DEFAULT_BACK["/account/executor-pack"].path, "/family-pack");
  assert.equal(DEFAULT_BACK["/personal/pets"].path, "/funeral-wishes"); // pets moved to Funeral & wishes, 18 Dec 2026
  assert.equal(DEFAULT_BACK["/vault/legal"].path, "/legal");
  for (const [page, back] of Object.entries(DEFAULT_BACK)) {
    assert.ok(existsSync(new URL(`../app/(app)${page}/page.tsx`, import.meta.url)), `page ${page}`);
    assert.ok(existsSync(new URL(`../app/(app)${back.path}/page.tsx`, import.meta.url)), `back target ${back.path}`);
  }
  const layout = readFileSync(new URL("../app/(app)/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /if \(cameFrom\) \{ router\.push\(cameFrom\.path\); return; \}\n\s+if \(defaultBack\) \{ router\.push\(defaultBack\.path\); return; \}/, "a ?from= link still wins");
});
