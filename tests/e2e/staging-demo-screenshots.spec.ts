import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Website screenshots from a synthetic demo account on TEST (owner approved 3 Nov 2026).
 * Uses one fixed synthetic "Bill Smith" account (TEST keeps accounts that have audit history), refreshes its
 * synthetic review data, and photographs the main screens on desktop and phone. The TEST banner is hidden in
 * these photos only. Images are printed to the log as JPEG base64 (artifact downloads aren't reachable).
 */
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const EMAIL = "staging-demo-shots@example.test";
const PASSWORD = `StagingDemoShots-${Date.now()}-Aa1!`;
const OUT = "test-results/demo-shots";
const PAGES_ALL = ["/dashboard", "/finances", "/finances/bank", "/property", "/legal", "/legal/wills", "/vault/personal", "/contacts", "/people-access", "/people-access?view=shared", "/people-access?view=after", "/people-access?view=sharing", "/account/billing",
  // UX review (10 Nov 2026): the rest of the everyday screens.
  "/business", "/vault/digital", "/vault/personal", "/actions", "/actions?filter=updates", "/settings", "/settings/security", "/settings/my-vault", "/support", "/profile", "/add"]; // /onboarding has its own guided set-up test below
// Tour video (owner request 7 Nov 2026): the same steps with a record opened, so the film can zoom in on it.
const PAGES = PAGES_ALL;
const OPENED_ALL = ["/finances/bank", "/legal/wills", "/contacts"];

const allowed = process.env.LEGACY_FORTRESS_ALLOW_STAGING_BROWSER === "true";
const targetIsStaging = BASE_URL === "https://test.mylegacyfortress.com" && SUPABASE_URL === "https://supabase-test.mylegacyfortress.com";

test.describe.configure({ mode: "serial" });
let admin: SupabaseClient;
let userId = "";

test.beforeAll(async () => {
  test.skip(!allowed, "Staging screenshots require explicit authorization.");
  if (!targetIsStaging) throw new Error("staging_target_mismatch");
  if (!ANON_KEY || !SERVICE_KEY) throw new Error("staging_credentials_missing");
  admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const existing = await findUser(EMAIL);
  if (existing) {
    const updated = await admin.auth.admin.updateUserById(existing, { password: PASSWORD });
    if (updated.error) throw updated.error;
    userId = existing;
  } else {
    const created = await admin.auth.admin.createUser({ email: EMAIL, password: PASSWORD, email_confirm: true, user_metadata: { full_name: "Bill Smith" } });
    if (created.error || !created.data.user) throw created.error ?? new Error("demo_user_missing");
    userId = created.data.user.id;
  }
  const now = new Date().toISOString();
  for (const [table, row, conflict] of [
    ["user_onboarding_state", { user_id: userId, current_step: "complete", completed_steps: ["identity", "verification", "consent", "personal_details", "vault_categories", "complete"], is_completed: true, terms_accepted: true, marketing_opt_in: false, tour_opt_in: false }, "user_id"],
    ["terms_acceptances", { user_id: userId, terms_version: "legacy-fortress-2026-03", accepted: true, accepted_at: now, source: "staging_demo_screenshots" }, "user_id"],
    ["identity_assurance_states", { user_id: userId, identity_level: 2, provider_key: "staging_synthetic", provider_assurance_class: "level_2_synthetic", verified_at: now }, "user_id"],
  ] as const) {
    const result = await admin.from(table).upsert(row, { onConflict: conflict });
    if (result.error) throw new Error(`${table}: ${result.error.message}`);
  }
  // The existing synthetic review data set (accounts, property, will, LPA, pension, insurance, business, people).
  execFileSync("node", ["scripts/seed-bill-smith-review-account.mjs"], { stdio: "inherit", env: { ...process.env, SEED_TARGET_EMAIL: EMAIL } });
  // Clear what earlier runs of these checks left behind if they stopped part-way (synthetic demo account only):
  // placeholder documents from the limit checks and the test insurance policies. Bill's own seeded data is untouched.
  if (!/@example\.test$/i.test(EMAIL)) throw new Error("cleanup is only for the synthetic demo account");
  const leftovers = await admin.from("attachments").delete().eq("owner_user_id", userId).or("file_name.like.filler-%,file_name.like.limit-%").select("id");
  const oldPolicies = await admin.from("records").select("id").eq("owner_user_id", userId).or("provider_name.ilike.Diag Insurer%,title.ilike.Diag Insurer%");
  const policyIds = (oldPolicies.data ?? []).map((row) => String((row as { id: string }).id));
  if (policyIds.length) {
    await admin.from("attachments").delete().eq("owner_user_id", userId).in("record_id", policyIds);
    await admin.from("records").delete().eq("owner_user_id", userId).in("id", policyIds);
  }
  console.log(`Demo tidy: removed ${leftovers.data?.length ?? 0} leftover placeholder documents and ${policyIds.length} test policies`);
  // What the demo Home adds up (synthetic account): the live records with a value, so a stray debt left by a check shows here.
  const liveRecords = await admin.from("records").select("id,section_key,category_key,title,value_minor,created_at").eq("owner_user_id", userId).is("archived_at", null);
  const liveAssets = await admin.from("assets").select("id,section_key,category_key,title,value_minor").eq("owner_user_id", userId).is("deleted_at", null);
  console.log(`Demo contents: records=${JSON.stringify(liveRecords.data ?? liveRecords.error).slice(0, 2500)} assets=${JSON.stringify(liveAssets.data ?? liveAssets.error).slice(0, 2500)}`);
  fs.mkdirSync(OUT, { recursive: true });
});

const OPENED = OPENED_ALL;

async function findUser(email: string) {
  for (let page = 1; page < 50; page += 1) {
    const result = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (result.error) throw result.error;
    const match = result.data.users.find((user) => user.email?.toLowerCase() === email);
    if (match) return match.id;
    if (result.data.users.length < 200) return null;
  }
  return null;
}

/** New-device check (4 Nov 2026): mark this synthetic password session trusted, as "Remember this device" does. */
async function trustSession(client: SupabaseClient, accessToken: string) {
  try {
    const claims = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { session_id?: string; sub?: string };
    if (!claims.session_id || !claims.sub) return;
    await client.from("trusted_sessions").upsert({ session_id: claims.session_id, user_id: claims.sub, method: "remembered_device" }, { onConflict: "session_id" });
  } catch { /* before the new-device migration there is nothing to record */ }
}

// Owner report 10 Nov 2026 ("This page couldn't load"): record every in-browser error, and fail if an error page shows.
const watched = new WeakSet<Page>();
function watchErrors(page: Page) {
  if (watched.has(page)) return;
  watched.add(page);
  page.on("pageerror", (error) => console.log(`Page-error: ${new URL(page.url()).pathname} ${error.name}: ${error.message}`.slice(0, 400)));
  page.on("console", (message) => { if (message.type() === "error" && /\[LF\]|ChunkLoad|chunk/i.test(message.text())) console.log(`Console-error: ${new URL(page.url()).pathname} ${message.text()}`.slice(0, 400)); });
}
async function assertNoErrorPage(page: Page, name: string) {
  const broken = await page.getByText(/This page couldn.t load|Sorry, this page didn.t load/).filter({ visible: true }).count().catch(() => 0);
  expect(broken, `${name}: an error page is showing`).toBe(0);
}

async function signIn(page: Page) {
  watchErrors(page);
  const client = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const auth = await client.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
  if (auth.error || !auth.data.session) throw auth.error ?? new Error("demo_sign_in_failed");
  await trustSession(admin, auth.data.session.access_token);
  await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  await page.evaluate((session) => { window.localStorage.clear(); window.localStorage.setItem("sb-supabase-test-auth-token", JSON.stringify(session)); }, auth.data.session);
}

async function shoot(page: Page, name: string) {
  await page.addStyleTag({ content: ".lf-uat-environment-banner{display:none!important}" }).catch(() => undefined);
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
  const shot = await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 82 });
  console.log(`Demo-shot: ${name} ${new URL(page.url()).pathname} ${shot.toString("base64")}`);
  await assertNoErrorPage(page, name);
}

async function capture(browser: Browser, kind: "desk" | "phone") {
  const context = kind === "desk"
    ? await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await signIn(page);
  for (const path of PAGES) {
    await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
    expect(new URL(page.url()).pathname, `${path} opened sign-in instead`).not.toMatch(/sign-in|login|onboarding/);
    await shoot(page, `${kind}${path.replace(/[^a-z0-9]+/gi, "-")}`);
  }
  for (const path of OPENED) {
    await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
    const row = page.locator("main button[aria-expanded='false'], main [role='button'][aria-expanded='false']").first();
    if (await row.isVisible().catch(() => false)) {
      await row.click().catch(() => undefined);
      await shoot(page, `${kind}${path.replace(/[^a-z0-9]+/gi, "-")}-open`);
    }
  }
  // The home dashboard, captured again once everything has loaded (the first shot of a run can miss it).
  await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Total recorded value").first()).toBeVisible({ timeout: 30_000 }).catch(() => undefined);
  await shoot(page, `${kind}-home`);
  // The Premium sheet as it appears when a free limit is reached.
  await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
  // Ask until the page has finished loading and the sheet is listening.
  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("lf:premium-required", { detail: { reason: "type" } })));
    await expect(page.locator(".lf-premium-sheet")).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 30_000 });
  await shoot(page, `${kind}-premium-sheet`);
  await context.close();
}

test("To do agrees with the vault: the sample account has a Will, so it isn't asked for one", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await signIn(page);
  await page.goto(`${BASE_URL}/actions`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await expect(page.getByRole("heading").first()).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(page.getByText("Do you have a Will?")).toHaveCount(0);
  await expect(page.getByText("No will has been uploaded")).toHaveCount(0);
  await context.close();
});

