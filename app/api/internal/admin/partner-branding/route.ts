import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { normaliseCode, validateBrand } from "@/lib/partners/branding";
import { partnerLogoUrl, partnerReport, reassignCustomer, previewCodeHash } from "@/lib/partners/referrals";

const NO_STORE = { "Cache-Control": "private, no-store" };
const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });

async function gate(request: Request, write: boolean) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) return { error: NextResponse.json({ ok: false, message: admin.message }, { status: admin.status }) } as const;
  const denied = requireAdminCapability(admin.access, write ? "partner.campaign.manage" : "organisation:view");
  if (denied) return { error: NextResponse.json({ ok: false, message: denied.message }, { status: denied.status }) } as const;
  return { admin } as const;
}

/** GET — every partner with its brand, links and counts-only report (customers, paying, revenue, commission). */
export async function GET(request: Request) {
  const gated = await gate(request, false);
  if ("error" in gated) return gated.error;
  const client = gated.admin.adminClient;
  const [orgs, brands, codes] = await Promise.all([
    client.from("enterprise_organisations").select("id,legal_name,trading_name,status").order("legal_name").limit(500),
    client.from("partner_brands").select("*").limit(500),
    client.from("partner_referral_codes").select("id,organisation_id,code,label,status,created_at").order("created_at").limit(2000),
  ]);
  if (orgs.error) return fail("Partners couldn’t be loaded.", 503);
  if (brands.error || codes.error) return NextResponse.json({ ok: true, pendingSchema: true, partners: (orgs.data ?? []).map((org) => ({ id: org.id, name: org.trading_name || org.legal_name, brand: null, codes: [] })), report: [] }, { headers: NO_STORE });
  const report = await partnerReport(client).catch(() => []);
  return NextResponse.json({
    ok: true,
    partners: (orgs.data ?? []).map((org) => {
      const brand = (brands.data ?? []).find((row) => row.organisation_id === org.id) ?? null;
      return { id: org.id, name: org.trading_name || org.legal_name, brand: brand ? { ...brand, logo_url: partnerLogoUrl(brand.logo_path) } : null, codes: (codes.data ?? []).filter((row) => row.organisation_id === org.id) };
    }),
    report,
  }, { headers: NO_STORE });
}

/** POST { action } — save_brand, set_status, add_code, set_code_status, reassign. Each is audited. */
export async function POST(request: Request) {
  const gated = await gate(request, true);
  if ("error" in gated) return gated.error;
  const { admin } = gated;
  const client = admin.adminClient;
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const organisationId = String(body.organisationId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organisationId)) return fail("Choose a partner.");
  const audit = (action: string, metadata: Record<string, unknown> = {}) => recordAdminAuditEvent(client, admin.access, {
    category: "admin_review", action, result: "success", resourceType: "access_policy", resourceId: organisationId, resourceLabel: "Partner branding", route: "/api/internal/admin/partner-branding", metadata,
  }).catch(() => null);

  if (body.action === "save_brand") {
    const checked = validateBrand(body as Record<string, unknown>);
    if (!checked.ok) return fail(checked.problems.join(" "));
    const v = checked.value;
    const saved = await client.from("partner_brands").upsert({
      organisation_id: organisationId, display_name: v.displayName, logo_path: v.logoPath, primary_color: v.primaryColor, accent_color: v.accentColor,
      icon_style: v.iconStyle, support_email: v.supportEmail, support_phone: v.supportPhone, welcome_text: v.welcomeText, updated_by: admin.access.user.id, updated_at: new Date().toISOString(),
      scene: v.scene, companion: v.companion,
      // A new preview code replaces the old one; "remove" clears it; otherwise the existing code is kept.
      ...(v.previewCode ? { preview_code_hash: await previewCodeHash(v.previewCode) } : body.clearPreviewCode === true ? { preview_code_hash: null } : {}),
    }, { onConflict: "organisation_id" });
    if (saved.error) return fail("The branding couldn’t be saved.", 503);
    await audit("Partner branding saved", { icon_style: v.iconStyle, has_logo: Boolean(v.logoPath), scene: v.scene, companion: v.companion, preview_code_changed: Boolean(v.previewCode) || body.clearPreviewCode === true });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  if (body.action === "set_status") {
    const status = body.status === "published" ? "published" : "draft";
    const saved = await client.from("partner_brands").update({ status, updated_by: admin.access.user.id, updated_at: new Date().toISOString() }).eq("organisation_id", organisationId).select("organisation_id");
    if (saved.error || !saved.data?.length) return fail("Save the branding first.");
    await audit(status === "published" ? "Partner branding published" : "Partner branding taken down");
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  if (body.action === "add_code") {
    const code = normaliseCode(body.code);
    if (!code) return fail("A link code is 3–40 lower-case letters, numbers or hyphens, e.g. coop or coop-funerals.");
    const saved = await client.from("partner_referral_codes").insert({ organisation_id: organisationId, code, label: String(body.label ?? "").trim().slice(0, 80) || null, created_by: admin.access.user.id });
    if (saved.error) return fail(/duplicate|unique/i.test(saved.error.message) ? "That link code is already in use." : "The link couldn’t be created.", saved.error ? 409 : 503);
    await audit("Partner link created", { code });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  if (body.action === "set_code_status") {
    const status = body.status === "paused" ? "paused" : "active";
    const saved = await client.from("partner_referral_codes").update({ status }).eq("id", String(body.codeId ?? "")).eq("organisation_id", organisationId).select("code");
    if (saved.error || !saved.data?.length) return fail("That link couldn’t be changed.");
    await audit(status === "paused" ? "Partner link paused" : "Partner link resumed", { code: saved.data[0].code });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  if (body.action === "reassign") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const reason = String(body.reason ?? "");
    if (!email.includes("@")) return fail("Enter the customer’s email address.");
    if (reason.trim().length < 5) return fail("Give a reason for moving this customer.");
    let userId: string | null = null;
    for (let page = 1; page <= 50 && !userId; page += 1) {
      const list = await client.auth.admin.listUsers({ page, perPage: 1000 });
      if (list.error) return fail("Customers couldn’t be searched.", 503);
      userId = list.data.users.find((user) => String(user.email ?? "").toLowerCase() === email)?.id ?? null;
      if (list.data.users.length < 1000) break;
    }
    if (!userId) return fail("No customer has that email address.");
    const existing = await client.from("partner_referrals").select("organisation_id").eq("user_id", userId).maybeSingle();
    if (existing.error) return fail("The customer couldn’t be moved.", 503);
    try {
      if (existing.data) await reassignCustomer(client, userId, organisationId, admin.access.user.id, reason);
      else {
        const created = await client.from("partner_referrals").insert({ user_id: userId, organisation_id: organisationId, status: "pending", reassigned_at: new Date().toISOString(), reassigned_by: admin.access.user.id, reassigned_reason: reason.trim().slice(0, 500) });
        if (created.error) throw new Error("The customer couldn’t be moved.");
      }
    } catch (error) { return fail(error instanceof Error ? error.message : "The customer couldn’t be moved."); }
    await audit("Customer moved to partner by admin", { from: existing.data?.organisation_id ?? null, reason: reason.trim().slice(0, 500) });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  return fail("Unknown action.");
}
