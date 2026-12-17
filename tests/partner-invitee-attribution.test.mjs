import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickInheritedPartner } from "../lib/partners/inheritPartner.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("an invited person inherits the partner of the earliest Vault that belongs to a partner", () => {
  const referral = new Map([["owner-b", "partner-1"]]);
  const seats = new Map([["owner-c", "partner-2"]]);
  assert.deepEqual(pickInheritedPartner(["owner-a", "owner-b", "owner-c"], referral, seats), { ownerUserId: "owner-b", organisationId: "partner-1" });
  assert.deepEqual(pickInheritedPartner(["owner-c", "owner-b"], referral, seats), { ownerUserId: "owner-c", organisationId: "partner-2" }, "a partner's member counts too");
  assert.equal(pickInheritedPartner(["owner-a"], referral, seats), null, "invited from a direct Legacy Fortress Vault: no tag");
  const both = pickInheritedPartner(["owner-d"], new Map([["owner-d", "partner-1"]]), new Map([["owner-d", "partner-2"]]));
  assert.equal(both.organisationId, "partner-1", "the owner's own partner record wins over a seat");
});

test("inheritance never retags, never tags a direct payer, starts pending, and a partner link wins", () => {
  const lib = read("lib/partners/inheritPartner.ts");
  assert.match(lib, /if \(existing\.error \|\| existing\.data\) return null;/);
  assert.match(lib, /account_plan === "premium"\) return null;/);
  assert.match(lib, /status: "pending"/);
  assert.match(lib, /\.eq\("seat_status", "active"\)/);
  assert.doesNotMatch(lib, /from\("(assets|records|documents|contacts)"\)/, "reads no record contents");
  const route = read("app/api/partners/me/route.ts");
  assert.match(route, /if \(code\) await recordReferral[^\n]*\n[^\n]*\n\s+else await inheritPartnerFromInviter\(admin, user\.id\)/);
  assert.match(read("lib/billing/stripe.ts"), /lockReferralOnPayment/, "first payment locks it, as for partner links");
});
