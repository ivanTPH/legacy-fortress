/** Older finance records use older category names; this names them as the app does now. No dependencies, so the
 * summary email (run outside the app build) can use it too. */
export function normalizeLegacyFinanceCategory(value: unknown) {
  const normalized = String(value ?? "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (normalized === "investment") return "investments";
  if (normalized === "pension") return "pensions";
  if (normalized === "debt" || normalized === "loans-liabilities") return "debts";
  return normalized || "finances";
}
