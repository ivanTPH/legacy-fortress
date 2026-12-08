"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { AddAssetLink } from "../../../components/ui/LFDesignSystem";
import VaultSectionGrid from "../../../components/vault/VaultSectionGrid";
import { useViewerAccess } from "../../../components/access/ViewerAccessContext";
import { filterAssetIdsForViewer, filterRecordIdsForViewer } from "../../../lib/access-control/viewerAccess";
import { useVaultPreferences } from "../../../components/vault/VaultPreferencesContext";
import { assetMatchesLegalCategory, LEGAL_CATEGORIES } from "../../../lib/legalCategories";
import { fetchCanonicalAssets } from "../../../lib/assets/fetchCanonicalAssets";
import { resolveWalletContextForRead } from "../../../lib/canonicalPersistence";
import { supabase } from "../../../lib/supabaseClient";
import { getSafeUserData } from "@/lib/auth/requireActiveUser";
import { isVaultSubsectionEnabled, type VaultSubsectionKey } from "../../../lib/vaultPreferences";

type LegalRow = {
  id: string;
  title?: string | null;
  source: "asset" | "record";
  category_key: string | null;
  created_at: string | null;
};

type LegalAssetRow = {
  id: string;
  section_key: string | null;
  category_key: string | null;
  title: string | null;
  metadata_json: Record<string, unknown> | null;
  created_at: string | null;
};

export default function LegalOverviewPage() {
  const router = useRouter();
  const { viewer } = useViewerAccess();
  const { preferences } = useVaultPreferences();
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<LegalRow[]>([]);

  useEffect(() => {
    let mounted = true;

    async function load() {
      setLoading(true);
      setStatus("");

      const { data: userData, error: authError } = await getSafeUserData(supabase);
      if (authError || !userData.user) {
        router.replace("/sign-in");
        return;
      }
      const ownerUserId = viewer.targetOwnerUserId || userData.user.id;

      const [legacyResult, walletContext] = await Promise.all([
        supabase
          .from("records")
          .select("id,title,category_key,created_at")
          .eq("owner_user_id", ownerUserId)
          .eq("section_key", "legal")
          .order("created_at", { ascending: false }),
        resolveWalletContextForRead(supabase, ownerUserId),
      ]);

      const canonicalResult = await fetchCanonicalAssets(supabase, {
        userId: ownerUserId,
        walletId: walletContext.walletId,
        sectionKeys: ["legal", "personal"],
        select: "id,title,section_key,category_key,metadata_json,created_at",
      });

      if (!mounted) return;

      if (legacyResult.error || canonicalResult.error) {
        const message = legacyResult.error?.message ?? canonicalResult.error?.message ?? "Unknown error";
        setStatus(`⚠️ Could not load legal summary: ${message}`);
        setRows([]);
      } else {
        const legacyRows = filterRecordIdsForViewer((legacyResult.data ?? []) as Omit<LegalRow, "source">[], viewer).map((row) => ({ ...row, source: "record" as const }));
        const canonicalRows = filterAssetIdsForViewer((canonicalResult.data ?? []) as LegalAssetRow[], viewer).reduce<LegalRow[]>((result, row) => {
            // Pets and Gifts to charity (8 Dec 2026) are personal records shown on this hub.
            const wish = row.section_key === "personal" && (row.category_key === "pets" || row.category_key === "charity-gifts") ? String(row.category_key) : null;
            const matchedCategory = wish ? { slug: wish } : LEGAL_CATEGORIES.find((category) => assetMatchesLegalCategory(row, category.slug));
            if (!matchedCategory) return result;
            result.push({
              id: String(row.id),
              title: row.title,
              source: "asset",
              category_key: matchedCategory.slug,
              created_at: row.created_at,
            });
            return result;
          }, []);

        setRows([...new Map([...legacyRows, ...canonicalRows].map((row) => [`${row.source}:${row.id}`, row])).values()]);
      }

      setLoading(false);
    }

    void load();
    return () => {
      mounted = false;
    };
  }, [router, viewer]);

  const visibleCategories = useMemo(
    () => LEGAL_CATEGORIES.filter((category) => isVaultSubsectionEnabled(preferences, mapLegalSlugToPreferenceKey(category.slug))),
    [preferences],
  );

  const sections = [
    ...visibleCategories.map((category) => ({ slug: category.slug, title: category.label, description: category.description,
      href: getLegalCategoryHref(category.slug), icon: getLegalCategoryIcon(category.slug) })),
    ...(isVaultSubsectionEnabled(preferences, "personal_wishes") ? [{ slug: "personal-wishes", title: "Personal wishes",
      description: "Guidance and wishes for your trusted people.", href: "/personal/wishes", icon: "volunteer_activism" }] : []),
    { slug: "charity-gifts", title: "Gifts to charity", description: "Charities you’d like to leave something to.", href: "/personal/charity-gifts", icon: "volunteer_activism" },
    { slug: "pets", title: "Pets", description: "Who looks after your pets.", href: "/personal/pets", icon: "pets" },
  ].map((section) => ({ ...section, records: rows.filter((row) => (row.category_key || "other-legal-documents") === section.slug) }));
  const populated = sections.filter((section) => section.records.length > 0);
  const recordCount = new Set(populated.flatMap((section) => section.records.map((row) => `${row.source}:${row.id}`))).size;
  return <section className="lf-v3-area-page lf-v52-legal-page">
    <PageHeader title="Legal" description="Keep wills, trusts, powers of attorney and other legal records easy to find."
      action={viewer.mode === "linked" ? undefined : <AddAssetLink href="/add?area=legal" label="Add to Legal" />} />
    {status ? <p role="alert">{status}</p> : null}
    {loading ? <p role="status" className="lf-visually-hidden">Loading legal records…</p> : null}
    {/* Same line while loading, so the tiles don't jump when counts arrive. */}
    <p className="lf-v52-legal-summary" aria-label="Legal summary">{loading ? "Loading…" : `${recordCount} record${recordCount === 1 ? "" : "s"}`}</p>
    <VaultSectionGrid sections={(viewer.mode === "linked" ? populated : sections).map((section) => ({
      key: section.slug, title: section.title, icon: section.icon, href: section.href,
      // Until loaded, say so: "No records yet" would be wrong for sections that have records.
      count: loading ? null : section.records.length, description: "Loading…",
      addHref: viewer.mode === "linked" ? undefined : `${section.href}?add=1`,
    }))} />
    {!loading && viewer.mode === "linked" && !recordCount ? <p>No legal records are assigned to you.</p> : null}
  </section>;
}

function mapLegalSlugToPreferenceKey(slug: string): VaultSubsectionKey {
  switch (slug) {
    case "wills":
      return "legal_wills";
    case "trusts":
      return "legal_trusts";
    case "power-of-attorney":
      return "legal_power_of_attorney";
    case "funeral-wishes":
    case "marriage-divorce-documents":
    case "identity-documents":
      return "legal_other_legal_documents";
    default:
      return "legal_other_legal_documents";
  }
}

function getLegalCategoryHref(slug: string) {
  if (slug === "identity-documents") return "/identity-documents";
  return `/legal/${slug}`;
}

function getLegalCategoryIcon(slug: string) {
  switch (slug) {
    case "wills":
      return "history_edu";
    case "trusts":
      return "account_balance";
    case "power-of-attorney":
      return "gavel";
    case "funeral-wishes":
      return "volunteer_activism";
    case "marriage-divorce-documents":
      return "diversity_1";
    case "identity-documents":
      return "badge";
    default:
      return "description";
  }
}
