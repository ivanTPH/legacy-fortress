"use client";

import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { brandCssVariables, type PartnerBrand } from "../../lib/partners/branding";

let cached: Promise<PartnerBrand | null> | null = null;

async function loadMyBrand(): Promise<PartnerBrand | null> {
  const session = (await supabase.auth.getSession()).data.session;
  if (!session) return null;
  const response = await fetch("/api/partners/me", { method: "POST", headers: { Authorization: `Bearer ${session.access_token}` } }).catch(() => null);
  const json = (await response?.json().catch(() => null)) as { brand?: PartnerBrand | null } | null;
  return json?.brand ?? null;
}

/** The partner brand for the signed-in customer, loaded once a page (also records a waiting partner link). */
export function loadPartnerBrandOnce() {
  cached ??= loadMyBrand().catch(() => null);
  return cached;
}

export function applyPartnerTheme(brand: PartnerBrand | null) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const name of ["--lf-primary-bg", "--lf-primary-text", "--lf-link", "--lf-focus", "--lf-tint-icon"]) root.style.removeProperty(name);
  root.classList.remove("lf-partner-icons-outlined", "lf-partner-themed");
  if (!brand) return;
  for (const [name, value] of Object.entries(brandCssVariables(brand))) root.style.setProperty(name, value);
  root.classList.add("lf-partner-themed");
  if (brand.iconStyle === "outlined") root.classList.add("lf-partner-icons-outlined");
}

/** "With <partner>" mark for customers who joined through a partner. Also applies the partner's colours once. */
export default function PartnerBrandBadge({ variant = "sidebar" }: { variant?: "sidebar" | "mobile" }) {
  const [brand, setBrand] = useState<PartnerBrand | null>(null);
  useEffect(() => {
    let active = true;
    void loadPartnerBrandOnce().then((value) => { if (!active) return; setBrand(value); applyPartnerTheme(value); });
    return () => { active = false; };
  }, []);
  if (!brand) return null;
  return <div className={`lf-partner-badge lf-partner-badge--${variant}`} aria-label={`Provided with ${brand.displayName}`}>
    {brand.logoUrl ? <img src={brand.logoUrl} alt="" /> : null}
    <span>with <strong>{brand.displayName}</strong></span>
  </div>;
}
