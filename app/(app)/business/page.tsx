"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../../lib/supabaseClient";
import CanonicalAssetOverviewGrid, { type CanonicalAssetOverviewTile } from "../components/dashboard/CanonicalAssetOverviewGrid";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { AddAssetLink } from "../../../components/ui/LFDesignSystem";
import { useViewerAccess } from "../../../components/access/ViewerAccessContext";
import { useVaultPreferences } from "../../../components/vault/VaultPreferencesContext";
import { isVaultSubsectionEnabled } from "../../../lib/vaultPreferences";
import WhoToContact from "../../../components/vault/WhoToContact";

export default function BusinessOverviewPage() {
  const { viewer } = useViewerAccess();
  const { preferences } = useVaultPreferences();
  const showBusinessInterests = isVaultSubsectionEnabled(preferences, "business_interests");
  const showEmployment = isVaultSubsectionEnabled(preferences, "business_employment");
  // Employment counts and adds like the other tiles (design review, 18 Dec 2026). Owner only: a linked contact sees
  // the tile as before, with no count.
  const [employmentCount, setEmploymentCount] = useState<number | null>(null);
  useEffect(() => {
    if (viewer.mode !== "owner" || !showEmployment || !viewer.sessionUserId) return;
    let live = true;
    void supabase.from("section_entries").select("id", { count: "exact", head: true })
      .eq("user_id", viewer.sessionUserId).eq("section_key", "employment").eq("category_key", "records")
      .then(({ count, error }) => { if (live && !error) setEmploymentCount(count ?? 0); });
    return () => { live = false; };
  }, [viewer.mode, viewer.sessionUserId, showEmployment]);
  const businessTiles: CanonicalAssetOverviewTile[] = useMemo(() => (
    showBusinessInterests
      ? [{
        key: "business-interests",
        title: "Business interests",
        description: "Manage business ownership, registrations, advisers, values, and supporting files.",
        href: "/vault/business",
        addHref: "/vault/business?add=1",
        icon: "business_center",
        sectionKey: "business",
        categoryKey: "business",
      }]
      : []
  ), [showBusinessInterests]);

  return (
    <section className="lf-v3-area-page">
      <PageHeader title="Business" description="Keep business interests, workplace records and supporting documents clear for future review."
        action={viewer.mode === "linked" || !businessTiles.length ? undefined : <AddAssetLink href="/add?area=business" label="Add to Business" />} />

      {showBusinessInterests || showEmployment ? (
        <CanonicalAssetOverviewGrid tiles={businessTiles} extraSections={showEmployment ? [{ key: "employment", title: "Employment", icon: "work", href: "/employment", count: employmentCount, description: "Workplace records and benefits", addHref: viewer.mode === "owner" ? "/employment?add=1" : undefined }] : []} />
      ) : null}
      {!showBusinessInterests && !showEmployment ? (
        <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
          Business subsections are currently hidden by My Vault preferences. Re-enable them in Account / My Vault at any time.
        </div>
      ) : null}
      <WhoToContact area="business" />
    </section>
  );
}
