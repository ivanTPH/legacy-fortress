import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("payment stopped: locked at once; reminders, a gentle check-in to loved ones, paused at 30 days, closed at 15 months", async () => {
  const { dueAccessNotices, renderAccessReminder, renderLovedOnesNotice, closingDate } = await import("../lib/billing/accessLifecycle.ts");
  const now = new Date("2027-01-01T12:00:00Z");
  const at = (days) => new Date(now.getTime() + days * 86_400_000).toISOString();
  assert.deepEqual(dueAccessNotices(at(25), now), []);
  assert.deepEqual(dueAccessNotices(at(16), now), ["owner_reminder", "loved_ones_check_in"]);
  assert.deepEqual(dueAccessNotices(at(5), now), ["loved_ones_check_in", "owner_final_reminder"]);
  assert.deepEqual(dueAccessNotices(at(-1), now), ["loved_ones_check_in", "paused"]);
  assert.equal(closingDate("2027-01-31T00:00:00.000Z").slice(0, 7), "2028-03", "14 months after the pause = 15 months after Premium ended");
  assert.ok(dueAccessNotices(at(-14 * 30 + 80), now).includes("closing_90"));
  assert.ok(dueAccessNotices(at(-14 * 30 + 20), now).includes("closing_30"));
  for (const kind of ["owner_reminder", "owner_final_reminder", "paused", "closing_90", "closing_30"]) {
    const email = renderAccessReminder(kind, "https://test.mylegacyfortress.com/", at(5));
    assert.match(email.text, /\/account\/billing/);
    assert.doesNotMatch(email.text, /read-only/);
  }
  assert.match(renderAccessReminder("owner_reminder", "https://x.test", at(16)).text, /locked: nothing can be added or changed/);
  for (const kind of ["loved_ones_check_in", "paused", "closing_90", "closing_30"]) {
    const email = renderLovedOnesNotice(kind, "https://x.test", at(16));
    assert.match(email.text, /passed away or can no longer manage their own affairs/, "gentle: asks if something has happened");
    assert.match(email.text, /reply to this email/);
    assert.doesNotMatch(email.text, /payment failed|card|£|owner_user_id|\$\{/i, "names no one and says nothing about money");
  }
  assert.match(renderLovedOnesNotice("loved_ones_check_in", "https://x.test", at(16)).text, /If everything is fine, there's nothing you need to do/);
});

test("after a death: 3 years of access, kept to 7 years; named people told at 6 months, 1 month and the end", async () => {
  const { estateNoticeStage, renderEstateNotice, ESTATE_ACCESS_YEARS, ESTATE_RETAIN_YEARS } = await import("../lib/billing/accessLifecycle.ts");
  assert.equal(ESTATE_ACCESS_YEARS, 3);
  assert.equal(ESTATE_RETAIN_YEARS, 7);
  const now = new Date("2027-01-01T12:00:00Z");
  const at = (days) => new Date(now.getTime() + days * 86_400_000).toISOString();
  assert.equal(estateNoticeStage(at(400), now), 0);
  assert.equal(estateNoticeStage(at(180), now), 1);
  assert.equal(estateNoticeStage(at(20), now), 2);
  assert.equal(estateNoticeStage(at(-1), now), 3);
  const notice = renderEstateNotice(1, "https://x.test", at(180), at(1640));
  assert.match(notice.text, /three years after the death was confirmed/);
  assert.match(notice.text, /HMRC/);
  // Content-free: never names the owner or anything in the vault.
  assert.doesNotMatch(notice.text, /\$\{|owner_user_id|@/);
});

test("database: the paused rule sits in the one check behind every shared read, with the attorney and death exceptions", () => {
  const name = readdirSync(new URL("../supabase/migrations/", import.meta.url)).find((file) => file.includes("lapsed_access_and_estate_retention"));
  assert.ok(name, "migration present");
  const sql = read(`supabase/migrations/${name}`);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.lf_linked_grant_satisfies_identity/);
  assert.match(sql, /WHEN p_grant\.source = 'legal_authority' THEN true/);
  assert.match(sql, /WHEN p_grant\.source = 'estate_release' THEN lf_vault_access_private\.estate_access_open/);
  assert.match(sql, /ELSE NOT lf_vault_access_private\.owner_free_access_ended/);
  assert.match(sql, /FUNCTION lf_vault_access_private\.owner_vault_locked/);
  assert.match(sql, /b\.plan_source IN \('stripe', 'partner_ended'\)/, "paid vaults lock at once; old free plans only from their date");
  assert.match(sql, /IF auth\.uid\(\) IS NULL OR v_owner IS NULL THEN RETURN NEW/, "the server is unaffected; everyone signed in is locked");
  assert.match(sql, /interval '3 years'/);
  assert.match(sql, /interval '7 years'/);
  assert.match(sql, /REVOKE ALL ON public\.lf_estate_retention FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(sql, /DROP POLICY|DISABLE ROW LEVEL SECURITY|GRANT (SELECT|INSERT|UPDATE|DELETE)/);
});

test("app: paused owner sees restart / copy / close; shared people see only 'not available'", () => {
  const gate = read("components/billing/VaultPausedGate.tsx");
  for (const path of ["/account/billing", "/account/security", "/settings", "/help"]) assert.ok(gate.includes(`"${path}"`), path);
  assert.match(gate, /Restart Premium/);
  assert.match(gate, /Download a copy of everything/);
  assert.match(gate, /Close my account/);
  assert.match(gate, /This vault isn&apos;t available at the moment/);
  assert.match(gate, /Has something happened\?/);
  assert.match(gate, /href="\/estate\/report-death"/);
  assert.match(gate, /href="\/attorney"/);
  assert.match(gate, /href="\/settings\/my-records"/);
  const layout = read("app/(app)/layout.tsx");
  assert.match(layout, /<VaultPausedGate ownerUserId=/);
  assert.match(layout, /linkedAccessState === "unavailable"/);
  assert.match(read("lib/access-control/viewerAccess.ts"), /lf_linked_vault_paused/);
  assert.match(read("app/api/internal/daily/run/route.ts"), /runAccessReminders\(admin/);
  assert.match(read("lib/billing/partnerPlan.ts"), /free_access_ends_at: endsAt/);
});

test("website and app agree: one plan at £4.95 / £49.50 with a 14-day trial; no Free plan or old prices", () => {
  const pages = ["index", "pricing", "how-it-works", "contact", "partners", "digital-legacy", "terms", "privacy"].map((page) => read(`public/site/${page}.html`));
  const site = pages.join("\n") + read("public/site/site.js");
  assert.doesNotMatch(site, /£3\.99|£39\b|£3\.25|Start free<|Free plan|free plan|Compare plans</);
  assert.match(read("public/site/pricing.html"), /£4\.95/);
  assert.match(read("public/site/pricing.html"), /£49\.50/);
  // 12 Dec 2026: the public pages keep it short and point to the Terms, which have the detail.
  assert.match(read("public/site/pricing.html"), /What happens if I stop paying\?<\/summary><p[^>]*>We'll remind you first\./);
  assert.match(read("public/site/terms.html"), /15 months after Premium ended/);
  assert.match(read("public/site/privacy.html"), /If your subscription ends,/);
  assert.match(read("public/site/index.html"), /What happens if I stop paying for Premium\?<\/summary><p[^>]*>We'll remind you first\. Your Vault is locked, then paused/);
  const prices = read("lib/billing/prices.ts");
  assert.match(prices, /£4\.95/);
  assert.doesNotMatch(read("app/(app)/account/billing/page.tsx"), /Stay on Free|You’re now on the Free plan/);
  assert.doesNotMatch(read("lib/readiness/nextSteps.ts"), /stay on Free/);
});
