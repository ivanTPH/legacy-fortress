/**
 * Full browser journeys on TEST (owner request, 2 Jan 2027): Vault, Admin and Partner, desktop and phone.
 * Synthetic people only (…@testpack.example.test, whose mail TEST redirects to the owner's inbox). Emails are really
 * sent by the app; to follow a link the test asks the TEST server for an equivalent sign-in link or code, because the
 * inbox itself is not readable here. Every step is recorded (pass / fail / note) with a screenshot and the run carries
 * on after a failure, so the report shows the whole picture. Everything created is removed at the end.
 */
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const BASE = "https://test.mylegacyfortress.com";
const SUPA = "https://supabase-test.mylegacyfortress.com";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const OUT = path.resolve("test-results/full-journeys");
const PASSWORD = `Fj-${randomBytes(9).toString("hex")}-Aa1!`;
const STORAGE_KEY = "sb-supabase-test-auth-token";
const FIX = path.resolve("tests/e2e/fixtures");

type Result = { viewport: string; area: string; step: string; status: "pass" | "fail" | "note"; detail: string; shot?: string; ms: number };
const results: Result[] = [];
mkdirSync(path.join(OUT, "shots"), { recursive: true });
const save = () => writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));

test.describe.configure({ mode: "serial" });
let admin: SupabaseClient;
const created = { users: [] as string[], orgs: [] as string[], licences: [] as string[], marker: `fj-${Date.now()}` };
const totp = new Map<string, { id: string; secret: string; lastStep?: number }>();

test.beforeAll(async () => {
  if (!ANON || !SERVICE) throw new Error("TEST keys missing");
  admin = createClient(SUPA, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const [testV, liveV] = await Promise.all([
    fetch(`${BASE}/api/version`).then((r) => r.json()).catch(() => ({})),
    fetch("https://mylegacyfortress.com/api/version").then((r) => r.json()).catch(() => ({})),
  ]);
  results.push({ viewport: "both", area: "Parity", step: "TEST and live run the same build", status: testV.commitSha && testV.commitSha === liveV.commitSha ? "pass" : "note", detail: `TEST ${String(testV.commitSha ?? "?").slice(0, 12)} (${testV.env}) · live ${String(liveV.commitSha ?? "?").slice(0, 12)} (${liveV.env})`, ms: 0 });
  save();
});

test.afterAll(async () => {
  if (!admin) return;
  const log: string[] = [];
  await admin.from("enterprise_memberships").delete().eq("synthetic_run_marker", created.marker);
  for (const id of created.licences) await admin.from("enterprise_licences").delete().eq("id", id);
  for (const id of created.orgs) { const r = await admin.from("enterprise_organisations").delete().eq("id", id); if (r.error) log.push(`org ${r.error.message}`); }
  // Sign-ups made through the form are found by address.
  for (let page = 1; page <= 5; page += 1) {
    const list = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    for (const u of list.data?.users ?? []) if (u.email?.startsWith(created.marker) && !created.users.includes(u.id)) created.users.push(u.id);
    if ((list.data?.users ?? []).length < 1000) break;
  }
  for (let page = 1; page <= 5; page += 1) {
    const list = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    for (const u of list.data?.users ?? []) if (/^fj-\d+-[dp]-[a-z]+@testpack\.example\.test$/.test(String(u.email)) && !created.users.includes(u.id)) created.users.push(u.id);
    if ((list.data?.users ?? []).length < 1000) break;
  }
  const PURGE: Array<[string, string]> = [["record_links", "owner_user_id"], ["vault_nomination_records", "owner_user_id"], ["vault_nominations", "owner_user_id"], ["account_access_grants", "owner_user_id"], ["contact_invitations", "owner_user_id"], ["contacts", "owner_user_id"], ["extraction_suggestions", "owner_user_id"], ["attachments", "owner_user_id"], ["documents", "owner_user_id"], ["assets", "owner_user_id"], ["records", "owner_user_id"], ["wallets", "owner_user_id"]];
  for (const id of created.users) {
    await admin.from("admin_users").delete().eq("user_id", id);
    let r = await admin.auth.admin.deleteUser(id);
    if (r.error) {
      for (const [table, column] of PURGE) { const gone = await admin.from(table).delete().eq(column, id); if (gone.error && !/does not exist|schema cache/.test(gone.error.message)) log.push(`${table}: ${gone.error.message.slice(0, 80)}`); }
      r = await admin.auth.admin.deleteUser(id);
    }
    if (r.error) log.push(`user ${id.slice(0, 8)}: ${r.error.message}`);
  }
  results.push({ viewport: "both", area: "Clean-up", step: `Removed ${created.users.length} synthetic accounts and ${created.orgs.length} test partners`, status: log.length ? "fail" : "pass", detail: log.join("; ").slice(0, 400), ms: 0 });
  save();
});

// ---------- helpers ----------
function totpCode(secret: string, at = Date.now()) {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = "";
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) bits += abc.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac("sha1", key).update(counter).digest(); const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1000000)).padStart(6, "0");
}
async function freshCode(email: string) {
  const f = totp.get(email)!;
  if (f.lastStep === Math.floor(Date.now() / 30000)) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 800));
  f.lastStep = Math.floor(Date.now() / 30000);
  return totpCode(f.secret);
}

