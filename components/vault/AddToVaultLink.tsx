"use client";

import { AddAssetLink } from "../ui/LFDesignSystem";
import { useAddChooserAvailable } from "./useAddAvailability";

/** A + that opens Add to my Vault, shown only while that area still has something not yet added (owner, 24 Dec 2026). */
export default function AddToVaultLink({ area, label }: { area?: string; label: string }) {
  const available = useAddChooserAvailable(area);
  if (!available) return null;
  return <AddAssetLink href={area ? `/add?area=${area}` : "/add"} label={label} />;
}
