import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildFunnel } from "../lib/admin/activationFunnel.ts";
import { parseSegment, segmentTitle, segmentUserIds } from "../lib/admin/userSegments.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("funnel steps are shown largest first and carry today and last-7-day counts", () => {
  const now = new Date("2026-12-05T20:00:00Z");
  const users = [
    { id: "a", created_at: "2026-12-05T09:00:00Z" },
    { id: "b", created_at: "2026-12-02T09:00:00Z" },
    { id: "c", created_at: "2026-11-10T09:00:00Z" },
  ];
  const funnel = buildFunnel({ users, setUp: new Set(["a"]), withRecord: new Set(["a", "b"]), invited: new Set(), premium: new Set(), now });
  assert.equal(funnel.today, 1);
  assert.equal(funnel.last7, 2);
  assert.equal(funnel.steps[0].key, "signed_up");
  assert.deepEqual(funnel.steps.slice(1).map((step) => step.count), [2, 1, 0, 0]);
});

test("segments are a fixed list; anything else is refused", () => {
  assert.equal(parseSegment("no_will"), "no_will");
  assert.equal(parseSegment("week:2026-11-30"), "week:2026-11-30");
  assert.equal(parseSegment("week:x"), null);
  assert.equal(parseSegment("owner_user_id=1"), null);
  assert.match(segmentTitle("week:2026-11-30"), /week of 30 Nov/);
});

test("time segments pick customers by sign-up date only, newest first", async () => {
  const accounts = [{ id: "old", created_at: "2026-10-01T00:00:00Z" }, { id: "new", created_at: "2026-12-05T08:00:00Z" }, { id: "mid", created_at: "2026-12-01T00:00:00Z" }];
  const now = Date.parse("2026-12-05T20:00:00Z");
  assert.deepEqual(await segmentUserIds(null, "today", accounts, now), ["new"]);
  assert.deepEqual(await segmentUserIds(null, "new7", accounts, now), ["new", "mid"]);
  assert.deepEqual(await segmentUserIds(null, "week:2026-11-30", accounts, now), ["new", "mid"]);
});

test("one menu on phones, four tabs, and every Overview number opens a list", () => {
  const shell = read("components/admin/AdminWorkspaceShell.tsx");
  const workspace = read("components/admin/AdminControlPlaneWorkspace.tsx");
  assert.doesNotMatch(shell, /aria-label=\{`Open \$\{isPartner \? "Partner Portal" : "Platform Admin"\} menu`\}/);
  assert.match(shell, /\.slice\(0, 4\)/);
  assert.match(shell, /ref=\{mobileMenuTriggerRef\} type="button" className="lf-admin-shell-mobile-tab-menu"/);
  assert.match(workspace, /href=\{withOrg\(`\/admin\/users\?segment=week:\$\{week\.weekStart\}`\)\}/);
  assert.match(workspace, /className="lf-admin-today"/);
  assert.match(workspace, /<details className="lf-admin-funnel-details">/);
  assert.doesNotMatch(workspace, /label: "Invitations saved but not sent", detail/);
});

test("estate values: bands only, and nothing for fewer than 10 customers", async () => {
  const { bandValues, MIN_GROUP } = await import("../lib/admin/analytics.ts");
  assert.equal(MIN_GROUP, 10);
  assert.equal(bandValues([1, 2, 3]), null);
  const result = bandValues([5_000_00, 150_000_00, 150_000_00, 300_000_00, 300_000_00, 300_000_00, 600_000_00, 2_000_000_00, 90_000_00, 260_000_00]);
  assert.equal(result.customers, 10);
  // Bands with 1–4 people are not counted exactly.
  assert.deepEqual(result.bands.map((band) => band.count), [null, null, null, null, null]);
  const bigger = bandValues(new Array(12).fill(50_000_00));
  assert.deepEqual(bigger.bands.map((band) => band.count), [10, 0, 0, 0, 0]);
  assert.equal(result.typicalBand, null, "the typical band is hidden when its own band is too small");
  assert.ok(!("totals" in result) && !JSON.stringify(result).includes("30000000"), "no per-customer values leave");
});

test("partner filter and record-type lists are fixed choices; value bands never open a list", () => {
  assert.equal(parseSegment("has:wills"), "has:wills");
  assert.equal(parseSegment("has:anything"), null);
  assert.equal(parseSegment("all"), "all");
  const workspace = read("components/admin/AdminControlPlaneWorkspace.tsx");
  const route = read("app/api/internal/admin/users/route.ts");
  assert.match(route, /\^\[0-9a-f-\]\{36\}\$/);
  assert.match(workspace, /<option value="">All customers<\/option>/);
  assert.doesNotMatch(workspace, /segment=band:/);
  assert.match(workspace, /label: "Attorney requests to review"/);
});
