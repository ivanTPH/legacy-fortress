import type { Metadata } from "next";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { publicImageUrl } from "@/lib/marketing/campaigns";
import OfferClaim from "./OfferClaim";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Offer · Legacy Fortress", robots: { index: false, follow: false } };

/**
 * The Legacy Fortress offer page an offer email opens (owner, 6 Dec 2026). Counts a view (never who), shows the
 * offer, "Get my offer code" (counted as a claim) and tracked links to the provider. No sign-in, no customer data.
 */
export default async function OfferPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const safe = String(token ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const admin = createSupabaseAdminClient();
  const campaign = admin && safe.length >= 16
    ? (await admin.from("admin_offer_campaigns").select("id,heading,subject,body_text,image_path,offer_code,offer_details,provider_id,status").eq("page_token", safe).eq("status", "sent").maybeSingle()).data as
      { id: string; heading: string | null; subject: string; body_text: string; image_path: string | null; offer_code: string | null; offer_details: string | null; provider_id: string } | null
    : null;
  if (!campaign || !admin) {
    return (
      <main className="lf-offer-page"><h1>This offer has ended</h1><p>You can change which offers you receive in Settings › Offers and updates.</p><a href="/account/marketing-preference">Change your choices</a></main>
    );
  }
  await admin.rpc("lf_offer_count_page", { p_token: safe, p_kind: "view" });
  const [provider, links] = await Promise.all([
    admin.from("offer_providers").select("name,logo_path").eq("id", campaign.provider_id).maybeSingle(),
    admin.from("admin_offer_campaign_links").select("label,token").eq("campaign_id", campaign.id).order("position"),
  ]);
  const providerName = (provider.data as { name?: string } | null)?.name ?? "the provider";
  const logo = publicImageUrl((provider.data as { logo_path?: string | null } | null)?.logo_path ?? null);
  const image = publicImageUrl(campaign.image_path);
  return (
    <main className="lf-offer-page">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {logo ? <img className="lf-offer-logo" src={logo} alt={providerName} /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image ? <img className="lf-offer-image" src={image} alt="" /> : null}
      <h1>{campaign.heading ?? campaign.subject}</h1>
      {campaign.body_text.split(/\n{2,}/).map((part, index) => <p key={index}>{part}</p>)}
      {campaign.offer_details ? <p className="lf-offer-details">{campaign.offer_details}</p> : null}
      <OfferClaim token={safe} hasCode={Boolean(campaign.offer_code)} providerName={providerName} links={((links.data ?? []) as Array<{ label: string; token: string }>).map((link) => ({ label: link.label, href: `/o/${link.token}` }))} />
      <p className="lf-offer-small">This offer is from {providerName}. Legacy Fortress never shares your records with them. <a href="/account/marketing-preference">Change your choices</a></p>
    </main>
  );
}