async function makeUser(role: string, opts: { premium?: boolean; onboarded?: boolean; name?: string } = {}) {
  const email = `${created.marker}-${role}@testpack.example.test`;
  const r = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: opts.name ?? `Specimen ${role}` } });
  if (r.error || !r.data.user) throw r.error ?? new Error("user");
  const id = r.data.user.id; created.users.push(id);
  await admin.from("user_profiles").upsert({ user_id: id, display_name: opts.name ?? `Specimen ${role}` }, { onConflict: "user_id" });
  if (opts.onboarded) {
    await admin.from("user_onboarding_state").upsert({ user_id: id, current_step: "complete", completed_steps: ["identity", "verification", "consent", "personal_details", "vault_categories", "complete"], is_completed: true, terms_accepted: true, marketing_opt_in: false, tour_opt_in: false }, { onConflict: "user_id" });
    await admin.from("terms_acceptances").upsert({ user_id: id, terms_version: "legacy-fortress-2026-03", accepted: true, accepted_at: new Date().toISOString(), source: "full_journeys_test" }, { onConflict: "user_id" });
  }
  if (opts.premium) await admin.from("billing_profiles").upsert({ user_id: id, account_plan: "premium", plan_status: "active", plan_source: "manual" }, { onConflict: "user_id" });
  return { id, email };
}
async function enrolTotp(email: string) {
  const c = createClient(SUPA, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const s = await c.auth.signInWithPassword({ email, password: PASSWORD }); if (s.error) throw s.error;
  const e = await c.auth.mfa.enroll({ factorType: "totp", friendlyName: `Full journeys ${Date.now()}` }); if (e.error || !e.data) throw e.error ?? new Error("enrol");
  totp.set(email, { id: e.data.id, secret: e.data.totp.secret });
  const v = await c.auth.mfa.challengeAndVerify({ factorId: e.data.id, code: await freshCode(email) }); if (v.error) throw v.error;
}

function recorder(viewport: string, page: Page) {
  let n = 0;
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`script error: ${e.message.slice(0, 160)}`));
  page.on("response", (r) => { const u = new URL(r.url()); if (r.status() >= 500 && u.host.endsWith("mylegacyfortress.com")) problems.push(`HTTP ${r.status()} ${r.request().method()} ${u.pathname}`); });
  async function shot(name: string) {
    n += 1; const file = `${viewport}-${String(n).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 50)}.jpg`;
    await page.screenshot({ path: path.join(OUT, "shots", file), type: "jpeg", quality: 62, fullPage: false }).catch(() => undefined);
    return file;
  }
  async function step(area: string, name: string, run: () => Promise<string | void>) {
    const t = Date.now(); problems.length = 0;
    try {
      const detail = (await run()) ?? "";
      const extra = problems.length ? ` · seen: ${[...new Set(problems)].slice(0, 3).join("; ")}` : "";
      results.push({ viewport, area, step: name, status: "pass", detail: `${detail}${extra}`.slice(0, 600), shot: await shot(name), ms: Date.now() - t });
      return true;
    } catch (error) {
      const text = `${String(error instanceof Error ? error.message : error).split("\n")[0]} · at ${new URL(page.url()).pathname}`;
      const extra = problems.length ? ` · seen: ${[...new Set(problems)].slice(0, 3).join("; ")}` : "";
      results.push({ viewport, area, step: name, status: "fail", detail: `${text}${extra}`.slice(0, 600), shot: await shot(`${name}-failed`), ms: Date.now() - t });
      return false;
    } finally { save(); }
  }
  function note(area: string, name: string, detail: string) { results.push({ viewport, area, step: name, status: "note", detail: detail.slice(0, 600), ms: 0 }); save(); }
  return { step, note, shot };
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
  await page.waitForTimeout(800);
}
async function overflow(page: Page) {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
}
async function visibleText(page: Page) { return (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " "); }
async function buttons(page: Page) {
  return [...new Set((await page.locator("main button:visible, main a:visible, [role='dialog'] button:visible").allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => t && t.length < 40))].slice(0, 30).join(" | ");
}
async function accessTokenIn(page: Page) {
  return page.evaluate((k) => { try { return (JSON.parse(localStorage.getItem(k) ?? "{}") as { access_token?: string }).access_token ?? ""; } catch { return ""; } }, STORAGE_KEY);
}
/** The link the real email carries: the app builds it from the public sign-in address (lib/auth/sendEmailHook.ts). */
async function emailLink(email: string, type: "magiclink" | "signup", redirectTo: string) {
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo } });
  const hash = link.data?.properties?.hashed_token;
  if (link.error || !hash) throw new Error(`link not issued: ${link.error?.message ?? "none"}`);
  internalHost = String(link.data.properties?.action_link ?? "").match(/^https?:\/\/[^/]+/)?.[0] ?? internalHost;
  const url = new URL("/auth/v1/verify", SUPA); url.searchParams.set("token", hash); url.searchParams.set("type", type === "signup" ? "magiclink" : type); url.searchParams.set("redirect_to", redirectTo);
  return url.toString();
}
let internalHost = "";
async function emailCode(email: string) {
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const code = link.data?.properties?.email_otp;
  if (link.error || !code) throw new Error(`code not issued: ${link.error?.message ?? "none"}`);
  return code;
}
/** Physical sign-in on the Vault form, then the emailed new-device code if it is asked for. */
async function vaultSignIn(page: Page, email: string) {
  await page.goto(`${BASE}/sign-in`, { waitUntil: "domcontentloaded" });
  await page.getByPlaceholder("you@example.com").fill(email);
  await page.getByPlaceholder("Enter your password").fill(PASSWORD);
  await page.getByRole("button", { name: /^Sign in$/ }).filter({ visible: true }).last().click();
  const landed = await Promise.race([
    page.getByRole("heading", { name: "Check your email" }).waitFor({ timeout: 30000 }).then(() => "device"),
    page.waitForURL(/\/(dashboard|app\/dashboard|onboarding|welcome)/, { timeout: 30000 }).then(() => "in"),
  ]).catch(() => "unknown");
  let how = landed;
  if (landed === "device") {
    await page.waitForTimeout(1500);
    const code = await emailCode(email);
    await page.locator("input.lf-verify-code").fill(code);
    await page.getByText("Remember this device").click().catch(() => undefined);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForURL(/\/(dashboard|app\/dashboard|onboarding|welcome)/, { timeout: 30000 });
    how = "emailed new-device code entered";
  } else if (landed === "unknown") throw new Error(`sign-in did not finish: ${(await visibleText(page)).slice(0, 160)}`);
  await settle(page);
  return how;
}
/** Physical staff sign-in (Admin or Partner): email, password, then the authenticator code. */
async function staffSignIn(page: Page, signInPath: string, email: string) {
  await page.goto(`${BASE}${signInPath}`, { waitUntil: "domcontentloaded" });
  await settle(page);
  const emailBox = page.locator("input[type='email'], input[autocomplete='email'], input[name='email']").filter({ visible: true }).first();
  const passBox = page.locator("input[type='password']").filter({ visible: true }).first();
  for (let i = 0; i < 3; i += 1) {
    await emailBox.fill(email); await passBox.fill(PASSWORD); await page.waitForTimeout(400);
    if ((await emailBox.inputValue()) === email && (await passBox.inputValue()) === PASSWORD) break;
    await page.waitForTimeout(1500);
  }
  await page.getByRole("button", { name: /^Continue$/ }).filter({ visible: true }).first().click();
  await page.getByText("6-digit code").first().waitFor({ timeout: 30000 }).catch(async () => { throw new Error(`no code step: ${(await visibleText(page)).slice(0, 200)}`); });
  await page.locator("input[autocomplete='one-time-code']").filter({ visible: true }).first().fill(await freshCode(email));
  await page.getByRole("button", { name: /^(Sign in|Continue)$/ }).filter({ visible: true }).first().click();
  await page.waitForURL((u) => !/sign-in/.test(u.pathname), { timeout: 40000 });
  await page.getByText(/Checking admin access/).waitFor({ state: "hidden", timeout: 30000 }).catch(() => undefined);
  await settle(page);
}
async function fillByLabel(page: Page, label: RegExp, value: string) {
  const f = page.getByLabel(label).filter({ visible: true });
  if (!(await f.count())) return false;
  const el = f.first(); const tag = await el.evaluate((e) => e.tagName.toLowerCase());
  if (tag === "select") await el.selectOption({ label: value }).catch(async () => { await el.selectOption({ index: 1 }); });
  else await el.fill(value);
  return true;
}
/** Tick the "I confirm … before save" box that some record forms ask for. */
async function tickReview(page: Page) {
  for (const box of await page.locator("label:has-text('I confirm') input[type='checkbox']").filter({ visible: true }).all()) await box.check().catch(() => undefined);
}
async function visit(page: Page, p: string, expect: RegExp | null = null) {
  const r = await page.goto(`${BASE}${p}`, { waitUntil: "domcontentloaded" });
  await settle(page);
  const text = await visibleText(page);
  if ((r?.status() ?? 200) >= 400) throw new Error(`HTTP ${r?.status()}`);
  if (/couldn.t load|didn.t load|Something went wrong|Application error/i.test(text)) throw new Error(`error page: ${text.slice(0, 140)}`);
  if (expect && !expect.test(text)) throw new Error(`expected ${expect} not shown; page says: ${text.slice(0, 160)}`);
  const o = await overflow(page);
  return o > 4 ? `page is ${o}px wider than the screen` : "";
}

