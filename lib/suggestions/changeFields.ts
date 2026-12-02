/**
 * Details someone can suggest a change to (owner, 2 Dec 2026). The database allows only these keys
 * (lf_vault_access_private.suggestable_field); never names, account numbers or other sensitive details.
 */
export const SUGGESTABLE_FIELDS: ReadonlyArray<{ key: string; label: string; type: "money" | "date" | "percent" | "text" }> = [
  { key: "estimated_value", label: "Value", type: "money" },
  { key: "current_balance", label: "Balance", type: "money" },
  { key: "outstanding_balance", label: "Outstanding balance", type: "money" },
  { key: "valuation_date", label: "Valuation date", type: "date" },
  { key: "interest_rate", label: "Interest rate (%)", type: "percent" },
  { key: "renewal_date", label: "Renewal date", type: "date" },
  { key: "notes", label: "Notes", type: "text" },
];

export const suggestableLabel = (key: string) => SUGGESTABLE_FIELDS.find((field) => field.key === key)?.label ?? key;

export function cleanSuggestedChanges(input: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of SUGGESTABLE_FIELDS) {
    const raw = String(input[field.key] ?? "").trim();
    if (!raw) continue;
    out[field.key] = field.type === "money" || field.type === "percent" ? raw.replace(/[^0-9.\-]/g, "") : raw.slice(0, 1000);
    if (!out[field.key]) delete out[field.key];
  }
  return out;
}
