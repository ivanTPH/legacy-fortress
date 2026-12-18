/**
 * The 8 areas of the Vault (owner, 18 Dec 2026): Finances, Legal, Property, Business, Digital, Possessions,
 * Wishes & care, and Gifts & legacies. These sets say which "personal" records belong to the last two, so they
 * are not also counted as Possessions.
 */
export const WISHES_CARE_CATEGORIES = new Set(["funeral-wishes", "wishes", "pets"]);
export const GIFT_CATEGORIES = new Set(["gifts", "charity-gifts"]);
export const NOT_POSSESSIONS_CATEGORIES = new Set([
  "executors", "beneficiaries", "tasks", "next-of-kin", ...WISHES_CARE_CATEGORIES, ...GIFT_CATEGORIES,
]);