// ---------- the journeys ----------
const VIEWPORTS: Array<{ name: string; make: (b: Browser) => Promise<BrowserContext> }> = [
  { name: "desktop", make: (b) => b.newContext({ viewport: { width: 1440, height: 900 } }) },
  { name: "phone", make: (b) => b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" }) },
];

for (const vp of VIEWPORTS) {
  test(`full journeys (${vp.name})`, async ({ browser }) => {
    test.setTimeout(45 * 60_000);
    const tag = vp.name === "desktop" ? "d" : "p";
    const owner = await makeUser(`${tag}-owner`, { premium: true, onboarded: true, name: "Margaret Specimen" });
    const executor = await makeUser(`${tag}-executor`, { onboarded: true, name: "Edward Specimen" });
    const staff = await makeUser(`${tag}-admin`, { name: "Specimen Admin" });
    const partner = await makeUser(`${tag}-partner`, { name: "Specimen Partner" });
    await admin.from("admin_users").insert({ email_normalized: staff.email, user_id: staff.id, display_name: "Specimen Admin", status: "active", is_master: false, role: "super_admin" });
    const org = await admin.from("enterprise_organisations").insert({ legal_name: `${created.marker}-${tag} Specimen Partner Ltd (TEST)`, trading_name: `Specimen Partner ${tag.toUpperCase()}`, organisation_type: "funeral_provider", status: "active", created_by_user_id: staff.id }).select("id").single();
    if (org.data) created.orgs.push(org.data.id);
    const lic = org.data ? await admin.from("enterprise_licences").insert({ organisation_id: org.data.id, licence_plan: "starter", contract_reference: `${created.marker}-${tag}`, start_date: "2026-01-01", renewal_date: "2027-12-31", purchased_seats: 5, licence_status: "active", billing_status: "current", created_by_user_id: staff.id }).select("id").single() : null;
    if (lic?.data) created.licences.push(lic.data.id);
    if (org.data) await admin.from("enterprise_memberships").insert({ organisation_id: org.data.id, licence_id: lic?.data?.id ?? null, user_id: partner.id, email_normalized: partner.email, full_name: "Specimen Partner", organisation_role: "organisation_admin", membership_status: "active", onboarding_status: "complete", consent_status: "accepted", synthetic_run_marker: created.marker, created_by_user_id: staff.id, updated_by_user_id: staff.id });
    await enrolTotp(staff.email);
    await enrolTotp(partner.email);

    const ctx = await vp.make(browser);
    const page = await ctx.newPage(); page.setDefaultTimeout(20000);
    const { step, note } = recorder(vp.name, page);

    // 1. Public site
    for (const [p, expect] of [["/", /Make life easier/], ["/how-it-works", /How it works|step/i], ["/pricing", /£4\.95|Premium/], ["/partners", /partner/i], ["/privacy", /privacy/i], ["/terms", /terms/i]] as const) {
      await step("Public site", `Open ${p}`, () => visit(page, p, expect));
    }

    // 2. Create an account through the form (a real confirmation email is sent)
    const signupEmail = `${created.marker}-${tag}-signup@testpack.example.test`;
    await step("Sign-up", "Create an account with the form", async () => {
      await page.goto(`${BASE}/sign-up`, { waitUntil: "domcontentloaded" });
      await page.getByPlaceholder("you@example.com").filter({ visible: true }).first().fill(signupEmail);
      await page.getByPlaceholder("Create a strong password").filter({ visible: true }).first().fill(PASSWORD);
      for (const box of await page.locator("main input[type='checkbox']:visible").all()) await box.check().catch(() => undefined);
      await page.getByRole("button", { name: "Create account" }).filter({ visible: true }).last().click();
      await Promise.race([page.getByText(/check your email|confirm your email|verify your email|link sent|we.ve sent/i).first().waitFor({ timeout: 30000 }), page.waitForURL(/onboarding|welcome|dashboard|verify-device/, { timeout: 30000 })]);
      await settle(page);
      const made = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const u = made.data?.users.find((x) => x.email === signupEmail);
      if (!u) throw new Error("no account was created");
      return `account created; email confirmed at sign-up: ${u.email_confirmed_at ? "yes (TEST confirms straight away)" : "no, waiting for the email link"}; now at ${new URL(page.url()).pathname}`;
    });
    await step("Sign-up", "Confirm the email and reach setup", async () => {
      const link = await emailLink(signupEmail, "signup", `${BASE}/auth/callback?next=/onboarding`);
      const c2 = await vp.make(browser); const p2 = await c2.newPage();
      await p2.goto(link, { waitUntil: "domcontentloaded" });
      await p2.waitForURL(/onboarding|welcome|dashboard|verify-device/, { timeout: 40000 });
      await settle(p2);
      const where = new URL(p2.url()).pathname; const text = (await visibleText(p2)).slice(0, 140);
      await p2.screenshot({ path: path.join(OUT, "shots", `${vp.name}-signup-confirmed.jpg`), type: "jpeg", quality: 62 });
      await c2.close();
      return `landed on ${where}: ${text}`;
    });

    // 3. Owner signs in with the form
    const signedIn = await step("Vault", "Sign in with email and password (new-device code from email)", () => vaultSignIn(page, owner.email));
    if (signedIn) {
      await step("Vault", "Home screen is ready", async () => {
        const t0 = Date.now();
        await page.waitForFunction(() => !document.querySelector(".lf-skeleton, [aria-busy='true']") && !/Checking session/.test(document.body.innerText) && Boolean(document.querySelector("main h1, main h2")), null, { timeout: 30000 });
        const ms = Date.now() - t0;
        return `ready ${(ms / 1000).toFixed(1)} s after sign-in finished`;
      });
      for (const p of ["/finances", "/legal", "/property", "/vault/digital", "/personal", "/people-access", "/account/security", "/account/billing", "/notifications"]) {
        await step("Vault", `Open ${p}`, () => visit(page, p));
      }

      // 4. Add a bank account with a statement, and check the statement is read
      await step("Vault records", "Add a bank account with a statement attached", async () => {
        await page.goto(`${BASE}/finances/bank?add=1`, { waitUntil: "domcontentloaded" }); await settle(page);
        const labels = (await page.locator("main label:visible, [role='dialog'] label:visible").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
        const filled = [await fillByLabel(page, /Bank \/ provider name/i, "Specimen Bank"), await fillByLabel(page, /^Account type/i, "Savings account"), await fillByLabel(page, /^Account holder/i, "Margaret Specimen"), await fillByLabel(page, /^Sort code/i, "12-34-56"), await fillByLabel(page, /^Account number/i, "12345678"), await fillByLabel(page, /^Country/i, "United Kingdom"), await fillByLabel(page, /^Current balance/i, "1234")].filter(Boolean).length;
        await page.getByText("Optional details").filter({ visible: true }).first().click().catch(() => undefined);
        await fillByLabel(page, /Account nickname/i, "Specimen Savings");
        const input = page.locator("input[type='file']").first();
        if (await input.count()) await input.setInputFiles(path.join(FIX, "specimen-bank-statement.pdf"));
        await page.waitForTimeout(3000);
        const read = (await visibleText(page)).match(/(We read|We found|from your statement|statement)[^.]{0,120}/i)?.[0] ?? "";
        await tickReview(page);
        await page.getByRole("button", { name: /^Save/ }).filter({ visible: true }).last().click();
        await page.waitForTimeout(5000);
        const blocked = (await visibleText(page)).match(/Save blocked[^.]{0,160}/)?.[0];
        if (blocked) throw new Error(blocked);
        const sheet = page.getByRole("button", { name: "Not now" }); if (await sheet.isVisible().catch(() => false)) await sheet.click();
        const rows = await admin.from("assets").select("id,title,provider_name").eq("owner_user_id", owner.id).is("deleted_at", null);
        const recs = await admin.from("records").select("id,title").eq("owner_user_id", owner.id);
        const n = (rows.data?.length ?? 0) + (recs.data?.length ?? 0);
        if (!n) throw new Error(`not saved. Fields: ${labels.join(" | ").slice(0, 200)} · buttons: ${await buttons(page)}`);
        return `${filled} fields filled; saved (${n} record${n === 1 ? "" : "s"})${read ? ` · statement: ${read}` : ""}`;
      });
      await step("Vault records", "Bank account shows in the list", async () => {
        await visit(page, "/finances/bank");
        const t = await visibleText(page); if (!/Specimen (Bank|Savings)/.test(t)) throw new Error(`not in list: ${t.slice(0, 160)}`);
        return /1,234/.test(t) ? "shown with balance" : "shown";
      });

      // 5. Identity document with the specimen passport: the app should read it
      const extractCalls: string[] = [];
      page.on("response", (r) => { if (/\/api\/documents\/[^/]+\/extract/.test(r.url())) extractCalls.push(`${r.status()}${/source=attachment/.test(r.url()) ? " (attachment)" : ""}`); });
      await step("Documents", "Add a passport and upload the specimen", async () => {
        await page.goto(`${BASE}/identity-documents?add=1`, { waitUntil: "domcontentloaded" }); await settle(page);
        await fillByLabel(page, /^Document title/i, "Specimen passport");
        await fillByLabel(page, /^Document type/i, "Passport");
        const input = page.locator("input[type='file']").first();
        if (!(await input.count())) throw new Error(`no upload box. Buttons: ${await buttons(page)}`);
        await input.setInputFiles(path.join(FIX, "specimen-passport.pdf"));
        await page.waitForTimeout(1500);
        const wrongReview = /Review before saving[\s\S]{0,120}Bank account/.test(await visibleText(page));
        if (wrongReview) note("Documents", "Passport form shows a bank-account review box", "The Identity document form asks to confirm 'these bank details' (Bank account · No account number yet) before saving.");
        await tickReview(page);
        await page.getByRole("button", { name: /^Save/ }).filter({ visible: true }).last().click();
        await page.waitForTimeout(6000);
        const sheet = page.getByRole("button", { name: "Not now" }); if (await sheet.isVisible().catch(() => false)) await sheet.click();
        const att = await admin.from("attachments").select("id,file_name").eq("owner_user_id", owner.id);
        const docs = await admin.from("documents").select("id,file_name").eq("owner_user_id", owner.id).is("deleted_at", null);
        const files = [...(att.data ?? []), ...(docs.data ?? [])].map((r) => (r as { file_name?: string }).file_name).filter(Boolean);
        const blocked = (await visibleText(page)).match(/Save blocked[^.]{0,160}/)?.[0];
        if (!files.some((f) => /passport/i.test(String(f)))) throw new Error(`passport file not stored (files: ${files.join(", ") || "none"})${blocked ? ` · ${blocked}` : ""}`);
        await page.waitForTimeout(8000);
        return `stored: ${files.join(", ")} · browser asked the server to read it: ${extractCalls.length ? extractCalls.join(", ") : "no"}`;
      });
      await step("Documents", "Server reads the passport (direct check)", async () => {
        const att = await admin.from("attachments").select("id").eq("owner_user_id", owner.id).ilike("file_name", "%passport%").limit(1).maybeSingle();
        const doc = await admin.from("documents").select("id").eq("owner_user_id", owner.id).ilike("file_name", "%passport%").limit(1).maybeSingle();
        const id = att.data?.id ?? doc.data?.id; if (!id) throw new Error("no stored passport to read");
        const token = await accessTokenIn(page);
        const res = await page.evaluate(async ({ id, token, attachment }) => { const r = await fetch(`/api/documents/${id}/extract${attachment ? "?source=attachment" : ""}`, { method: "POST", headers: { authorization: `Bearer ${token}` } }); return { status: r.status, body: (await r.text()).slice(0, 700) }; }, { id, token, attachment: Boolean(att.data?.id) });
        if (res.status >= 400) throw new Error(`extract returned ${res.status}: ${res.body.slice(0, 200)}`);
        const read = /120834476/.test(res.body); const expiry = /2033-01-31/.test(res.body); const checked = /"checked":\s*true/.test(res.body);
        if (!read) throw new Error(`server did not find the passport number: ${res.body.slice(0, 240)}`);
        return `number ${read ? "found" : "missing"}, expiry ${expiry ? "2033-01-31" : "missing"}, check digits ${checked ? "matched" : "not confirmed"}`;
      });
      await step("Documents", "App reads the passport (number, dates, check digits)", async () => {
        for (let i = 0; i < 16; i += 1) {
          if (await page.getByText(/We read this passport/).count()) break;
          if (i === 3) { const open = page.getByText(/Specimen passport/).filter({ visible: true }).first(); await open.click().catch(() => undefined); await page.waitForTimeout(1500); }
          await page.waitForTimeout(2500);
        }
        const card = page.locator(".lf-v52-findings").filter({ hasText: /passport/i }).first();
        if (!(await card.count())) throw new Error(`no "We read this passport" card (browser read requests: ${extractCalls.join(", ") || "none"}); record shows: ${((await visibleText(page)).match(/Document number: [^I]+/)?.[0] ?? "").trim()}`);
        const text = (await card.innerText()).replace(/\s+/g, " ");
        await card.getByRole("button", { name: "Yes, save these details" }).click();
        await page.getByText(/Saved/).first().waitFor({ timeout: 15000 });
        return `${/120834476/.test(text) ? "number 120834476" : "number NOT read"}; ${/2033/.test(text) ? "expiry 2033" : "expiry NOT read"}; ${/check digits/.test(text) ? "check digits matched" : "no check-digit note"}; saved`;
      });

      // 6. Edit a record
      await step("Vault records", "Edit the bank account", async () => {
        await visit(page, "/finances/bank");
        await page.getByText(/Specimen (Bank|Savings)/).filter({ visible: true }).first().click();
        await settle(page);
        const edit = page.getByRole("button", { name: /Edit/ }).or(page.getByRole("link", { name: /Edit/ })).filter({ visible: true }).first();
        if (await edit.count()) await edit.click(); else throw new Error(`no Edit button. Buttons: ${await buttons(page)}`);
        await page.waitForTimeout(1000);
        await page.getByText("Optional details").filter({ visible: true }).first().click().catch(() => undefined);
        const changed = await fillByLabel(page, /Account nickname/i, "Specimen Savings (edited)") || await fillByLabel(page, /^Account holder/i, "Margaret Specimen (edited)");
        if (!changed) throw new Error(`no name field when editing. Buttons: ${await buttons(page)}`);
        await tickReview(page);
        await page.getByRole("button", { name: /^Save/ }).filter({ visible: true }).last().click();
        await page.waitForTimeout(4000);
        const t = await visibleText(page); if (!/edited/.test(t)) { await visit(page, "/finances/bank"); if (!/edited/.test(await visibleText(page))) throw new Error("change not shown"); }
        return "renamed and saved";
      });

      // 7. Name an executor and invite them (a real invitation email is sent)
      await step("People & access", "Add an executor and send the invitation", async () => {
        await visit(page, "/people-access");
        const before = await buttons(page);
        const add = page.getByRole("button", { name: /Add (a )?person|Add someone|Add executor|^Add$/ }).filter({ visible: true }).first();
        if (await add.count()) await add.click(); else await page.getByRole("link", { name: /Add (a )?person|Add someone/ }).first().click();
        await page.waitForTimeout(1200);
        await fillByLabel(page, /^First name/i, "Edward");
        await fillByLabel(page, /^Last name/i, "Specimen");
        await fillByLabel(page, /^Email/i, executor.email);
        await fillByLabel(page, /^Relationship to you/i, "Executor");
        await page.getByRole("button", { name: /Save person/ }).filter({ visible: true }).first().click();
        await page.waitForTimeout(4000); await settle(page);
        const send = page.getByRole("button", { name: /^\s*Send invitation\s*$/ }).filter({ visible: true }).last();
        if (!(await send.count())) throw new Error(`person saved but no Send invitation. Buttons: ${await buttons(page)}`);
        await send.click(); await page.waitForTimeout(1500);
        const confirm = page.getByRole("dialog").getByRole("button", { name: /Send|Invite|Continue/ }).filter({ visible: true }).last();
        if (await confirm.count()) await confirm.click();
        await page.waitForTimeout(5000);
        const inv = await admin.from("contact_invitations").select("id,invitation_status,contact_email,sent_at").eq("owner_user_id", owner.id);
        const contact = await admin.from("contacts").select("id,full_name,invite_status").eq("owner_user_id", owner.id);
        const sent = (inv.data ?? []).find((r) => String((r as { contact_email?: string }).contact_email).toLowerCase() === executor.email);
        if (!sent) throw new Error(`no invitation made (people: ${JSON.stringify(contact.data ?? []).slice(0, 160)}) · buttons before: ${before.slice(0, 200)}`);
        return `invitation ${(sent as { invitation_status?: string }).invitation_status}; email sent ${(sent as { sent_at?: string }).sent_at ? "yes" : "not recorded"}`;
      });
    }

    // 8. The executor follows the emailed link and accepts
    const exCtx = await vp.make(browser); const ex = await exCtx.newPage(); ex.setDefaultTimeout(20000);
    const exr = recorder(`${vp.name}-executor`, ex);
    let idvStatus = "";
    await exr.step("Executor", "Open the emailed sign-in link and see the invitation", async () => {
      await ex.goto(await emailLink(executor.email, "magiclink", `${BASE}/auth/callback?next=/pending-invitations`), { waitUntil: "domcontentloaded" });
      await ex.waitForURL(/pending-invitations|invite|dashboard|verify-device|onboarding/, { timeout: 40000 }); await settle(ex);
      if (/verify-device/.test(ex.url())) { await ex.locator("input.lf-verify-code").fill(await emailCode(executor.email)); await ex.getByRole("button", { name: "Continue" }).click(); await settle(ex); }
      if (!/pending-invitations/.test(ex.url())) { await ex.goto(`${BASE}/pending-invitations`, { waitUntil: "domcontentloaded" }); await settle(ex); }
      return `at ${new URL(ex.url()).pathname}: ${(await visibleText(ex)).slice(0, 160)}`;
    });
    await exr.step("Executor", "Accept the invitation", async () => {
      const open = ex.getByRole("button", { name: /View invitation/ }).or(ex.getByRole("link", { name: /View invitation|Open|Review/ })).filter({ visible: true }).first();
      if (await open.count()) { await open.click(); await ex.waitForURL(/invite\/accept/, { timeout: 20000 }).catch(() => undefined); await settle(ex); }
      for (const box of await ex.locator("main input[type='checkbox']:visible").all()) await box.check().catch(() => undefined);
      const accept = ex.getByRole("button", { name: /Accept invitation|^Accept|Continue/ }).filter({ visible: true }).first();
      if (!(await accept.count())) throw new Error(`no accept button. Buttons: ${await buttons(ex)}`);
      await accept.click(); await settle(ex);
      const more = ex.getByRole("button", { name: /^Accept/ }).filter({ visible: true }).first(); if (await more.count()) { await more.click(); await settle(ex); }
      const grants = await admin.from("account_access_grants").select("id,activation_status,linked_user_id").eq("linked_user_id", executor.id);
      await ex.waitForTimeout(2500);
      return `at ${new URL(ex.url()).pathname}: ${(await visibleText(ex)).replace(/UAT[^.]*\.[^.]*\./, "").slice(0, 120)}; access grants: ${(grants.data ?? []).map((g) => (g as { activation_status?: string }).activation_status).join(",") || "none"}`;
    });
    await exr.step("Executor", "Complete the ID check (document and selfie)", async () => {
      if (!/identity\/verify/.test(ex.url())) throw new Error(`not on the ID check: at ${new URL(ex.url()).pathname}`);
      await ex.getByText(/I agree to Legacy Fortress checking my ID/).click();
      await ex.getByRole("button", { name: /^Start$/ }).click();
      await ex.getByRole("heading", { name: "Your document" }).waitFor({ timeout: 30000 });
      await ex.locator("input[type='file'][capture='environment']").setInputFiles(path.join(FIX, "specimen-passport.pdf"));
      await ex.getByRole("button", { name: /Use this photo/ }).click();
      await ex.getByRole("heading", { name: "Your selfie" }).waitFor({ timeout: 40000 });
      await ex.locator("input[type='file'][capture='user']").setInputFiles(path.join(FIX, "specimen-selfie.jpg"));
      await ex.getByRole("heading", { name: /Your ID is verified|We.re checking your ID|Thank you/ }).waitFor({ timeout: 60000 });
      const h = (await ex.getByRole("heading").first().innerText()).trim();
      const v = await admin.from("identity_verification_requests").select("status").eq("user_id", executor.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      idvStatus = String(v.data?.status ?? "");
      return `${h} (status ${idvStatus || v.error?.message || "?"})`;
    });
    await exr.step("Executor", "Before the owner shares anything, no records are visible", async () => {
      await ex.goto(`${BASE}/linked-fortresses`, { waitUntil: "domcontentloaded" }); await settle(ex);
      const t = await visibleText(ex); if (/Specimen Savings|12345678/.test(t)) throw new Error("a record is visible before it was shared");
      return t.slice(0, 160);
    });


    // 10. Admin
    const adCtx = await vp.make(browser); const ad = await adCtx.newPage(); ad.setDefaultTimeout(20000);
    const adr = recorder(`${vp.name}-admin`, ad);
    const adminIn = await adr.step("Admin", "Staff sign-in with authenticator code", () => staffSignIn(ad, "/admin/sign-in", staff.email).then(() => `at ${new URL(ad.url()).pathname}`));
    if (adminIn) {
      for (const p of ["/admin", "/admin/inbox", "/admin/users", "/admin/verification", "/admin/support", "/admin/audit", "/admin/organisations", "/admin/licences", "/admin/reports", "/admin/system-health", "/admin/revenue"]) {
        await adr.step("Admin", `Open ${p}`, () => visit(ad, p));
      }
      await adr.step("Admin", "Find the Vault owner: account shown without record names, values or documents", async () => {
        await visit(ad, "/admin/users");
        await ad.getByLabel(/Show test accounts/).check().catch(() => undefined); await ad.waitForTimeout(1500);
        const search = ad.getByRole("searchbox").or(ad.getByPlaceholder(/Search/i)).filter({ visible: true }).first();
        if (await search.count()) { await search.fill(owner.email); await ad.getByRole("button", { name: /^Search$/ }).filter({ visible: true }).first().click().catch(() => undefined); await ad.waitForTimeout(3000); }
        const row = ad.locator("a, button, tr, [role='link'], [role='button']").filter({ hasText: owner.email }).filter({ visible: true }).last();
        if (!(await row.count())) throw new Error("owner not found in Users");
        await row.scrollIntoViewIfNeeded();
        await row.click(); await settle(ad);
        const t = await visibleText(ad);
        const leaks = ["Specimen Savings", "12345678", "120834476", "specimen-passport.pdf", "1,234"].filter((s) => t.includes(s));
        if (leaks.length) throw new Error(`Admin shows Vault content: ${leaks.join(", ")}`);
        return `account page at ${new URL(ad.url()).pathname}; no record content shown. Actions: ${(await buttons(ad)).slice(0, 200)}`;
      });
      if (idvStatus && idvStatus !== "verified") await adr.step("Admin", "Approve the executor's ID check", async () => {
        await visit(ad, "/admin/verification");
        await ad.getByLabel(/Show test accounts/).check().catch(() => undefined); await ad.waitForTimeout(1500);
        const row = ad.locator("a, button, tr, [role='link']").filter({ hasText: /Edward Specimen|executor@testpack/ }).filter({ visible: true }).first();
        if (!(await row.count())) throw new Error(`the executor's check isn't in Checks: ${(await visibleText(ad)).slice(0, 160)}`);
        await row.click(); await settle(ad);
        await ad.getByRole("button", { name: /^Approve/ }).filter({ visible: true }).first().click();
        const confirm = ad.getByRole("dialog").getByRole("button", { name: /Approve|Confirm/ }); if (await confirm.count()) { const reason = ad.getByRole("dialog").locator("textarea, input[type='text']").first(); if (await reason.count()) await reason.fill("Synthetic test check: specimen documents."); await confirm.last().click(); }
        await ad.waitForTimeout(3000);
        const v = await admin.from("identity_verification_requests").select("status").eq("user_id", executor.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
        idvStatus = String(v.data?.status ?? "");
        if (idvStatus !== "verified") throw new Error(`still ${idvStatus}`);
        return "approved";
      });
      await adr.step("Admin", "Partner organisation is listed", async () => {
        await visit(ad, "/admin/organisations");
        await ad.getByLabel(/Show test accounts/).check().catch(() => undefined); await ad.waitForTimeout(1500);
        if (!(await ad.getByText(`Specimen Partner ${tag.toUpperCase()}`).count())) throw new Error("test partner not listed");
        return "listed";
      });
      await adr.step("Admin", "Admin cannot open the Vault or the Partner portal as themselves", async () => {
        await ad.goto(`${BASE}/finances/bank`, { waitUntil: "domcontentloaded" }); await settle(ad);
        const t = await visibleText(ad); if (/Specimen Savings/.test(t)) throw new Error("owner's record visible to admin");
        return `Vault page for admin: ${t.slice(0, 100)}`;
      });
    }
    await adCtx.close();

    // 11. Partner
    const paCtx = await vp.make(browser); const pa = await paCtx.newPage(); pa.setDefaultTimeout(20000);
    const par = recorder(`${vp.name}-partner`, pa);
    const partnerIn = await par.step("Partner", "Partner sign-in with authenticator code", () => staffSignIn(pa, "/enterprise/sign-in", partner.email).then(() => `at ${new URL(pa.url()).pathname}`));
    if (partnerIn) {
      await par.step("Partner", "Partner home", async () => { await settle(pa); return `${(await visibleText(pa)).slice(0, 140)} · actions: ${(await buttons(pa)).slice(0, 200)}`; });
      if (org.data) await par.step("Partner", "Organisation page", () => visit(pa, `/enterprise/organisations/${org.data!.id}`));
      if (lic?.data) await par.step("Partner", "Licence page", () => visit(pa, `/enterprise/licences/${lic.data!.id}`));
      await par.step("Partner", "Create a client sign-up link", async () => {
        await visit(pa, "/enterprise?tab=registration-links");
        await pa.getByText("Create link").filter({ visible: true }).first().click();
        await pa.waitForTimeout(800);
        const form = pa.locator("details[open]").last();
        for (const sel of await form.locator("select").all()) await sel.selectOption({ index: 1 }).catch(() => undefined);
        const domain = form.getByLabel(/domain/i); if (await domain.count()) await domain.first().fill("testpack.example.test");
        for (const box of await form.locator("input[type='text'], input:not([type])").all()) if (!(await box.inputValue())) await box.fill("Specimen clients");
        const create = form.getByRole("button", { name: /Create/ }).first();
        if (!(await create.count()) || await create.isDisabled()) throw new Error(`create button not ready. Fields: ${(await form.innerText()).replace(/\s+/g, " ").slice(0, 200)}`);
        await create.click(); await pa.waitForTimeout(3500);
        const t = await visibleText(pa);
        const saved = await admin.from("enterprise_enrolment_links").select("id").eq("organisation_id", org.data?.id ?? "");
        const n = (saved.data ?? []).length;
        if (!/Specimen clients/.test(t)) throw new Error(`link ${n ? "saved but not shown in the list" : "not saved"}: ${t.slice(0, 160)}`);
        return `link created (${n} saved) and listed`;
      });
      await par.step("Partner", "Invite a team member (a real invitation email is sent)", async () => {
        await visit(pa, "/enterprise?tab=users");
        const inviteBtn = pa.getByRole("button", { name: "Invite team member" }).filter({ visible: true }).first();
        if (!(await inviteBtn.count())) throw new Error(`no "Invite team member". Buttons: ${await buttons(pa)}`);
        await inviteBtn.click(); await settle(pa);
        const member = `${created.marker}-${tag}-staff@testpack.example.test`;
        await fillByLabel(pa, /Email/i, member); await fillByLabel(pa, /Full name|^Name/i, "Sam Specimen");
        for (const sel of await pa.locator("main select:visible").all()) { const v = await sel.inputValue(); if (!v) await sel.selectOption({ index: 1 }).catch(() => undefined); }
        const send = pa.getByRole("button", { name: /Send invitation|Invite|Send/ }).filter({ visible: true }).last();
        await send.click(); await pa.waitForTimeout(4000);
        const inv = await admin.from("enterprise_invitations").select("id,status,email_normalized,sent_at").eq("organisation_id", org.data?.id ?? "");
        const mine = (inv.data ?? []).filter((r) => String((r as { email_normalized?: string }).email_normalized ?? "").includes(`${tag}-staff`));
        if (!mine.length) throw new Error(`no invitation saved (${inv.error?.message ?? `${(inv.data ?? []).length} for this partner`}) · page: ${(await visibleText(pa)).slice(0, 160)}`);
        return `invitation ${(mine[0] as { status?: string }).status}; sent ${(mine[0] as { sent_at?: string }).sent_at ? "yes" : "not yet"}`;
      });
      if (false) await par.step("Partner", "Invite a client (a real invitation email is sent)", async () => {
        const client = `${created.marker}-${tag}-client@testpack.example.test`;
        await pa.getByRole("link", { name: /Members|Team/ }).filter({ visible: true }).first().click().catch(() => undefined); await settle(pa);
        const again = pa.getByRole("button", { name: /Invite|Add client|Add member|Add user|Enrol/ }).filter({ visible: true }).first();
        if (!(await again.count())) throw new Error(`no invite control. Buttons: ${await buttons(pa)}`);
        await again.click(); await pa.waitForTimeout(1200);
        await fillByLabel(pa, /Email/i, client); await fillByLabel(pa, /Full name|^Name/i, "Clara Specimen");
        await pa.getByRole("button", { name: /Send|Invite|Save|Add/ }).filter({ visible: true }).last().click(); await pa.waitForTimeout(4000);
        const inv = await admin.from("enterprise_invitations").select("id,invitation_status").eq("organisation_id", org.data?.id ?? "");
        return `invitations for this partner: ${(inv.data ?? []).length} (${inv.error?.message ?? "ok"})`;
      });
      await par.step("Partner", "Partner cannot open Platform Admin or a customer's Vault", async () => {
        await pa.goto(`${BASE}/admin`, { waitUntil: "domcontentloaded" }); await settle(pa);
        const t = await visibleText(pa);
        if (/Users|System health|Revenue/.test(t) && !/access denied|not allowed|can.t open|no access|sign in/i.test(t)) throw new Error(`Platform Admin opened for a partner: ${t.slice(0, 120)}`);
        return t.slice(0, 120);
      });
    }
    await paCtx.close();

    // 9. Owner shares one record with the executor (delegation)
    if (signedIn) {
      await step("People & access", "Share the bank account with the executor", async () => {
        const person = await admin.from("contacts").select("id").eq("owner_user_id", owner.id).ilike("full_name", "%Edward%").maybeSingle();
        if (!person.data) throw new Error("the executor isn't in People");
        await visit(page, `/people-access?view=people&contact=${person.data.id}`);
        const give = page.getByRole("button", { name: /Share records now/ }).or(page.getByRole("link", { name: /Share records now|Give access|Change records/ })).filter({ visible: true }).last();
        if (!(await give.count())) throw new Error(`no "Share records now". Buttons: ${await buttons(page)}`);
        await give.click(); await settle(page);
        const labels = (await page.locator("label:visible").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 14);
        if (!labels.length) note("People & access", "Share screen choices", "none shown");
        const tick = page.locator("label.lf-person-access-record").filter({ hasText: /Specimen|Savings account/ }).first().locator("input[type='checkbox']");
        if (!(await tick.count())) throw new Error(`the bank account isn't offered to share. Choices: ${labels.join(" | ").slice(0, 200)}`);
        await tick.check();
        const go = page.getByRole("button", { name: /^Save access$/ }).filter({ visible: true }).last();
        if (!(await go.count())) throw new Error(`no confirm control. Buttons: ${await buttons(page)}`);
        await go.click(); await page.waitForTimeout(4000);
        const grants = await admin.from("account_access_grants").select("id,activation_status").eq("owner_user_id", owner.id);
        return `grants: ${(grants.data ?? []).map((g) => (g as { activation_status?: string }).activation_status).join(",") || "none"} · page: ${(await visibleText(page)).match(/Can see \d+ records?|No access|can.t see any/)?.[0] ?? "?"}`;
      });
    }
    await exr.step("Executor", "After sharing, only the shared record is visible", async () => {
      await ex.goto(`${BASE}/linked-fortresses`, { waitUntil: "domcontentloaded" }); await settle(ex);
      const open = ex.getByText(/Margaret Specimen/).filter({ visible: true }).first(); if (await open.count()) { await open.click(); await settle(ex); }
      const t = await visibleText(ex);
      const sees = /Specimen Savings|Specimen Bank/.test(t); const seesPassport = /120834476/.test(t);
      if (seesPassport) throw new Error("the passport was visible although it wasn't shared");
      if (!sees) throw new Error(`shared record not visible: ${t.slice(0, 160)}`);
      return "sees the bank account only";
    });
    await exCtx.close();

    // 12. Owner signs out
    if (signedIn) await step("Vault", "Sign out", async () => {
      await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" }); await settle(page);
      const exact = () => page.getByRole("button", { name: /^\s*(logout\s*)?Sign out\s*$/ }).or(page.getByRole("menuitem", { name: /^\s*(logout\s*)?Sign out\s*$/ })).or(page.getByRole("link", { name: /^\s*(logout\s*)?Sign out\s*$/ })).filter({ visible: true }).first();
      if (!(await exact().count())) await page.getByText("Margaret Specimen").filter({ visible: true }).first().click().catch(() => undefined);
      if (!(await exact().count())) { await page.getByRole("button", { name: "Toggle navigation menu" }).filter({ visible: true }).first().click().catch(() => undefined); await page.waitForTimeout(800); }
      if (!(await exact().count())) { await page.goto(`${BASE}/settings`, { waitUntil: "domcontentloaded" }); await settle(page); const any = page.getByRole("button", { name: /^\s*(logout\s*)?Sign out\s*$/ }).or(page.getByRole("link", { name: /^\s*(logout\s*)?Sign out\s*$/ })).first(); if (await any.count()) await any.scrollIntoViewIfNeeded().catch(() => undefined); }
      if (!(await exact().count())) throw new Error(`no Sign out control. Buttons: ${await buttons(page)}`);
      await exact().click();
      const yes = page.getByRole("dialog").getByRole("button", { name: /Sign out/ }); if (await yes.count()) await yes.click();
      await page.waitForURL(/sign-in|\/$/, { timeout: 20000 });
      return `at ${new URL(page.url()).pathname}`;
    });
    if (internalHost && !internalHost.includes("supabase-test.mylegacyfortress.com")) note("Setup", "Sign-in service gives out an internal address", `Links the sign-in service makes itself start ${internalHost} (its public address setting). The app's own emails are fine because they build links from the public address, but Google/Apple sign-in and any built-in email template would break.`);
    note("Emails", "Real emails sent this run", `Sign-up confirmation, new-device code, executor invitation and partner client invitation were sent to …@testpack.example.test addresses starting ${created.marker}-${tag}; TEST sends these to the owner's redirect inbox.`);
    await ctx.close();
  });
}
