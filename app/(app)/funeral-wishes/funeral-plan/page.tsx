"use client";

import { Suspense } from "react";
import UniversalRecordWorkspace from "../../../../components/records/UniversalRecordWorkspace";
import { canonicalizeCategoryTypeValue } from "../../../../lib/assets/categoryTypeIntegrity.mjs";

// Funeral plan (owner, 8 Dec 2026): only funeral-plan policies and their documents. They are ordinary Insurance
// records (stored once), so a plan added or edited here or under Insurance is the same record.
function isFuneralPlan(row: { metadata?: Record<string, unknown> | null }) {
  return canonicalizeCategoryTypeValue("finances", "insurance", String(row.metadata?.policy_type ?? "")) === "funeral_plan";
}

export default function FuneralPlanPage() {
  return (
    <Suspense fallback={null}>
      <UniversalRecordWorkspace
        sectionKey="finances"
        categoryKey="insurance"
        title="Funeral plan"
        subtitle="Your prepaid funeral plan: provider, plan number, what it covers and its documents."
        recordFilter={isFuneralPlan}
        defaultPolicyType="funeral_plan"
      />
    </Suspense>
  );
}
