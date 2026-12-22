"use client";

import { useEffect, useState } from "react";
import { companionImage, sceneImage, type PartnerBrand } from "../../lib/partners/branding";
import { loadPartnerBrandOnce } from "./PartnerBrand";

/** Home, for a partner's customers (owner, 22 Dec 2026): the partner's picture and welcome, in their tone. */
export default function PartnerWelcomeCard() {
  const [brand, setBrand] = useState<PartnerBrand | null>(null);
  useEffect(() => {
    let active = true;
    void loadPartnerBrandOnce().then((value) => { if (active) setBrand(value); });
    return () => { active = false; };
  }, []);
  if (!brand || (!brand.scene && !brand.welcomeText)) return null;
  return (
    <section className="lf-partner-welcome" aria-label={`From ${brand.displayName}`}>
      {brand.scene ? <img className="lf-partner-welcome-scene" src={sceneImage(brand.scene)} alt="" /> : null}
      <div className="lf-partner-welcome-body">
        <strong>With {brand.displayName}</strong>
        <p>{brand.welcomeText || "Everything your family will need, kept safe in one place."}</p>
        {brand.supportPhone || brand.supportEmail ? <p>Questions? {brand.supportPhone ? `Call ${brand.supportPhone}` : ""}{brand.supportPhone && brand.supportEmail ? " or " : ""}{brand.supportEmail ? <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a> : null}</p> : null}
      </div>
      {brand.companion ? <img className="lf-partner-welcome-companion" src={companionImage(brand.companion)} alt="" /> : null}
    </section>
  );
}
