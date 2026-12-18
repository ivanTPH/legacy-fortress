/**
 * Where "Back" goes for pages that sit in the menu somewhere other than where people reach them from, or that have
 * no menu place at all (back link check, owner 16 Dec 2026). A ?from= link still wins.
 */
export const DEFAULT_BACK: Record<string, { path: string; label: string }> = {
  "/account/executor-pack": { path: "/family-pack", label: "Your family pack" },
  "/account/marketing-preference": { path: "/settings", label: "Settings" },
  "/account/recently-deleted": { path: "/settings", label: "Settings" },
  "/executor-letters": { path: "/family-pack", label: "Your family pack" },
  "/estate-summary": { path: "/family-pack", label: "Your family pack" },
  "/family-pack": { path: "/dashboard", label: "Home" },
  "/guides": { path: "/support", label: "Help" },
  "/memories": { path: "/family-pack", label: "Your family pack" },
  "/personal/pets": { path: "/funeral-wishes", label: "Wishes & care" },
  "/personal/gifts": { path: "/gifts", label: "Gifts & legacies" },
  "/personal/charity-gifts": { path: "/gifts", label: "Gifts & legacies" },
  "/gifts": { path: "/dashboard", label: "Home" },
  "/personal/beneficiaries": { path: "/vault/personal", label: "Possessions" },
  "/personal/contacts": { path: "/vault/personal", label: "Possessions" },
  "/personal/social-media": { path: "/vault/personal", label: "Possessions" },
  "/personal/subscriptions": { path: "/vault/personal", label: "Possessions" },
  "/vault/personal/records": { path: "/vault/personal", label: "Possessions" },
  "/personal/tasks": { path: "/dashboard", label: "Home" },
  "/vault/financial": { path: "/finances", label: "Finances" },
  "/vault/legal": { path: "/legal", label: "Legal" },
};
