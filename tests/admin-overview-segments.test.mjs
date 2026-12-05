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
  assert.match(workspace, /href=\{`\/admin\/users\?segment=week:\$\{week\.weekStart\}`\}/);
  assert.match(workspace, /className="lf-admin-today"/);
  assert.match(workspace, /<details className="lf-admin-funnel-details">/);
  assert.doesNotMatch(workspace, /label: "Invitations saved but not sent", detail/);
});
