import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const EXPECTED_SHA = process.env.EXPECTED_STAGING_SHA ?? "";
const RUN_MARKER = `staging-admin-boundary-${Date.now()}`;
const PASSWORD = `StagingAdminBoundary-${Date.now()}-Aa1!`;

const requiredHostedFlag = process.env.LEGACY_FORTRESS_ALLOW_STAGING_BROWSER === "true";
const targetIsStaging = BASE_URL === "https://test.mylegacyfortress.com"
  && SUPABASE_URL === "https://supabase-test.mylegacyfortress.com";

test.describe.configure({ mode: "serial" });

let adminClient: SupabaseClient;
let organisationId = "";
const users: Array<{ id: string; email: string }> = [];
const totpFactors = new Map<string, { id: string; secret: string; lastStep?: number }>();

test.beforeAll(async () => {
  test.skip(!requiredHostedFlag, "Staging browser acceptance requires explicit authorization.");
  if (!targetIsStaging) throw new Error("staging_browser_target_mismatch");
  if (!/^[0-9a-f]{40}$/.test(EXPECTED_SHA)) throw new Error("staging_browser_expected_sha_missing");
  if (!ANON_KEY || !SERVICE_KEY) throw new Error("staging_browser_credentials_missing");

  const version = await fetch(`${BASE_URL}/api/version`).then((response) => response.json());
  if (version.env !== "staging" || version.commitSha !== EXPECTED_SHA) {
    throw new Error("staging_browser_version_mismatch");
  }

  adminClient = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const platform = await createUser("platform");
  const enterprise = await createUser("enterprise");
  const personal = await createUser("personal");
  await seedCompletedPersonalOnboarding(personal.id);
  // Own vaults need a subscription since 8 Dec 2026: the synthetic owner gets a manual Premium plan (TEST only), as the vault-access acceptance does.
  const premium = await adminClient.from("billing_profiles").upsert({ user_id: personal.id, account_plan: "premium", plan_status: "active", plan_source: "manual" }, { onConflict: "user_id" });
  if (premium.error) throw premium.error;
  await createUser("signout"); // users[3]: only for the "Sign out on every device" support action (20 Nov 2026)
  // Offers check: created before any Admin page loads, because the account list is cached for a minute.
  await seedOfferRecipients(10);

  const adminRow = await adminClient.from("admin_users").insert({
    email_normalized: platform.email,
    user_id: platform.id,
    display_name: "Staging Platform Admin",
    status: "active",
    is_master: false,
    role: "super_admin",
  });
  if (adminRow.error) throw adminRow.error;

  const organisation = await adminClient.from("enterprise_organisations").insert({
    legal_name: `Staging Boundary ${RUN_MARKER}`,
    trading_name: `Staging Boundary ${RUN_MARKER}`,
    organisation_type: "employer",
    status: "active",
    created_by_user_id: platform.id,
  }).select("id").single();
  if (organisation.error || !organisation.data) throw organisation.error ?? new Error("staging_browser_organisation_missing");
  organisationId = organisation.data.id;

  const membership = await adminClient.from("enterprise_memberships").insert({
    organisation_id: organisationId,
    user_id: enterprise.id,
    email_normalized: enterprise.email,
    full_name: "Staging Enterprise Admin",
    organisation_role: "organisation_admin",
    membership_status: "active",
    onboarding_status: "complete",
    consent_status: "accepted",
    synthetic_run_marker: RUN_MARKER,
    created_by_user_id: platform.id,
    updated_by_user_id: platform.id,
  });
  if (membership.error) throw membership.error;
});

test.afterAll(async () => {
  if (!adminClient) return;
  await adminClient.from("enterprise_memberships").delete().eq("synthetic_run_marker", RUN_MARKER);
  if (organisationId) await adminClient.from("enterprise_organisations").delete().eq("id", organisationId);
  for (const user of users) {
    await adminClient.from("admin_users").delete().eq("user_id", user.id);
    await adminClient.auth.admin.deleteUser(user.id);
  }
});

