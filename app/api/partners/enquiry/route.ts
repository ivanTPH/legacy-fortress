import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { enquiryAllowed, renderEnquiryThanks, saveEnquiry, validateEnquiry } from "@/lib/partners/enquiries";
import { validateStagingSender } from "@/lib/auth/sendEmailHook";
import { isDeliverableAddress } from "@/lib/email/deliverable";
import { resendFetch } from "@/lib/email/resendFetch";
import { alertStaff } from "@/lib/admin/staffAlerts";

export const dynamic = "force-dynamic";

/** POST — public "Become a partner" form (owner decision 23 Nov 2026). Validated, rate-limited, service role only. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const checked = validateEnquiry(body);
  if (!checked.ok) {
    // Spam (the hidden field was filled in) gets a normal-looking answer and is not saved.
    if (checked.message === "spam") return NextResponse.json({ ok: true });
    return NextResponse.json({ ok: false, message: checked.message }, { status: 400 });
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ok: false, message: "This form isn’t available right now. Please email us instead." }, { status: 503 });
  const allowed = await enquiryAllowed(admin, checked.value.contactEmail);
  if (allowed.unavailable) return NextResponse.json({ ok: false, message: "This form isn’t available right now. Please email us instead." }, { status: 503 });
  if (!allowed.ok) return NextResponse.json({ ok: false, message: "We’ve already got your enquiry. We’ll be in touch soon." }, { status: 429 });
  const saved = await saveEnquiry(admin, checked.value);
  if (saved.error) return NextResponse.json({ ok: false, message: "That didn’t send. Please try again." }, { status: 503 });
  await alertStaff(admin, "partner_enquiry", { source: "/api/partners/enquiry" });
  // Thank-you email with the partner guide (12 Dec 2026); best effort.
  try {
    const apiKey = String(process.env.RESEND_API_KEY ?? "").trim();
    if (apiKey && isDeliverableAddress(checked.value.contactEmail)) {
      const message = renderEnquiryThanks(new URL(request.url).origin);
      await resendFetch({
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: validateStagingSender(String(process.env.RESEND_AUTH_FROM ?? "")), to: [checked.value.contactEmail], subject: message.subject, text: message.text, html: message.html }),
      });
    }
  } catch { /* the enquiry is saved; the guide is also linked on the thank-you message */ }
  return NextResponse.json({ ok: true });
}
