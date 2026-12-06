import type { Metadata } from "next";
import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your offer code · Legacy Fortress", robots: { index: false, follow: false } };

/** Shows the code after a claim (the claim itself is counted by the form). Not counted again on refresh. */
export default async function OfferCodePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const safe = String(token ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const admin = createSupabaseAdminClient();
  const campaign = admin && safe.length >= 16
    ? (await admin.from("admin_offer_campaigns").select("id,offer_code,offer_details,provider_id,status").eq("page_token", safe).eq("status", "sent").maybeSingle()).data as
      { id: string; offer_code: string | null; offer_details: string | null; provider_id: string } | null
    : null;
  if (!campaign || !admin || !campaign.offer_code) {
    return <main className="lf-offer-page"><h1>This offer has ended</h1><a href="/account/marketing-preference">Change your choices</a></main>;
  }
  const [provider, links] = await Promise.all([
    admin.from("offer_providers").select("name").eq("id", campaign.provider_id).maybeSingle(),
    admin.from("admin_offer_campaign_links").select("label,token").eq("campaign_id", campaign.id).order("position"),
  ]);
  const providerName = (provider.data as { name?: string } | null)?.name ?? "the provider";
  return (
    <main className="lf-offer-page">
      <h1>Your offer code</h1>
      <p className="lf-offer-code" role="status"><strong>{campaign.offer_code}</strong></p>
      {campaign.offer_details ? <p className="lf-offer-details">{campaign.offer_details}</p> : null}
      <p>Use it with {providerName}.</p>
      <div className="lf-offer-actions">
        {((links.data ?? []) as Array<{ label: string; token: string }>).map((link) => <a key={link.token} className="lf-offer-secondary" href={`/o/${link.token}`} rel="noopener noreferrer">{link.label}</a>)}
      </div>
      <p className="lf-offer-small">Legacy Fortress never shares your records with {providerName}. <a href="/account/marketing-preference">Change your choices</a></p>
    </main>
  );
}