test("platform admin remains in admin context while using users, invitations, organisation resources and account menu", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, users[0].email, "/admin");
  await expect(page).toHaveURL(`${BASE_URL}/admin`);
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await page.goto(`${BASE_URL}/admin/users`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Customers", exact: true })).toBeVisible();
  // Owner, 16 Nov 2026: newest accounts listed without searching, test accounts hidden, Refresh beside search.
  await expect(page.getByText("Newest accounts first")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Refresh" })).toBeVisible();
  await expect(page.getByText("Show test accounts")).toBeVisible();
  // Admin Inbox: search and Refresh at the top, filters, account details and counts only.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/admin/inbox`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Inbox", exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Refresh" })).toBeVisible();
  for (const label of ["New accounts", "Plans", "Links", "Documents", "Needs you"]) await expect(page.getByRole("button", { name: new RegExp(`^${label}`) })).toBeVisible();
  const started = Date.now();
  page.on("response", (response) => { if (response.url().includes("/api/internal/admin/inbox")) console.log(`Admin inbox API ${response.status()} after ${Math.round((Date.now() - started) / 1000)}s`); });
  await expect(page.locator(".lf-admin-inbox-list li").first().or(page.getByText("Nothing here in the last 30 days."))).toBeVisible({ timeout: 60_000 });
  console.log(`Admin inbox loaded in ${Math.round((Date.now() - started) / 1000)}s with ${await page.locator(".lf-admin-inbox-list li").count()} items`);
  await expect(page.getByText("Loading…")).toHaveCount(0);
  const inboxShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (inboxShot) console.log(`Phone-shot: admin-inbox ${inboxShot.toString("base64")}`);
  await page.getByText("Show test accounts").click();
  await expect(page.locator(".lf-admin-inbox-list li").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  console.log(`Admin inbox with test accounts: ${await page.locator(".lf-admin-inbox-list li").count()} items`);
  const inboxTestsShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (inboxTestsShot) console.log(`Phone-shot: admin-inbox-with-tests ${inboxTestsShot.toString("base64")}`);
  // Home on a phone (owner, 10 Dec 2026): what needs you, then four areas; the figures are in Reports.
  await page.goto(`${BASE_URL}/admin`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: /^Open Platform Admin menu/ })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Platform Admin quick navigation" }).getByRole("button", { name: "Menu" })).toBeVisible();
  await expect(page.locator(".lf-admin-home-summary strong")).toHaveText(/All clear|need(s)? you today/, { timeout: 60_000 });
  await expect(page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: /Reports/ })).toBeVisible();
  const homeShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (homeShot) console.log(`Phone-shot: admin-home ${homeShot.toString("base64")}`);
  await page.goto(`${BASE_URL}/admin/reports`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".lf-admin-tiles li").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Sign-ups", exact: true })).toBeVisible({ timeout: 60_000 });
  const overviewShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (overviewShot) console.log(`Phone-shot: admin-reports ${overviewShot.toString("base64")}`);
  await page.locator(".lf-admin-funnel-details summary").click();
  await page.getByRole("heading", { name: "Sign-ups", exact: true }).scrollIntoViewIfNeeded();
  const stepsShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (stepsShot) console.log(`Phone-shot: admin-overview-steps ${stepsShot.toString("base64")}`);
  await page.locator(".lf-admin-tiles").scrollIntoViewIfNeeded();
  const tilesShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (tilesShot) console.log(`Phone-shot: admin-overview-tiles ${tilesShot.toString("base64")}`);
  // Analytics (owner, 5 Dec 2026): what customers recorded, sharing and legal access, banded values only.
  await expect(page.getByRole("heading", { name: "Sharing and legal access" })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("heading", { name: "What customers have recorded" }).scrollIntoViewIfNeeded();
  const recordedShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (recordedShot) console.log(`Phone-shot: admin-analytics-recorded ${recordedShot.toString("base64")}`);
  await page.getByRole("heading", { name: "Estate values" }).scrollIntoViewIfNeeded();
  const valuesShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (valuesShot) console.log(`Phone-shot: admin-analytics-values ${valuesShot.toString("base64")}`);
  await expect(page.locator('a[href*="segment=band"]')).toHaveCount(0);
  await page.locator('.lf-admin-tile-link[href="/admin/users?segment=no_will"]').click();
  await expect(page.locator(".lf-admin-segment")).toContainText("Customers with no Will recorded", { timeout: 60_000 });
  const segmentShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (segmentShot) console.log(`Phone-shot: admin-no-will-list ${segmentShot.toString("base64")}`);
  // Offers end to end (owner, 5–6 Dec 2026), synthetic people only. On TEST, test accounts are included but never
  // emailed, so the campaign records them as "not sent" while links, the offer page and claims are still counted.
  await page.goto(`${BASE_URL}/admin/offers`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: "New campaign" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("tab", { name: "Providers" }).click();
  await page.getByLabel("Name", { exact: true }).fill(`Synthetic Will Co ${RUN_MARKER.slice(-6)}`);
  await page.getByLabel("Website").fill("https://wills.example.com");
  await page.getByRole("button", { name: "Add provider" }).click();
  await expect(page.getByText("Provider added.")).toBeVisible({ timeout: 30_000 });
  const providersShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (providersShot) console.log(`Phone-shot: admin-offers-providers ${providersShot.toString("base64")}`);
  await page.getByRole("tab", { name: "New campaign" }).click();
  await page.locator('select[data-question="signedUp"]').selectOption("30d");
  await page.locator('select[data-question="will"]').selectOption("none");
  await expect(page.locator(".lf-admin-segment-sentence")).toContainText("have no Will", { timeout: 30_000 });
  await page.locator('select[data-question="will"]').selectOption("any");
  await expect(page.locator(".lf-admin-offer-count strong").nth(2)).not.toHaveText(/…|–|Fewer than 10/, { timeout: 90_000 });
  const audienceShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (audienceShot) console.log(`Phone-shot: admin-offers-audience ${audienceShot.toString("base64")}`);
  const providerRow = await adminClient.from("offer_providers").select("id").eq("name", `Synthetic Will Co ${RUN_MARKER.slice(-6)}`).single();
  if (providerRow.error || !providerRow.data) throw providerRow.error ?? new Error("provider_missing");
  // Step 2: design from blocks (owner, 6 Dec 2026).
  await page.getByRole("button", { name: "Next: design the email" }).click();
  await page.getByLabel("Start from a template").selectOption("built:announcement");
  await page.locator('select[data-field="provider"]').selectOption(providerRow.data.id);
  await page.getByLabel("Subject", { exact: true }).fill("Synthetic offer");
  await page.getByLabel(/^Preview text/).fill("Synthetic preview text");
  await page.locator(".lf-designer-block").filter({ hasText: "Text" }).first().click();
  await page.getByLabel("Text", { exact: true }).fill("Synthetic acceptance only. [Read more](https://wills.example.com/more)");
  await page.locator(".lf-designer-block").filter({ hasText: "Button to the provider" }).first().click();
  await page.getByLabel("Web address").fill("https://wills.example.com/book");
  await page.getByLabel("Button text").fill("Book a call");
  await page.locator(".lf-designer-palette").getByRole("button", { name: /See the offer/ }).click();
  await expect(page.frameLocator('iframe[title="Email preview"]').getByText("Hi Sam")).toBeVisible({ timeout: 30_000 });
  await expect(page.frameLocator('iframe[title="Email preview"]').getByText("Book a call")).toBeVisible();
  const designShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css", fullPage: false }).catch(() => null);
  if (designShot) console.log(`Phone-shot: admin-offers-design ${designShot.toString("base64")}`);
  await page.locator(".lf-designer-preview").scrollIntoViewIfNeeded();
  await expect(page.frameLocator('iframe[title="Email preview"]').getByText("See the offer")).toBeVisible({ timeout: 30_000 });
  const previewShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (previewShot) console.log(`Phone-shot: admin-offers-preview ${previewShot.toString("base64")}`);
  // Step 3: name, code, checklist.
  await page.getByRole("button", { name: "Next: test and send" }).click();
  await page.getByLabel("Campaign name (only admins see this)").fill(`Synthetic campaign ${RUN_MARKER.slice(-6)}`);
  await page.getByLabel(/^Offer code/).fill("LFTEST1");
  await expect(page.locator(".lf-admin-checklist li.is-todo")).toHaveCount(0, { timeout: 30_000 });
  const checklistShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (checklistShot) console.log(`Phone-shot: admin-offers-checklist ${checklistShot.toString("base64")}`);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved as a draft.")).toBeVisible({ timeout: 30_000 });
  const card = page.locator(".lf-admin-campaign").filter({ hasText: `Synthetic campaign ${RUN_MARKER.slice(-6)}` });
  await card.getByRole("button", { name: "Send for approval" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Send for approval" }).click();
  await expect(card.getByText("Waiting for another admin to approve")).toBeVisible({ timeout: 30_000 });
  await expect(card.getByRole("button", { name: "Approve" })).toHaveCount(0);
  // A second person approves (fixture: the database refuses the writer as approver).
  const campaignRow = await adminClient.from("admin_offer_campaigns").select("id,created_by,page_token").eq("name", `Synthetic campaign ${RUN_MARKER.slice(-6)}`).single();
  if (campaignRow.error || !campaignRow.data) throw campaignRow.error ?? new Error("campaign_missing");
  const selfApproval = await adminClient.from("admin_offer_campaigns").update({ status: "approved", approved_by: campaignRow.data.created_by, approved_at: new Date().toISOString() }).eq("id", campaignRow.data.id);
  expect(selfApproval.error, "the writer must not be able to approve").toBeTruthy();
  // Partner approval (owner, 11 Dec 2026): a campaign in a partner's name can't be approved without the partner.
  const partnerBranded = await adminClient.from("admin_offer_campaigns").insert({
    created_by: campaignRow.data.created_by, name: `Synthetic partner campaign ${RUN_MARKER.slice(-6)}`, subject: "Synthetic", body_text: "Synthetic",
    provider_id: providerRow.data.id, page_token: `synthetic-${RUN_MARKER}`.slice(0, 40).padEnd(16, "x"), audience: { organisationId },
    brand_organisation_id: organisationId, partner_approval: "waiting", status: "approved", approved_by: users[1].id, approved_at: new Date().toISOString(),
  }).select("id").maybeSingle();
  expect(partnerBranded.error, "a partner-branded campaign must wait for the partner").toBeTruthy();
  const approval = await adminClient.from("admin_offer_campaigns").update({ status: "approved", approved_by: users[1].id, approved_at: new Date().toISOString() }).eq("id", campaignRow.data.id);
  if (approval.error) throw approval.error;
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: /^Campaigns/ }).click();
  await card.getByRole("button", { name: "Send now" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Send now" }).click();
  await expect(page.getByText(/^Sent to /)).toBeVisible({ timeout: 120_000 });
  await card.locator(".lf-admin-tracked-links summary").click();
  const offerPageUrl = await card.locator(".lf-admin-tracked-links code").first().innerText();
  const linkUrl = await card.locator(".lf-admin-tracked-links code").nth(1).innerText();
  expect(offerPageUrl).toContain(`/offers/${campaignRow.data.page_token}`);
  // Someone opens the offer, takes the code and goes to the provider (counted, never who).
  const visitor = await page.context().browser()!.newPage({ viewport: { width: 390, height: 844 } });
  await visitor.goto(offerPageUrl, { waitUntil: "domcontentloaded" });
  await Promise.all([visitor.waitForURL(/\/offers\/[^/]+\/code$/, { timeout: 30_000 }), visitor.getByRole("button", { name: "Get my offer code" }).click()]);
  await expect(visitor.locator(".lf-offer-code")).toContainText("LFTEST1", { timeout: 30_000 });
  const offerShot = await visitor.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (offerShot) console.log(`Phone-shot: offer-page ${offerShot.toString("base64")}`);
  const redirect = await visitor.request.get(linkUrl, { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  expect(redirect.headers().location).toBe("https://wills.example.com/more");
  await visitor.close();
  const sends = await adminClient.from("admin_offer_campaign_sends").select("status,unsubscribe_token").eq("campaign_id", campaignRow.data.id);
  expect((sends.data ?? []).every((row) => row.status === "suppressed_test"), "test addresses are never emailed").toBe(true);
  expect((sends.data ?? []).length).toBeGreaterThanOrEqual(10);
  const unsubscribe = await fetch(`${BASE_URL}/api/offers/unsubscribe?token=${sends.data![0].unsubscribe_token}`, { method: "POST" });
  expect(unsubscribe.status).toBe(200);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: /^Campaigns/ }).click();
  const report = card.locator(".lf-admin-campaign-report");
  await expect(report).toContainText("Fewer than 5", { timeout: 30_000 });
  await card.scrollIntoViewIfNeeded();
  const reportShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css" }).catch(() => null);
  if (reportShot) console.log(`Phone-shot: admin-offers-report ${reportShot.toString("base64")}`);
  const counted = await adminClient.from("admin_offer_campaigns").select("page_views,claims,unsubscribes,sent_count").eq("id", campaignRow.data.id).single();
  expect(counted.data).toMatchObject({ page_views: 1, claims: 1, unsubscribes: 1, sent_count: 0 });
  const clicks = await adminClient.from("admin_offer_campaign_links").select("clicks").eq("campaign_id", campaignRow.data.id).order("position");
  expect(clicks.data?.[0]?.clicks).toBe(1);
  // Customer page: each count opens its details; names and file details are never shown (16 Nov 2026).
  await page.goto(`${BASE_URL}/admin/users/${encodeURIComponent(users[0].id)}`, { waitUntil: "domcontentloaded" });
  const peopleTile = page.getByRole("button", { name: /^People/ });
  await expect(peopleTile).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Trusted people" })).toHaveCount(0);
  // Support actions (20 Nov 2026): sign-in help only; test addresses are never emailed.
  const supportActions = page.getByRole("region", { name: "Support actions" });
  await expect(supportActions).toBeVisible();
  await expect(supportActions.getByRole("button", { name: "Send password reset link" })).toBeDisabled();
  await expect(supportActions.getByText("Test address: no email is sent.").first()).toBeVisible();
  await expect(supportActions.getByRole("button", { name: "Sign out on every device" })).toBeEnabled();
  // Sign out everywhere really ends the customer's sessions: their refresh token stops working.
  const target = users[3];
  const customerClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const customerAuth = await customerClient.auth.signInWithPassword({ email: target.email, password: PASSWORD });
  expect(customerAuth.error).toBeNull();
  const refreshToken = customerAuth.data.session?.refresh_token ?? "";
  await page.goto(`${BASE_URL}/admin/users/${encodeURIComponent(target.id)}`, { waitUntil: "domcontentloaded" });
  const targetActions = page.getByRole("region", { name: "Support actions" });
  await expect(targetActions).toBeVisible({ timeout: 30_000 });
  await targetActions.getByRole("button", { name: "Sign out on every device" }).click();
  await targetActions.getByLabel("Reason (for the audit log)").fill("Release check: synthetic account");
  await targetActions.getByRole("button", { name: "Sign out on every device" }).last().click();
  await expect(targetActions.getByText(/Signed out everywhere/)).toBeVisible({ timeout: 30_000 });
  const refreshed = await createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } }).auth.refreshSession({ refresh_token: refreshToken });
  expect(refreshed.error, "the old refresh token no longer works").not.toBeNull();
  const signedOutShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css", fullPage: true }).catch(() => null);
  if (signedOutShot) console.log(`Phone-shot: admin-support-signed-out ${signedOutShot.toString("base64")}`);
  await page.goto(`${BASE_URL}/admin/users/${encodeURIComponent(users[0].id)}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: /^People/ })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /^Records/ }).click();
  await expect(page.getByRole("region", { name: "Records" })).toBeVisible();
  const detailShot = await page.screenshot({ type: "jpeg", quality: 60, scale: "css", fullPage: true }).catch(() => null);
  if (detailShot) console.log(`Phone-shot: admin-customer-records ${detailShot.toString("base64")}`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE_URL}/admin/invitations`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Invitations", exact: true })).toBeVisible();
  await expect(page.getByText("Platform Admin", { exact: true }).first()).toBeVisible();
  await page.goto(`${BASE_URL}/admin/organisations/${organisationId}`, { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(new RegExp(`/admin/organisations/${organisationId}`));
  await expect(page).not.toHaveURL(/\/enterprise/);
  // ADMIN_PARTNER organisation detail: seats, details, actions; a reason is needed to suspend.
  await expect(page.getByRole("heading", { name: "Details", exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Members’ Vaults stay private", { exact: false })).toBeVisible();
  const desktopShot = await page.screenshot({ type: "jpeg", quality: 45, scale: "css", fullPage: true }).catch(() => null);
  if (desktopShot) console.log(`Phone-shot: admin-organisation-detail ${desktopShot.toString("base64")}`);
  // Onboarding checklist and View as partner (owner decision 23 Nov 2026): look only, nothing changed.
  await expect(page.getByRole("heading", { name: /^(Onboarding|Partner is live)$/ })).toBeVisible();
  await page.getByRole("link", { name: "View as partner" }).click();
  await expect(page.getByText("Look only: nothing can be changed here.", { exact: false })).toBeVisible({ timeout: 30_000 });
  const viewAsShot = await page.screenshot({ type: "jpeg", quality: 45, scale: "css", fullPage: true }).catch(() => null);
  if (viewAsShot) console.log(`Phone-shot: admin-view-as-partner ${viewAsShot.toString("base64")}`);
  await page.getByRole("link", { name: "Back to Admin" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/organisations/${organisationId}`));
  await expect(page.getByRole("heading", { name: "Details", exact: true })).toBeVisible({ timeout: 20_000 });
  const suspend = page.getByRole("button", { name: "Suspend", exact: true });
  if (await suspend.isVisible().catch(() => false)) {
    await suspend.click();
    await expect(page.getByRole("button", { name: "Suspend organisation" })).toBeDisabled();
    await page.getByRole("button", { name: "Cancel" }).click();
  }
  await assertAccountMenu(page);
});

test("enterprise admin is organisation-scoped and cannot use platform administration", async ({ page }) => {
  const session = await signIn(page, users[1].email, "/enterprise");
  await expect(page.getByText(/Enterprise Operations/i).first()).toBeVisible();
  await assertAccountMenu(page);
  await page.goto(`${BASE_URL}/admin`, { waitUntil: "domcontentloaded" });
  await assertDeniedWorkspace(page, /Admin access is restricted|Access denied|Sign in/i);
  const responseStatus = await page.evaluate(async (accessToken) => (await fetch("/api/internal/admin/admin-users", {
    headers: { Authorization: `Bearer ${accessToken}` },
  })).status, session.access_token);
  expect(responseStatus).toBe(403);
});

test("personal user cannot enter administrative workspaces", async ({ page }) => {
  const session = await signIn(page, users[2].email, "/dashboard");
  await assertAccountMenu(page);
  await page.goto(`${BASE_URL}/admin`, { waitUntil: "domcontentloaded" });
  await assertDeniedWorkspace(page, /Admin access is restricted|Access denied|Sign in/i);
  const adminResponseStatus = await page.evaluate(async (accessToken) => (await fetch("/api/internal/admin/admin-users", {
    headers: { Authorization: `Bearer ${accessToken}` },
  })).status, session.access_token);
  expect(adminResponseStatus).toBe(403);
  await page.goto(`${BASE_URL}/enterprise`, { waitUntil: "domcontentloaded" });
  await assertDeniedWorkspace(page, /Access denied|Enterprise workspace unavailable|Sign in/i);
});

// Phone-size diagnostics (owner reports, 1 Nov 2026). They report what they find as GitHub notices
// and never fail the release: the findings are fixed in follow-up changes.
function notice(title: string, message: string) {
  console.log(`::notice title=${title}::${message.replace(/\r?\n/g, " | ").slice(0, 900)}`);
}

async function widestOverflow(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const offenders: string[] = [];
    for (const element of Array.from(document.querySelectorAll("body *"))) {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.right <= width + 1) continue;
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || style.display === "none" || style.position === "fixed" && rect.left >= width) continue;
      // Report the outermost offender only: skip elements whose parent already overflows.
      const parent = element.parentElement?.getBoundingClientRect();
      if (parent && parent.right > width + 1) continue;
      const className = typeof element.className === "string" ? element.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
      offenders.push(`${element.tagName.toLowerCase()}${className ? `.${className}` : ""} w=${Math.round(rect.width)} right=${Math.round(rect.right)}`);
      if (offenders.length >= 8) break;
    }
    return { width, scrollWidth: document.documentElement.scrollWidth, offenders };
  });
}

test("phone: platform admin and partner pages fit the screen", async ({ browser }) => {
  test.setTimeout(900_000);
  // Owner, 16 Nov 2026: every page checked at phone AND laptop size (desk pictures are "desk-…").
  const review = async (email: string, home: string, paths: string[], label: string, desk = false) => {
    const page = desk ? await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage() : await iphonePage(browser);
    await signIn(page, email, home);
    for (const path of paths) {
      const started = Date.now();
      await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" }).catch(() => null);
      await page.waitForTimeout(1500);
      await page.getByText(/^(Checking admin access|Checking organisation access|Loading commercial register|Loading…)$/).first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => null);
      await page.locator(".lf-workspace-outline").first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => null);
      console.log(`Admin-ready: ${label} ${path} ${Date.now() - started}ms`);
      const onSignIn = await page.getByText(/Sign in to (Platform Admin|the partner portal)/).first().isVisible().catch(() => false);
      expect(onSignIn, `${label} ${path} stuck on staff sign-in`).toBe(false);
      const result = await widestOverflow(page);
      console.log(`Admin-fit: ${desk ? "desk-" : ""}${label} ${path} ${result.scrollWidth > result.width + 1 ? `TOO WIDE ${result.scrollWidth}px: ${result.offenders.slice(0, 4).join("; ")}` : "fits"}`);
      const shot = await page.screenshot({ type: "jpeg", quality: 40, scale: "css", fullPage: true }).catch(() => null);
      if (shot) console.log(`Phone-shot: ${desk ? "desk-" : ""}${label}${path.replace(/[^a-z0-9]+/gi, "-")} ${shot.toString("base64")}`);
    }
    await page.context().close();
  };
  const adminPaths = [
    "/admin", "/admin/inbox", "/admin/users", `/admin/users/${encodeURIComponent(users[0].id)}`, "/admin/invitations", "/admin/access", "/admin/support", "/admin/probate", "/admin/verification", "/admin/authorities",
    "/admin/organisations", `/admin/organisations/${organisationId}`, "/admin/licences", "/admin/audit", "/admin/system-health", "/admin/admin-users", "/admin/roles", "/admin/settings",
  ];
  await review(users[0].email, "/admin", adminPaths, "admin");
  await review(users[0].email, "/admin", adminPaths, "admin", true);
  await review(users[1].email, "/enterprise", [
    "/enterprise", "/enterprise?tab=users", "/enterprise?tab=invitations", "/enterprise?tab=registration-links", "/enterprise?tab=reports", `/enterprise/organisations/${organisationId}`,
  ], "partner");
  await review(users[1].email, "/enterprise", ["/enterprise", "/enterprise?tab=users", `/enterprise/organisations/${organisationId}`], "partner", true);
});
// Desktop layout check on all three logins (owner, 12 Dec 2026: "on desktop some of the rendering and layouts have
// drifted … check that this doesn't happen anywhere else"). Chrome at laptop and wide sizes, and Safari's engine
// (WebKit), because the owner uses a Mac. Each page is checked for words overlapping boxes and buttons, tick boxes
// pulled away from their words, and anything sticking out of its card or the window.
async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = [];
    const name = (element: Element) => {
      const className = typeof element.className === "string" ? element.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
      const text = (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
      return `${element.tagName.toLowerCase()}${className ? `.${className}` : ""}${text ? ` "${text}"` : ""}`;
    };
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      // checkVisibility also catches content inside a closed <details> (for example "More filters").
      const shown = typeof (element as HTMLElement).checkVisibility === "function" ? (element as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) : true;
      return shown && rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.05;
    };
    // Inside a sideways-scrolling strip (phone-style chip rows, wide tables), being past the edge is by design.
    const scrolls = (element: Element) => { for (let node = element.parentElement; node; node = node.parentElement) { const x = getComputedStyle(node).overflowX; if (x === "auto" || x === "scroll") return true; } return false; };
    const iconText = (element: Element | null) => Boolean(element?.closest(".lf-icon, .material-symbols-rounded, .material-symbols-outlined, [aria-hidden='true']"));
    const root = document.querySelector(".lf-admin-shell-content, .lf-main-content, main") ?? document.body;
    const width = document.documentElement.clientWidth;
    // 1. Tick boxes and round choices sit beside their own words.
    for (const control of Array.from(root.querySelectorAll('input[type="checkbox"], input[type="radio"]'))) {
      const label = control.closest("label");
      if (!label || !visible(control) || !visible(label)) continue;
      const box = control.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(label);
      const words = Array.from(range.getClientRects()).filter((rect) => rect.width > 2 && !(rect.left >= box.left - 1 && rect.right <= box.right + 1 && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1));
      if (!words.length) continue;
      const first = words.reduce((a, b) => (a.top < b.top - 2 || (Math.abs(a.top - b.top) <= 2 && a.left < b.left) ? a : b));
      const gap = first.left - box.right;
      if (box.width > 44 || gap > 40 || gap < -2 || Math.abs((first.top + first.bottom) / 2 - (box.top + box.bottom) / 2) > 24) problems.push(`tick box apart from its words: ${name(label)} box=${Math.round(box.width)}x${Math.round(box.height)} gap=${Math.round(gap)}`);
    }
    // 2. Words drawn over a box or button they don't belong to.
    const controls = Array.from(root.querySelectorAll("input:not([type=hidden]), select, textarea, button")).filter(visible).filter((element) => !(element instanceof HTMLInputElement && element.type === "file") && getComputedStyle(element).opacity !== "0");
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const texts: Array<{ node: Text; rects: DOMRect[] }> = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!(node.textContent ?? "").trim() || !node.parentElement || !visible(node.parentElement) || iconText(node.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      texts.push({ node: node as Text, rects: Array.from(range.getClientRects()) });
    }
    for (const control of controls) {
      const box = control.getBoundingClientRect();
      for (const text of texts) {
        if (control.contains(text.node) || text.node.parentElement?.closest("label")?.contains(control) && control instanceof HTMLInputElement && (control.type === "checkbox" || control.type === "radio")) continue;
        const hit = text.rects.find((rect) => Math.min(rect.right, box.right) - Math.max(rect.left, box.left) > 6 && Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 6);
        if (hit && getComputedStyle(text.node.parentElement as Element).position !== "absolute") {
          problems.push(`words over a control: ${name(text.node.parentElement as Element)} over ${name(control)}`);
          break;
        }
      }
      if (problems.length > 12) break;
    }
    // 3. Anything sticking out of its card or the window.
    for (const element of Array.from(root.querySelectorAll("*"))) {
      if (!visible(element) || scrolls(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.right > width + 1 && getComputedStyle(element).position !== "fixed") { problems.push(`past the window edge: ${name(element)} right=${Math.round(rect.right)}`); continue; }
      const card = element.parentElement?.closest("section, article, fieldset, form, [class*='card'], [class*='panel']");
      if (!card || card === element) continue;
      const cardRect = card.getBoundingClientRect();
      const style = getComputedStyle(card);
      if (style.overflowX !== "visible") continue;
      if (rect.right > cardRect.right + 4 && rect.width < cardRect.width * 3) problems.push(`sticks out of ${name(card).split(" ")[0]}: ${name(element)} by ${Math.round(rect.right - cardRect.right)}px`);
      if (problems.length > 20) break;
    }
    return Array.from(new Set(problems)).slice(0, 15);
  });
}

test("desktop: layout check on all three logins (Chrome and Safari engine)", async ({ browser }) => {
  test.setTimeout(1_200_000);
  const found: string[] = [];
  const { webkit } = await import("@playwright/test");
  const safari = await webkit.launch().catch((error) => { console.log(`Desk-layout: Safari engine unavailable ${String(error).slice(0, 120)}`); return null; });
  const engines: Array<{ label: string; browser: import("@playwright/test").Browser; widths: number[] }> = [{ label: "chrome", browser, widths: [1100, 1440] }];
  if (safari) engines.push({ label: "safari", browser: safari, widths: [1100] });
  const tabs: Record<string, string[]> = { "/admin/offers": ["New campaign", "Saved audiences", "Providers"], "/enterprise?tab=campaigns": [] };
  const review = async (engine: (typeof engines)[number], viewport: number, email: string, home: string, paths: string[], who: string) => {
    const context = await engine.browser.newContext({ viewport: { width: viewport, height: 900 } });
    const page = await context.newPage();
    await signIn(page, email, home);
    const check = async (where: string) => {
      const problems = await layoutProblems(page).catch((error) => [`check failed ${String(error).slice(0, 80)}`]);
      const tag = `${engine.label}-${viewport} ${who} ${where}`;
      console.log(`Desk-layout: ${tag} ${problems.length ? `PROBLEMS ${problems.join(" | ")}` : "ok"}`);
      if (problems.length) found.push(`${tag}: ${problems.slice(0, 3).join(" | ")}`);
      // Design review (owner, 18 Dec 2026): keep a picture of every customer page on a laptop as well, so the screens
      // can be reviewed for drift after each release, not only when a problem is detected.
      const keep = problems.length || (who === "vault" && engine.label === "chrome" && viewport === 1440);
      if (keep) {
        const shot = await page.screenshot({ type: "jpeg", quality: 45, scale: "css", fullPage: true }).catch(() => null);
        if (shot) console.log(`Phone-shot: desk-${engine.label}-${viewport}-${who}${where.replace(/[^a-z0-9]+/gi, "-")} ${shot.toString("base64")}`);
      }
    };
    for (const path of paths) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" }).catch(() => null);
      await page.getByText(/^(Checking admin access|Checking organisation access|Loading commercial register|Loading…)$/).first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => null);
      await page.locator(".lf-workspace-outline").first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => null);
      // Wait for the real page, not the loading shell (18 Dec 2026: the laptop pictures showed only the grey loading boxes).
      await page.locator(".lf-shell-loading, [aria-label='Checking session']").first().waitFor({ state: "hidden", timeout: 30_000 }).catch(() => null);
      await page.locator("main h1, main h2").first().waitFor({ state: "visible", timeout: 20_000 }).catch(() => null);
      await page.waitForTimeout(2500);
      await check(path);
      for (const tabName of tabs[path] ?? []) {
        const tab = page.getByRole("tab", { name: tabName }).or(page.getByRole("link", { name: tabName })).first();
        if (!(await tab.isVisible().catch(() => false))) continue;
        await tab.click().catch(() => null);
        await page.waitForTimeout(1500);
        await check(`${path} › ${tabName}`);
      }
    }
    await context.close();
  };
  const adminPaths = ["/admin", "/admin/inbox", "/admin/reports", "/admin/requests", "/admin/users", `/admin/users/${encodeURIComponent(users[2].id)}`, "/admin/offers", "/admin/invitations", "/admin/access", "/admin/support",
    "/admin/probate", "/admin/verification", "/admin/authorities", "/admin/organisations", `/admin/organisations/${organisationId}`, "/admin/licences", "/admin/partner-branding", "/admin/audit", "/admin/system-health", "/admin/admin-users", "/admin/roles", "/admin/settings"];
  const partnerPaths = ["/enterprise", "/enterprise?tab=users", "/enterprise?tab=invitations", "/enterprise?tab=registration-links", "/enterprise?tab=campaigns", "/enterprise?tab=reports", `/enterprise/organisations/${organisationId}`];
  const vaultPaths = ["/dashboard", "/finances", "/property", "/legal", "/legal/power-of-attorney", "/funeral-wishes", "/gifts", "/personal/gifts", "/business", "/personal", "/cars-transport", "/people-access?view=people", "/people-access?view=shared", "/people-access?view=after",
    "/notifications", "/profile", "/settings", "/account/security", "/account/billing", "/account/recently-deleted", "/account/executor-pack", "/executor-letters", "/estate-summary", "/family-pack", "/memories", "/account/terms", "/identity/verify", "/help"];
  for (const engine of engines) {
    for (const viewport of engine.widths) {
      await review(engine, viewport, users[0].email, "/admin", adminPaths, "admin");
      await review(engine, viewport, users[1].email, "/enterprise", partnerPaths, "partner");
      await review(engine, viewport, users[2].email, "/dashboard", vaultPaths, "vault");
    }
  }
  await safari?.close();
  console.log(`Desk-layout-summary: ${found.length} page(s) with problems`);
  for (const line of found) console.log(`Desk-layout-found: ${line}`);
  expect(found, "desktop layout problems (see Desk-layout lines and desk- pictures)").toEqual([]);
});

// iPhone-like page (mobile layout viewport + touch) so pages widen the way Safari does.
async function iphonePage(browser: import("@playwright/test").Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
  return context.newPage();
}

test("phone: owner pages fit the screen", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await iphonePage(browser);
  await signIn(page, users[2].email, "/dashboard");
  for (const path of ["/dashboard", "/finances", "/legal", "/legal/power-of-attorney", "/legal/power-of-attorney?add=1", "/people-access", "/people-access?view=people&group=trusted_contacts&add=1", "/profile", "/settings", "/account/security", "/identity/verify"]) {
    await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const result = await widestOverflow(page);
    // Content can be clipped (overflow hidden) without the page scrolling, so list anything past the edge.
    console.log(`Phone-fit: ${path} ${result.offenders.length ? `CUT OFF (page ${result.scrollWidth}px/${result.width}px): ${result.offenders.join("; ")}` : "fits"}`);
    console.log(`Phone-shift: ${path} ${await layoutShifts(page)}`);
    // A small screenshot in the log for visual review against the design (synthetic account only).
    const shot = await page.screenshot({ type: "jpeg", quality: 45, scale: "css" }).catch(() => null);
    if (shot) console.log(`Phone-shot: ${path} ${shot.toString("base64")}`);
  }
  await page.context().close();
});

test("phone: owner records a Power of Attorney by tapping and links a person", async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await iphonePage(browser);
  const log = (line: string) => console.log(`PoA-diag: ${line.slice(0, 400)}`);
  page.on("pageerror", (error) => log(`pageerror: ${error.message}`));
  await signIn(page, users[2].email, "/legal/power-of-attorney?add=1");
  await page.waitForTimeout(3000);
  // Tap each field like a person (a covered field would send the tap elsewhere).
  const name = page.getByLabel(/Document name/i).first();
  await name.tap();
  await page.keyboard.type("Synthetic Lasting Power of Attorney");
  const description = page.getByLabel(/Short description/i).first();
  await description.scrollIntoViewIfNeeded();
  await description.tap();
  await page.keyboard.type("Property and financial affairs, synthetic");
  log(`typed: name=${await name.inputValue()} description=${await description.inputValue()}`);
  expect(await name.inputValue()).toBe("Synthetic Lasting Power of Attorney");
  const saveAndAdd = page.locator("button.lf-v4-form-save").first();
  await saveAndAdd.scrollIntoViewIfNeeded();
  await saveAndAdd.tap();
  const dialog = page.getByRole("dialog").first();
  // Diagnostics (failed in 2 of 3 releases on 19 Nov 2026): if the panel doesn't open, record what is on screen.
  const opened = await dialog.waitFor({ state: "visible", timeout: 25_000 }).then(() => true).catch(() => false);
  if (!opened) {
    log(`no panel; url=${page.url()} status=${(await page.locator('[role="status"], [role="alert"], .lf-status, .lf-premium-sheet').allInnerTexts().catch(() => [])).join(" | ").replace(/\s+/g, " ").slice(0, 300)}`);
    log(`save button: ${await saveAndAdd.isVisible().catch(() => false)} ${await saveAndAdd.isEnabled().catch(() => false)} ${await saveAndAdd.innerText().catch(() => "")}`);
    const shot = await page.screenshot({ type: "jpeg", quality: 45, scale: "css" }).catch(() => null);
    if (shot) console.log(`Phone-shot: /poa-no-panel ${shot.toString("base64")}`);
  }
  await expect(dialog).toContainText("Add a person", { timeout: 5_000 });
  log("add-person panel open");
  // Choose an existing person: the role is already "Attorney", then a clear confirmation.
  await dialog.getByRole("button", { name: /Choose from People/i }).first().tap();
  await dialog.locator("button[aria-pressed]").filter({ hasText: /Select person|Selected/ }).first().tap();
  await dialog.getByRole("button", { name: /Add as Attorney/i }).tap();
  await expect(dialog).toContainText(/added as Attorney/i, { timeout: 20_000 });
  await expect(dialog.getByRole("button", { name: /Not now|Done/i }).or(dialog.getByRole("link", { name: /Add their email/i })).first()).toBeVisible();
  log(`confirmation: ${(await dialog.innerText()).replace(/\s+/g, " ").slice(0, 200)}`);
  const shoot = async (label: string) => { const shot = await page.screenshot({ type: "jpeg", quality: 45, scale: "css" }).catch(() => null); if (shot) console.log(`Phone-shot: ${label} ${shot.toString("base64")}`); };
  await shoot("/poa-confirmation");
  await dialog.getByRole("button", { name: /Not now|Done/i }).first().tap().catch(() => null);
  await page.waitForTimeout(1500);
  await page.getByText(/Your attorney/i).first().scrollIntoViewIfNeeded().catch(() => null);
  await shoot("/poa-record-people");
  // Person panel (va-n1), reached from the attorney's name on the record.
  const personHref = await page.locator(".lf-v52-record-person-copy a").first().getAttribute("href").catch(() => null);
  if (personHref) {
    await page.goto(`${BASE_URL}${personHref}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3500);
    await shoot("/person-panel");
    await page.locator(".lf-person-drawer-content").evaluate((node) => { node.scrollTop = node.scrollHeight; }).catch(() => null);
    await page.waitForTimeout(500);
    await shoot("/person-panel-lower");
  }
  await page.context().close();
});

// Document preview on a phone (owner, 13 Dec 2026: on iPhone the preview's close button didn't close it; the tap went
// to the form field underneath). Opens a document on a record and closes it with the X, the backdrop and Escape,
// in Chrome and Safari's engine with iPhone settings, then checks Edit details and Download still work.
test("phone: a document preview closes, and its actions work (Chrome and Safari engine)", async ({ browser }) => {
  test.setTimeout(240_000);
  const { webkit, devices } = await import("@playwright/test");
  const safari = await webkit.launch().catch(() => null);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const runs: Array<{ label: string; open: () => Promise<Page> }> = [
    { label: "chrome", open: () => iphonePage(browser) },
    ...(safari ? [{ label: "safari", open: async () => (await safari.newContext({ ...devices["iPhone 13"] })).newPage() }] : []),
  ];
  for (const run of runs) {
    const page = await run.open();
    const log = (line: string) => console.log(`Preview-check: ${run.label} ${line}`);
    // Open the Power of Attorney the earlier phone test recorded: its card on the list, then make sure it has a document.
    const shoot = async (label: string) => { const shot = await page.screenshot({ type: "jpeg", quality: 45, scale: "css" }).catch(() => null); if (shot) console.log(`Phone-shot: /preview-${run.label}-${label} ${shot.toString("base64")}`); };
    await signIn(page, users[2].email, "/legal/power-of-attorney");
    const tile = page.locator(".lf-asset-tile-main").first();
    if (!(await tile.waitFor({ state: "visible", timeout: 25_000 }).then(() => true).catch(() => false))) {
      log(`no record card; url=${page.url()} text=${(await page.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)}`);
      await shoot("no-card");
    }
    await tile.tap({ timeout: 10_000 });
    // The record's Documents section starts folded: open it.
    const documentsSection = page.getByRole("button", { name: /^Documents/ }).first();
    if (await documentsSection.waitFor({ state: "visible", timeout: 20_000 }).then(() => true).catch(() => false)) {
      if ((await documentsSection.getAttribute("aria-expanded")) !== "true") await documentsSection.tap();
    }
    const addDocument = page.locator('input[type="file"][aria-label="Add document"]').first();
    await addDocument.waitFor({ state: "attached", timeout: 25_000 }).catch(async () => { log(`no Add document; url=${page.url()}`); await shoot("no-add-document"); });
    if (!(await page.locator(".lf-v52-document-open").first().isVisible().catch(() => false))) {
      await addDocument.setInputFiles({ name: `synthetic-statement-${run.label}.png`, mimeType: "image/png", buffer: png }, { timeout: 10_000 });
      await page.locator(".lf-v52-document-open").first().waitFor({ state: "visible", timeout: 30_000 }).catch(async () => { log("document not listed after upload"); await shoot("after-upload"); });
    }
    const openDoc = page.locator(".lf-v52-document-open").first();
    expect(await openDoc.isVisible(), `${run.label}: a document is listed`).toBe(true);
    const preview = page.locator(".lf-v52-document-overlay");
    // 1. The X closes it, and nothing underneath gets the tap.
    await openDoc.tap();
    await preview.waitFor({ state: "visible", timeout: 20_000 });
    const shot = await page.screenshot({ type: "jpeg", quality: 45, scale: "css" }).catch(() => null);
    if (shot) console.log(`Phone-shot: /preview-${run.label} ${shot.toString("base64")}`);
    expect(await preview.evaluate((node) => node.parentElement === document.body), `${run.label}: preview is drawn at the top of the page`).toBe(true);
    await page.getByRole("button", { name: "Close preview" }).tap();
    await expect(preview, `${run.label}: the X closes the preview`).toBeHidden({ timeout: 5_000 });
    expect(await page.evaluate(() => document.activeElement?.tagName ?? ""), `${run.label}: no field underneath was focused`).not.toMatch(/INPUT|TEXTAREA/);
    log("X closes");
    // 2. Tapping outside the panel closes it.
    await openDoc.tap();
    await preview.waitFor({ state: "visible", timeout: 20_000 });
    await page.mouse.click(5, 5);
    await expect(preview, `${run.label}: tapping outside closes the preview`).toBeHidden({ timeout: 5_000 });
    // 3. Escape closes it; Edit details opens the title box; Download starts a download.
    await openDoc.tap();
    await preview.waitFor({ state: "visible", timeout: 20_000 });
    const editDetails = page.getByRole("button", { name: /Edit details/i });
    if (await editDetails.isVisible().catch(() => false)) {
      await editDetails.tap();
      await expect(page.getByLabel("Document title"), `${run.label}: Edit details opens the title box`).toBeVisible();
      await page.getByRole("button", { name: "Cancel" }).last().tap();
    }
    const downloadButton = page.locator(".lf-v52-document-overlay").getByRole("button", { name: /^Download$/ });
    if (await downloadButton.isVisible().catch(() => false)) {
      const started = page.waitForEvent("download", { timeout: 20_000 }).then(() => true).catch(() => false);
      await downloadButton.tap();
      log(`download started: ${await started}`);
    }
    await page.keyboard.press("Escape");
    await expect(preview, `${run.label}: Escape closes the preview`).toBeHidden({ timeout: 5_000 });
    log("all closes work");
    await page.context().close();
  }
  await safari?.close();
});

test("design review: people screens on a phone and main pages on desktop", async ({ browser }) => {
  test.setTimeout(180_000);
  const shoot = async (target: import("@playwright/test").Page, label: string) => { const shot = await target.screenshot({ type: "jpeg", quality: 45, scale: "css" }).catch(() => null); if (shot) console.log(`Phone-shot: ${label} ${shot.toString("base64")}`); };
  const phone = await iphonePage(browser);
  await signIn(phone, users[2].email, "/people-access?view=people");
  await phone.waitForTimeout(3000);
  await shoot(phone, "/people-list");
  const firstPerson = phone.locator(".lf-contact-summary-row, [data-contact-id], .lf-pa-person-row").first();
  if (await firstPerson.count()) { await firstPerson.tap().catch(() => null); await phone.waitForTimeout(2000); await shoot(phone, "/person-panel"); }
  await phone.goto(`${BASE_URL}/people-access?view=after`, { waitUntil: "domcontentloaded" });
  await phone.waitForTimeout(3000);
  await shoot(phone, "/vault-access");
  await phone.context().close();
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 } }).then((context) => context.newPage());
  await signIn(desktop, users[2].email, "/dashboard");
  for (const path of ["/dashboard", "/finances", "/legal", "/legal/power-of-attorney", "/people-access?view=shared", "/people-access?view=after"]) {
    await desktop.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
    await desktop.waitForTimeout(3500);
    await shoot(desktop, `/desk${path}`);
  }
  await desktop.context().close();
});

// Layout shifts while loading ("screens jump on refresh", owner report 2 Nov 2026).
async function layoutShifts(page: Page) {
  return page.evaluate(() => new Promise<string>((resolve) => {
    const found: string[] = [];
    let total = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: Array<{ node?: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }> }>) {
        if (entry.hadRecentInput) continue;
        total += entry.value;
        for (const source of entry.sources ?? []) {
          const element = source.node instanceof Element ? source.node : source.node?.parentElement;
          const name = element ? `${element.tagName.toLowerCase()}.${String(element.className || "").split(/\s+/).slice(0, 2).join(".")}` : "?";
          found.push(`${name} ${Math.round(source.previousRect.y)}→${Math.round(source.currentRect.y)}`);
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
    setTimeout(() => resolve(`${total.toFixed(3)} ${found.slice(0, 6).join("; ")}`), 300);
  })).catch(() => "unavailable");
}

test("phone: sub-pages load without jumping and fit the screen", async ({ browser }) => {
  test.setTimeout(420_000);
  const page = await iphonePage(browser);
  await signIn(page, users[2].email, "/dashboard");
  const paths = [
    "/finances/bank", "/finances/pensions", "/finances/investments", "/finances/insurance", "/finances/debts",
    "/legal/wills", "/legal/trusts", "/legal/power-of-attorney", "/legal/funeral-wishes", "/legal/marriage-divorce-documents", "/legal/other-legal-documents", "/identity-documents", "/personal/wishes",
    "/property", "/business", "/vault/digital", "/vault/personal",
    "/people-access?view=vault-access", "/people-access?view=requests", "/people-access?view=sharing", "/vault-nominations",
    "/notifications", "/actions", "/add", "/support",
    "/account/my-vault", "/account/appearance", "/account/accessibility", "/account/communications-preferences", "/account/reminder-preferences", "/account/billing", "/account/terms",
  ];
  for (const path of paths) {
    await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const fit = await widestOverflow(page);
    console.log(`Sub-shift: ${path} ${await layoutShifts(page)}${fit.offenders.length ? ` | CUT OFF: ${fit.offenders.slice(0, 3).join("; ")}` : ""}`);
  }
  // A record page (the Power of Attorney the earlier test saved).
  await page.goto(`${BASE_URL}/legal/power-of-attorney`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  // Record rows are buttons that open "?asset=<id>"; read the id rather than clicking so the measurement starts from a fresh load.
  const recordId = await page.locator("article[data-record-id]").first().getAttribute("data-record-id", { timeout: 8000 }).catch(() => null);
  if (recordId) {
    await page.goto(`${BASE_URL}/legal/power-of-attorney?asset=${encodeURIComponent(recordId)}`, { waitUntil: "domcontentloaded" }).catch(() => null);
    await page.waitForTimeout(3000);
    const fit = await widestOverflow(page);
    console.log(`Sub-shift: record page ${await Promise.race([layoutShifts(page), new Promise<string>((resolve) => setTimeout(() => resolve("not measured"), 5000))])}${fit.offenders.length ? ` | CUT OFF: ${fit.offenders.slice(0, 3).join("; ")}` : ""}`);
  } else console.log("Sub-shift: record page not found");
  await page.context().close();
});

test("suggested documents: a connected person suggests, the owner reviews, rejects one and approves one", async ({ browser }) => {
  test.setTimeout(240_000);
  const owner = users[2];
  const adviser = await createUser("adviser");
  // Synthetic connection: the owner's contact, an active verified connection with no view scope, and permission to suggest for one record.
  const asset = await adminClient.from("assets").select("id,title").eq("owner_user_id", owner.id).is("deleted_at", null).limit(1).maybeSingle();
  if (asset.error || !asset.data) throw asset.error ?? new Error("suggestion_test_needs_a_record");
  const contact = await adminClient.from("contacts").insert({ owner_user_id: owner.id, full_name: "Staging Adviser", linked_user_id: adviser.id }).select("id").single();
  if (contact.error) throw contact.error;
  const assurance = await adminClient.from("identity_assurance_states").insert({ user_id: adviser.id, identity_level: 2, provider_key: "staging_synthetic", provider_assurance_class: "level_2_synthetic", verified_at: new Date().toISOString() });
  if (assurance.error) throw assurance.error;
  const grant = await adminClient.from("account_access_grants").insert({ owner_user_id: owner.id, linked_user_id: adviser.id, contact_id: contact.data.id, assigned_role: "professional_advisor", activation_status: "active", required_identity_level: 2, permissions_override: {} }).select("id").single();
  if (grant.error) throw grant.error;
  const permission = await adminClient.from("record_suggestion_permissions").insert({ owner_user_id: owner.id, grant_id: grant.data.id, asset_id: asset.data.id });
  if (permission.error) throw permission.error;

  const sessionFor = async (email: string) => {
    const client = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const auth = await client.auth.signInWithPassword({ email, password: PASSWORD });
    if (auth.error || !auth.data.session) throw auth.error ?? new Error("suggestion_sign_in_failed");
    await trustSession(adminClient, auth.data.session.access_token);
    return auth.data.session.access_token;
  };
  const adviserToken = await sessionFor(adviser.email);
  const ownerToken = await sessionFor(owner.email);
  const pdf = new Blob(["%PDF-1.4\n% synthetic staging suggestion\n%%EOF\n"], { type: "application/pdf" });
  const suggest = async (name: string) => {
    const form = new FormData();
    form.set("assetId", asset.data!.id); form.set("note", "Synthetic staging suggestion"); form.set("file", new File([pdf], name, { type: "application/pdf" }));
    const response = await fetch(`${BASE_URL}/api/suggestions`, { method: "POST", headers: { Authorization: `Bearer ${adviserToken}` }, body: form });
    const json = await response.json();
    expect(response.status, JSON.stringify(json)).toBe(200);
    return String(json.suggestionId);
  };
  const toReject = await suggest("staging-reject.pdf");
  const toApprove = await suggest("staging-approve.pdf");

  // The adviser still can't open the record, and can't decide their own suggestion.
  const viewing = await fetch(`${SUPABASE_URL}/rest/v1/assets?id=eq.${asset.data.id}&select=id`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${adviserToken}` } }).then((response) => response.json());
  expect(viewing).toEqual([]);
  const selfApprove = await fetch(`${BASE_URL}/api/suggestions/${toApprove}`, { method: "POST", headers: { Authorization: `Bearer ${adviserToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "approve" }) });
  expect(selfApprove.status).toBe(403);

  // Owner rejects one with a reason.
  const rejected = await fetch(`${BASE_URL}/api/suggestions/${toReject}`, { method: "POST", headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "reject", reason: "wrong_document", comment: "Synthetic rejection" }) });
  expect(rejected.status).toBe(200);

  // Owner sees the other in To do and approves it in the review dialog.
  const page = await iphonePage(browser);
  await signIn(page, owner.email, "/actions");
  await expect(page.getByText("Review Staging’s document", { exact: false }).first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`${BASE_URL}/actions?review=${toApprove}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("dialog", { name: "Review document" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Nothing else on", { exact: false })).toBeVisible();
  const reviewShot = await page.screenshot({ type: "jpeg", quality: 45, scale: "css" }).catch(() => null);
  if (reviewShot) console.log(`Phone-shot: suggestion-review ${reviewShot.toString("base64")}`);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Review document" })).toHaveCount(0, { timeout: 30_000 });
  await page.context().close();

  const rows = await adminClient.from("record_suggestions").select("id,status,applied_document_id,file_removed_at").in("id", [toReject, toApprove]);
  const byId = new Map((rows.data ?? []).map((row) => [row.id, row]));
  expect(byId.get(toReject)?.status).toBe("rejected");
  expect(byId.get(toReject)?.file_removed_at).toBeTruthy();
  expect(byId.get(toApprove)?.status).toBe("applied");
  const documentId = byId.get(toApprove)?.applied_document_id as string;
  const doc = await adminClient.from("documents").select("id,storage_path,asset_id").eq("id", documentId).single();
  expect(doc.data?.asset_id).toBe(asset.data.id);
  const history = await adminClient.from("record_history").select("action,actor_kind").eq("record_id", asset.data.id).in("action", ["suggestion_proposed", "suggestion_rejected", "suggestion_approved", "document_added"]);
  const seen = new Set((history.data ?? []).map((row) => `${row.action}:${row.actor_kind}`));
  for (const entry of ["suggestion_proposed:person", "suggestion_rejected:owner", "suggestion_approved:owner", "document_added:system"]) expect(seen.has(entry), entry).toBe(true);
  const audit = await adminClient.from("audit_events").select("action").eq("category", "vault_audit").eq("resource_id", toApprove);
  console.log(`Suggestion-audit: ${(audit.data ?? []).map((row) => row.action).sort().join(",") || "none yet"}`);

  // Clean up the synthetic document and its file; the rest goes with the synthetic users.
  if (doc.data?.storage_path) await adminClient.storage.from("vault-docs").remove([doc.data.storage_path]);
  await adminClient.from("documents").delete().eq("id", documentId);
  await adminClient.from("record_suggestion_permissions").delete().eq("grant_id", grant.data.id);
  await adminClient.from("account_access_grants").delete().eq("id", grant.data.id);
  await adminClient.from("contacts").delete().eq("id", contact.data.id);
});

async function createUser(role: string) {
  const email = `${RUN_MARKER}-${role}@example.test`;
  const result = await adminClient.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: `Staging ${role} Admin` } });
  if (result.error || !result.data.user) throw result.error ?? new Error("staging_browser_user_missing");
  users.push({ id: result.data.user.id, email });
  const profile = await adminClient.from("user_profiles").insert({ user_id: result.data.user.id, display_name: `Staging ${role === "personal" ? "Personal User" : `${role[0].toUpperCase()}${role.slice(1)} Admin`}` });
  if (profile.error) throw profile.error;
  return { id: result.data.user.id, email };
}

/** Synthetic people who chose "Send me offers", so an Offers audience on TEST reaches the minimum of 10. */
async function seedOfferRecipients(count: number) {
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const email = `${RUN_MARKER}-offers-${index}@example.test`;
    const result = await adminClient.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
    if (result.error || !result.data.user) throw result.error ?? new Error("offer_recipient_missing");
    const preference = await adminClient.from("marketing_preferences").upsert({ user_id: result.data.user.id, marketing_opt_in: true, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (preference.error) throw preference.error;
    ids.push(result.data.user.id);
  }
  return ids;
}

async function seedCompletedPersonalOnboarding(userId: string) {
  const now = new Date().toISOString();
  const onboarding = await adminClient.from("user_onboarding_state").upsert({
    user_id: userId,
    current_step: "complete",
    completed_steps: ["identity", "verification", "consent", "personal_details", "vault_categories", "complete"],
    is_completed: true,
    terms_accepted: true,
    marketing_opt_in: false,
    tour_opt_in: false,
  }, { onConflict: "user_id" });
  if (onboarding.error) throw onboarding.error;

  const terms = await adminClient.from("terms_acceptances").upsert({
    user_id: userId,
    terms_version: "legacy-fortress-2026-03",
    accepted: true,
    accepted_at: now,
    source: "staging_browser_acceptance",
  }, { onConflict: "user_id" });
  if (terms.error) throw terms.error;
}

/** New-device check (4 Nov 2026): mark this synthetic password session trusted, as "Remember this device" does. */
async function trustSession(client: SupabaseClient, accessToken: string) {
  try {
    const claims = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { session_id?: string; sub?: string };
    if (!claims.session_id || !claims.sub) return;
    await client.from("trusted_sessions").upsert({ session_id: claims.session_id, user_id: claims.sub, method: "remembered_device" }, { onConflict: "session_id" });
  } catch { /* before the new-device migration there is nothing to record */ }
}

// Become a partner (23 Nov 2026): the public page loads and the Admin Inbox has a Partners filter. Nothing is
// submitted, so no enquiry is saved and no staff email is sent.
test("become a partner page and Admin Inbox Partners filter", async ({ page }) => {
  await page.goto(`${BASE_URL}/partners`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: /Give your clients a place for everything/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Type of organisation")).toBeVisible();
  const shot = await page.screenshot({ type: "jpeg", quality: 60, fullPage: true }).catch(() => null);
  if (shot) console.log(`Phone-shot: partners-page ${shot.toString("base64")}`);
  await signIn(page, users[0].email, "/admin/inbox");
  await expect(page.getByRole("button", { name: /^Partners/ })).toBeVisible({ timeout: 30_000 });
});

// Speed timings for Admin (owner request 23 Nov 2026): read only, printed as "Perf:" lines; never fails the release.
test("speed timings: admin pages (read only)", async ({ page }) => {
  test.setTimeout(300_000);
  try {
    await signIn(page, users[0].email, "/admin");
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
    let lastChange = Date.now();
    const seen: string[] = [];
    page.on("request", (request) => { lastChange = Date.now(); seen.push(new URL(request.url()).pathname); });
    page.on("requestfinished", () => { lastChange = Date.now(); });
    for (const path of ["/admin", "/admin/inbox", "/admin/users", "/admin/verification", "/admin/support"]) {
      seen.length = 0;
      const start = Date.now();
      await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" }).catch(() => undefined);
      let ready = 0; let settled = 0;
      while (Date.now() - start < 25_000) {
        const checking = await page.getByText("Checking admin access").count().catch(() => 1);
        const h1 = await page.locator("h1").first().isVisible().catch(() => false);
        if (!ready && h1 && !checking) ready = Date.now() - start;
        if (ready && Date.now() - lastChange > 2000) { settled = lastChange - start; break; }
        await page.waitForTimeout(150);
      }
      const api = seen.filter((item) => item.startsWith("/api/")).length;
      const db = seen.filter((item) => item.startsWith("/rest/") || item.startsWith("/auth/")).length;
      console.log(`Perf: admin ${path} ready=${ready || "none"}ms settled=${settled || "none"}ms api=${api} supabase=${db}`);
    }
  } catch (error) {
    console.log(`Perf: admin timings stopped early: ${String(error).slice(0, 120)}`);
  }
});

async function signIn(page: Page, email: string, next: string) {
  const authClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const auth = await authClient.auth.signInWithPassword({ email, password: PASSWORD });
  if (auth.error || !auth.data.session) throw auth.error ?? new Error("staging_browser_authentication_failed");
  await trustSession(adminClient, auth.data.session.access_token);
  let session = auth.data.session;
  // Staff portals need a two-step sign-in (authenticator code) when it is enforced.
  if (next.startsWith("/admin") || next.startsWith("/enterprise")) {
    // Enrol once per synthetic user, then reuse that authenticator for every later sign-in in this run.
    let factor = totpFactors.get(email);
    if (!factor) {
      const enrol = await authClient.auth.mfa.enroll({ factorType: "totp", friendlyName: `Synthetic browser acceptance ${Date.now()}` });
      if (!enrol.error && enrol.data) { factor = { id: enrol.data.id, secret: enrol.data.totp.secret }; totpFactors.set(email, factor); }
    }
    if (factor) {
      // A code can't be used twice: wait for the next 30-second code if this one was already used.
      if (factor.lastStep === Math.floor(Date.now() / 30_000)) await new Promise((resolve) => setTimeout(resolve, 30_000 - (Date.now() % 30_000) + 500));
      factor.lastStep = Math.floor(Date.now() / 30_000);
      const verified = await authClient.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totpCode(factor.secret) });
      const upgraded = await authClient.auth.getSession();
      if (!verified.error && upgraded.data.session) session = upgraded.data.session;
      else console.log(`MFA-diag: ${email.split("@")[0]} ${verified.error?.message ?? "no session"}`);
    }
  }
  await page.context().clearCookies();
  await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.evaluate((session) => {
    window.localStorage.setItem("sb-supabase-test-auth-token", JSON.stringify(session));
  }, session);
  await page.goto(`${BASE_URL}${next}`, { waitUntil: "domcontentloaded" });
  return session;
}

async function assertAccountMenu(page: Page) {
  const trigger = page.getByRole("button", { name: /Open account menu for/i });
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(page.getByRole("menu", { name: "Account menu" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Account menu" })).toHaveCount(0);
  await trigger.click();
  await page.getByRole("heading").first().click();
  await expect(page.getByRole("menu", { name: "Account menu" })).toHaveCount(0);
}

async function assertDeniedWorkspace(page: Page, heading: RegExp) {
  await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
}

/** RFC 6238 code (30 s, 6 digits, SHA-1), as an authenticator app shows. */
function totpCode(base32Secret: string, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of base32Secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  return String(((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000)).padStart(6, "0");
}

test("new-device check: a password-only session sees nothing until the emailed code is entered", async () => {
  const switchRow = await adminClient.from("lf_security_switches").select("new_device_check").maybeSingle();
  test.skip(!switchRow.data?.new_device_check, "New-device check is switched off on TEST.");
  const owner = users[2];
  const wallet = await adminClient.from("wallets").select("id").eq("owner_user_id", owner.id).limit(1).maybeSingle();
  test.skip(!wallet.data, "No synthetic vault to check against.");
  // 1. Password only, not remembered: the database refuses vault data and the app asks for the code.
  const passwordClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const passwordAuth = await passwordClient.auth.signInWithPassword({ email: owner.email, password: PASSWORD });
  if (passwordAuth.error || !passwordAuth.data.session) throw passwordAuth.error ?? new Error("password_sign_in_failed");
  const hidden = await passwordClient.from("wallets").select("id").eq("owner_user_id", owner.id);
  expect(hidden.data ?? []).toEqual([]);
  const check = await fetch(`${BASE_URL}/api/auth/device`, { headers: { Authorization: `Bearer ${passwordAuth.data.session.access_token}` } }).then((response) => response.json());
  expect(check).toMatchObject({ enforced: true, trusted: false });
  // 2. The emailed code (issued here without sending, then entered) makes a trusted session that sees the vault.
  const link = await adminClient.auth.admin.generateLink({ type: "magiclink", email: owner.email });
  const code = link.data?.properties?.email_otp;
  if (link.error || !code) throw link.error ?? new Error("code_not_issued");
  const codeClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const verified = await codeClient.auth.verifyOtp({ email: owner.email, token: code, type: "email" });
  if (verified.error || !verified.data.session) throw verified.error ?? new Error("code_not_accepted");
  const visible = await codeClient.from("wallets").select("id").eq("owner_user_id", owner.id);
  expect((visible.data ?? []).length).toBeGreaterThan(0);
  const after = await fetch(`${BASE_URL}/api/auth/device`, { headers: { Authorization: `Bearer ${verified.data.session.access_token}` } }).then((response) => response.json());
  expect(after).toMatchObject({ enforced: true, trusted: true });
});

// Accessibility check (owner, 11 Dec 2026): axe-core (WCAG 2.1 A and AA rules) on the main Vault, Admin and Partner
// pages, on a phone. Report first; a "critical" problem fails the run. Synthetic accounts only.
test("accessibility: main pages on a phone (axe, WCAG 2.1 AA)", async ({ browser }) => {
  test.setTimeout(600_000);
  const axePath = `${process.cwd()}/node_modules/axe-core/axe.min.js`;
  const totals: Record<string, number> = {};
  const critical: string[] = [];
  const check = async (email: string, home: string, paths: string[], label: string) => {
    const page = await iphonePage(browser);
    await signIn(page, email, home);
    for (const path of paths) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" }).catch(() => null);
      await page.waitForTimeout(3000);
      await page.getByText(/^(Checking admin access|Checking organisation access|Loading…)$/).first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => null);
      await page.addScriptTag({ path: axePath });
      const result = await page.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (context: Document, options: unknown) => Promise<{ violations: Array<{ id: string; impact: string | null; help: string; nodes: Array<{ target: string[] }> }> }> } }).axe;
        const run = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
        return run.violations.map((item) => ({ id: item.id, impact: item.impact, help: item.help, count: item.nodes.length, where: item.nodes.slice(0, 3).map((node) => node.target.join(" ")) }));
      });
      for (const item of result) {
        totals[`${item.impact}:${item.id}`] = (totals[`${item.impact}:${item.id}`] ?? 0) + item.count;
        console.log(`A11y: ${label} ${path} ${item.impact} ${item.id} x${item.count} – ${item.help} – ${item.where.join(" | ")}`);
        if (item.impact === "critical") critical.push(`${label} ${path} ${item.id}`);
      }
      if (!result.length) console.log(`A11y: ${label} ${path} no problems found`);
    }
    await page.context().close();
  };
  await check(users[2].email, "/dashboard", ["/dashboard", "/finances", "/finances/bank", "/funeral-wishes", "/personal/pets", "/personal/wishes", "/legal", "/people-access", "/account/security", "/notifications"], "vault");
  await check(users[0].email, "/admin", ["/admin", "/admin/reports", "/admin/users", "/admin/offers", "/admin/authorities", "/admin/probate", "/admin/inbox"], "admin");
  await check(users[1].email, "/enterprise", ["/enterprise", "/enterprise?tab=users", "/enterprise?tab=campaigns", "/enterprise?tab=reports"], "partner");
  // Laptop screenshots of the main Vault pages (owner, 12 Dec 2026: desktop consistency review).
  const desk = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await signIn(desk, users[2].email, "/dashboard");
  for (const path of ["/dashboard", "/finances", "/finances/bank", "/property", "/funeral-wishes", "/personal/pets", "/personal/wishes", "/legal", "/people-access", "/account/security", "/notifications"]) {
    await desk.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" }).catch(() => null);
    await desk.waitForTimeout(3500);
    const shot = await desk.screenshot({ type: "jpeg", quality: 55, scale: "css" }).catch(() => null);
    if (shot) console.log(`Phone-shot: desk-vault${path.replace(/[^a-z0-9]+/gi, "-")} ${shot.toString("base64")}`);
  }
  await desk.context().close();
  console.log(`A11y-summary: ${JSON.stringify(totals)}`);
  expect(critical, `critical accessibility problems: ${critical.join(", ")}`).toEqual([]);
});
