"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { brandCssVariables, companionImage, sceneImage, type PartnerBrand } from "../../../lib/partners/branding";

const PREVIEW_KEY = "lf:partner-preview";

/**
 * A partner's welcome page (owner, 8 Dec 2026): the partner's look, the same Legacy Fortress underneath.
 * 22 Dec 2026: a warm illustration and companion chosen by the partner, and an optional preview code that keeps the
 * page hidden until the partner goes live (it hides this page only; it protects no one's data).
 */
export default function PartnerJoinPage() {
  const params = useParams<{ code: string }>();
  const [brand, setBrand] = useState<PartnerBrand | null | undefined>(undefined);
  const [locked, setLocked] = useState(false);
  const [entered, setEntered] = useState("");
  const [wrong, setWrong] = useState(false);

  async function load(preview: string | null) {
    const query = new URLSearchParams({ code: params.code ?? "" });
    if (preview) query.set("preview", preview);
    const response = await fetch(`/api/partners/brand?${query}`).catch(() => null);
    const json = (await response?.json().catch(() => null)) as { brand?: PartnerBrand; locked?: boolean } | null;
    if (json?.locked) { setLocked(true); setBrand(null); return false; }
    setLocked(false);
    setBrand(json?.brand ?? null);
    return true;
  }

  useEffect(() => {
    let saved: string | null = null;
    try { saved = window.sessionStorage.getItem(`${PREVIEW_KEY}:${params.code}`); } catch { /* optional */ }
    void load(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.code]);

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    const ok = await load(entered.trim());
    setWrong(!ok);
    if (ok) { try { window.sessionStorage.setItem(`${PREVIEW_KEY}:${params.code}`, entered.trim()); } catch { /* optional */ } }
  }

  if (locked) {
    return <main className="lf-partner-join">
      <form className="lf-partner-join-card lf-partner-preview" onSubmit={(event) => void unlock(event)}>
        <h1>This page isn’t live yet</h1>
        <p>Enter the preview code you were given.</p>
        <label className="lf-partner-preview-field">Preview code
          <input value={entered} onChange={(event) => setEntered(event.target.value)} autoComplete="off" autoCapitalize="off" inputMode="text" />
        </label>
        {wrong ? <p className="lf-partner-preview-wrong" role="alert">That code isn’t right. Please check it and try again.</p> : null}
        <button type="submit" className="lf-primary-btn">Show the page</button>
      </form>
    </main>;
  }

  const style = brand ? (brandCssVariables(brand) as React.CSSProperties) : undefined;
  return <main className="lf-partner-join" style={style}>
    <div className={`lf-partner-join-card${brand?.scene ? " has-scene" : ""}`}>
      {brand?.scene ? <img className="lf-partner-join-scene" src={sceneImage(brand.scene)} alt="" /> : null}
      <div className="lf-partner-join-body">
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
      {brand?.companion ? <img className={`lf-partner-join-companion is-${brand.companion}`} src={companionImage(brand.companion)} alt="" /> : null}
    </div>
  </main>;
}
