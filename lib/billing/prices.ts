/**
 * Prices shown to people (owner decision 8 Dec 2026): £4.95 a month, or £49.50 a year (ten months' price).
 * Free plan: 10 records and invitations in total (owner, 18 Dec 2026); partner-link customers start on Premium.
 * People invited to help with someone else's vault use Legacy Fortress free.
 * Kept apart from stripe.ts so pages can show prices without loading server code.
 */
export const PRICE_LABELS = {
  month: "£4.95 a month",
  year: "£49.50 a year",
  yearNote: "Yearly · 2 months free",
} as const;
export const TRIAL_DAYS_LABEL = "14 days free";
export function priceLabel(interval: "month" | "year" | null | undefined) {
  return interval === "year" ? PRICE_LABELS.year : PRICE_LABELS.month;
}
