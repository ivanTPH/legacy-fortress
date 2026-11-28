"use client";

import { Suspense } from "react";
import UniversalRecordWorkspace from "../../../components/records/UniversalRecordWorkspace";
import { useVaultPreferences } from "../../../components/vault/VaultPreferencesContext";
import { isVaultSubsectionEnabled } from "../../../lib/vaultPreferences";
import { PROPERTY_WORKSPACE_CONFIG } from "../../../lib/assets/workspaceCategoryConfig";

/**
 * Property (owner, 28 Nov 2026): Property has one kind of record, so the menu opens your properties straight away
 * (with Add property) instead of a page with a single "Property records" tile. Documents live in each property.
 */
export default function PropertyOverviewPage() {
  const { preferences } = useVaultPreferences();
  if (!isVaultSubsectionEnabled(preferences, "property_records")) {
    return (
      <section className="lf-v3-area-page">
        <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
          Property subsections are currently hidden by My Vault preferences. Re-enable them in Account / My Vault at any time.
        </div>
      </section>
    );
  }
  return (
    <Suspense fallback={null}>
      <UniversalRecordWorkspace
        sectionKey={PROPERTY_WORKSPACE_CONFIG.sectionKey}
        categoryKey={PROPERTY_WORKSPACE_CONFIG.categoryKey}
        title={PROPERTY_WORKSPACE_CONFIG.title}
        subtitle={PROPERTY_WORKSPACE_CONFIG.subtitle}
      />
    </Suspense>
  );
}
