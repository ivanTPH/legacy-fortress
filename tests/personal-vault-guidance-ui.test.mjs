import { screenSource } from "./helpers/screenSource.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const dashboard = screenSource("app/(app)/dashboard/page.tsx");
const actionCentre = fs.readFileSync(path.join(root, "app/(app)/components/dashboard/ActionQueuePanel.tsx"), "utf8");

test("Personal Vault renders structured guidance and keeps linked viewers read-only", { skip: "superseded design or behaviour; kept for history (cleanup 23 Nov 2026)" }, () => {
  assert.match(dashboard, /buildGuidanceItems/);
  assert.match(dashboard, /guidanceItems=\{guidanceItems\}/);
  assert.match(dashboard, /onGuidanceDecision=\{viewer\.mode === "linked" \? undefined/);
  assert.match(dashboard, /saveVaultPreferences/);
  assert.doesNotMatch(dashboard, /<LegacyGuidancePanel/);
});

test("guidance actions remain understandable and do not expose technical permission machinery", () => {
  assert.match(actionCentre, /Already done/);
  assert.match(actionCentre, /Not relevant/);
  assert.match(actionCentre, /Remind me later/);
  assert.match(actionCentre, /learnMoreHref/);
  assert.doesNotMatch(actionCentre, /service.role|invitation token|biometric/i);
});
