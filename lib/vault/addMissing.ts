/**
 * Add to my Vault shows only what isn't in the vault yet (owner, 22 Dec 2026). Adding more of something already
 * started is done from that list's own Add button. Dependency-free so it can be tested on its own.
 */
import { NOT_POSSESSIONS_CATEGORIES } from "./areas.ts";

export type VaultRow = { section_key?: string | null; category_key?: string | null; status?: string | null; policy_type?: string | null };

const text = (value: unknown) => String(value ?? "").trim().toLowerCase();
const isFuneralPlan = (row: VaultRow) => row.section_key === "finances" && row.category_key === "insurance" && text(row.policy_type) === "funeral_plan";

/** What each add choice looks for, keyed by the page it opens. Choices not listed here are always offered. */
const MATCHERS: Record<string, (row: VaultRow) => boolean> = {
  "/finances/bank": (row) => row.section_key === "finances" && row.category_key === "bank",
  "/finances/pensions": (row) => row.section_key === "finances" && row.category_key === "pensions",
  "/finances/investments": (row) => row.section_key === "finances" && row.category_key === "investments",
  "/finances/insurance": (row) => row.section_key === "finances" && row.category_key === "insurance" && !isFuneralPlan(row),
  "/finances/debts": (row) => row.section_key === "finances" && row.category_key === "debts",
  "/finances/cards": (row) => row.section_key === "finances" && row.category_key === "cards",
  "/finances/direct-debits": (row) => row.section_key === "finances" && row.category_key === "direct-debits",
  "/legal/wills": (row) => row.section_key === "legal" && row.category_key === "wills",
  "/legal/power-of-attorney": (row) => row.section_key === "legal" && row.category_key === "power-of-attorney",
  "/vault/property": (row) => row.section_key === "property" && row.category_key !== "documents",
  // Documents are kept on property records; one is enough to count (owner, 24 Dec 2026).
  "/property/documents": (row) => row.section_key === "property" && row.category_key === "documents",
  "/vault/business": (row) => row.section_key === "business",
  "/employment": (row) => row.section_key === "employment",
  "/vault/digital/records": (row) => row.section_key === "digital",
  "/legal/funeral-wishes": (row) => row.section_key === "legal" && row.category_key === "funeral-wishes",
  "/funeral-wishes/funeral-plan": isFuneralPlan,
  "/personal/wishes": (row) => row.section_key === "personal" && row.category_key === "wishes",
  "/personal/pets": (row) => row.section_key === "personal" && row.category_key === "pets",
  "/personal/gifts": (row) => row.section_key === "personal" && row.category_key === "gifts",
  "/personal/charity-gifts": (row) => row.section_key === "personal" && row.category_key === "charity-gifts",
  "/vault/personal/records": (row) => row.section_key === "personal" && !NOT_POSSESSIONS_CATEGORIES.has(text(row.category_key)),
};

const pathOf = (href: string) => href.split("?")[0];

/** Live rows only: archived ones don't count as "in the vault". */
export function alreadyAdded(href: string, rows: VaultRow[]) {
  const match = MATCHERS[pathOf(href)];
  if (!match) return false;
  return rows.some((row) => text(row.status) !== "archived" && match({ ...row, section_key: text(row.section_key), category_key: text(row.category_key) }));
}

export function missingChoices<T extends { href: string }>(choices: T[], rows: VaultRow[] | null) {
  if (!rows) return choices; // not known yet (or couldn't load): offer everything rather than hide by mistake
  return choices.filter((choice) => !alreadyAdded(choice.href, rows));
}

/**
 * Whether a + that opens Add to my Vault should show (owner, 24 Dec 2026): only while something in that area (or, with
 * no area, anywhere) isn't in the vault yet. null while unknown. A + on a list of records always shows; this isn't for that.
 */
export function addChooserHasMissing<T extends { key: string; choices: Array<{ href: string }> }>(areas: T[], rows: VaultRow[] | null, areaKey?: string | null) {
  if (!rows) return null;
  const scope = areaKey ? areas.filter((area) => area.key === areaKey) : areas;
  if (!scope.length) return true;
  return scope.some((area) => missingChoices(area.choices, rows).length > 0);
}
