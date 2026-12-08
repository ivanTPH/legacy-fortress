"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { brandCssVariables, type PartnerBrand } from "../../../lib/partners/branding";

/** A partner's welcome page (owner, 8 Dec 2026): the partner's look, the same Legacy Fortress underneath. */
export default function PartnerJoinPage() {
  const params = useParams<{ code: string }>();
  const [brand, setBrand] = useState<PartnerBrand | null | undefined>(undefined);
  useEffect(() => {
    void fetch(`/api/partners/brand?code=${encodeURIComponent(params.code ?? "")}`).then((response) => response.ok ? response.json() : null)
      .then((json: { brand?: PartnerBrand } | null) => setBrand(json?.brand ?? null)).catch(() => setBrand(null));
  }, [params.code]);
  const style = brand ? (brandCssVariables(brand) as React.CSSProperties) : undefined;
  return <main className="lf-partner-join" style={style}>
    <div className="lf-partner-join-card">
      {brand?.logoUrl ? <img className="lf-partner-join-logo" src={brand.logoUrl} alt={brand.displayName} /> : null}
      <h1>{brand ? `Legacy Fortress, with ${brand.displayName}` : "Legacy Fortress"}</h1>
      <p>{brand?.welcomeText || "Keep your important records, wishes and documents safe in one place, and make sure the right people can find them when it matters."}</p>
      <ul>
        <li>Your Will, policies, accounts and wishes in one secure vault</li>
        <li>Choose who can see what, now or later</li>
        <li>Your family and executors know exactly where to look</li>
      </ul>
      <Link className="lf-primary-btn lf-partner-join-cta" href="/signup">Create your account</Link>
      <p className="lf-partner-join-small">Already have an account? <Link href="/signin">Sign in</Link></p>
      {brand?.supportEmail || brand?.supportPhone ? <p className="lf-partner-join-small">Questions? {brand.supportPhone ? `Call ${brand.supportPhone}` : ""}{brand.supportPhone && brand.supportEmail ? " or " : ""}{brand.supportEmail ? <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a> : null}</p> : null}
      <p className="lf-partner-join-powered">Powered by Legacy Fortress</p>
    </div>
  </main>;
}
