"use client";

import CanonicalAssetOverviewGrid, { metadataToken, type CanonicalAssetOverviewTile } from "../components/dashboard/CanonicalAssetOverviewGrid";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { canonicalizeCategoryTypeValue } from "../../../lib/assets/categoryTypeIntegrity.mjs";
import WhoToContact from "../../../components/vault/WhoToContact";

// Funeral & wishes (owner, 8 Dec 2026). Every record here is stored once in its own place — a funeral plan is a
// policy under Insurance, pets are also under Possessions — so adding or editing it anywhere changes it everywhere.
const tiles: CanonicalAssetOverviewTile[] = [
  {
    key: "funeral-wishes",
    title: "Funeral wishes",
    description: "Burial or cremation, music, readings and who to tell.",
    href: "/legal/funeral-wishes",
    addHref: "/legal/funeral-wishes?add=1",
    icon: "local_florist",
    sectionKey: "legal",
    categoryKey: "funeral-wishes",
  },
  {
    key: "funeral-plan",
    title: "Funeral plan",
    description: "Your prepaid funeral plan: provider, plan number and what it covers.",
    href: "/funeral-wishes/funeral-plan",
    addHref: "/funeral-wishes/funeral-plan?add=1",
    icon: "receipt_long",
    sectionKey: "finances",
    categoryKey: "insurance",
    match: (row) => canonicalizeCategoryTypeValue("finances", "insurance", metadataToken(row, "policy_type")) === "funeral_plan",
  },
  {
    key: "personal-wishes",
    title: "Personal wishes",
    description: "Guidance and wishes for your trusted people.",
    href: "/personal/wishes",
    addHref: "/personal/wishes?add=1",
    icon: "volunteer_activism",
    sectionKey: "personal",
    categoryKey: "wishes",
  },
  {
    key: "charity-gifts",
    title: "Gifts to charity",
    description: "Charities you’d like to leave something to.",
    href: "/personal/charity-gifts",
    addHref: "/personal/charity-gifts?add=1",
    icon: "favorite",
    sectionKey: "personal",
    categoryKey: "charity-gifts",
  },
  {
    key: "pets",
    title: "Pets",
    description: "Who looks after your pets, and how they like to be cared for.",
    href: "/personal/pets",
    addHref: "/personal/pets?add=1",
    icon: "pets",
    sectionKey: "personal",
    categoryKey: "pets",
  },
];

export default function FuneralAndWishesPage() {
  return (
    <section className="lf-v3-area-page">
      <PageHeader title="Funeral & wishes" description="Your funeral wishes and plan, personal wishes, gifts to charity and who looks after your pets." />
      <CanonicalAssetOverviewGrid tiles={tiles} />
      <WhoToContact area="wishes" />
    </section>
  );
}