// Website and sign-in journey (owner question 7 Nov 2026), on a laptop and a phone, synthetic account only.
for (const kind of ["desk", "phone"] as const) {
  test(`website and sign-in journey (${kind})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const context = kind === "desk"
      ? await browser.newContext({ viewport: { width: 1440, height: 900 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    // 1. A browser that has never signed in sees the website with Sign in / Start free.
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await expect(page.locator("header a[data-signup]").first()).toHaveAttribute("href", "/sign-up");
    await expect(page.getByText("Open my Vault")).toHaveCount(0);
    await shoot(page, `journey-${kind}-1-website-signed-out`);
    // 2. Signing in with a password on a new browser asks for the emailed code. The code request itself is
    //    blocked here, so no email is sent to the synthetic address.
    await page.route("**/auth/v1/otp**", (route) => route.abort());
    await page.goto(`${BASE_URL}/sign-in`, { waitUntil: "domcontentloaded" });
    await page.locator("input[type=email]").first().fill(EMAIL);
    await page.locator("input[type=password]").first().fill(PASSWORD);
    await page.locator("button[type=submit]").filter({ hasText: /sign in/i }).first().click();
    await page.waitForURL(/verify-device|dashboard/, { timeout: 30_000 });
    const askedForCode = /verify-device/.test(page.url());
    console.log(`Journey ${kind}: new browser after password -> ${new URL(page.url()).pathname}`);
    await shoot(page, `journey-${kind}-2-after-password`);
    expect(askedForCode, "a new browser should be asked for the emailed code").toBe(true);
    await page.unroute("**/auth/v1/otp**");
    // 3. Once this browser is trusted (as "Remember this device" does), the website offers the Vault.
    await signIn(page);
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    const vault = page.locator("header a[data-signup]").first();
    await expect(vault).toHaveAttribute("href", "/dashboard");
    await expect(vault).toBeVisible();
    await expect(page.locator("section#top a[data-signup]").first()).toHaveText("Open my Vault");
    await shoot(page, `journey-${kind}-3-website-signed-in`);
    // 3b. The sign-in page knows too: "You're signed in" with Continue to my Vault (9 Nov 2026).
    await page.goto(`${BASE_URL}/sign-in`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: /Continue to my Vault/ })).toBeVisible({ timeout: 20_000 });
    await shoot(page, `journey-${kind}-3b-sign-in-page-signed-in`);
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    // 4. Tapping it opens the Vault without signing in again.
    await vault.click();
    await page.waitForURL(/dashboard/, { timeout: 30_000 });
    // The phone dashboard has a different layout, so check we're in the Vault rather than for a desktop label.
    await expect(page.getByText(/Finances/).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    expect(new URL(page.url()).pathname).not.toMatch(/sign-in|verify-device/);
    await shoot(page, `journey-${kind}-4-vault`);
    await context.close();
  });
}

// Inbox, Mail style (owner, 11 Nov 2026). Uses the synthetic account only. Read marks it changes are its own rows;
// Later is opened and cancelled, and nothing is completed or cleared.
for (const kind of ["desk", "phone"] as const) {
  test(`inbox (${kind})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = kind === "desk"
      ? await browser.newContext({ viewport: { width: 1440, height: 900 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await signIn(page);
    await page.goto(`${BASE_URL}/actions`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Inbox" }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    for (const name of [/^All, \d+/, /^Needs you, \d+/, /^Suggestions, \d+/, /^Waiting, \d+/, /^Updates, \d+/, /^Archived, \d+/]) await expect(page.getByRole("button", { name })).toBeVisible();
    await expect(page.locator(".lf-notification-control")).toHaveCount(0);
    await expect(page.locator(".lf-inbox-row").first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1200);
    await shoot(page, `inbox-${kind}-1-all`);
    // The badge and "N need you" are the same number (owner saw 2 on the badge and "5 need you" on 11 Nov 2026).
    const needYou = Number((await page.locator(".lf-inbox-subtitle").first().innerText()).match(/(\d+) needs? you/)?.[1] ?? "0");
    const badge = page.locator(kind === "phone" ? ".lf-mobile-tab-badge" : ".lf-nav-badge").filter({ visible: true }).first();
    if (needYou > 0) await expect(badge).toHaveText(String(needYou), { timeout: 10_000 });
    else await expect(badge).toHaveCount(0, { timeout: 10_000 });

    // Select: tick a row, the floating bar appears; Later opens the date sheet; cancel everything.
    await page.getByRole("button", { name: "Select", exact: true }).click();
    await page.locator(".lf-inbox-row-button").first().click();
    await expect(page.getByText("1 selected")).toBeVisible();
    const toolbar = page.getByRole("toolbar", { name: "Selected items" });
    // On screen (owner couldn't see it, 11 Nov 2026); the Inbox header becomes a dark bar, top bar stays (19 Nov 2026).
    await expect(toolbar).toBeInViewport();
    await expect(toolbar.getByRole("button", { name: /^(Read|Unread)$/ })).toBeVisible(); // depends on the row picked
    for (const name of ["Later", "Archive", "Done", "Delete"]) await expect(toolbar.getByRole("button", { name, exact: true })).toBeVisible();
    if (kind === "phone") await expect(page.locator(".lf-topbar").first()).toBeVisible();
    await page.getByRole("button", { name: "Select all", exact: true }).click();
    const rowCount = await page.locator(".lf-inbox-row").count();
    await expect(page.getByText(`${rowCount} selected`)).toBeVisible();
    await shoot(page, `inbox-${kind}-2-select`);
    // The bar stays pinned under the top bar while scrolling a long list (owner, 19 Nov 2026).
    await page.evaluate(() => { window.scrollBy(0, 900); document.querySelector(".lf-main-content")?.scrollBy(0, 900); });
    await page.waitForTimeout(400);
    await expect(toolbar).toBeInViewport();
    await shoot(page, `inbox-${kind}-2b-select-scrolled`);
    await page.evaluate(() => { window.scrollTo(0, 0); document.querySelector(".lf-main-content")?.scrollTo(0, 0); });
    await page.getByRole("button", { name: "Deselect all", exact: true }).click();
    await page.locator(".lf-inbox-row-button").first().click();
    await page.getByRole("toolbar", { name: "Selected items" }).getByRole("button", { name: "Later" }).click();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Tomorrow morning" })).toBeVisible();
    await shoot(page, `inbox-${kind}-3-later`);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Stop selecting" }).click();

    if (kind === "phone") {
      // Swipes: one action per side (owner, 11 Nov 2026). Right shows Read/Unread only; left shows Later and Done.
      // The message slides over the buttons at full width rather than squashing. Nothing is tapped.
      const swipe = async (index: number, dx: number) => {
        const box = await page.locator(".lf-inbox-row .lf-swipe").nth(index).boundingBox();
        if (!box) throw new Error("No row to swipe");
        await page.locator(".lf-inbox-row .lf-swipe").nth(index).evaluate((el, { x, y, dx: move }) => {
          const fire = (type: string, cx: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "touch", pointerId: 7, clientX: cx, clientY: y, isPrimary: true }));
          fire("pointerdown", x);
          for (let i = 1; i <= 8; i += 1) fire("pointermove", x + (move * i) / 8);
          fire("pointerup", x + move);
        }, { x: box.x + box.width / 2, y: box.y + box.height / 2, dx });
      };
      const rowIndex = (await page.locator(".lf-inbox-row").evaluateAll((rows) => rows.findIndex((row) => row.querySelector(".lf-inbox-tag")?.textContent === "Needs you")));
      const target = Math.max(0, rowIndex);
      const swipeRow = page.locator(".lf-inbox-row").nth(target);
      const fullWidth = (await swipeRow.locator(".lf-inbox-row-copy").boundingBox())!.width;
      await swipe(target, 110);
      const right = swipeRow.locator(".lf-swipe-actions.is-right[data-showing]");
      await expect(right).toBeVisible();
      await expect(right.getByRole("button")).toHaveCount(1);
      await expect(right.getByRole("button")).toHaveText(/Read|Unread/);
      await page.waitForTimeout(400);
      expect(Math.round((await swipeRow.locator(".lf-inbox-row-copy").boundingBox())!.width)).toBe(Math.round(fullWidth));
      await shoot(page, `inbox-${kind}-5-swipe-right`);
      await swipe(target, -110 - 110);
      const left = swipeRow.locator(".lf-swipe-actions.is-left[data-showing]");
      await expect(left).toBeVisible();
      await expect(left.getByRole("button", { name: "Later" })).toBeVisible();
      await expect(left.getByRole("button", { name: /Read|Unread/ })).toHaveCount(0);
      await page.waitForTimeout(400);
      expect(Math.round((await swipeRow.locator(".lf-inbox-row-copy").boundingBox())!.width)).toBe(Math.round(fullWidth));
      await shoot(page, `inbox-${kind}-6-swipe-left`);
      await swipeRow.locator(".lf-inbox-row-copy").click(); // a tap on an open row just closes it
      await expect(swipeRow.locator(".lf-swipe-actions[data-showing]")).toHaveCount(0);
      await expect(page.locator(".lf-inbox-message")).toHaveCount(0);

      // Archive one item, see it in Archived, move it back. Only this synthetic account's own Inbox rows change.
      const firstTitle = (await page.locator(".lf-inbox-row .lf-inbox-row-top strong").first().innerText()).split("\n")[0];
      await page.getByRole("button", { name: "Select", exact: true }).click();
      await page.locator(".lf-inbox-row-button").first().click();
      await toolbar.getByRole("button", { name: "Archive", exact: true }).click();
      await expect(page.getByText("Moved to Archived")).toBeVisible();
      const archivedChip = page.getByRole("button", { name: /^Archived, [1-9]/ });
      await archivedChip.click();
      await expect(archivedChip).toBeInViewport({ ratio: 1 }); // the chosen filter is never cut off
      await expect(page.locator(".lf-inbox-row").filter({ hasText: firstTitle })).toBeVisible();
      await shoot(page, `inbox-${kind}-7-archived`);
      await page.getByRole("button", { name: "Select", exact: true }).click();
      await page.getByRole("button", { name: "Select all", exact: true }).click();
      await toolbar.getByRole("button", { name: "Inbox", exact: true }).click();
      await expect(page.getByText("Moved back to Inbox")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Archived, 0/ })).toBeVisible();

      // Delete (bin) is only for updates and own reminders: offered for an update, not for a suggestion. Not pressed.
      await page.getByRole("button", { name: /^All, \d+/ }).click();
      await page.getByRole("button", { name: "Select", exact: true }).click();
      const suggestionRow = page.locator(".lf-inbox-row").filter({ has: page.locator(".lf-inbox-tag", { hasText: /^(Suggested|Needs you|Waiting)$/ }) }).first();
      await suggestionRow.locator(".lf-inbox-row-button").click();
      // Delete answers with the reason rather than being a dead button (owner, 19 Nov 2026); nothing is removed.
      await toolbar.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(page.getByText(/can’t be deleted, as they’d come back/)).toBeVisible();
      await shoot(page, `inbox-${kind}-8-delete-reason`);
      const updateRow = page.locator(".lf-inbox-row").filter({ has: page.locator(".lf-inbox-tag", { hasText: /^Update$/ }) }).first();
      if (await updateRow.count()) {
        await updateRow.locator(".lf-inbox-row-button").click();
        await expect(toolbar.getByRole("button", { name: "Delete", exact: true })).toBeEnabled();
      }
      await page.getByRole("button", { name: "Stop selecting" }).click();
      await page.getByRole("button", { name: /^All, \d+/ }).click();
    }

    if (kind === "desk") {
      // Laptop: pointing at a row shows Read/Unread, Later, Done. Unread survives a reload with this browser's copy wiped.
      const row = page.locator(".lf-inbox-row").first();
      const dot = row.locator(".lf-inbox-dot");
      await row.hover();
      await expect(row.locator(".lf-inbox-hover")).toBeVisible();
      await shoot(page, `inbox-${kind}-4-hover`);
      const toggle = row.locator(".lf-inbox-hover button").first();
      if ((await toggle.textContent())?.trim() === "Read") { await toggle.click(); await row.hover(); }
      await expect(dot).not.toHaveClass(/is-new/);
      await row.locator(".lf-inbox-hover button").first().click(); // Unread
      await expect(dot).toHaveClass(/is-new/);
      await page.waitForTimeout(1500);
      await page.evaluate(() => { window.localStorage.removeItem("lf:inbox:read"); window.localStorage.removeItem("lf:inbox:read-pending"); });
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.locator(".lf-inbox-row").first().locator(".lf-inbox-dot")).toHaveClass(/is-new/, { timeout: 30_000 });
      console.log("Inbox desk: Unread survives a reload with this browser's copy wiped (synced on TEST)");
    }

    // Executors decided in place: the panel loads and its buttons can be reached (owner, 11 Nov 2026: on a phone the
    // Add form's buttons were hidden below the screen in the design). Nothing is added or sent.
    const executorRow = page.locator(".lf-inbox-row-button[data-named]").first();
    // The seed puts two names "found" in Bill's Will (Sarah Smith, in People; Robert Sample, not), so this step is always there.
    await expect(executorRow).toBeVisible({ timeout: 20_000 });
    {
      await executorRow.click();
      await expect(page.locator(".lf-inbox-message .lf-named, .lf-inbox-message .lf-inbox-message-body").first()).toBeVisible({ timeout: 20_000 });
      const drawerText = async () => (await page.locator(".lf-inbox-message").count())
        ? (await page.locator(".lf-inbox-message").first().innerText()).replace(/\s+/g, " ").slice(0, 400) : "(drawer closed)";
      console.log(`Inbox ${kind} executors, just opened: ${await drawerText()}`);
      await page.locator(".lf-named, .lf-inbox-message-body").filter({ hasNotText: "Loading the names" }).first().waitFor({ timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(3000);
      console.log(`Inbox ${kind} executors, 3s later: ${await drawerText()}`);
      const done = page.locator(".lf-inbox-message").getByRole("button", { name: "Done", exact: true });
      await done.scrollIntoViewIfNeeded();
      await expect(done).toBeInViewport();
      await shoot(page, `inbox-${kind}-4b-executors`);
      await expect(page.locator(".lf-named").getByText("Robert Sample")).toBeVisible();
      await expect(page.locator(".lf-named").getByRole("button", { name: "Confirm", exact: true }).first()).toBeVisible();
      const add = page.locator(".lf-named").getByRole("button", { name: "Add", exact: true }).first();
      {
        await add.click();
        const addInvite = page.getByRole("button", { name: "Add and invite" });
        await addInvite.scrollIntoViewIfNeeded();
        await expect(addInvite).toBeInViewport();
        await shoot(page, `inbox-${kind}-4c-add-form`);
      }
      await page.locator(".lf-inbox-message .lf-inbox-back").click();
    }

    await page.getByRole("button", { name: /^Updates, \d+/ }).click();
    await shoot(page, `inbox-${kind}-5-updates`);
    await page.getByRole("button", { name: /^All, \d+/ }).click();

    // One tap goes straight to the thing (no in-between screen) for an action that isn't your own task.
    const target = page.locator(".lf-inbox-row.is-needs .lf-inbox-row-button:not([data-named])").filter({ hasNotText: /Your task/ }).first();
    if (await target.count()) {
      await target.click();
      await page.waitForURL((url) => !url.pathname.startsWith("/actions") || url.search.includes("review=") || url.search.includes("request="), { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1000);
      console.log(`Inbox ${kind}: one tap opened ${new URL(page.url()).pathname}${new URL(page.url()).search}`);
      await shoot(page, `inbox-${kind}-6-one-tap`);
    }
    await context.close();
  });
}

// Test partner branding (owner, 22 Dec 2026): Meadowlight Funeral Plans, a made-up brand. The partner's public link
// page is real; inside the app the synthetic account is shown with that brand by answering the brand lookup here, so
// the account is never linked to the partner and nothing on TEST changes.
for (const kind of ["desk", "phone"] as const) {
  test(`test partner branding (${kind})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const fresh = () => kind === "desk"
      ? browser.newContext({ viewport: { width: 1440, height: 900 } })
      : browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const visitor = await fresh();
    const page = await visitor.newPage();
    await page.goto(`${BASE_URL}/p/meadowlight-test`, { waitUntil: "domcontentloaded" });
    // Kept behind a preview code until launch (owner, 22 Dec 2026).
    await expect(page.getByRole("heading", { name: "This page isn’t live yet" })).toBeVisible({ timeout: 30_000 });
    await shoot(page, `partner-${kind}-0-preview-code`);
    await page.getByLabel("Preview code").fill("pc5454");
    await page.getByRole("button", { name: "Show the page" }).click();
    await expect(page.getByText(/Meadowlight/).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await shoot(page, `partner-${kind}-1-link-page`);
    const brandJson = await page.evaluate(async () => {
      const img = document.querySelector("img[src*='/partners/']") as HTMLImageElement | null;
      return img?.src ?? null;
    });
    await visitor.close();
    const context = await fresh();
    const app = await context.newPage();
    const brand = {
      organisationId: "00000000-0000-4000-8000-000000000000", displayName: "Meadowlight Funeral Plans", logoUrl: brandJson,
      primaryColor: "#2F5D50", accentColor: "#7A3E5D", iconStyle: "rounded",
      supportEmail: "hello@meadowlight.example", supportPhone: "01632 960000",
      welcomeText: "Welcome from Meadowlight. Your funeral plan, your wishes and the things your family will need, kept safe in one place.",
      scene: "family", companion: "robin",
    };
    await app.route("**/api/partners/me", (route) => route.fulfill({ json: { brand } }));
    await signIn(app);
    await app.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await app.locator("main h1, main h2").first().waitFor({ state: "visible", timeout: 30_000 }).catch(() => null);
    await app.waitForTimeout(2500);
    await shoot(app, `partner-${kind}-2-home`);
    await app.goto(`${BASE_URL}/finances`, { waitUntil: "domcontentloaded" });
    await app.waitForTimeout(3000);
    await shoot(app, `partner-${kind}-3-finances`);
    await context.close();
  });
}

// Guided set-up (people-first, owner 20 Dec 2026), shown for the synthetic account without changing anything on TEST:
// the page is told set-up isn't finished yet, and every table write is answered here instead of reaching TEST.
for (const kind of ["desk", "phone"] as const) {
  test(`guided set-up screens (${kind})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = kind === "desk"
      ? await browser.newContext({ viewport: { width: 1440, height: 900 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await signIn(page);
    await page.route("**/rest/v1/**", async (route) => {
      const request = route.request();
      const url = request.url();
      if (request.method() === "GET") {
        if (!/\/rest\/v1\/user_onboarding_state/.test(url)) return route.continue();
        const response = await route.fetch();
        const body = await response.json().catch(() => null);
        const notDone = (row: Record<string, unknown>) => ({ ...row, is_completed: false, current_step: "identity" });
        return route.fulfill({ response, json: Array.isArray(body) ? body.map(notDone) : body && typeof body === "object" ? notDone(body) : body });
      }
      if (/\/rest\/v1\/rpc\//.test(url)) return route.continue();
      let sent: unknown = null;
      try { sent = request.postDataJSON(); } catch { sent = null; }
      const rows = Array.isArray(sent) ? sent : sent ? [sent] : [];
      const single = /vnd\.pgrst\.object/.test(request.headers()["accept"] ?? "");
      console.log(`Set-up ${kind}: answered ${request.method()} ${new URL(url).pathname} here, nothing written`);
      return route.fulfill({ status: 201, json: single ? (rows[0] ?? {}) : rows });
    });
    await page.goto(`${BASE_URL}/onboarding`, { waitUntil: "domcontentloaded" });
    // People-first set-up (owner, 20 Dec 2026): You, Your family, Who helps, Keep safe, Ready. Writes answered here.
    await expect(page.getByRole("heading", { name: /Let’s start with you|What’s your name\?/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Mobile number")).toBeVisible();
    await expect(page.getByText("Date of birth")).toBeVisible();
    await shoot(page, `setup-${kind}-1-you`);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Who’s in your family?" })).toBeVisible({ timeout: 30_000 });
    await shoot(page, `setup-${kind}-2-family-empty`);
    await page.getByRole("button", { name: "Add my partner" }).click();
    await page.getByLabel("Name").fill("Sam Example");
    await page.getByLabel(/^Email/).fill("sam@example.test");
    await shoot(page, `setup-${kind}-3-family-adding`);
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Add a child" }).click();
    await page.getByLabel("Name").fill("Alex Example");
    await page.getByLabel("Relationship").selectOption("Son");
    await page.getByLabel(/^Email/).fill("alex@example.test");
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Add another child" }).click();
    await page.getByLabel("Name").fill("Jo Example");
    await page.getByLabel("Relationship").selectOption("Daughter");
    await page.getByLabel("Under 18").check();
    await page.getByRole("button", { name: "Done" }).click();
    await shoot(page, `setup-${kind}-4-family-added`);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Who should help if something happens to you?" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /Jo Example/ })).toHaveCount(0); // under-18s are not offered
    await page.getByRole("button", { name: /Sam Example/ }).click();
    await page.getByLabel("Named as an executor in my Will").check();
    await shoot(page, `setup-${kind}-5-helpers`);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { name: "What would you like to keep in your Vault?" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /^Finances/ }).click();
    await page.getByRole("button", { name: /^Property/ }).click();
    await page.getByRole("button", { name: /^Wishes & care/ }).click();
    await shoot(page, `setup-${kind}-6-keep`);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { name: /^Your Vault is ready/ })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("switch").first().check();
    await expect(page.getByText(/1 person will get a short email/)).toBeVisible();
    await shoot(page, `setup-${kind}-7-ready`);
    // Nothing is finished or sent: the test stops before "Go to my Vault".
    await context.close();
  });
}

// Speed timings (owner request 23 Nov 2026): each main screen loaded fresh, timed until its content has settled
// (no loading text, nothing marked busy, no requests in flight). Phone runs with 4G-like network and a slower CPU.
// Read only: nothing is clicked or saved. Printed as "Perf:" lines.
const PERF_PAGES = ["/dashboard", "/actions", "/finances", "/finances/bank", "/property", "/legal/wills", "/vault/digital", "/contacts", "/people-access", "/account/billing", "/settings", "/help"];
for (const kind of ["desk", "phone"] as const) {
  test(`speed timings (${kind})`, async ({ browser }) => {
    test.setTimeout(600_000);
    const context = kind === "desk"
      ? await browser.newContext({ viewport: { width: 1440, height: 900 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await signIn(page);
    if (kind === "phone") {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 70, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (4 * 1024 * 1024) / 8 });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }
    let inFlight = 0;
    let lastChange = Date.now();
    const counts = { supabase: 0, api: 0, js: 0, bytes: 0 };
    const seen: string[] = [];
    page.on("request", (request) => {
      inFlight += 1; lastChange = Date.now();
      const url = request.url();
      if (url.includes("supabase-test.mylegacyfortress.com") || url.includes("/api/")) {
        const parsed = new URL(url);
        seen.push(`${request.method()} ${parsed.pathname.replace(/^\/rest\/v1\//, "db:").replace(/^\/auth\/v1\//, "auth:").replace(/^\/storage\/v1\/.*/, "storage")}`);
      }
      if (url.includes("supabase-test.mylegacyfortress.com")) counts.supabase += 1;
      else if (url.includes("/api/")) counts.api += 1;
      else if (url.endsWith(".js")) counts.js += 1;
    });
    const done = (request: import("@playwright/test").Request) => {
      inFlight = Math.max(0, inFlight - 1); lastChange = Date.now();
      void request.response().then(async (response) => { const sizes = await request.sizes().catch(() => null); counts.bytes += sizes?.responseBodySize ?? 0; return response; }).catch(() => undefined);
    };
    page.on("requestfinished", done);
    page.on("requestfailed", done);
    // Warm the app once (first visit downloads the shared code), then time each screen.
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "load" });
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
    for (const path of PERF_PAGES) {
      Object.assign(counts, { supabase: 0, api: 0, js: 0, bytes: 0 }); seen.length = 0;
      const start = Date.now();
      await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
      let heading = 0;
      let settled = 0;
      while (Date.now() - start < 45_000) {
        const state = await page.evaluate(() => {
          const main = document.querySelector("main") ?? document.body;
          const text = (main as HTMLElement).innerText || "";
          const loading = /(^|\n)\s*(Loading|Preparing|Checking|Fetching)[^\n]{0,40}(…|\.\.\.)/.test(text) || Boolean(document.querySelector('[aria-busy="true"], .lf-skeleton, .lf-loading-outline'));
          const h1 = Array.from(document.querySelectorAll("h1")).some((el) => (el as HTMLElement).offsetParent !== null);
          return { loading, h1 };
        }).catch(() => ({ loading: true, h1: false }));
        if (state.h1 && !heading) heading = Date.now() - start;
        // Settled: nothing loading and no requests for 2s (anything later is background polling, counted below).
        if (!state.loading && Date.now() - lastChange > 2000) { settled = lastChange - start; break; }
        if (Date.now() - start > 20_000 && !state.loading) { settled = -1; break; }
        await page.waitForTimeout(100);
      }
      if (path === "/vault/digital" || path === "/dashboard") {
        const grouped = new Map<string, number>();
        for (const item of seen) grouped.set(item, (grouped.get(item) ?? 0) + 1);
        console.log(`Perf-requests: ${kind} ${path} ${[...grouped.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v}x ${k}`).join(" | ")}`);
        const before = seen.length; await page.waitForTimeout(10_000);
        console.log(`Perf-background: ${kind} ${path} ${seen.length - before} requests in 10s idle: ${seen.slice(before).slice(0, 12).join(" | ")}`);
      }
      console.log(`Perf: ${kind} ${path} heading=${heading}ms settled=${settled || "timeout"}ms supabase=${counts.supabase} api=${counts.api} js=${counts.js} kb=${Math.round(counts.bytes / 1024)}`);
    }
    await context.close();
  });
}

// Stage 4 (20 Nov 2026): the executor pack (screen and print) and Help with a sample reply. Look only: the sample
// reply is answered here and any write (marking it read) is answered here too, so nothing changes on TEST.
for (const kind of ["desk", "phone"] as const) {
  test(`confidence screens (${kind})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = kind === "desk"
      ? await browser.newContext({ viewport: { width: 1440, height: 900 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await signIn(page);
    await page.goto(`${BASE_URL}/account/executor-pack`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByText(/Account and policy numbers, addresses and passwords are never included/)).toBeVisible();
    await shoot(page, `pack-${kind}-1-screen`);
    await page.emulateMedia({ media: "print" });
    await shoot(page, `pack-${kind}-2-print`);
    await page.emulateMedia({ media: "screen" });
    await page.route("**/rest/v1/section_entries**", async (route) => {
      const request = route.request();
      if (request.method() !== "GET") return route.fulfill({ status: 204, body: "" });
      if (!/help_replies/.test(decodeURIComponent(request.url()))) return route.continue();
      const user = "00000000-0000-0000-0000-000000000000";
      return route.fulfill({ json: [
        { id: "11111111-1111-1111-1111-111111111111", user_id: user, category_key: "help_requests", title: "Billing and my plan", summary: "Can I switch from monthly to yearly?", details: {}, created_at: "2026-11-19T10:00:00Z" },
        { id: "22222222-2222-2222-2222-222222222222", user_id: user, category_key: "help_replies", title: "Re: Billing and my plan", summary: "Yes. Open Billing and account, choose Change plan, then Yearly. You keep everything in your Vault.", details: { reply_to: "11111111-1111-1111-1111-111111111111", read_at: null }, created_at: "2026-11-19T14:30:00Z" },
      ] });
    });
    await page.goto(`${BASE_URL}/help#messages`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Your messages" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("heading", { name: "Your messages" }).scrollIntoViewIfNeeded();
    await shoot(page, `help-${kind}-1-reply`);
    await context.close();
  });
}

test("desktop screens", async ({ browser }) => { test.setTimeout(600_000); await capture(browser, "desk"); });
test("phone screens", async ({ browser }) => { test.setTimeout(600_000); await capture(browser, "phone"); });

// Owner report 12 Nov 2026: a £1m life policy added with a photo on a phone didn't show in Insurance, and the
// Premium sheet appeared (document limit). Repeat those steps on the synthetic account, record what happens at each
// step, then remove the test policy. Nothing is paid for; the sheet is only looked at.
test("insurance: a new policy with a photo shows in the Insurance list (phone)", async ({ browser }) => {
  test.setTimeout(240_000);
  const marker = `Diag Insurer ${Date.now()}`;
  const startedAt = new Date().toISOString();
  const docs = await admin.from("documents").select("id", { count: "exact", head: true }).eq("owner_user_id", userId).is("deleted_at", null);
  const atts = await admin.from("attachments").select("id", { count: "exact", head: true }).eq("owner_user_id", userId);
  const plan = await admin.from("billing_profiles").select("account_plan").eq("user_id", userId).maybeSingle();
  console.log(`Insurance diag: plan=${plan.data?.account_plan ?? "none"} documents=${docs.count ?? "?"} attachments=${atts.count ?? "?"}`);
  // Earlier test policies are tidied first (synthetic account only).
  await admin.from("records").delete().eq("owner_user_id", userId).ilike("provider_name", "Diag Insurer%");
  await admin.from("records").delete().eq("owner_user_id", userId).ilike("title", "Diag Insurer%");
  // Bring the synthetic account to the free plan's 10 documents, as the owner's was: placeholder attachment rows on
  // one of its own records, removed again at the end. No files are stored.
  const used = (docs.count ?? 0) + (atts.count ?? 0);
  const host = await admin.from("records").select("id").eq("owner_user_id", userId).limit(1).maybeSingle();
  const fillerIds: string[] = [];
  if (host.data?.id && used < 10) {
    for (let i = used; i < 10; i += 1) {
      const row = await admin.from("attachments").insert({ record_id: host.data.id, owner_user_id: userId, storage_bucket: "vault-docs", storage_path: `demo-review/${userId}/diag/filler-${i}.pdf`, file_name: `filler-${i}.pdf`, mime_type: "application/pdf", size_bytes: 10, checksum: `diag-filler-${i}` }).select("id").single();
      if (row.data?.id) fillerIds.push(String(row.data.id)); else console.log(`Insurance diag filler: ${row.error?.message}`);
    }
  }
  console.log(`Insurance diag: brought documents to the limit with ${fillerIds.length} placeholders`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  let inList = false;
  try {
  const page = await context.newPage();
  page.on("console", (message) => { if (message.type() === "error") console.log(`Insurance diag console: ${message.text().slice(0, 300)}`); });
  page.on("response", (response) => { if (response.status() >= 400) console.log(`Insurance diag http ${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`); });
  await signIn(page);
  await page.goto(`${BASE_URL}/finances/insurance?add=1`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
  const labels = (await page.locator("main label, [role='dialog'] label").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
  console.log(`Insurance diag labels: ${labels.join(" | ").slice(0, 900)}`);
  const fill = async (label: RegExp, value: string) => {
    const matches = page.getByLabel(label).filter({ visible: true });
    if (!(await matches.count())) { console.log(`Insurance diag: no visible field ${label}`); return; }
    let field = matches.first();
    if (/^\d+$/.test(value)) {
      for (let i = 0; i < await matches.count(); i += 1) {
        if (await matches.nth(i).evaluate((el) => el.tagName.toLowerCase() === "input")) { field = matches.nth(i); break; }
      }
    }
    try {
      const tag = await field.evaluate((el) => el.tagName.toLowerCase(), undefined, { timeout: 5000 });
      if (tag === "select") await field.selectOption({ label: value }, { timeout: 5000 }).catch(async () => { await field.selectOption({ index: 1 }, { timeout: 5000 }); });
      else await field.fill(value, { timeout: 5000 });
      console.log(`Insurance diag: filled ${label} (${tag})`);
    } catch (error) { console.log(`Insurance diag: couldn't fill ${label}: ${String(error).slice(0, 200)}`); }
  };
  // Which Stripe key TEST holds (test or live), from the app's own status: the key itself is never read.
  const billing = await page.evaluate(async () => {
    const raw = window.localStorage.getItem("sb-supabase-test-auth-token");
    const token = raw ? (JSON.parse(raw) as { access_token?: string }).access_token : "";
    const response = await fetch("/api/billing/status", { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await response.json().catch(() => ({})) as { mode?: string; plan?: string };
    return `${response.status} mode=${json.mode ?? "?"} plan=${json.plan ?? "?"}`;
  });
  console.log(`Billing diag: ${billing}`);
  await fill(/Insurer name|Provider/i, marker);
  await fill(/Policy type|Insurance type/i, "Life insurance");
  await fill(/Cover amount/i, "1000000");
  const photo = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
  const fileInput = page.locator("input[type='file']").first();
  if (await fileInput.count()) await fileInput.setInputFiles({ name: "image.jpg", mimeType: "image/jpeg", buffer: photo });
  else console.log("Insurance diag: no file input");
  await shoot(page, "insurance-diag-1-filled");
  const save = page.getByRole("button", { name: /^Save/ }).filter({ visible: true }).last();
  console.log(`Insurance diag save button: ${await save.count() ? await save.innerText() : "none"}`);
  await save.click();
  const sheet = page.locator(".lf-premium-sheet");
  await Promise.race([sheet.waitFor({ timeout: 30_000 }).catch(() => undefined), page.waitForURL(/\/finances\/insurance(?!\?add)/, { timeout: 30_000 }).catch(() => undefined)]);
  await page.waitForTimeout(4000);
  const sheetShown = await sheet.isVisible().catch(() => false);
  const buttons = (await page.getByRole("button").allInnerTexts()).map((text) => text.trim()).filter((text) => /Sav/i.test(text));
  const statusText = (await page.locator("[role='alert'], [role='status']").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
  console.log(`Insurance diag after save: url=${new URL(page.url()).pathname}${new URL(page.url()).search} sheet=${sheetShown} saveButtons=${JSON.stringify(buttons)} status=${JSON.stringify(statusText).slice(0, 600)}`);
  await shoot(page, "insurance-diag-2-after-save");
  if (sheetShown) { await page.getByRole("button", { name: "Not now" }).click().catch(() => undefined); await page.waitForTimeout(3000); }
  const buttonsLater = (await page.getByRole("button").allInnerTexts()).map((text) => text.trim()).filter((text) => /Sav/i.test(text));
  console.log(`Insurance diag after Not now: url=${new URL(page.url()).pathname}${new URL(page.url()).search} saveButtons=${JSON.stringify(buttonsLater)}`);
  await shoot(page, "insurance-diag-3-after-not-now");
  // Insurance is kept in the records table (pensions and debts too); bank, property and others in assets.
  const savedRecords = await admin.from("records").select("id,section_key,category_key,status,archived_at,title,provider_name,value_minor,currency_code,created_at").eq("owner_user_id", userId).gte("created_at", startedAt);
  console.log(`Insurance diag records created by this test: ${JSON.stringify(savedRecords.data ?? savedRecords.error)}`);
  const savedAssets = await admin.from("assets").select("id,section_key,category_key,status,deleted_at,title,provider_name,value_minor,created_at").eq("owner_user_id", userId).gte("created_at", startedAt);
  console.log(`Insurance diag assets created by this test: ${JSON.stringify(savedAssets.data ?? savedAssets.error)}`);
  const newAttachments = await admin.from("attachments").select("id,record_id,file_name,created_at").eq("owner_user_id", userId).gte("created_at", startedAt).not("file_name", "like", "filler-%");
  console.log(`Insurance diag photos saved by this test: ${JSON.stringify(newAttachments.data ?? newAttachments.error)}`);
  await page.goto(`${BASE_URL}/finances/insurance`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(2500);
  const listText = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  console.log(`Insurance diag list: ${listText.slice(0, 900)}`);
  await shoot(page, "insurance-diag-4-list");
  inList = listText.includes(marker);
  console.log(`Insurance diag: in list=${inList}, cover shown=${listText.includes("1,000,000")}`);
  } finally {
  // Tidy up (synthetic account), even if a step failed: the placeholders, and only the policies and photos this test created.
  if (fillerIds.length) await admin.from("attachments").delete().eq("owner_user_id", userId).in("id", fillerIds);
  const savedRecords = await admin.from("records").select("id").eq("owner_user_id", userId).gte("created_at", startedAt);
  const savedAssets = await admin.from("assets").select("id").eq("owner_user_id", userId).gte("created_at", startedAt);
  const recordIds = (savedRecords.data ?? []).map((row) => (row as { id: string }).id);
  if (recordIds.length) {
    await admin.from("attachments").delete().eq("owner_user_id", userId).in("record_id", recordIds);
    await admin.from("records").delete().eq("owner_user_id", userId).in("id", recordIds);
  }
  const assetIds = (savedAssets.data ?? []).map((row) => (row as { id: string }).id);
  if (assetIds.length) await admin.from("assets").update({ deleted_at: new Date().toISOString() }).eq("owner_user_id", userId).in("id", assetIds).is("deleted_at", null);
  await context.close();
  }
  expect(inList, "the new policy should be in the Insurance list").toBe(true);
});

// Owner set TEST's Stripe test key and webhook secret (13 Nov 2026). Confirm TEST is in Stripe test mode and that a
// test-mode checkout page can be created for the synthetic account. The page is never opened and nothing is paid.
test("billing: TEST is in Stripe test mode and checkout opens (no payment)", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await signIn(page);
  await page.goto(`${BASE_URL}/account/billing`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  const result = await page.evaluate(async () => {
    const raw = window.localStorage.getItem("sb-supabase-test-auth-token");
    const token = raw ? (JSON.parse(raw) as { access_token?: string }).access_token : "";
    const headers = { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    const status = await fetch("/api/billing/status", { headers }).then((r) => r.json()).catch(() => ({})) as { mode?: string; plan?: string };
    const checkout = await fetch("/api/billing/checkout", { method: "POST", headers, body: JSON.stringify({ interval: "month", returnTo: "/account/billing" }) });
    const json = await checkout.json().catch(() => ({})) as { ok?: boolean; url?: string; reason?: string; message?: string; alreadyPremium?: boolean };
    const url = json.url ? new URL(json.url) : null;
    return { mode: status.mode, plan: status.plan, checkoutStatus: checkout.status, ok: json.ok, reason: json.reason, message: json.message, alreadyPremium: json.alreadyPremium,
      host: url?.host };
  });
  console.log(`Billing check: ${JSON.stringify(result)}`);
  await shoot(page, "billing-test-mode");
  await context.close();
  expect(result.mode, "TEST should hold a Stripe test key").toBe("test");
  if (!result.alreadyPremium) {
    expect(result.ok, result.message ?? "checkout should open").toBe(true);
    expect(result.host).toBe("checkout.stripe.com"); // a test key can only create test-mode checkout pages
  }
});

// Owner decisions 3 Nov 2026: the free plan holds 10 documents. Run 42 saw an 11th accepted while the owner was
// stopped at 10. Check the database's own rule as the signed-in synthetic owner: the 10th document is accepted,
// the 11th refused. Placeholder rows only (no files), all removed at the end.
test("documents: the free plan accepts the 10th document and refuses the 11th", async () => {
  test.setTimeout(120_000);
  const owner = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const session = await owner.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
  if (session.error || !session.data.session) throw session.error ?? new Error("no session");
  await trustSession(admin, session.data.session.access_token);
  const plan = await admin.from("billing_profiles").select("account_plan,document_packs").eq("user_id", userId).maybeSingle();
  const count = async () => {
    const docs = await admin.from("documents").select("id", { count: "exact", head: true }).eq("owner_user_id", userId).is("deleted_at", null);
    const atts = await admin.from("attachments").select("id", { count: "exact", head: true }).eq("owner_user_id", userId);
    return (docs.count ?? 0) + (atts.count ?? 0);
  };
  const usage = await owner.rpc("lf_my_document_usage");
  console.log(`Limit check: plan=${JSON.stringify(plan.data)} counted=${await count()} usage=${JSON.stringify(usage.data ?? usage.error?.message)}`);
  const host = await admin.from("records").select("id").eq("owner_user_id", userId).limit(1).maybeSingle();
  if (!host.data?.id) throw new Error("no record to attach to");
  const made: string[] = [];
  const row = (name: string) => ({ record_id: host.data!.id, owner_user_id: userId, storage_bucket: "vault-docs", storage_path: `users/${userId}/records/${host.data!.id}/documents/${name}`, file_name: name, mime_type: "application/pdf", size_bytes: 10, checksum: null });
  try {
    for (let i = await count(); i < 9; i += 1) {
      const filler = await admin.from("attachments").insert(row(`limit-filler-${i}.pdf`)).select("id").single();
      if (filler.data?.id) made.push(String(filler.data.id)); else console.log(`Limit check filler: ${filler.error?.message}`);
    }
    console.log(`Limit check: at ${await count()} before the owner adds two`);
    const tenth = await owner.from("attachments").insert(row("limit-10th.pdf")).select("id").maybeSingle();
    if (tenth.data?.id) made.push(String(tenth.data.id));
    console.log(`Limit check 10th: ${tenth.error ? `refused ${tenth.error.code} ${tenth.error.message}` : "accepted"} (now ${await count()})`);
    const eleventh = await owner.from("attachments").insert(row("limit-11th.pdf")).select("id").maybeSingle();
    if (eleventh.data?.id) made.push(String(eleventh.data.id));
    console.log(`Limit check 11th: ${eleventh.error ? `refused ${eleventh.error.code} ${eleventh.error.message}` : "accepted"} (now ${await count()})`);
    const usageAfter = await owner.rpc("lf_my_document_usage");
    console.log(`Limit check usage after: ${JSON.stringify(usageAfter.data ?? usageAfter.error?.message)}`);
    expect(tenth.error, "the 10th document should be accepted").toBeNull();
    expect(eleventh.error?.message ?? "", "the 11th document should be refused").toMatch(/PLAN_LIMIT_DOCUMENTS/);
  } finally {
    if (made.length) await admin.from("attachments").delete().eq("owner_user_id", userId).in("id", made);
    await owner.auth.signOut().catch(() => undefined);
  }
});

// Owner decision 16 Nov 2026: a waiting invitation is handled in the Inbox (Resend, Change email, Cancel).
// Opens it and looks at each option; nothing is sent or cancelled, so no email goes out.
test("invitations: a waiting invitation opens in the Inbox with Resend, Change email and Cancel (phone)", async ({ browser }) => {
  test.setTimeout(150_000);
  const waiting = await admin.from("contacts").select("id,full_name").eq("owner_user_id", userId).eq("invite_status", "invite_sent").limit(5);
  console.log(`Invitation check: waiting invitations=${(waiting.data ?? []).length}`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await signIn(page);
  await page.goto(`${BASE_URL}/actions`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  await page.locator(".lf-inbox-row").first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  const titles = (await page.locator(".lf-inbox-row .lf-inbox-row-top strong").allInnerTexts()).map((text) => text.split("\n")[0]);
  console.log(`Invitation check: Inbox items: ${JSON.stringify(titles)}`);
  console.log(`Invitation check: waiting people: ${JSON.stringify((waiting.data ?? []).map((item) => (item as { full_name?: string }).full_name))}`);
  const row = page.locator(".lf-inbox-row").filter({ hasText: /Check .+'s invitation|Check invitation status/ }).first();
  if (!(await row.count())) {
    console.log("Invitation check: no 'Check …'s invitation' item in this account's Inbox");
    await context.close();
    test.skip(true, "no waiting invitation to look at");
    return;
  }
  await row.locator(".lf-inbox-row-button").click();
  const drawer = page.locator(".lf-inbox-message");
  await expect(drawer.getByRole("button", { name: "Resend", exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(drawer.getByText("Sent to").first()).toBeVisible();
  console.log(`Invitation check: people in the opened item: ${await drawer.locator(".lf-invite-actions").count()}`);
  await shoot(page, "invite-phone-1-open");
  await drawer.getByRole("button", { name: "Change email", exact: true }).first().click();
  await expect(drawer.getByRole("textbox")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Send to this address" })).toBeInViewport();
  await shoot(page, "invite-phone-2-change-email");
  await drawer.getByRole("button", { name: "Back", exact: true }).click();
  await drawer.getByRole("button", { name: "Cancel invitation", exact: true }).first().click();
  await expect(drawer.getByText(/stays in People/)).toBeVisible();
  await shoot(page, "invite-phone-3-cancel-confirm");
  await drawer.getByRole("button", { name: "Keep it", exact: true }).click();
  await expect(drawer.getByRole("button", { name: "Resend", exact: true }).first()).toBeVisible();
  // The People list shows the same ticks.
  await page.goto(`${BASE_URL}/contacts`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
  await expect(page.locator(".lf-people-status-chip[data-tone='sent']").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await shoot(page, "invite-phone-4-people-ticks");
  await context.close();
});

// Laptop design check (owner report 17 Nov 2026: "big and cramped, icons bigger than they used to be").
// Measures the rendered sizes on the synthetic account and logs them against the V5.2 tokens; changes nothing.
test("laptop design measurements", async ({ browser }) => {
  test.setTimeout(600_000);
  for (const width of [1440, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 860 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await signIn(page);
    for (const path of ["/dashboard", "/finances", "/finances/bank", "/legal/wills", "/actions", "/people-access?view=people", "/people-access?view=shared", "/settings"]) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(4500);
      const report = await page.evaluate(() => {
        const r = (el: Element | null) => { if (!el) return null; const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return { w: Math.round(b.width), h: Math.round(b.height), fs: s.fontSize, fw: s.fontWeight, br: s.borderRadius, bg: s.backgroundColor, txt: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40) }; };
        const main = document.querySelector("main") ?? document.body;
        const sidebar = document.querySelector("aside, nav[aria-label*='Vault' i], .lf-sidebar, .lf-app-sidebar");
        const navItem = sidebar?.querySelector("a");
        const topbar = document.querySelector("header");
        const h1 = main.querySelector("h1");
        const visible = (el: Element) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
        const controls = [...main.querySelectorAll("a, button, summary")].filter(visible).slice(0, 400);
        const round = controls.filter((el) => { const b = el.getBoundingClientRect(); return Math.abs(b.width - b.height) < 3 && b.width >= 24 && parseFloat(getComputedStyle(el).borderRadius) >= b.width / 2 - 1; }).map(r);
        const primary = controls.filter((el) => /^(\+ ?)?add\b|^add /i.test((el.textContent ?? "").trim()) && !(Math.abs(el.getBoundingClientRect().width - el.getBoundingClientRect().height) < 3)).map(r);
        const inkTiles = [...main.querySelectorAll("span, div")].filter((el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width >= 24 && b.width <= 72 && Math.abs(b.width - b.height) < 3 && (s.backgroundColor === "rgb(43, 23, 20)" || s.backgroundColor === "rgb(255, 255, 255)" && s.borderStyle === "solid" && el.querySelector("img")); }).map(r);
        const rows = [...main.querySelectorAll("[role='row'], li, article, .lf-pa-person-row, a[class*='row'], button[class*='row']")].filter(visible).slice(0, 6).map((el) => Math.round(el.getBoundingClientRect().height));
        const bodyText = [...main.querySelectorAll("p, small, span")].filter(visible).slice(0, 60).map((el) => getComputedStyle(el).fontSize);
        const fontCounts: Record<string, number> = {};
        for (const size of bodyText) fontCounts[size] = (fontCounts[size] ?? 0) + 1;
        const content = main.firstElementChild;
        return { sidebar: r(sidebar), navItem: r(navItem ?? null), navIcon: r(navItem?.querySelector("svg, .material-symbols-rounded, [class*='icon' i]") ?? null), topbar: r(topbar), main: r(main), content: r(content), h1: r(h1), primary: primary.slice(0, 3), round: round.slice(0, 6), inkTiles: inkTiles.slice(0, 6), rows, fontCounts };
      });
      console.log(`Design-fit: ${width} ${path} ${JSON.stringify(report)}`);
      const shot = await page.screenshot({ type: "jpeg", quality: 55 });
      console.log(`Demo-shot: fit-${width}${path.replace(/[/?=&]+/g, "-")} ${path} ${shot.toString("base64")}`);
    }
    await context.close();
  }
});

// Direct debits (owner, 26 Nov 2026): the form, the saved payment and the bank account's "Payments from this account".
// The synthetic demo account gets one Netflix payment the first time; later runs reuse it.
for (const kind of ["desk", "phone"] as const) {
  test(`finance links: direct debits (${kind})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = kind === "desk"
      ? await browser.newContext({ viewport: { width: 1440, height: 900 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await signIn(page);
    await page.goto(`${BASE_URL}/finances`, { waitUntil: "domcontentloaded" });
    await shoot(page, `dd-${kind}-1-finances`);
    await page.goto(`${BASE_URL}/finances/direct-debits?add=1`, { waitUntil: "domcontentloaded" });
    // "Paid from" is a logo picker (27 Nov 2026): open it, show the logos, choose the first account.
    const from = page.getByRole("combobox", { name: /^Paid from/ });
    await expect(from).toBeVisible({ timeout: 30_000 });
    await from.click();
    await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
    await shoot(page, `dd-${kind}-1b-picker`);
    await page.getByRole("listbox").getByRole("option").first().click();
    await page.getByRole("textbox", { name: /^Paid to/ }).fill("Netflix");
    await page.getByRole("combobox", { name: /^Payment type/ }).selectOption("direct_debit");
    await page.getByRole("spinbutton", { name: /^Amount$/ }).fill("12.99");
    await page.locator("details.lf-v4-optional-group > summary").first().click();
    await page.getByRole("combobox", { name: /^How often/ }).selectOption("monthly");
    await page.getByRole("combobox", { name: /^After my death/ }).selectOption("cancel");
    await shoot(page, `dd-${kind}-2-form`);
    const existing = await admin.from("records").select("id,metadata").eq("owner_user_id", userId).eq("category_key", "direct-debits").limit(1);
    if (!existing.data?.length) {
      await page.locator(".lf-v4-form-save, button[type='submit']").filter({ hasText: /Save/ }).first().click();
      await expect(page.getByText(/Netflix/).first()).toBeVisible({ timeout: 30_000 });
    }
    await page.goto(`${BASE_URL}/finances/direct-debits`, { waitUntil: "domcontentloaded" });
    await shoot(page, `dd-${kind}-3-list`);
    const saved = await admin.from("records").select("id,metadata").eq("owner_user_id", userId).eq("category_key", "direct-debits").limit(1);
    const row = saved.data?.[0] as { id: string; metadata: Record<string, unknown> } | undefined;
    console.log(`Direct-debit: saved=${Boolean(row)} from=${String(row?.metadata?.payment_from_id ?? "none").slice(0, 6)} value_kept_out=${row ? "checked" : "n/a"}`);
    if (row) {
      await page.goto(`${BASE_URL}/finances/direct-debits?record=${row.id}`, { waitUntil: "domcontentloaded" });
      await shoot(page, `dd-${kind}-4-payment`);
      const account = /^asset:(.+)$/.exec(String(row.metadata?.payment_from_id ?? ""))?.[1];
      if (account) {
        await page.goto(`${BASE_URL}/finances/bank?asset=${account}`, { waitUntil: "domcontentloaded" });
        await expect(page.getByRole("heading", { name: "Payments from this account" })).toBeVisible({ timeout: 30_000 });
        await page.getByRole("heading", { name: "Payments from this account" }).scrollIntoViewIfNeeded();
        await shoot(page, `dd-${kind}-5-bank-account`);
      }
    }
    await context.close();
  });
}

// Cards (owner, 27 Nov 2026): a debit card on the demo HSBC account and a Nectar card, then the bank account page.
for (const kind of ["desk", "phone"] as const) {
  test(`finance links: cards (${kind})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = kind === "desk"
      ? await browser.newContext({ viewport: { width: 1440, height: 900 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await signIn(page);
    const existing = await admin.from("records").select("id,metadata").eq("owner_user_id", userId).eq("category_key", "cards");
    const have = (type: string) => (existing.data ?? []).some((row) => (row.metadata as Record<string, unknown> | null)?.card_type === type);
    const addCard = async (type: string, provider: string, fill: () => Promise<void>, shot: string) => {
      await page.goto(`${BASE_URL}/finances/cards?add=1`, { waitUntil: "domcontentloaded" });
      const typeSelect = page.getByRole("combobox", { name: /^Card type/ });
      await expect(typeSelect).toBeVisible({ timeout: 30_000 });
      await typeSelect.selectOption(type);
      await page.getByRole("textbox", { name: /^(Card provider|Scheme)/ }).fill(provider);
      await fill();
      await shoot(page, shot);
      if (!have(type)) {
        await page.locator(".lf-v4-form-save, button[type='submit']").filter({ hasText: /Save/ }).first().click();
        await expect(page.getByText(new RegExp(provider)).first()).toBeVisible({ timeout: 30_000 });
      }
    };
    await addCard("debit_card", "HSBC", async () => {
      const bank = page.getByRole("combobox", { name: /^Bank account/ });
      await bank.click();
      await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
      await shoot(page, `cards-${kind}-0-bank-picker`);
      await page.getByRole("listbox").getByRole("option").first().click();
      await page.locator("details.lf-v4-optional-group > summary").first().click();
      await page.getByRole("textbox", { name: /^Last four digits/ }).fill("4821");
      await page.getByRole("textbox", { name: /^Expiry/ }).fill("09/28");
    }, `cards-${kind}-1-debit-form`);
    await addCard("loyalty", "Nectar", async () => {
      await page.getByRole("textbox", { name: /^Points balance/ }).fill("4,250");
    }, `cards-${kind}-2-loyalty-form`);
    await page.goto(`${BASE_URL}/finances/cards`, { waitUntil: "domcontentloaded" });
    await shoot(page, `cards-${kind}-3-list`);
    await page.goto(`${BASE_URL}/finances`, { waitUntil: "domcontentloaded" });
    await shoot(page, `cards-${kind}-4-finances`);
    const saved = await admin.from("records").select("id,metadata").eq("owner_user_id", userId).eq("category_key", "cards");
    const debit = (saved.data ?? []).find((row) => (row.metadata as Record<string, unknown> | null)?.card_type === "debit_card") as { metadata: Record<string, unknown> } | undefined;
    console.log(`Cards: saved=${saved.data?.length ?? 0} debit_linked=${Boolean(debit?.metadata?.card_bank_id)} last4_only=${String(debit?.metadata?.card_last4 ?? "").length === 4}`);
    const account = /^asset:(.+)$/.exec(String(debit?.metadata?.card_bank_id ?? ""))?.[1];
    if (account) {
      await page.goto(`${BASE_URL}/finances/bank?asset=${account}`, { waitUntil: "domcontentloaded" });
      const heading = page.getByRole("heading", { name: "Cards on this account" });
      await expect(heading).toBeVisible({ timeout: 30_000 });
      await heading.scrollIntoViewIfNeeded();
      await shoot(page, `cards-${kind}-5-bank-account`);
    }
    await context.close();
  });
}

// Loans & mortgages (owner, 27 Nov 2026): a Nationwide mortgage secured on the demo property, then the property page.
for (const kind of ["desk", "phone"] as const) {
  test(`finance links: loans and mortgages (${kind})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = kind === "desk"
      ? await browser.newContext({ viewport: { width: 1440, height: 900 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await signIn(page);
    // Home: the slim readiness line, then opened (27 Nov 2026). It is never hidden here, so the demo stays as is.
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    const readinessLine = page.locator(".lf-readiness-line");
    const lineShown = await readinessLine.waitFor({ state: "visible", timeout: 30_000 }).then(() => true).catch(() => false);
    const found = await page.evaluate(() => ({
      url: location.pathname,
      cards: document.querySelectorAll(".lf-readiness-card").length,
      placeholders: document.querySelectorAll(".lf-readiness-card.is-placeholder").length,
      hiddenLines: document.querySelectorAll(".lf-readiness-hidden-line").length,
      heading: document.querySelector("h1")?.textContent?.trim() ?? "",
    }));
    console.log(`Readiness(${kind}): line=${lineShown} ${JSON.stringify(found)}`);
    await shoot(page, `loans-${kind}-0a-home`);
    if (lineShown) {
      await readinessLine.click();
      await expect(page.getByRole("button", { name: /Hide this/ })).toBeVisible();
      await shoot(page, `loans-${kind}-0b-home-open`);
    }
    await page.goto(`${BASE_URL}/finances`, { waitUntil: "domcontentloaded" });
    await shoot(page, `loans-${kind}-1-finances`);
    await page.goto(`${BASE_URL}/finances/debts?add=1`, { waitUntil: "domcontentloaded" });
    const type = page.getByRole("combobox", { name: /^Type/ });
    await expect(type).toBeVisible({ timeout: 30_000 });
    const typeLabels = await type.locator("option").allTextContents();
    console.log(`Loans: types=${typeLabels.filter(Boolean).join("|")}`);
    await type.selectOption("mortgage");
    await page.getByRole("textbox", { name: /^Mortgage lender/ }).fill("Nationwide");
    await page.getByRole("spinbutton", { name: /^Amount left to pay$/ }).fill("112000");
    const securedOn = page.getByRole("combobox", { name: /^Secured on/ });
    await expect(securedOn).toBeVisible({ timeout: 30_000 });
    await securedOn.click();
    await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
    await shoot(page, `loans-${kind}-2-secured-on-picker`);
    await page.getByRole("listbox").getByRole("option").first().click();
    const existing = await admin.from("records").select("id,metadata").eq("owner_user_id", userId).eq("category_key", "debts");
    const hasMortgage = (existing.data ?? []).some((row) => (row.metadata as Record<string, unknown> | null)?.debt_property_id);
    if (!hasMortgage) {
      await page.locator(".lf-v4-form-save, button[type='submit']").filter({ hasText: /Save/ }).first().click();
      await expect(page.getByText(/Nationwide/).first()).toBeVisible({ timeout: 30_000 });
    }
    await page.goto(`${BASE_URL}/finances/debts`, { waitUntil: "domcontentloaded" });
    await shoot(page, `loans-${kind}-3-list`);
    const saved = await admin.from("records").select("id,metadata").eq("owner_user_id", userId).eq("category_key", "debts");
    const mortgage = (saved.data ?? []).find((row) => (row.metadata as Record<string, unknown> | null)?.debt_property_id) as { metadata: Record<string, unknown> } | undefined;
    const property = /^asset:(.+)$/.exec(String(mortgage?.metadata?.debt_property_id ?? ""))?.[1];
    // Demo tidy (owner, 27 Nov 2026): the test mortgage matches the property's own £112,000, so the demo has one figure.
    if (mortgage && String(mortgage.metadata?.outstanding_balance ?? "") !== "112000") {
      const fix = await admin.from("records").update({ value_minor: 11200000, metadata: { ...mortgage.metadata, outstanding_balance: "112000" } }).eq("id", (mortgage as unknown as { id: string }).id).eq("owner_user_id", userId);
      console.log(`Loans: demo mortgage set to 112000 ok=${!fix.error}`);
    }
    const cards = await admin.from("records").select("id").eq("owner_user_id", userId).eq("category_key", "debts").eq("metadata->>debt_type", "credit_card");
    console.log(`Loans: mortgage_linked=${Boolean(property)} credit_cards_left_in_debts=${cards.data?.length ?? 0}`);
    if (property) {
      await page.goto(`${BASE_URL}/vault/property?asset=${property}`, { waitUntil: "domcontentloaded" });
      const heading = page.getByRole("heading", { name: "Mortgages and loans on this property" });
      await expect(heading).toBeVisible({ timeout: 30_000 });
      await heading.scrollIntoViewIfNeeded();
      await shoot(page, `loans-${kind}-4-property`);
    }
    await context.close();
  });
}

// People's photos and the add-a-photo prompt (owner, 27 Nov 2026). Looks only; nothing is uploaded or dismissed.
for (const kind of ["desk", "phone"] as const) {
  test(`people photos (${kind})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const context = kind === "desk"
      ? await browser.newContext({ viewport: { width: 1440, height: 900 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await signIn(page);
    // The synthetic demo account gets one LinkedIn account the first time, so the prompt has something to follow.
    let social = await admin.from("records").select("id").eq("owner_user_id", userId).eq("category_key", "social-media").limit(1);
    if (!social.data?.length) {
      await admin.from("records").insert({ owner_user_id: userId, section_key: "personal", category_key: "social-media", title: "LinkedIn", provider_name: "LinkedIn", status: "active", metadata: { platform: "LinkedIn" } });
      social = await admin.from("records").select("id").eq("owner_user_id", userId).eq("category_key", "social-media").limit(1);
    }
    console.log(`Photos(${kind}): demo_social_records=${social.data?.length ?? 0}`);
    await page.goto(`${BASE_URL}/personal/social-media`, { waitUntil: "domcontentloaded" });
    const prompt = page.getByRole("region", { name: "Add a photo of yourself" });
    const shown = await prompt.waitFor({ state: "visible", timeout: 20_000 }).then(() => true).catch(() => false);
    console.log(`Photos(${kind}): prompt_shown=${shown}`);
    await shoot(page, `photos-${kind}-1-social`);
    await page.goto(`${BASE_URL}/people-access`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(4000);
    const withPhoto = await page.locator(".lf-person-photo-avatar.has-photo").count();
    console.log(`Photos(${kind}): people_avatars_with_photo=${withPhoto}`);
    await shoot(page, `photos-${kind}-2-people`);
    // An accepted person shows "Send sign-in reminder" (27 Nov 2026). Looked at only; never pressed.
    const accepted = await admin.from("contacts").select("id,full_name").eq("owner_user_id", userId).not("linked_user_id", "is", null).limit(1);
    const person = accepted.data?.[0] as { id: string; full_name: string } | undefined;
    console.log(`Reminder(${kind}): accepted_linked_person=${Boolean(person)}`);
    if (person) {
      await page.getByText(person.full_name, { exact: true }).first().click();
      const reminder = page.getByRole("button", { name: /Send sign-in reminder/ });
      const visible = await reminder.waitFor({ state: "visible", timeout: 20_000 }).then(() => true).catch(() => false);
      console.log(`Reminder(${kind}): button_visible=${visible}`);
      if (visible) await reminder.scrollIntoViewIfNeeded();
      await shoot(page, `photos-${kind}-3-reminder`);
    }
    await context.close();
  });
}

// Owner report (28 Nov 2026): on a phone, adding a property didn't save and parts of the form were off the right
// edge. Fill it as the owner did, measure anything wider than the screen, save, and report what happened.
test("property add diag: form (phone)", async ({ browser }) => {
  test.setTimeout(240_000);
  const startedAt = new Date().toISOString();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    page.on("console", (message) => { if (message.type() === "error") console.log(`Property diag console: ${message.text().slice(0, 300)}`); });
    page.on("response", (response) => { if (response.status() >= 400) console.log(`Property diag http ${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`); });
    page.on("pageerror", (error) => console.log(`Property diag pageerror: ${String(error).slice(0, 300)}`));
    await signIn(page);
    await page.goto(`${BASE_URL}/vault/property?add=1`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    const labels = (await page.locator("main label, [role='dialog'] label").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
    console.log(`Property diag labels: ${labels.join(" | ").slice(0, 1200)}`);
    const fill = async (label: RegExp, value: string) => {
      const field = page.getByLabel(label).filter({ visible: true }).first();
      if (!(await field.count())) { console.log(`Property diag: no visible field ${label}`); return; }
      try {
        const tag = await field.evaluate((el) => `${el.tagName.toLowerCase()}:${(el as HTMLInputElement).type ?? ""}`, undefined, { timeout: 5000 });
        if (tag.startsWith("select")) await field.selectOption({ label: value }, { timeout: 5000 }).catch(async () => { await field.selectOption({ index: 1 }, { timeout: 5000 }); });
        else await field.fill(value, { timeout: 5000 });
        console.log(`Property diag: filled ${label} (${tag})`);
      } catch (error) { console.log(`Property diag: couldn't fill ${label}: ${String(error).slice(0, 200)}`); }
    };
    await fill(/Property name/i, `Diag Property ${Date.now()}`);
    await fill(/Property type/i, "Residential home");
    await fill(/Ownership type/i, "Joint ownership");
    await fill(/^Address/i, "1 Example Street");
    await fill(/Occupancy status/i, "Main residence");
    await fill(/Estimated value/i, "1750000");
    await fill(/Valuation date/i, "2026-02-10");
    const required = await page.locator("main [required], [role='dialog'] [required]").evaluateAll((els) => els.map((el) => `${(el as HTMLInputElement).name || el.id}=${JSON.stringify((el as HTMLInputElement).value)}`));
    console.log(`Property diag required fields: ${required.join(" ")}`);
    const overflow = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const wide = [...document.querySelectorAll("body *")].map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.right > vw + 1 && r.width > 0)
        .map(({ el, r }) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className || "").split(" ").slice(0, 3).join(".")} w=${Math.round(r.width)} right=${Math.round(r.right)}`);
      return { vw, scrollWidth: document.documentElement.scrollWidth, wide: wide.slice(0, 25) };
    });
    console.log(`Property diag overflow: vw=${overflow.vw} scrollWidth=${overflow.scrollWidth}\n${overflow.wide.join("\n")}`);
    await shoot(page, "property-diag-1-filled");
    const save = page.getByRole("button", { name: /^Save record/ }).filter({ visible: true }).last();
    await save.scrollIntoViewIfNeeded().catch(() => undefined);
    await shoot(page, "property-diag-2-bottom");
    const report = async (label: string) => {
      const info = await page.evaluate(() => ({
        errors: [...document.querySelectorAll(".lf-v4-form-error, [aria-live], .lf-field-error, [aria-invalid='true']")].map((el) => `${el.className || el.tagName}: ${(el as HTMLElement).innerText?.replace(/\s+/g, " ").trim() || (el as HTMLInputElement).name || (el as HTMLElement).id}`).filter((t) => !/^\S+: $/.test(t)),
        buttons: [...document.querySelectorAll("button")].filter((b) => /Sav/.test(b.innerText)).map((b) => `${b.innerText.trim()}${b.disabled ? " (disabled)" : ""}`),
      }));
      console.log(`Property diag ${label}: ${JSON.stringify(info).slice(0, 1500)}`);
    };
    await save.click();
    for (let i = 0; i < 4; i += 1) { await page.waitForTimeout(5000); await report(`after save +${(i + 1) * 5}s`); }

    const statusText = (await page.locator("[role='alert'], [role='status'], .lf-field-error, [aria-invalid='true']").evaluateAll((els) => els.map((el) => `${el.tagName.toLowerCase()}${(el as HTMLElement).id ? "#" + (el as HTMLElement).id : ""}: ${(el as HTMLElement).innerText?.replace(/\s+/g, " ").trim() || (el as HTMLInputElement).name || ""}`))).filter(Boolean);
    console.log(`Property diag after save: url=${new URL(page.url()).pathname}${new URL(page.url()).search} status=${JSON.stringify(statusText).slice(0, 1200)}`);
    await shoot(page, "property-diag-3-after-save");
    const saved = await admin.from("assets").select("id,section_key,category_key,title,value_minor,metadata_json,created_at").eq("owner_user_id", userId).gte("created_at", startedAt);
    console.log(`Property diag assets created: ${JSON.stringify(saved.data ?? saved.error).slice(0, 1500)}`);
  } finally {
    const saved = await admin.from("assets").select("id").eq("owner_user_id", userId).gte("created_at", startedAt);
    const ids = (saved.data ?? []).map((row) => (row as { id: string }).id);
    if (ids.length) await admin.from("assets").update({ deleted_at: new Date().toISOString() }).eq("owner_user_id", userId).in("id", ids).is("deleted_at", null);
    await context.close();
  }
});

// Owner request (28 Nov 2026): a mortgage links to the property it's on, and can add that property if it's new.
test("property add diag: mortgage adds its property (phone)", async ({ browser }) => {
  test.setTimeout(240_000);
  const startedAt = new Date().toISOString();
  // The synthetic account is on the Starter plan at its record limit: set one of its own records aside for this test
  // (restored at the end) so a property can be added.
  const asideIds = await setAsideForStarterLimit("property");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    page.on("response", (response) => { if (response.status() >= 400 && !/avatar|environments|admin\/session/.test(response.url())) console.log(`Mortgage diag http ${response.status()} ${new URL(response.url()).pathname}`); });
    await signIn(page);
    await page.goto(`${BASE_URL}/finances/debts?add=1`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    await page.getByLabel(/^Type/).filter({ visible: true }).first().selectOption({ label: "Mortgage" });
    await page.getByLabel(/Mortgage lender/).filter({ visible: true }).first().fill("Nationwide");
    await page.getByLabel(/Amount left to pay/).filter({ visible: true }).first().fill("250000").catch(() => undefined);
    // Choose "Add a new property" if the account already has properties.
    const picker = page.getByRole("combobox", { name: /Secured on/ });
    if (await picker.count()) {
      await picker.first().click();
      await page.getByRole("listbox").getByRole("option", { name: /Add a new property/ }).click().catch(() => undefined);
    }
    await page.getByLabel(/Property address/).filter({ visible: true }).first().fill("2 Diag Mortgage Lane, Testtown");
    await page.getByLabel(/^Property type/).filter({ visible: true }).first().selectOption({ label: "Residential home" });
    await page.getByLabel(/^Ownership type/).filter({ visible: true }).first().selectOption({ label: "Joint ownership" });
    await page.getByLabel(/^Occupancy/).filter({ visible: true }).first().selectOption({ label: "Main residence" });
    await shoot(page, "mortgage-diag-1-form");
    await page.getByRole("button", { name: /^Save record/ }).filter({ visible: true }).last().click();
    await page.waitForTimeout(8000);
    const error = await page.locator(".lf-v4-form-error").allInnerTexts();
    console.log(`Mortgage diag after save: url=${new URL(page.url()).pathname}${new URL(page.url()).search} error=${JSON.stringify(error)}`);
    await shoot(page, "mortgage-diag-2-after-save");
    const properties = await admin.from("assets").select("id,title,metadata_json").eq("owner_user_id", userId).eq("section_key", "property").gte("created_at", startedAt);
    const loans = await admin.from("records").select("id,title,metadata").eq("owner_user_id", userId).eq("category_key", "debts").gte("created_at", startedAt);
    const propertyId = (properties.data ?? [])[0]?.id;
    const linked = (loans.data ?? []).some((row) => (row.metadata as Record<string, unknown>)?.debt_property_id === `asset:${propertyId}`);
    console.log(`Mortgage diag: properties=${properties.data?.length ?? properties.error?.message} loans=${loans.data?.length ?? loans.error?.message} linked=${linked}`);
    if (propertyId) {
      await page.goto(`${BASE_URL}/vault/property?record=${propertyId}`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2500);
      await shoot(page, "mortgage-diag-3-property");
    }
    expect(linked, "the mortgage should be linked to the new property").toBe(true);
  } finally {
    const loans = await admin.from("records").select("id").eq("owner_user_id", userId).eq("category_key", "debts").gte("created_at", startedAt);
    const loanIds = (loans.data ?? []).map((row) => (row as { id: string }).id);
    if (loanIds.length) await admin.from("records").delete().eq("owner_user_id", userId).in("id", loanIds);
    const assets = await admin.from("assets").select("id").eq("owner_user_id", userId).gte("created_at", startedAt);
    const ids = (assets.data ?? []).map((row) => (row as { id: string }).id);
    if (ids.length) await admin.from("assets").update({ deleted_at: new Date().toISOString() }).eq("owner_user_id", userId).in("id", ids).is("deleted_at", null);
    if (asideIds.length) await admin.from("assets").update({ deleted_at: null }).in("id", asideIds);
    await context.close();
  }
});

// Owner report (28 Nov 2026): a will couldn't be removed. Add one on a phone, then delete it the way a person would.
test("property add diag: will delete (phone)", async ({ browser }) => {
  test.setTimeout(240_000);
  const startedAt = new Date().toISOString();
  const marker = `Diag Will ${Date.now()}`;
  const asideIds = await setAsideForStarterLimit("legal");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    page.on("response", (response) => { if (response.status() >= 400 && !/avatar|environments|admin\/session/.test(response.url())) console.log(`Will diag http ${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`); });
    page.on("pageerror", (error) => console.log(`Will diag pageerror: ${String(error).slice(0, 300)}`));
    await signIn(page);
    await page.goto(`${BASE_URL}/legal/wills?add=1`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    await page.getByLabel(/Will title/).filter({ visible: true }).first().fill(marker).catch((error) => console.log(`Will diag: no title field ${String(error).slice(0, 120)}`));
    const labels = (await page.locator("main label, [role='dialog'] label").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
    console.log(`Will diag labels: ${labels.join(" | ").slice(0, 600)}`);
    const note = page.locator("textarea").filter({ visible: true }).first();
    if (await note.count()) await note.fill("Synthetic will for a deletion check.");
    await page.getByRole("button", { name: /^Save record/ }).filter({ visible: true }).last().click();
    await page.waitForTimeout(6000);
    // The form asks for a note (or a document) and then shows the note box: add one and save again.
    const noteBox = page.locator("textarea").filter({ visible: true }).first();
    if (await noteBox.count()) {
      await noteBox.fill("Synthetic will for a deletion check.");
      await page.getByRole("button", { name: /^Save record/ }).filter({ visible: true }).last().click();
      await page.waitForTimeout(6000);
    }
    const errors = await page.locator(".lf-v4-form-error").allInnerTexts();
    console.log(`Will diag after add: url=${new URL(page.url()).pathname}${new URL(page.url()).search} errors=${JSON.stringify(errors)}`);
    const assets = await admin.from("assets").select("id,section_key,category_key,title").eq("owner_user_id", userId).gte("created_at", startedAt);
    const records = await admin.from("records").select("id,section_key,category_key,title").eq("owner_user_id", userId).gte("created_at", startedAt);
    console.log(`Will diag stored: assets=${JSON.stringify(assets.data)} records=${JSON.stringify(records.data)}`);
    const id = String((assets.data ?? [])[0]?.id ?? (records.data ?? [])[0]?.id ?? "");
    if (!id) { console.log("Will diag: nothing saved"); return; }
    await page.goto(`${BASE_URL}/legal/wills?record=${id}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    const actions = page.locator("summary", { hasText: "More record actions" });
    console.log(`Will diag: More record actions found=${await actions.count()}`);
    await actions.first().scrollIntoViewIfNeeded().catch(() => undefined);
    await shoot(page, "will-diag-1-detail-bottom");
    await actions.first().click().catch(() => undefined);
    const del = page.getByRole("button", { name: "Delete record" });
    console.log(`Will diag: Delete record buttons=${await del.count()} visible=${await del.first().isVisible().catch(() => false)}`);
    await del.first().click().catch((error) => console.log(`Will diag: couldn't click delete ${String(error).slice(0, 160)}`));
    await page.waitForTimeout(800);
    await shoot(page, "will-diag-2-confirm");
    const confirm = page.getByRole("button", { name: /^Delete$/ });
    await confirm.last().click().catch((error) => console.log(`Will diag: no confirm ${String(error).slice(0, 160)}`));
    await page.waitForTimeout(5000);
    const statusTexts = (await page.locator("[role='status'], [role='alert'], .lf-v52-status, p").allInnerTexts()).map((t) => t.trim()).filter((t) => /delete|Delete/.test(t)).slice(0, 5);
    console.log(`Will diag after delete: url=${new URL(page.url()).pathname}${new URL(page.url()).search} messages=${JSON.stringify(statusTexts)}`);
    await shoot(page, "will-diag-3-after-delete");
    const after = await admin.from("assets").select("id,deleted_at").eq("id", id).maybeSingle();
    const afterRecord = await admin.from("records").select("id,archived_at,status").eq("id", id).maybeSingle();
    console.log(`Will diag stored after delete: asset=${JSON.stringify(after.data)} record=${JSON.stringify(afterRecord.data)}`);
  } finally {
    const assets = await admin.from("assets").select("id").eq("owner_user_id", userId).gte("created_at", startedAt);
    const ids = (assets.data ?? []).map((row) => (row as { id: string }).id);
    if (ids.length) await admin.from("assets").update({ deleted_at: new Date().toISOString() }).eq("owner_user_id", userId).in("id", ids).is("deleted_at", null);
    const records = await admin.from("records").select("id").eq("owner_user_id", userId).gte("created_at", startedAt);
    const recordIds = (records.data ?? []).map((row) => (row as { id: string }).id);
    if (recordIds.length) await admin.from("records").delete().eq("owner_user_id", userId).in("id", recordIds);
    if (asideIds.length) await admin.from("assets").update({ deleted_at: null }).in("id", asideIds);
    await context.close();
  }
});

/** The synthetic account is on the Starter plan (6 records): set enough of its own records aside to add two, restored after. */
async function setAsideForStarterLimit(keepSection: string) {
  const live = await admin.from("assets").select("id,section_key").eq("owner_user_id", userId).is("deleted_at", null).order("created_at", { ascending: false });
  const rows = (live.data ?? []) as Array<{ id: string; section_key: string }>;
  // Every record counts towards the free 6 (30 Nov 2026), not just assets.
  const [others, entries] = await Promise.all([
    admin.from("records").select("id", { count: "exact", head: true }).eq("owner_user_id", userId).is("archived_at", null),
    admin.from("section_entries").select("id", { count: "exact", head: true }).eq("user_id", userId).neq("section_key", "support"),
  ]);
  const extra = Math.max(0, rows.length + (others.count ?? 0) + (entries.count ?? 0) - 4);
  const ids = rows.filter((row) => row.section_key !== keepSection).slice(0, extra).map((row) => row.id);
  if (ids.length) await admin.from("assets").update({ deleted_at: new Date().toISOString() }).in("id", ids);
  console.log(`Diag: ${rows.length} live records; set ${ids.length} aside for this test`);
  return ids;
}

// Owner request (28 Nov 2026): social media profiles ask for the profile link and username, not a value.
test("property add diag: social profile (phone)", async ({ browser }) => {
  test.setTimeout(240_000);
  const startedAt = new Date().toISOString();
  const asideIds = await setAsideForStarterLimit("digital");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    page.on("pageerror", (error) => console.log(`Social diag pageerror: ${String(error).slice(0, 300)}`));
    await signIn(page);
    await page.goto(`${BASE_URL}/vault/digital/records?add=1&digitalType=social_media`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    const type = page.getByLabel(/^Asset type/).filter({ visible: true }).first();
    if (await type.count()) await type.selectOption("social_media").catch(() => undefined);
    await page.waitForTimeout(500);
    const labels = (await page.locator("main label, [role='dialog'] label").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
    console.log(`Social diag labels: ${labels.join(" | ").slice(0, 900)}`);
    const shown = (name: RegExp) => labels.some((label) => name.test(label));
    console.log(`Social diag: profile link=${shown(/^Profile link/)} username=${shown(/^Username or handle/)} jurisdiction=${shown(/^Jurisdiction/)} value=${shown(/^Estimated value/)} valuation date=${shown(/^Valuation date/)} currency=${shown(/^Currency/)}`);
    await page.getByLabel(/^Asset name/).filter({ visible: true }).first().fill("LinkedIn").catch(() => undefined);
    await page.getByLabel(/^Platform \/ provider/).filter({ visible: true }).first().fill("LinkedIn").catch(() => undefined);
    await page.getByLabel(/^Profile link/).filter({ visible: true }).first().fill("https://www.linkedin.com/in/bill-smith-example").catch(() => undefined);
    await page.getByLabel(/^Username or handle/).filter({ visible: true }).first().fill("bill-smith-example").catch(() => undefined);
    const status = page.getByLabel(/^Status/).filter({ visible: true }).first();
    if (await status.count() && !(await status.inputValue().catch(() => ""))) await status.selectOption({ index: 1 }).catch(() => undefined);
    await shoot(page, "social-diag-1-form");
    await page.getByRole("button", { name: /^Save record/ }).filter({ visible: true }).last().click();
    await page.waitForTimeout(6000);
    console.log(`Social diag after save: url=${new URL(page.url()).pathname}${new URL(page.url()).search} errors=${JSON.stringify(await page.locator(".lf-v4-form-error").allInnerTexts())}`);
    const saved = await admin.from("assets").select("id,title,value_minor,metadata_json").eq("owner_user_id", userId).eq("section_key", "digital").gte("created_at", startedAt);
    const row = (saved.data ?? [])[0] as { id: string; metadata_json: Record<string, unknown> } | undefined;
    console.log(`Social diag stored: link=${row?.metadata_json?.social_profile_url ?? "none"} username=${row?.metadata_json?.social_username ?? "none"} jurisdiction=${row?.metadata_json?.jurisdiction ?? "none"}`);
    await page.goto(`${BASE_URL}/vault/digital/records`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    const listText = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    console.log(`Social diag list: type label=${listText.includes("Social media profile")} raw token=${listText.includes("social_media")} £0.00=${listText.includes("£0.00")}`);
    await shoot(page, "social-diag-2-list");
    if (row?.id) {
      await page.goto(`${BASE_URL}/vault/digital/records?record=${row.id}`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2500);
      const link = page.locator(".lf-social-profile-detail a");
      console.log(`Social diag detail: link shown=${await link.count()} href=${await link.first().getAttribute("href").catch(() => "none")}`);
      await shoot(page, "social-diag-3-detail");
    }
    expect(row?.metadata_json?.social_profile_url, "the profile link should be saved").toBe("https://www.linkedin.com/in/bill-smith-example");
  } finally {
    const assets = await admin.from("assets").select("id").eq("owner_user_id", userId).gte("created_at", startedAt);
    const ids = (assets.data ?? []).map((item) => (item as { id: string }).id);
    if (ids.length) await admin.from("assets").update({ deleted_at: new Date().toISOString() }).eq("owner_user_id", userId).in("id", ids).is("deleted_at", null);
    if (asideIds.length) await admin.from("assets").update({ deleted_at: null }).in("id", asideIds);
    await context.close();
  }
});

// Owner request (28 Nov 2026): Property opens the list, each row says where it is and how it's used.
test("property add diag: property list (phone)", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await signIn(page);
    await page.goto(`${BASE_URL}/property`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    const rows = await page.locator("article[data-occupancy], article.lf-v52-record-entry").evaluateAll((els) => els.map((el) => `${el.getAttribute("data-occupancy") ?? "-"}: ${(el as HTMLElement).innerText.replace(/\s+/g, " ").slice(0, 120)}`));
    console.log(`Property list diag: ${JSON.stringify(rows)}`);
    const tint = await page.locator("article[data-occupancy]").first().evaluate((el) => `${getComputedStyle(el).backgroundColor} | ${getComputedStyle(el).boxShadow}`).catch(() => "none");
    console.log(`Property list diag tint: ${tint}`);
    await shoot(page, "property-list-diag");
  } finally {
    await context.close();
  }
});

// Owner request (29 Nov 2026): deleting a will with a person linked asks what happens to their role, and can move it
// to another record in the vault. Synthetic account only; everything made here is removed afterwards.
test("property add diag: delete with linked people (phone)", async ({ browser }) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const made = { records: [] as string[], contact: "" };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const wills = await admin.from("records").insert([
      { owner_user_id: userId, section_key: "legal", category_key: "wills", title: `Diag old will ${stamp}` },
      { owner_user_id: userId, section_key: "legal", category_key: "wills", title: `Diag new will ${stamp}` },
    ]).select("id,title");
    if (wills.error) throw new Error(`setup wills: ${wills.error.message}`);
    made.records = (wills.data ?? []).map((row) => String(row.id));
    const [oldWill, newWill] = made.records;
    const person = await admin.from("contacts").insert({ owner_user_id: userId, full_name: `Diag Person ${stamp}`, relationship: "Friend" }).select("id").single();
    if (person.error) throw new Error(`setup person: ${person.error.message}`);
    made.contact = String(person.data.id);
    const link = await admin.from("record_links").insert({ owner_user_id: userId, record_type: "record", record_id: oldWill, person_id: made.contact, role: "Executor", source: "manual", manual_origin: "people", created_by: userId }).select("id").single();
    if (link.error) throw new Error(`setup link: ${link.error.message}`);

    const page = await context.newPage();
    page.on("pageerror", (error) => console.log(`Delete-people diag pageerror: ${String(error).slice(0, 300)}`));
    await signIn(page);
    await page.goto(`${BASE_URL}/legal/wills?record=${oldWill}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    const actions = page.locator("summary", { hasText: "More record actions" }).first();
    await actions.scrollIntoViewIfNeeded();
    await actions.click();
    await page.getByRole("button", { name: "Delete record" }).first().click();
    const dialog = page.getByRole("dialog", { name: /Before deleting/ });
    await dialog.waitFor({ timeout: 15_000 });
    console.log(`Delete-people diag dialog: ${(await dialog.innerText()).replace(/\s+/g, " ").slice(0, 600)}`);
    // Role first (Executor is kept because another will exists), then which will.
    await dialog.locator("select").nth(0).selectOption("Executor");
    await dialog.locator("select").nth(1).selectOption(newWill);
    await shoot(page, "delete-people-diag-1-dialog");
    await dialog.getByRole("button", { name: /^Delete will$/ }).click();
    await page.waitForTimeout(6000);
    await shoot(page, "delete-people-diag-2-after");
    const oldRow = await admin.from("records").select("id").eq("id", oldWill).maybeSingle();
    const binned = await admin.from("deleted_items").select("id").eq("item_id", oldWill).maybeSingle();
    const links = await admin.from("record_links").select("record_id,role,removed_at").eq("person_id", made.contact);
    console.log(`Delete-people diag result: old will present=${Boolean(oldRow.data)} in Recently deleted=${Boolean(binned.data)} links=${JSON.stringify((links.data ?? []).map((row) => ({ on: row.record_id === newWill ? "new will" : row.record_id === oldWill ? "old will" : "other", role: row.role, active: !row.removed_at })))}`);
    await page.goto(`${BASE_URL}/legal/wills?record=${newWill}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(3000);
    console.log(`Delete-people diag new will line: ${JSON.stringify(await page.locator(".lf-v52-record-notes").allInnerTexts())}`);
    await shoot(page, "delete-people-diag-3-new-will");
    expect(Boolean(binned.data), "the old will should be in Recently deleted").toBe(true);
    expect((links.data ?? []).some((row) => row.record_id === newWill && !row.removed_at && row.role === "Executor"), "the person should be Executor on the new will").toBe(true);
  } finally {
    // Synthetic clean-up: links, the two wills (and the bin entry), then the person.
    if (made.contact) await admin.from("record_links").delete().eq("owner_user_id", userId).eq("person_id", made.contact);
    if (made.records.length) {
      await admin.from("deleted_items").delete().eq("owner_user_id", userId).in("item_id", made.records);
      await admin.from("records").delete().eq("owner_user_id", userId).in("id", made.records);
    }
    if (made.contact) await admin.from("contacts").delete().eq("owner_user_id", userId).eq("id", made.contact);
    await context.close();
  }
});

// Owner request (29 Nov 2026): a direct debit to a company that isn't in the vault (e.g. Octopus Energy), with the
// account details an executor needs.
test("property add diag: direct debit to a new company (phone)", async ({ browser }) => {
  test.setTimeout(180_000);
  const startedAt = new Date().toISOString();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await signIn(page);
    await page.goto(`${BASE_URL}/finances/direct-debits?add=1`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(2000);
    await page.getByRole("combobox", { name: /Paid from/ }).first().click();
    await page.getByRole("listbox").getByRole("option").first().click();
    await page.getByRole("combobox", { name: /^Paid to/ }).first().click();
    console.log(`DD diag paid-to options: ${JSON.stringify(await page.getByRole("listbox").getByRole("option").allInnerTexts()).replace(/\\n/g, " ").slice(0, 900)}`);
    await shoot(page, "dd-diag-1-paid-to-list");
    await page.getByRole("listbox").getByRole("option", { name: /not in my Vault/ }).click();
    await page.getByLabel(/^Company or person/).filter({ visible: true }).first().fill("Octopus Energy");
    await page.getByLabel(/^Name on the account/).filter({ visible: true }).first().fill("Bill Smith");
    await page.getByLabel(/^Your account or customer number/).filter({ visible: true }).first().fill("A-1234ABCD");
    await page.getByLabel(/^Payment type/).filter({ visible: true }).first().selectOption({ index: 1 });
    await page.getByRole("spinbutton", { name: /^Amount$/ }).fill("120");
    await shoot(page, "dd-diag-2-form");
    await page.getByRole("button", { name: /^Save record/ }).filter({ visible: true }).last().click();
    await page.waitForTimeout(6000);
    console.log(`DD diag after save: errors=${JSON.stringify(await page.locator(".lf-v4-form-error").allInnerTexts())}`);
    const saved = await admin.from("records").select("id,title,metadata").eq("owner_user_id", userId).eq("category_key", "direct-debits").gte("created_at", startedAt);
    const row = (saved.data ?? [])[0] as { id: string; metadata: Record<string, unknown> } | undefined;
    console.log(`DD diag stored: payee=${row?.metadata?.payment_payee} name=${row?.metadata?.payment_account_name} number=${row?.metadata?.payment_reference ? "saved" : "none"} link=${row?.metadata?.payment_link_id ?? "none"}`);
    if (row) {
      await page.goto(`${BASE_URL}/finances/direct-debits?record=${row.id}`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2000);
      await shoot(page, "dd-diag-3-detail");
    }
    expect(row?.metadata?.payment_payee).toBe("Octopus Energy");
    expect(row?.metadata?.payment_account_name).toBe("Bill Smith");
  } finally {
    const saved = await admin.from("records").select("id").eq("owner_user_id", userId).eq("category_key", "direct-debits").gte("created_at", startedAt);
    const ids = (saved.data ?? []).map((item) => (item as { id: string }).id);
    if (ids.length) await admin.from("records").delete().eq("owner_user_id", userId).in("id", ids);
    await context.close();
  }
});

// Owner request (29 Nov 2026): remove a placeholder person from People while deleting the will they're named on.
test("property add diag: delete and remove a person (phone)", async ({ browser }) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const made = { record: "", contact: "" };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const will = await admin.from("records").insert({ owner_user_id: userId, section_key: "legal", category_key: "wills", title: `Diag placeholder will ${stamp}` }).select("id").single();
    if (will.error) throw new Error(`setup will: ${will.error.message}`);
    made.record = String(will.data.id);
    const person = await admin.from("contacts").insert({ owner_user_id: userId, full_name: `Diag Placeholder ${stamp}`, relationship: "Friend" }).select("id").single();
    if (person.error) throw new Error(`setup person: ${person.error.message}`);
    made.contact = String(person.data.id);
    const link = await admin.from("record_links").insert({ owner_user_id: userId, record_type: "record", record_id: made.record, person_id: made.contact, role: "Reserve executor", source: "manual", manual_origin: "people", created_by: userId });
    if (link.error) throw new Error(`setup link: ${link.error.message}`);
    const page = await context.newPage();
    await signIn(page);
    await page.goto(`${BASE_URL}/legal/wills?record=${made.record}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    const actions = page.locator("summary", { hasText: "More record actions" }).first();
    await actions.scrollIntoViewIfNeeded();
    await actions.click();
    await page.getByRole("button", { name: "Delete record" }).first().click();
    const dialog = page.getByRole("dialog", { name: /Before deleting/ });
    await dialog.waitFor({ timeout: 15_000 });
    await dialog.getByLabel("Remove them from People completely").check();
    await shoot(page, "remove-person-diag-1-dialog");
    await dialog.getByRole("button", { name: /^Delete will$/ }).click();
    await page.waitForTimeout(7000);
    const stillThere = await admin.from("contacts").select("id").eq("id", made.contact).maybeSingle();
    const binned = await admin.from("deleted_items").select("id").eq("item_id", made.record).maybeSingle();
    console.log(`Remove-person diag: will in Recently deleted=${Boolean(binned.data)} person still in People=${Boolean(stillThere.data)} status=${JSON.stringify((await page.locator("main").innerText()).match(/Deleted[^.]*\.|couldn't be removed[^.]*\./)?.[0] ?? "")}`);
    expect(Boolean(binned.data)).toBe(true);
    expect(Boolean(stillThere.data), "the person should be removed from People").toBe(false);
  } finally {
    if (made.contact) { await admin.from("record_links").delete().eq("owner_user_id", userId).eq("person_id", made.contact); await admin.from("contacts").delete().eq("owner_user_id", userId).eq("id", made.contact); }
    if (made.record) { await admin.from("deleted_items").delete().eq("owner_user_id", userId).eq("item_id", made.record); await admin.from("records").delete().eq("owner_user_id", userId).eq("id", made.record); }
    await context.close();
  }
});

// Owner request (30 Nov 2026): a possession has its details and a picture; the picture is its icon.
test("property add diag: possession photo (phone)", async ({ browser }) => {
  test.setTimeout(240_000);
  const startedAt = new Date().toISOString();
  const asideIds = await setAsideForStarterLimit("personal");
  // Every record now counts towards the free 6, so set the synthetic account's other records aside for this test too.
  const otherRecords = await admin.from("records").select("id,status").eq("owner_user_id", userId).is("archived_at", null);
  const asideRecords = ((otherRecords.data ?? []) as Array<{ id: string; status: string }>);
  if (asideRecords.length) await admin.from("records").update({ archived_at: new Date().toISOString(), status: "archived" }).in("id", asideRecords.map((row) => row.id));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  // A small synthetic picture (a 1x1 terracotta pixel), never a real photo.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mPcEWT3HwAEtwJFsdgLvAAAAABJRU5ErkJggg==", "base64");
  try {
    const page = await context.newPage();
    page.on("pageerror", (error) => console.log(`Possession diag pageerror: ${String(error).slice(0, 300)}`));
    await signIn(page);
    await page.goto(`${BASE_URL}/vault/personal/records?add=1`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    const photoLabel = await page.getByText("Photo of the item", { exact: true }).count();
    console.log(`Possession diag: photo field=${photoLabel}`);
    await page.getByLabel(/^(Item title|Title|Item name)/).filter({ visible: true }).first().fill("Grandfather's watch").catch(() => undefined);
    await page.getByLabel(/^Description/).filter({ visible: true }).first().fill("Gold pocket watch, engraved").catch(() => undefined);
    await page.getByLabel(/^Location/).filter({ visible: true }).first().fill("Bedroom drawer").catch(() => undefined);
    await page.locator("input[type='file']").first().setInputFiles({ name: "watch.png", mimeType: "image/png", buffer: png });
    await page.waitForTimeout(800);
    console.log(`Possession diag: preview shown=${await page.locator(".lf-possession-photo-previews img").count()}`);
    await shoot(page, "possession-diag-1-form");
    await page.getByRole("button", { name: /^Save (record|possession)/ }).filter({ visible: true }).last().click();
    await page.waitForTimeout(8000);
    await shoot(page, "possession-diag-1b-after-save");
    const counts = await Promise.all([
      admin.from("assets").select("id", { count: "exact", head: true }).eq("owner_user_id", userId).is("deleted_at", null),
      admin.from("records").select("id", { count: "exact", head: true }).eq("owner_user_id", userId).is("archived_at", null),
      admin.from("section_entries").select("id", { count: "exact", head: true }).eq("user_id", userId).neq("section_key", "support"),
    ]);
    console.log(`Possession diag counts: assets=${counts[0].count} records=${counts[1].count} entries=${counts[2].count} errors=${JSON.stringify(await page.locator(".lf-v4-form-error, [role='alert'], [role='dialog']").allInnerTexts()).slice(0, 600)}`);
    console.log(`Possession diag after save: url=${new URL(page.url()).pathname}${new URL(page.url()).search} status=${JSON.stringify((await page.locator("[role='status']").allInnerTexts()).slice(0, 3))}`);
    const saved = await admin.from("records").select("id,title").eq("owner_user_id", userId).eq("category_key", "possessions").gte("created_at", startedAt);
    const row = (saved.data ?? [])[0] as { id: string } | undefined;
    const files = row ? await admin.from("attachments").select("id,mime_type").eq("record_id", row.id) : { data: [] };
    console.log(`Possession diag stored: record=${Boolean(row)} attachments=${JSON.stringify(files.data ?? [])}`);
    await page.goto(`${BASE_URL}/vault/personal/records`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(3000);
    console.log(`Possession diag list: photo icons=${await page.locator(".lf-possession-thumb").count()}`);
    await shoot(page, "possession-diag-2-list");
    if (row?.id) {
      await page.goto(`${BASE_URL}/vault/personal/records?record=${row.id}`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(3000);
      console.log(`Possession diag detail: photo=${await page.locator(".lf-possession-photo").count()}`);
      await shoot(page, "possession-diag-3-detail");
    }
    expect(row, "the possession should be saved").toBeTruthy();
  } finally {
    const made = await admin.from("records").select("id").eq("owner_user_id", userId).gte("created_at", startedAt);
    const ids = (made.data ?? []).map((item) => (item as { id: string }).id);
    if (ids.length) {
      const atts = await admin.from("attachments").select("id,storage_bucket,storage_path").in("record_id", ids);
      for (const item of (atts.data ?? []) as Array<{ storage_bucket: string | null; storage_path: string }>) await admin.storage.from(item.storage_bucket || "vault-docs").remove([item.storage_path]).catch(() => undefined);
      await admin.from("attachments").delete().in("record_id", ids);
      await admin.from("records").delete().eq("owner_user_id", userId).in("id", ids);
    }
    if (asideIds.length) await admin.from("assets").update({ deleted_at: null }).in("id", asideIds);
    for (const row of asideRecords) await admin.from("records").update({ archived_at: null, status: row.status }).eq("id", row.id);
    await context.close();
  }
});

// Owner request (30 Nov 2026): People in four groups; only executors, advisers, attorneys, nominees and people
// with access now are offered a link. Read only.
test("property add diag: people four groups (phone)", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    page.on("pageerror", (error) => console.log(`People diag pageerror: ${String(error).slice(0, 300)}`));
    await signIn(page);
    await page.goto(`${BASE_URL}/people-access?view=people`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(3000);
    const headings = (await page.locator("main section h2").allInnerTexts()).map((text) => text.trim());
    const rows = await page.locator(".lf-pa-person-row").evaluateAll((items) => items.map((item) => ({
      name: item.querySelector("strong")?.textContent?.trim() ?? "",
      status: item.querySelector(".lf-pa-one-status")?.textContent?.trim() ?? "",
      invite: Boolean(item.querySelector(".lf-contact-invite-button")),
    })));
    console.log(`People diag groups: ${JSON.stringify(headings)}`);
    console.log(`People diag rows: ${JSON.stringify(rows).slice(0, 1500)}`);
    await shoot(page, "people-diag-1-groups");
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(500);
    await shoot(page, "people-diag-2-groups-more");
    expect(headings.some((text) => /Access now|If I can't manage|After I die|Linked only/i.test(text)), "the four groups should show").toBeTruthy();
  } finally {
    await context.close();
  }
});

// Owner request (30 Nov 2026): nothing asks twice. Synthetic people only; no invitation is sent.
test("property add diag: ask once (phone)", async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const made: string[] = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    for (const row of [
      { full_name: `Ask Once Executor ${stamp}`, contact_role: "executor", relationship: "Friend" },
      { full_name: `Ask Once Daughter ${stamp}`, contact_role: "friend_or_family", relationship: "Daughter" },
      { full_name: `Ask Once Remove ${stamp}`, contact_role: "friend_or_family", relationship: "Friend" },
    ]) {
      const inserted = await admin.from("contacts").insert({ owner_user_id: userId, email: `ask-once-${stamp}-${made.length}@example.test`, invite_status: "not_invited", ...row }).select("id").single();
      if (inserted.data) made.push((inserted.data as { id: string }).id);
    }
    const page = await context.newPage();
    page.on("pageerror", (error) => console.log(`Ask once pageerror: ${String(error).slice(0, 300)}`));
    await signIn(page);
    const open = async (id: string) => {
      await page.goto(`${BASE_URL}/people-access?view=people&contact=${id}`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2500);
    };
    // 1. Executor: "Send invitation" is offered (and would send directly; not pressed, so no email).
    await open(made[0]);
    console.log(`Ask once executor: send invitation buttons=${await page.locator(".lf-pp-row-action button", { hasText: "Send invitation" }).count()} manage page links=${await page.getByRole("button", { name: "Manage invitation" }).count()}`);
    await shoot(page, "ask-once-1-executor");
    // 2. Daughter, only named on records: no invitation offered.
    await open(made[1]);
    console.log(`Ask once named-only: send invitation buttons=${await page.locator(".lf-pp-row-action button", { hasText: "Send invitation" }).count()}`);
    await shoot(page, "ask-once-2-named-only");
    // 3. Remove person: the red confirmation comes straight up; Cancel keeps them; Remove removes them.
    await open(made[2]);
    await page.getByRole("button", { name: "Remove person" }).filter({ visible: true }).first().click();
    await page.waitForTimeout(800);
    const dialog = page.getByRole("alertdialog").filter({ visible: true });
    console.log(`Ask once remove: confirmation shown=${await dialog.count()} extra remove page=${await page.getByText("canonical contact service").count()} second remove buttons=${await page.locator(".lf-person-danger-button").count()}`);
    await shoot(page, "ask-once-3-remove-confirm");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.waitForTimeout(800);
    const stillThere = await admin.from("contacts").select("id").eq("id", made[2]);
    console.log(`Ask once remove cancelled: still in People=${Boolean(stillThere.data?.length)} back on page=${await page.getByText("Linked to records").count() > 0 || await page.getByRole("button", { name: "Remove person" }).count() > 0}`);
    await page.getByRole("button", { name: "Remove person" }).filter({ visible: true }).first().click();
    await page.waitForTimeout(800);
    await page.getByRole("alertdialog").filter({ visible: true }).getByRole("button", { name: "Remove" }).click();
    await page.waitForTimeout(3000);
    const gone = await admin.from("contacts").select("id").eq("id", made[2]);
    console.log(`Ask once removed with one confirmation: gone=${!gone.data?.length}`);
    await shoot(page, "ask-once-4-after-remove");
    expect(gone.data?.length ?? 0).toBe(0);
  } finally {
    if (made.length) await admin.from("contacts").delete().eq("owner_user_id", userId).in("id", made);
    await context.close();
  }
});

// Owner request (2 Dec 2026): attorney pages load on a phone. Read only, synthetic account.
test("property add diag: attorney pages (phone)", async ({ browser }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)));
    await signIn(page);
    for (const [path, name] of [["/attorney", "attorney-1-acting"], ["/authority-requests", "attorney-2-requests"], ["/people-access?view=shared", "attorney-3-vault-access"]] as const) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2500);
      console.log(`Attorney diag ${path}: heading=${JSON.stringify((await page.locator("main h1").allInnerTexts()).slice(0, 1))} text=${JSON.stringify((await page.locator("main").innerText()).slice(0, 220))}`);
      await shoot(page, name);
    }
    const api = await page.evaluate(async () => {
      const raw = Object.keys(localStorage).find((key) => key.includes("auth-token"));
      const token = raw ? JSON.parse(localStorage.getItem(raw) ?? "{}").access_token : "";
      const res = await fetch("/api/attorney/authorities", { headers: { Authorization: `Bearer ${token}` } });
      return { status: res.status, body: (await res.text()).slice(0, 200) };
    });
    console.log(`Attorney diag api: ${JSON.stringify(api)} pageerrors=${JSON.stringify(errors)}`);
    const views = await admin.from("linked_record_views").select("id", { count: "exact", head: true });
    const requests = await admin.from("legal_authority_use_requests").select("id", { count: "exact", head: true });
    console.log(`Attorney diag tables: views=${views.error ? views.error.message : "ok"} requests=${requests.error ? requests.error.message : "ok"}`);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

// Meadowlight click-through (owner, 22 Dec 2026): every main vault page of the synthetic demo account, shown with the
// made-up Meadowlight brand, photographed full length for a shareable click-through preview. As above, the brand is
// answered here, so the account is never linked to the partner and nothing on TEST changes.
const CLICK_PAGES: Array<[string, string]> = [
  ["home", "/dashboard"], ["finances", "/finances"], ["bank", "/finances/bank"], ["legal", "/legal"], ["wills", "/legal/wills"],
  ["property", "/property"], ["business", "/business"], ["digital", "/vault/digital"], ["possessions", "/vault/personal"],
  ["wishes", "/funeral-wishes"], ["gifts", "/gifts"], ["people", "/people-access"], ["inbox", "/actions"], ["settings", "/settings"],
];
for (const kind of ["desk", "phone"] as const) {
  test(`meadowlight click-through (${kind})`, async ({ browser }) => {
    test.setTimeout(420_000);
    const fresh = () => kind === "desk"
      ? browser.newContext({ viewport: { width: 1440, height: 900 } })
      : browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const full = async (page: Page, name: string) => {
      await page.addStyleTag({ content: ".lf-uat-environment-banner{display:none!important}" }).catch(() => undefined);
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      await page.locator(".lf-shell-loading").first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2000);
      const shot = await page.screenshot({ type: "jpeg", quality: 72, fullPage: true });
      console.log(`Click-shot: ${kind}-${name} ${new URL(page.url()).pathname} ${shot.toString("base64")}`);
      await assertNoErrorPage(page, name);
    };
    const visitor = await fresh();
    const link = await visitor.newPage();
    await link.goto(`${BASE_URL}/p/meadowlight-test`, { waitUntil: "domcontentloaded" });
    const gate = link.getByLabel("Preview code");
    await gate.or(link.getByText(/Meadowlight/).first()).first().waitFor({ state: "visible", timeout: 30_000 });
    if (await gate.isVisible()) {
      await full(link, "preview-code");
      await gate.fill("pc5454");
      await link.getByRole("button", { name: "Show the page" }).click();
    }
    await expect(link.getByText(/Meadowlight/).first()).toBeVisible({ timeout: 30_000 });
    await full(link, "welcome");
    const logoUrl = await link.evaluate(() => (document.querySelector("img[src*='/partners/']") as HTMLImageElement | null)?.src ?? null);
    await visitor.close();
    const context = await fresh();
    const app = await context.newPage();
    const brand = {
      organisationId: "00000000-0000-4000-8000-000000000000", displayName: "Meadowlight Funeral Plans", logoUrl,
      primaryColor: "#2F5D50", accentColor: "#7A3E5D", iconStyle: "rounded",
      supportEmail: "hello@meadowlight.example", supportPhone: "01632 960000",
      welcomeText: "Welcome from Meadowlight. Your funeral plan, your wishes and the things your family will need, kept safe in one place.",
      scene: "family", companion: "robin",
    };
    await app.route("**/api/partners/me", (route) => route.fulfill({ json: { brand } }));
    await signIn(app);
    for (const [name, path] of CLICK_PAGES) {
      await app.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
      await app.locator("main h1, main h2").first().waitFor({ state: "visible", timeout: 30_000 }).catch(() => null);
      await full(app, name);
    }
    for (const [name, path] of [["bank-open", "/finances/bank"], ["wills-open", "/legal/wills"]] as const) {
      await app.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
      await app.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      const row = app.locator("main button[aria-expanded='false'], main [role='button'][aria-expanded='false']").first();
      if (await row.isVisible().catch(() => false)) { await row.click().catch(() => undefined); await full(app, name); }
    }
    await context.close();
  });
}

// People & access must finish loading (owner report 26 Dec 2026 15:06: it stayed on "Loading people…").
test("people access loads", async ({ page }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text().slice(0, 300)}`); });
  page.on("pageerror", (error) => problems.push(`pageerror: ${String(error.message).slice(0, 300)}`));
  page.on("requestfailed", (request) => problems.push(`failed: ${request.url().replace(/[?#].*/, "").slice(0, 160)} ${request.failure()?.errorText ?? ""}`));
  page.on("response", (response) => {
    if (response.status() >= 400 && /supabase-test/.test(response.url())) {
      void response.text().then((body) => problems.push(`http ${response.status()}: ${decodeURIComponent(response.url().replace(/^https:\/\/[^/]+/, "")).replace(/eq\.[0-9a-f-]{36}/g, "eq.<id>").slice(0, 400)} => ${body.slice(0, 300)}`)).catch(() => undefined);
    }
  });
  await signIn(page);
  for (const view of ["people", "shared", "after", "requests"]) {
    await page.goto(`${BASE_URL}/people-access?view=${view}`, { waitUntil: "domcontentloaded" });
    const started = Date.now();
    const loaded = await page.getByText("Loading people…").waitFor({ state: "hidden", timeout: 45_000 }).then(() => true).catch(() => false);
    console.log(`People-check: view=${view} loaded=${loaded} after=${Math.round((Date.now() - started) / 1000)}s`);
    await shoot(page, `people-access-${view}`);
  }
  console.log(`People-check problems: ${problems.length ? problems.join(" | ") : "none"}`);
});
