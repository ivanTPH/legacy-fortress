import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderFreePlanNotice, NOTICE_DAYS } from "../lib/billing/freePlanNotice.ts";

const sql = readFileSync("supabase/migrations/20261208190000_free_plan_notice_period.sql", "utf8");

test("free plan notice: 30 days, content-free email, plain dates (8 Dec 2026)", () => {
  assert.equal(NOTICE_DAYS, 30);
  const message = renderFreePlanNotice("https://test.mylegacyfortress.com/", "2027-01-07T18:00:00.000Z");
  assert.match(message.text, /until 7 January 2027/);
  assert.match(message.text, /https:\/\/test\.mylegacyfortress\.com\/account\/billing/);
  assert.match(message.text, /stays safe/);
  const withoutPrices = (message.text + message.html).replaceAll("£4.95", "").replaceAll("£49.50", "");
  assert.doesNotMatch(withoutPrices, /record|£/i, "no names, records or values (only the plan prices)");
});

test("read-only after the notice: database enforced, owner-only, deletes and help requests allowed", () => {
  assert.match(sql, /NEW\.free_access_ends_at\)\s+IS DISTINCT FROM/, "the browser can't change the date");
  for (const table of ["assets", "records", "section_entries", "documents", "attachments", "contact_invitations", "vault_nominations", "record_suggestion_permissions"]) {
    assert.match(sql, new RegExp(`CREATE TRIGGER ${table}_free_access_ended BEFORE INSERT`), table);
  }
  assert.match(sql, /auth\.uid\(\) <> v_owner THEN RETURN NEW/, "helpers and the server are not affected");
  assert.match(sql, /section_key' = 'support'/, "help requests stay open");
  assert.match(sql, /deleted_at'\) IS NOT NULL AND \(to_jsonb\(OLD\)->>'deleted_at'\) IS NULL THEN RETURN NEW/, "deleting still works");
  assert.match(sql, /account_plan IS DISTINCT FROM 'premium'/, "subscribing or the trial lifts it at once");
  assert.doesNotMatch(sql, /CREATE POLICY|DROP POLICY|GRANT /, "no policy or permission changes");
});

test("the read-only message opens the right Premium sheet", () => {
  const client = readFileSync("lib/billing/client.ts", "utf8");
  assert.match(client, /PLAN_LIMIT_FREE_ENDED\/\.test\(message\)\) return "readOnly"/);
  assert.match(client, /return \/PLAN_LIMIT_FREE_ENDED\|/);
  assert.match(client, /readOnly: \{ title: "Restart Premium to make changes"/); // 12 Dec 2026: locked, then paused
});

test("rolling payments: Premium ending starts the 30-day notice; back on Premium clears it (9 Dec 2026)", async () => {
  const { renderLapseNotice } = await import("../lib/billing/freePlanNotice.ts");
  const message = renderLapseNotice("https://test.mylegacyfortress.com", "2027-01-08T15:00:00.000Z");
  assert.match(message.text, /by 8 January 2027, the vault will be paused/); // 12 Dec 2026: locked at once, paused on the date
  assert.match(message.text, /Direct Debit/);
  assert.doesNotMatch(message.text + message.html, /record|£/i, "content-free");
  const stripe = readFileSync("lib/billing/stripe.ts", "utf8");
  assert.match(stripe, /if \(premium\) await clearAccessNotice\(admin, userId\)\.catch/);
  assert.match(stripe, /\["canceled", "unpaid", "incomplete_expired"\]\.includes\(subscription\.status\)\) await startLapseNotice\(admin, userId, siteUrl\(\)\)\.catch/);
  const health = readFileSync("app/api/billing/payment-health/route.ts", "utf8");
  assert.match(health, /plan_status === "past_due"\) return NextResponse\.json\(\{ ok: true, state: "failed" \}/);
  assert.match(health, /expiresAt <= soon \|\| \(Number\.isFinite\(nextPayment\) && expiresAt <= nextPayment\)/);
});

test("TEST synthetic Premium: does nothing outside TEST, never bills", () => {
  const sql = readFileSync("supabase/migrations/20261209100000_test_only_synthetic_premium.sql", "utf8");
  assert.match(sql, /IF NOT EXISTS \(SELECT 1 FROM auth\.users WHERE lower\(email\) = 'bill\.smith\.demo\.owner@legacyfortress\.test'\) THEN/);
  assert.match(sql, /plan_source = 'manual', monthly_charge = 0/);
  assert.doesNotMatch(sql, /stripe_subscription_id\s*=/);
  assert.doesNotMatch(sql, /DELETE|DROP|GRANT|POLICY/i);
});

test("yearly is the suggested option", () => {
  for (const file of ["components/billing/PremiumSheet.tsx", "app/(app)/account/billing/page.tsx"]) {
    assert.match(readFileSync(file, "utf8"), /const \[interval, setInterval\] = useState<"month" \| "year">\("year"\)/, file);
  }
});
