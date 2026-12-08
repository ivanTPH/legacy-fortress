import test from "node:test";
import assert from "node:assert/strict";
import { bandedCommission, brandCssVariables, contrastRatio, normaliseCode, textOn, validateBrand } from "../lib/partners/branding.ts";
import { readFileSync } from "node:fs";

test("link codes are short, lower-case and safe", () => {
  assert.equal(normaliseCode(" Coop "), "coop");
  assert.equal(normaliseCode("coop-funerals"), "coop-funerals");
  assert.equal(normaliseCode("co"), null);
  assert.equal(normaliseCode("coop/../admin"), null);
  assert.equal(normaliseCode("-coop"), null);
});

test("colours must stay readable; only colour values reach the page", () => {
  assert.equal(textOn("#00573F"), "#FFFFFF");
  assert.equal(textOn("#FFD200"), "#1B1411");
  assert.ok(contrastRatio("#000000", "#FFFFFF") > 20);
  const ok = validateBrand({ displayName: "Co-op Funeralcare", primaryColor: "#00573F", accentColor: "#00573F", iconStyle: "rounded" });
  assert.equal(ok.ok, true);
  const pale = validateBrand({ displayName: "Pale", primaryColor: "#00573F", accentColor: "#FFD200" });
  assert.equal(pale.ok, false);
  const injected = validateBrand({ displayName: "X Partner", primaryColor: "red;}body{display:none", accentColor: "#00573F" });
  assert.equal(injected.ok, false);
  assert.deepEqual(brandCssVariables({ primaryColor: "url(javascript:1)", accentColor: "#00573F" }), {});
  assert.equal(validateBrand({ displayName: "Co-op", primaryColor: "#00573F", accentColor: "#00573F", logoPath: "../secret.png" }).ok, false);
});

test("commission is banded: each rate applies only inside its band", () => {
  assert.equal(bandedCommission(10000, 4), 8000);
  assert.equal(bandedCommission(20000, 4), 16000);
  assert.equal(bandedCommission(30000, 4), 16000 + 10000 * 4 * 0.25);
  assert.ok(bandedCommission(100001, 4) - bandedCommission(100000, 4) < 3);
});

test("attributed customers can only move with an admin and a reason; tables are server-only", () => {
  const sql = readFileSync("supabase/migrations/20261208110000_partner_links_and_branding.sql", "utf8");
  assert.match(sql, /An attributed customer stays attributed/);
  assert.match(sql, /needs an admin and a reason/);
  assert.match(sql, /REVOKE ALL ON public\.partner_brands, public\.partner_referral_codes, public\.partner_referrals FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
});
