/**
 * Your family pack (owner, 17 Dec 2026): one place for everything Legacy Fortress prepares for your family, instead of
 * four items among the settings. Each item is still linked from its own area (Finances → estate summary, Legal →
 * letters). The Inbox stays the one place for notifications and suggestions.
 *
 * Who sees what: the owner sees everything. An executor with estate access (after a death) sees the letters, which
 * work on the Vault they were given. Someone the owner shares with while alive never sees letters about a death.
 */
export type FamilyPackItem = { key: string; href: string; icon: string; title: string; detail: string };

export const FAMILY_PACK_OWNER: FamilyPackItem[] = [
  { key: "estate-summary", href: "/estate-summary", icon: "account_balance_wallet", title: "Estate summary", detail: "What you own and owe, with Excel and CSV downloads" },
  { key: "executor-pack", href: "/account/executor-pack", icon: "print", title: "Executor pack", detail: "A printed summary to keep with your Will" },
  { key: "executor-letters", href: "/executor-letters", icon: "mail", title: "Letters for your executor", detail: "A ready-to-send letter for each bank, pension and insurer" },
  { key: "memories", href: "/memories", icon: "favorite", title: "Family memories", detail: "Letters, photos, short videos and voice recordings, given after your death" },
  { key: "my-records", href: "/settings/my-records", icon: "picture_as_pdf", title: "All my records", detail: "A complete copy of your Vault as a PDF" },
];

export const FAMILY_PACK_EXECUTOR: FamilyPackItem[] = [
  { key: "executor-letters", href: "/executor-letters", icon: "mail", title: "Letters to send", detail: "A ready-to-send letter for each bank, pension, insurer and lender, with the details filled in" },
];

export function familyPackItems(viewer: { mode: string; grantSource?: string | null }) {
  if (viewer.mode === "owner") return FAMILY_PACK_OWNER;
  if (viewer.grantSource === "estate_release") return FAMILY_PACK_EXECUTOR;
  return [];
}
