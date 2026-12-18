"use client";

import CanonicalAssetOverviewGrid, { type CanonicalAssetOverviewTile } from "../components/dashboard/CanonicalAssetOverviewGrid";
import { PageHeader } from "../../../components/ui/V3Primitives";
import WhoToContact from "../../../components/vault/WhoToContact";

// Gifts & legacies (owner, 18 Dec 2026): one of the 8 areas of the Vault — gifts to people and to charity.
const tiles: CanonicalAssetOverviewTile[] = [
  {
    key: "gifts",
    title: "Gifts to people",
    description: "Money or things you’d like particular people to have.",
    href: "/personal/gifts",
    addHref: "/personal/gifts?add=1",
    icon: "redeem",
    sectionKey: "personal",
    categoryKey: "gifts",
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
];

export default function GiftsAndLegaciesPage() {
  return (
    <section className="lf-v3-area-page">
      <PageHeader title="Gifts & legacies" description="Gifts you’d like to leave to people and to charity. A gift only happens if your Will says so." />
      <CanonicalAssetOverviewGrid tiles={tiles} />
      <WhoToContact area="wishes" />
    </section>
  );
}
