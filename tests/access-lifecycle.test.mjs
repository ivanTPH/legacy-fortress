import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("payment stopped: reminders 16 and 5 days before, then paused; each email is content-free", async () => {
  const { accessReminderStage, renderAccessReminder } = await import("../lib/billing/accessLifecycle.ts");
  const now = new Date("2027-01-01T12:00:00Z");
  const at = (days) => new Date(now.getTime() + days * 86_400_000).toISOString();
  assert.equal(accessReminderStage(at(20), now), 0);
  assert.equal(accessReminderStage(at(16), now), 1);
  assert.equal(accessReminderStage(at(5), now), 2);
  assert.equal(accessReminderStage(at(-0.01), now), 3);
  for (const stage of [1, 2, 3]) {
    const email = renderAccessReminder(stage, "https://test.mylegacyfortress.com/", at(5));
    assert.match(email.text, /\/account\/billing/);
    assert.match(email.text, /(nothing has been deleted|everything stays safe)/i);
    assert.doesNotMatch(email.text, /read-only/);
  }
  assert.match(renderAccessReminder(3, "https://x.test", at(0)).text, /people you shared it with can't open it/);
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
  assert.match(sql, /interval '3 years'/);
  assert.match(sql, /interval '7 years'/);
  assert.match(sql, /REVOKE ALL ON public\.lf_estate_retention FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(sql, /DROP POLICY|DISABLE ROW LEVEL SECURITY|GRANT (SELECT|INSERT|UPDATE|DELETE)/);
});

test("app: paused owner sees restart / copy / close; shared people see only 'not available'", () => {
  const gate = read("components/billing/VaultPausedGate.tsx");
  for (const path of ["/account/billing", "/account/security", "/settings", "/help"]) assert.ok(gate.includes(`"${path}"`), path);
  assert.match(gate, /Restart Premium/);
  assert.match(gate, /Ask for a copy of everything/);
  assert.match(gate, /Close my account/);
  assert.match(gate, /This vault isn&apos;t available at the moment/);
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
  assert.match(read("public/site/pricing.html"), /Then your Vault is paused/);
  assert.match(read("public/site/index.html"), /What happens if I stop paying for Premium\?<\/summary><p[^>]*>Nothing is deleted\. Your Vault keeps working for 30 days/);
  const prices = read("lib/billing/prices.ts");
  assert.match(prices, /£4\.95/);
  assert.doesNotMatch(read("app/(app)/account/billing/page.tsx"), /Stay on Free|You’re now on the Free plan/);
  assert.doesNotMatch(read("lib/readiness/nextSteps.ts"), /stay on Free/);
});
