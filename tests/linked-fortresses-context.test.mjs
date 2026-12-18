import { screenSource } from "./helpers/screenSource.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const layout = fs.readFileSync(path.join(root, "app/(app)/layout.tsx"), "utf8");
const switcher = fs.readFileSync(path.join(root, "components/navigation/WorkspaceSwitcher.tsx"), "utf8");
const viewerAccess = fs.readFileSync(path.join(root, "lib/access-control/viewerAccess.ts"), "utf8");
const wallet = fs.readFileSync(path.join(root, "app/(app)/contact-wallet/page.tsx"), "utf8");
const idv = fs.readFileSync(path.join(root, "app/identity/verify/IdentityVerificationPageClient.tsx"), "utf8");
const linkedList = fs.readFileSync(path.join(root, "app/(app)/linked-fortresses/page.tsx"), "utf8");
const linkedDetail = fs.readFileSync(path.join(root, "app/(app)/linked-fortresses/[grantId]/page.tsx"), "utf8");
const deathReportApi = fs.readFileSync(path.join(root, "app/api/estate/death-reports/route.ts"), "utf8");

test("personal context clears the selected linked grant before own-vault setup", { skip: "superseded design or behaviour; kept for history (cleanup 23 Nov 2026)" }, () => {
  assert.match(layout, /onClick=\{\(\) => viewerContextValue\.clearLinkedGrant\(\)\}/);
  assert.match(layout, /Return to My Fortress/);
  assert.match(wallet, /Set up my Personal Vault/);
  assert.match(layout, /resolvedViewerAccess\.mode === "linked"/);
});

test("linked context selection uses canonical grants and preserves multiple owners", () => {
  assert.match(viewerAccess, /from\("account_access_grants"\)/);
  assert.match(viewerAccess, /eq\("linked_user_id", sessionUserId\)/);
  assert.match(switcher, /Linked Fortresses/);
  assert.match(switcher, /contact-wallet\?grant=/);
  assert.match(switcher, /getLinkedFortressAccessLabel/);
  assert.match(viewerAccess, /No records shared/);
});

test("contact wallet and identity verification use relationship context without granting access", () => {
  assert.match(wallet, /Your relationship with/);
  assert.match(wallet, /Identity verification alone does not establish legal authority or activate estate access/);
  assert.match(wallet, /Set up my Personal Vault/);
  assert.match(idv, /\$\{labelise\(invitedRole\)\} relationship with \$\{ownerName\}/);
  assert.doesNotMatch(idv, /Executor access for \$\{ownerName\}/);
});

test("linked Fortress surfaces preserve relationship and access separation", () => {
  assert.match(linkedList, /Linked Fortresses/);
  assert.match(linkedList, /Your linked relationships/);
  assert.match(linkedDetail, /Being linked does not by itself give you access/);
  assert.match(linkedDetail, /No estate records are currently available to you/);
  assert.match(linkedDetail, /Begin estate access request/);
  assert.match(linkedDetail, /How executor access works/);
  assert.match(linkedDetail, /Estate access remains locked/);
  assert.match(deathReportApi, /account_access_grants/);
  assert.match(deathReportApi, /estate_relationship_required/);
  assert.match(deathReportApi, /declarationAccepted/);
});

test("linked record navigation and dashboard copy do not offer owner creation controls", () => {
  const access = fs.readFileSync(path.join(root, "lib/access-control/viewerAccess.ts"), "utf8");
  const dashboard = screenSource("app/(app)/dashboard/page.tsx");
  assert.match(access, /assignedSectionKeys\.length === 0 && section !== "dashboard"/);
  assert.match(access, /loadAssetSectionKeys\(client, selectedGrant\.owner_user_id, assignedAssetIds\)/);
  assert.match(dashboard, /area\.visible && \(viewer\.mode !== "linked" \|\| area\.count > 0\)/);
  assert.match(dashboard, /canAddRecords=\{viewer\.mode !== "linked"\}/);
});
