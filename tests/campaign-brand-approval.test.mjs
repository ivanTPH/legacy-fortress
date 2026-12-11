import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describeSegment, EMPTY_SEGMENT } from "../lib/marketing/audience.ts";
import { renderDesignedEmail } from "../lib/marketing/emailBlocks.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const context = { firstName: "Sam", fallback: "there", logoUrl: null, providerName: "Acme Wills", imageUrl: () => null, linkHref: () => "#", offerPageUrl: "#offer" };

test("campaigns go to one partner's customers in its brand, or to direct customers as Legacy Fortress (11 Dec 2026)", () => {
  assert.equal(describeSegment(EMPTY_SEGMENT), "All direct customers");
  assert.equal(describeSegment({ ...EMPTY_SEGMENT, organisationId: "11111111-1111-1111-1111-111111111111" }, "Co-op"), "All Co-op customers");
  const audience = read("lib/marketing/audience.ts");
  assert.match(audience, /segment\.organisationId \? partnerCustomers\.has\(account\.id\) : !partnerCustomers\.has\(account\.id\)/);
  const campaigns = read("lib/marketing/campaigns.ts");
  assert.match(campaigns, /brand_organisation_id: input\.segment\.organisationId \?\? null,/);
  assert.match(campaigns, /partner_approval: input\.segment\.organisationId \? "waiting" : "not_needed",/);
});

test("a partner-branded email carries the partner's logo or name and colour; a direct one does not", () => {
  const blocks = [{ id: "a", type: "text", text: "Hello {{first_name}}" }];
  const branded = renderDesignedEmail({ blocks, preheader: "", context: { ...context, brand: { name: "Co-op Legal", logoUrl: null, color: "#00B1E7" } }, unsubscribeUrl: "#u", settingsUrl: "#s" });
  assert.match(branded.html, /border-top:4px solid #00B1E7/);
  assert.match(branded.html, /Co-op Legal/);
  assert.match(branded.text, /from Co-op Legal/);
  const direct = renderDesignedEmail({ blocks, preheader: "", context, unsubscribeUrl: "#u", settingsUrl: "#s" });
  assert.doesNotMatch(direct.html, /border-top:4px solid/);
  // A bad colour never reaches the email.
  const unsafe = renderDesignedEmail({ blocks, preheader: "", context: { ...context, brand: { name: "X", logoUrl: null, color: "red;background:url(x)" } }, unsubscribeUrl: "#u", settingsUrl: "#s" });
  assert.doesNotMatch(unsafe.html, /url\(x\)/);
});

test("nothing goes out in a partner's name without that partner's approval", () => {
  const migration = read("supabase/migrations/20261211200000_campaign_brand_partner_approval.sql");
  assert.match(migration, /CHECK \(status NOT IN \('approved', 'sending', 'sent'\) OR brand_organisation_id IS NULL OR partner_approval = 'approved'\)/);
  assert.match(migration, /CHECK \(partner_decided_by IS NULL OR partner_decided_by <> created_by\)/);
  assert.match(migration, /CHECK \(brand_organisation_id IS NULL OR audience->>'organisationId' = brand_organisation_id::text\)/);
  assert.match(migration, /OR NEW\.brand_organisation_id IS DISTINCT FROM OLD\.brand_organisation_id/);
  const campaigns = read("lib/marketing/campaigns.ts");
  assert.match(campaigns, /if \(row\.brand_organisation_id && row\.partner_approval !== "approved"\) return "The partner must approve it first/);
  assert.match(campaigns, /if \(row\.brand_organisation_id && row\.partner_approval !== "approved"\) return \{ ok: false as const, reason: "not_partner_approved" \}/);
  // Only someone at that partner decides; Legacy Fortress admins who aren't members can't approve for it.
  const route = read("app/api/internal/enterprise/campaigns/route.ts");
  assert.match(route, /resolveEnterpriseMembershipAccess\(access\.adminClient, access\.access\.user\.id\)/);
  assert.match(route, /if \(!canDecide\) return NextResponse\.json\(\{ ok: false, message: "Only partner admins can approve campaigns\." \}, \{ status: 403 \}\)/);
  assert.match(campaigns, /!input\.organisationIds\.includes\(row\.brand_organisation_id\)/);
  assert.match(campaigns, /if \(input\.decision === "decline" && !note\) return "Say why/);
});

test("Campaigns has its own menu item in Admin and in the Partner Portal", () => {
  const nav = read("components/admin/adminNavigation.ts");
  assert.match(nav, /\{ key: "offers", label: "Campaigns", href: "\/admin\/offers", icon: "campaign", capability: "partner\.campaign\.manage" \}/);
  assert.match(nav, /\{ key: "enterprise-campaigns", label: "Campaigns", href: "\/enterprise\?tab=campaigns", icon: "campaign", capability: "partner\.campaign\.read" \}/);
  const offers = read("components/admin/AdminOffers.tsx");
  assert.match(offers, /<AdminStatFilter<StatusFilter> label="Campaigns"/);
  assert.match(offers, /Direct customers \(sent as Legacy Fortress\)/);
  assert.match(offers, /\["not_needed", "approved"\]\.includes\(item\.partnerApproval\)/);
  const partner = read("components/enterprise/PartnerCampaigns.tsx");
  assert.match(partner, /<iframe title=\{`Email preview: \$\{item\.subject\}`\} sandbox="" srcDoc=\{item\.preview\} \/>/);
});
