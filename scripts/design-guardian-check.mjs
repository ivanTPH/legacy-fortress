import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = process.cwd();
const authority = path.join(root, "design/brand-guardian");
const manifest = JSON.parse(fs.readFileSync(path.join(authority, "DESIGN_SOURCE_MANIFEST.json"), "utf8"));
const matrix = JSON.parse(fs.readFileSync(path.join(authority, "SCREEN_CONFORMANCE_MATRIX.json"), "utf8"));

for (const entry of manifest.files) {
  const file = path.join(authority, entry.path);
  assert.equal(fs.existsSync(file), true, `missing governed design source: ${entry.path}`);
  const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  assert.equal(hash, entry.sha256, `design source checksum changed: ${entry.path}`);
}

assert.ok(Array.isArray(matrix.screens) && matrix.screens.length >= 10, "screen conformance matrix is missing or incomplete");
assert.ok(matrix.screens.every((screen) => ["MATCHED", "PARTIAL", "NOT_IMPLEMENTED", "BLOCKED", "REFERENCE_NOT_SPECIFIED"].includes(screen.status)), "screen matrix contains an invalid status");

const iconSource = fs.readFileSync(path.join(root, "components/ui/Icon.tsx"), "utf8");
const navSource = fs.readFileSync(path.join(root, "app/(app)/components/NavIcons.tsx"), "utf8");
const dashboardSource = fs.readFileSync(path.join(root, "app/(app)/dashboard/page.tsx"), "utf8");
const financeSource = fs.readFileSync(path.join(root, "app/(app)/finances/page.tsx"), "utf8");
const sidebarSource = fs.readFileSync(path.join(root, "app/(app)/components/navigation/SidebarPrimary.tsx"), "utf8");
const cssSource = fs.readFileSync(path.join(root, "app/globals.css"), "utf8");

for (const identifier of ["space_dashboard", "add_circle", "task_alt", "account_balance_wallet", "gavel", "home", "work", "devices", "inventory_2", "group", "key", "help", "settings"]) {
  assert.match(iconSource, new RegExp(identifier), `missing canonical icon mapping: ${identifier}`);
}
assert.match(iconSource, /material-symbols-rounded/);
assert.doesNotMatch(iconSource, /material-symbols-outlined/);
assert.match(cssSource, /font-family: "Material Symbols Rounded"/);
assert.match(navSource, /space_dashboard/);
assert.doesNotMatch(dashboardSource, /plus button/i);
assert.doesNotMatch(dashboardSource, /Your Fortress Records/);
assert.doesNotMatch(dashboardSource, /Search dashboard records/);
// Finances moved to the shared Vault section grid ("align Home navigation and section grids with Vault Master").
assert.match(financeSource, /<VaultSectionGrid/, "Finances uses the shared Vault section grid");
assert.match(financeSource, /addHref:/, "Finances keeps an add link on empty sections (the shared grid shows it when a section is empty)");
assert.match(financeSource, /<AddAssetLink|<AddToVaultLink/, "Finances uses the V4 Add asset control");
// AddToVaultLink is the V4 Add control shown only while something is missing (owner, 24 Dec 2026).
assert.match(fs.readFileSync("components/vault/AddToVaultLink.tsx", "utf8"), /return <AddAssetLink /, "AddToVaultLink renders the V4 Add asset control");
// The hover colour now comes from the design tokens (light #F6EFEA, with its own dark-mode shade).
assert.match(cssSource, /--lf-interaction-hover:\s*(#F6EFEA|var\(--lf-surface-hover\))/, "V4 hover token is present");
assert.match(fs.readFileSync(path.join(root, "design_handoff_legacy_fortress/tokens.css"), "utf8"), /--lf-surface-hover:\s*#F6EFEA/, "light hover is #F6EFEA");
assert.doesNotMatch(financeSource, /DashboardAssetSummaryCard/);
assert.match(sidebarSource, /lf-nav-group-label/);

for (const forbidden of ["lucide-react", "@heroicons", "react-icons"]) {
  const files = ["components/ui/Icon.tsx", "app/(app)/components/NavIcons.tsx", "components/ui/LFDesignSystem.tsx"];
  for (const relative of files) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, relative), "utf8"), new RegExp(forbidden), `legacy icon library in governed component: ${forbidden}`);
  }
}

console.log(`Design Guardian PASS: ${manifest.files.length} source checksums, canonical icon map, governed copy and component-library checks passed.`);
