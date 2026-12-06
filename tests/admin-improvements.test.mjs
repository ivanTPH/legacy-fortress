import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { segmentTitle } from "../lib/admin/userSegments.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("period choice, test banner, counts-only CSV, campaign approvals queue, history for one item", () => {
  const ui = read("components/admin/AdminControlPlaneWorkspace.tsx");
  const audit = read("app/api/internal/admin/audit-history/route.ts");
  const offers = read("components/admin/AdminOffers.tsx");
  assert.match(ui, /<option value=\{26\}>Last 6 months<\/option>/);
  assert.match(ui, /Including test accounts\./);
  assert.match(ui, /Download counts \(CSV\)/);
  assert.doesNotMatch(ui.slice(ui.indexOf("function downloadOverviewCsv"), ui.indexOf("function downloadOverviewCsv") + 2500), /email|displayName|fullName/);
  assert.match(ui, /label: "Offer campaigns to approve"/);
  assert.match(audit, /\^\[0-9a-f-\]\{36\}\$/);
  assert.match(ui, /View history for this customer/);
  assert.match(offers, /\/admin\/audit\?resource=\$\{item\.id\}/);
  assert.doesNotMatch(offers, /window\.(confirm|prompt|alert)/);
  assert.match(offers, /role="alertdialog"/);
  assert.equal(segmentTitle("no_record", 26), "Signed up in the last 6 months, no record added yet");
});
