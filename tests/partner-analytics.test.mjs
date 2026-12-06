import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("partner analytics: consenting members only, steps as percentages, values as bands with small cells hidden", () => {
  const mix = read("lib/enterprise/vaultMix.ts");
  const ui = read("components/enterprise/EnterpriseOperationsWorkspace.tsx");
  assert.match(mix, /if \(!input\.reportingConsent\) return \{ status: "no_consent" \};/);
  assert.match(mix, /values: bandValues\(\[\.\.\.totals\.values\(\)\]\)/);
  assert.match(mix, /if \(mix\.status !== "ready"\) return mix;/);
  assert.match(ui, /<h3>Getting started<\/h3>/);
  assert.match(ui, /band\.count === null \? "Fewer than 5"/);
  assert.doesNotMatch(ui, /segment=has:|\/admin\/users\?segment/);
});
