/**
 * People-first set-up (owner, 20 Dec 2026): the pieces the set-up screens share, kept free of imports so they can be
 * tested on their own.
 */

export type SetupPerson = {
  key: string;
  kind: "partner" | "child" | "other" | "helper";
  name: string;
  relationship: string;
  email: string;
  phone: string;
  under18: boolean;
  /** "Let them know": a content-free email on Ready. Never gives access. */
  tell: boolean;
  helps: boolean;
  /** "Named as an executor in my Will" (owner, 20 Dec 2026). */
  executor: boolean;
  contactId: string | null;
};

/** Where a person appears in People. Family stay Family unless named as an executor; other helpers are trusted contacts. */
export function personRole(person: Pick<SetupPerson, "kind" | "executor">) {
  if (person.executor) return "executor";
  return person.kind === "helper" ? "trusted_contact" : "friend_or_family";
}

/** Only adults with an email address can be told, and never anyone marked under 18. */
export function canBeTold(person: Pick<SetupPerson, "name" | "email" | "under18">) {
  return Boolean(person.name.trim() && person.email.trim() && !person.under18);
}

export type KeepArea = "finances" | "legal" | "property" | "business" | "digital" | "possessions" | "wishes" | "gifts";

/** The 8 areas, in Home's order (owner, 18 Dec 2026), with the first thing to add in each. */
export const KEEP_AREAS: Array<{ key: KeepArea; icon: string; title: string; help: string; first: { title: string; help: string; href: string } }> = [
  { key: "finances", icon: "account_balance_wallet", title: "Finances", help: "Banks, pensions, investments, insurance and debts",
    first: { title: "Add your bank accounts", help: "Just the bank and account name to start.", href: "/finances/bank?add=1" } },
  { key: "legal", icon: "gavel", title: "Legal", help: "Your Will, powers of attorney and trusts",
    first: { title: "Add your Will", help: "Where it’s kept, and who wrote it.", href: "/legal/wills?add=1" } },
  { key: "property", icon: "home", title: "Property", help: "Your home, land and rentals",
    first: { title: "Add your home", help: "The address, and where the deeds are kept.", href: "/vault/property?add=1" } },
  { key: "business", icon: "work", title: "Business", help: "Companies, shareholdings and partnerships",
    first: { title: "Add your business", help: "The company name is enough to start.", href: "/add?area=business" } },
  { key: "digital", icon: "devices", title: "Digital", help: "Email, social media and subscriptions",
    first: { title: "Add your online accounts", help: "Which accounts, and what should happen to them.", href: "/add?area=digital" } },
  { key: "possessions", icon: "inventory_2", title: "Possessions", help: "Vehicles, jewellery and valuables",
    first: { title: "Add your possessions", help: "Cars, jewellery and anything valuable.", href: "/add?area=possessions" } },
  { key: "wishes", icon: "local_florist", title: "Wishes & care", help: "Funeral wishes, personal wishes and pets",
    first: { title: "Write down your wishes", help: "Funeral wishes, or who looks after your pets.", href: "/add?area=funeral-wishes" } },
  { key: "gifts", icon: "redeem", title: "Gifts & legacies", help: "Gifts to people and to charity",
    first: { title: "Note a gift", help: "Money or something you’d like someone to have.", href: "/add?area=gifts" } },
];

/** Ready's next steps: the first three ticked areas (bank and home if none), then "Something else". */
export function nextStepsFor(keep: KeepArea[]) {
  const chosen = KEEP_AREAS.filter((area) => keep.includes(area.key));
  const picks = (chosen.length ? chosen : KEEP_AREAS.filter((area) => area.key === "finances" || area.key === "property")).slice(0, 3);
  return [
    ...picks.map((area) => ({ icon: area.icon, ...area.first })),
    { icon: "add_circle", title: "Something else", help: "Choose from all 8 areas of your Vault.", href: "/add" },
  ];
}
