import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyVaultRow, VAULT_MIX_ITEMS } from "../lib/enterprise/vaultMix.ts";
import { describeSegment, parseSegment, EMPTY_SEGMENT } from "../lib/marketing/audience.ts";
import { RECORD_TYPES } from "../lib/admin/analytics.ts";
import { parseSegment as parseAdminSegment, segmentTitle } from "../lib/admin/userSegments.ts";

test("Funeral & wishes items reach Admin analytics, customer lists, offers and the Partner Portal (8 Dec 2026)", () => {
  for (const key of ["funeral_plan", "funeral_wishes", "personal_wishes", "charity_gifts", "pets"]) {
    assert.ok(RECORD_TYPES.some((type) => type.key === key), key);
    assert.equal(parseAdminSegment(`has:${key}`), `has:${key}`);
  }
  assert.equal(segmentTitle("has:funeral_plan"), "Customers with a funeral plan recorded");
  assert.ok(VAULT_MIX_ITEMS.some((item) => item.key === "funeral_plan"));
  assert.equal(classifyVaultRow({ section_key: "legal", category_key: "funeral-wishes" }), "funeral_wishes");
  assert.equal(classifyVaultRow({ section_key: "legal", category_key: "wills" }), "will");
  const segment = parseSegment({ ...EMPTY_SEGMENT, funeralPlan: "none", plan: "free" });
  assert.equal(describeSegment(segment, "Co-op"), "Co-op customers who have no funeral plan AND aren't subscribed");
  assert.equal(parseSegment({ will: "any" }).funeralPlan, "any", "saved audiences from before keep working");
  // Counts only: the funeral-plan check filters on the policy type in the database and reads owner ids only.
  assert.doesNotMatch(readFileSync("lib/enterprise/vaultMix.ts", "utf8"), /select\("[^"]*metadata/);
});
