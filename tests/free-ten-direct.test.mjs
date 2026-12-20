import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STARTER_RECORD_LIMIT, STARTER_INVITATION_LIMIT, normalizeOwnerPlanProfile, PlanLimitError } from "../lib/accountPlan.ts";
import { startOnPremiumOnly } from "../lib/partners/referrals.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const sql = read("supabase/migrations/20261220210000_free_ten_direct_customers.sql");

test("direct customers: 10 records and invitations in total, then Premium (owner, 18 Dec 2026)", () => {
  assert.equal(STARTER_RECORD_LIMIT, 10);
  assert.equal(STARTER_INVITATION_LIMIT, 10);
  assert.equal(normalizeOwnerPlanProfile("u", null).recordLimit, 10);
  assert.equal(normalizeOwnerPlanProfile("u", { account_plan: "premium", record_limit: 0 }).recordLimit, null);
  assert.match(new PlanLimitError("record_limit", 10).message, /10 records and invitations in total/);
  assert.match(new PlanLimitError("invitation_limit", 0).message, /starts with Premium/);
});

test("the database counts records and invitations together; executors and attorneys never count", () => {
  assert.match(sql, /owner_record_count\(p_owner\) \+ lf_vault_access_private\.owner_counted_invitations\(p_owner\) >= v_limit/);
  assert.match(sql, /NOT IN \('executor', 'power_of_attorney'\)/);
  assert.match(sql, /IF COALESCE\(NEW\.assigned_role, ''\) IN \('executor', 'power_of_attorney'\) THEN RETURN NEW;/);
  assert.match(sql, /PLAN_LIMIT_RECORDS_TYPE: Free plan holds 2 records of each type/, "2 of each type kept");
});

test("partner-link customers are paid only; inherited partner tags keep the free 10", () => {
  assert.match(sql, /r\.user_id = p_user AND r\.code_id IS NOT NULL/);
  assert.match(sql, /CASE WHEN lf_vault_access_private\.came_by_partner_link\(p_user\) THEN 0 ELSE 10 END/);
  assert.match(sql, /NEW\.record_limit := lf_vault_access_private\.free_allowance\(NEW\.user_id\)/, "a browser-created plan row gets the right allowance");
  assert.match(read("lib/partners/referrals.ts"), /await startOnPremiumOnly\(admin, userId\);\n  return \{ recorded: true as const \};/);
});

test("backfill only touches free plans; Premium, partner seats and stopped payments are left alone", () => {
  const update = sql.slice(sql.indexOf("UPDATE public.billing_profiles"));
  assert.match(update, /WHERE b\.account_plan IS DISTINCT FROM 'premium'\n  AND COALESCE\(b\.plan_source, 'manual'\) = 'manual';/);
  assert.doesNotMatch(sql, /\b(DELETE|DROP|CREATE POLICY|ALTER POLICY|GRANT )\b/);
  for (const fn of ["came_by_partner_link(uuid)", "free_allowance(uuid)", "owner_counted_invitations(uuid)", "owner_record_limit_reached(uuid)"]) {
    assert.ok(sql.includes(`REVOKE ALL ON FUNCTION lf_vault_access_private.${fn} FROM PUBLIC, anon, authenticated;`), fn);
  }
});

test("partner link sets the free allowance to 0 for free plans only", async () => {
  const calls = [];
  const chain = {
    update(values) { calls.push(["update", values]); return chain; },
    eq(column, value) { calls.push(["eq", column, value]); return chain; },
    neq(column, value) { calls.push(["neq", column, value]); return chain; },
    then(resolve) { resolve({ error: null }); },
  };
  const admin = { from: (table) => { calls.push(["from", table]); return chain; } };
  await startOnPremiumOnly(admin, "user-1");
  assert.deepEqual(calls[0], ["from", "billing_profiles"]);
  assert.equal(calls[1][1].record_limit, 0);
  assert.equal(calls[1][1].invitation_limit, 0);
  assert.ok(calls.some((call) => call[0] === "neq" && call[1] === "account_plan" && call[2] === "premium"));
  assert.ok(calls.some((call) => call[0] === "eq" && call[1] === "plan_source" && call[2] === "manual"));
});

test("card optional at sign-up (owner, 20 Dec 2026): reminded each sign-in, paused at 10", async () => {
  const { allowanceView, allowanceMessage } = await import("../lib/billing/freeAllowance.ts");
  assert.deepEqual(allowanceView({ plan: "free", freeAllowance: 10, freeUsed: 3 }), { kind: "using", used: 3, allowance: 10, left: 7 });
  assert.equal(allowanceView({ plan: "free", freeAllowance: 10, freeUsed: 10 }).kind, "paused");
  assert.equal(allowanceView({ plan: "premium", freeAllowance: null, freeUsed: null }).kind, "none");
  assert.equal(allowanceView({ plan: "free", freeAllowance: 0, freeUsed: 0 }).kind, "none", "partner-link customers have no free allowance");
  assert.equal(allowanceView({ plan: "free", freeAllowance: 10, freeUsed: 1, source: "partner" }).kind, "none");
  assert.match(allowanceMessage({ kind: "using", used: 3, allowance: 10, left: 7 }).title, /7 of 10 free records left/);
  assert.match(allowanceMessage({ kind: "paused", allowance: 10 }).body, /Everything is safe/);
  const reminder = read("components/billing/FreeAllowanceReminder.tsx");
  assert.match(reminder, /sessionStorage/, "once each sign-in, not once ever");
  assert.match(read("app/(app)/dashboard/page.tsx"), /<FreeAllowanceReminder \/>/);
  const setup = read("app/onboarding/OnboardingPageClient.tsx");
  assert.match(setup, /Add a card and start my free trial/);
  assert.match(setup, /You can add up to \{freeAllowance\} records free without a card/);
  const status = read("app/api/billing/status/route.ts");
  assert.match(status, /freeUsed,/);
  assert.match(status, /category_key\.is\.null,category_key\.not\.in\.\(beneficiaries,executors,tasks\)/, "counts like the database rule");
});
