import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();

function read(file) {
  return fs.readFileSync(path.join(root, file), "utf8");
}

test("platform administration enterprise links stay inside the platform hierarchy", () => {
  const navigation = read("components/admin/adminNavigation.ts");
  const platformBlock = navigation.match(/export const PLATFORM_ADMIN_NAVIGATION[\s\S]*?export const ENTERPRISE_ADMIN_NAVIGATION/)?.[0] ?? "";

  assert.match(platformBlock, /href: "\/admin\/organisations"/);
  assert.match(platformBlock, /href: "\/admin\/licences"/);
  assert.match(platformBlock, /label: "Partner audit"/); // owner-approved menu merge, 18 Nov 2026
  assert.doesNotMatch(platformBlock, /label: "Enterprise reports"/);
  assert.doesNotMatch(platformBlock, /href: "\/application\/enterprise/);
  assert.doesNotMatch(platformBlock, /tab=organisations|tab=licences/);
});

test("platform organisation and licence drill-down routes are canonical admin routes", () => {
  for (const file of [
    "app/admin/organisations/page.tsx",
    "app/admin/organisations/[organisationId]/page.tsx",
    "app/admin/organisations/[organisationId]/users/page.tsx",
    "app/admin/organisations/[organisationId]/invitations/page.tsx",
    "app/admin/organisations/[organisationId]/licences/page.tsx",
    "app/admin/organisations/[organisationId]/licences/[licenceId]/page.tsx",
    "app/admin/licences/page.tsx",
    "app/admin/licences/[licenceId]/page.tsx",
  ]) {
    if (file === "app/admin/licences/[licenceId]/page.tsx") {
      assert.match(read(file), /EnterpriseLicenceDetailWorkspace/);
      assert.match(read(file), /platformAdmin/);
    } else if (file === "app/admin/organisations/page.tsx" || file === "app/admin/organisations/[organisationId]/page.tsx") {
      assert.match(read(file), /PlatformOrganisationControlCentre/);
    } else {
      assert.match(read(file), /AdminControlPlaneWorkspace/);
    }
  }

  const controlPlane = read("components/admin/AdminControlPlaneWorkspace.tsx");
  assert.match(controlPlane, /\| "organisations"/);
  assert.match(controlPlane, /\| "organisation-detail"/);
  assert.match(controlPlane, /\| "licence-detail"/);
  assert.match(controlPlane, /\/api\/internal\/admin\/enterprise/);
  assert.doesNotMatch(controlPlane, /\/api\/admin\//);
});

test("platform organisation and licence actions do not silently switch to enterprise workspace", () => {
  const controlPlane = read("components/admin/AdminControlPlaneWorkspace.tsx");
  const platformRenderers = controlPlane.match(/function renderPlatformOrganisations[\s\S]*?function renderAdminUsers/)?.[0] ?? "";

  assert.match(platformRenderers, /\/admin\/organisations\/\$\{org\.id\}/);
  assert.match(platformRenderers, /\/admin\/licences\/\$\{licence\.id\}/);
  assert.match(platformRenderers, /Edit organisation unavailable/);
  assert.match(platformRenderers, /Invite administrator unavailable/);
  assert.match(platformRenderers, /Edit licence unavailable/);
  assert.doesNotMatch(platformRenderers, /href=\{`\/application\/enterprise/);
});

test("enterprise entry no longer renders a duplicate horizontal workspace tab bar", () => {
  const workspace = read("components/enterprise/EnterpriseOperationsWorkspace.tsx");
  const navigation = read("components/admin/adminNavigation.ts");
  const enterpriseBlock = navigation.match(/export const ENTERPRISE_ADMIN_NAVIGATION[\s\S]*?export const PROBATE_REVIEW_NAVIGATION/)?.[0] ?? "";

  assert.doesNotMatch(workspace, /<nav aria-label="Enterprise navigation"/);
  assert.doesNotMatch(workspace, /tabListStyle|activeTabStyle|tabStyle/);
  assert.match(workspace, /More filters and saved views/);
  assert.match(workspace, /moreFiltersStyle/);
  assert.doesNotMatch(enterpriseBlock, /Related Workspaces/);
  assert.doesNotMatch(enterpriseBlock, /href: "\/admin"/);
});

test("platform metrics render labels, values and supporting text separately", () => {
  const controlPlane = read("components/admin/AdminControlPlaneWorkspace.tsx");
  const primitives = read("components/admin/AdminPrimitives.tsx");

  assert.match(primitives, /function AdminMetricCard/);
  assert.match(primitives, /lf-admin-metric-label/);
  assert.match(primitives, /lf-admin-metric-value/);
  assert.match(primitives, /lf-admin-metric-detail/);
  assert.match(controlPlane, /AdminMetricCard/);
  assert.doesNotMatch(controlPlane, /Purchased seats0|Active seats0|Invited\/reserved seats0/);
});

test("shared admin primitives prevent mid-word headings and default-looking controls", () => {
  const primitives = read("components/admin/AdminPrimitives.tsx");
  const shell = read("components/admin/AdminWorkspaceShell.tsx");

  assert.match(primitives, /word-break: keep-all/);
  assert.match(primitives, /white-space: nowrap/);
  assert.doesNotMatch(primitives, /overflow-wrap: anywhere/);
  assert.match(shell, /border: 1px solid #cbd5e1/);
  assert.match(shell, /box-shadow: 0 0 0 3px/);
  assert.doesNotMatch(shell, /th,[\s\S]*overflow-wrap: anywhere/);
});

test("admin detail routes focus on the selected record instead of re-rendering global queues", () => {
  const controlPlane = read("components/admin/AdminControlPlaneWorkspace.tsx");
  const adminDetailBranch = controlPlane.match(/if \(resourceId\) \{\n    return \(\n      <div style=\{stackStyle\}>[\s\S]*?function permissionSummaryForRole/)?.[0] ?? "";
  const probateDetailBranch = controlPlane.match(/function renderProbate[\s\S]*?if \(resourceId\) \{[\s\S]*?return \(\n    <div style=\{stackStyle\}>/)?.[0] ?? "";

  assert.match(adminDetailBranch, /Back to administrators/);
  assert.match(adminDetailBranch, /Permitted lifecycle actions/);
  assert.match(probateDetailBranch, /Back to probate queue/);
  assert.match(controlPlane, /terminal/i);
});

test("enterprise saved views are server persisted and licence actions map to explicit capabilities", () => {
  const route = read("app/api/internal/admin/enterprise/route.ts");
  const service = read("lib/admin/enterpriseOperations.ts");
  const capabilities = read("lib/admin/enterpriseActionCapabilities.ts");

  assert.match(service, /from\("enterprise_saved_views"\)/);
  assert.match(route, /action === "save_view"/);
  assert.match(route, /action === "update_view"/);
  assert.match(route, /action === "delete_view"/);

  for (const action of ["update_licence", "change_licence_seats", "renew_licence", "transition_licence"]) {
    assert.match(capabilities, new RegExp(action));
  }
});

test("merged Admin menu keeps every page's own route and capability (owner approved 18 Nov 2026)", async () => {
  const { PLATFORM_ADMIN_NAVIGATION, filterAdminNavigation } = await import("../components/admin/adminNavigation.ts");
  const top = PLATFORM_ADMIN_NAVIGATION.flatMap((group) => group.items);
  assert.equal(top.length, 11); // Reports beside Home (10 Dec 2026); Campaigns its own item (11 Dec 2026)
  const pages = top.flatMap((item) => item.tabs ?? [item]);
  for (const href of ["/admin/support", "/admin/access", "/admin/authorities", "/admin/licences", "/admin/system-health", "/admin/settings"]) {
    assert.ok(pages.some((page) => page.href === href), `${href} is still reachable`);
  }
  for (const page of pages) assert.ok(page.capability, `${page.href} keeps a capability check`);
  // A support agent sees Invitations and help but not Partners or Team.
  const support = filterAdminNavigation(PLATFORM_ADMIN_NAVIGATION, ["users:lookup", "support:read"]).flatMap((group) => group.items);
  assert.deepEqual(support.map((item) => item.label), ["Inbox", "Customers", "Invitations and help", "Cases"]);
  assert.deepEqual(support.find((item) => item.label === "Cases").tabs.map((tab) => tab.href), ["/admin/access"]);
  assert.equal(support.find((item) => item.label === "Cases").href, "/admin/access");
});

test("admin action results show where they can be seen; disabled actions say why (owner report 18 Nov 2026)", () => {
  const workspace = read("components/admin/AdminControlPlaneWorkspace.tsx");
  assert.match(workspace, /className="lf-admin-toast" role="status"/);
  assert.match(workspace, /Write a note first: Add review note and Request retry need one\./);
  assert.match(workspace, /Assigned to you\. This is recorded in Audit\./);
  const css = read("app/v3-screens.css");
  assert.match(css, /\.lf-admin-toast \{ position: fixed;/);
  assert.match(css, /\.lf-admin-shell button:disabled/);
});

test("admin Home shows what needs you and four areas; the figures moved to Reports (owner, 10 Dec 2026)", () => {
  const source = fs.readFileSync("components/admin/AdminControlPlaneWorkspace.tsx", "utf8");
  const navigation = fs.readFileSync("components/admin/adminNavigation.ts", "utf8");
  assert.match(source, /\{section === "overview" \? <AdminHome /);
  assert.match(source, /\{section === "reports" \? renderOverview\(/);
  assert.match(source, /"All clear"/);
  assert.match(source, /aria-label="Areas"/);
  assert.match(navigation, /\{ key: "reports", label: "Reports", href: "\/admin\/reports", icon: "analytics", capability: "admin\.dashboard\.read" \}/);
  // Counts only: Home never reads record names, values or documents.
  const home = source.slice(source.indexOf("function AdminHome("), source.indexOf("function renderOverview("));
  assert.doesNotMatch(home, /from\("(assets|documents|records)"\)/);
});

test("count boxes are the filter; no duplicate chips or repeated waiting counts (owner, 11 Dec 2026)", () => {
  const authorities = fs.readFileSync("components/admin/AdminLegalAuthorities.tsx", "utf8");
  const primitives = fs.readFileSync("components/admin/AdminPrimitives.tsx", "utf8");
  const workspace = fs.readFileSync("components/admin/AdminControlPlaneWorkspace.tsx", "utf8");
  assert.match(authorities, /<AdminStatFilter<Filter> label="Powers of Attorney"/);
  assert.doesNotMatch(authorities, /AdminFilterChips/);
  assert.match(primitives, /aria-pressed=\{value === item\.key\} onClick=\{\(\) => onChange\(value === item\.key \? allKey : item\.key\)\}/);
  assert.doesNotMatch(workspace, /label: "ID checks waiting", value: pending/);
});
