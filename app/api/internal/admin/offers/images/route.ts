import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { recordAdminAuditEvent } from "@/lib/admin/audit";
import { OFFER_IMAGE_BUCKET, publicImageUrl } from "@/lib/marketing/campaigns";
import { partnerLogoUrl } from "@/lib/partners/referrals";

/** Offer pictures and official provider logos: PNG or JPEG, up to 2 MB, checked by their first bytes. */
const MAX = 2 * 1024 * 1024;

export async function POST(request: Request) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) return NextResponse.json({ ok: false, message: admin.message }, { status: admin.status });
  const denied = requireAdminCapability(admin.access, "partner.campaign.manage");
  if (denied) return NextResponse.json({ ok: false, message: denied.message }, { status: denied.status });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const kind = form?.get("kind") === "provider" ? "providers" : form?.get("kind") === "partner" ? "partners" : "campaigns";
  if (!(file instanceof File) || file.size === 0 || file.size > MAX) return NextResponse.json({ ok: false, message: "Choose a PNG or JPEG up to 2 MB." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!png && !jpeg) return NextResponse.json({ ok: false, message: "Choose a PNG or JPEG up to 2 MB." }, { status: 400 });
  const path = `${kind}/${randomUUID()}.${png ? "png" : "jpg"}`;
  const uploaded = await admin.adminClient.storage.from(OFFER_IMAGE_BUCKET).upload(path, bytes, { contentType: png ? "image/png" : "image/jpeg", upsert: false });
  if (uploaded.error) return NextResponse.json({ ok: false, message: "The picture could not be uploaded. Please try again." }, { status: 503 });
  await recordAdminAuditEvent(admin.adminClient, admin.access, { category: "admin_review", action: "Offer picture uploaded", result: "success", resourceType: "access_policy", resourceLabel: "Offers", route: "/api/internal/admin/offers/images", metadata: { kind } }).catch(() => null);
  return NextResponse.json({ ok: true, path, url: kind === "partners" ? partnerLogoUrl(path) : publicImageUrl(path) });
}
