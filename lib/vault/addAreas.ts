/** The 8 areas and what can be added in each, for Add to my Vault (shared with the + buttons that open it). */
import { FINANCE_RECORD_CHOICES } from "./addRecordTypes";

export type AddChoice = { label: string; description: string; href: string; icon: string };
export type AddArea = { key: string; title: string; description: string; icon: string; choices: AddChoice[] };

export const ADD_AREAS: AddArea[] = [
  { key: "finances", title: "Finances", description: "Bank accounts, pensions, investments, insurance, debts", icon: "account_balance_wallet", choices: FINANCE_RECORD_CHOICES },
  { key: "legal", title: "Legal", description: "Wills, powers of attorney, trusts", icon: "gavel", choices: [
    { label: "Will", description: "Record that it exists and add the document when ready.", href: "/legal/wills?add=1", icon: "history_edu" },
    { label: "Capacity arrangement", description: "Record a power of attorney or related arrangement.", href: "/legal/power-of-attorney?add=1", icon: "shield_person" },
    { label: "Important document", description: "Add a document to the appropriate workspace.", href: "/property/documents?add=1", icon: "description" },
  ] },
  { key: "property", title: "Property", description: "Homes, land, mortgages, rentals", icon: "home", choices: [
    { label: "Property record", description: "Record ownership, location and value.", href: "/vault/property?add=1", icon: "home" },
    { label: "Property document", description: "Keep a deed or supporting file.", href: "/property/documents?add=1", icon: "folder" },
  ] },
  { key: "business", title: "Business", description: "Companies, shareholdings, partnerships", icon: "work", choices: [
    { label: "Business interest", description: "Add a company or business interest.", href: "/vault/business?add=1", icon: "domain" },
    { label: "Employment", description: "Keep workplace and death-in-service details.", href: "/employment?add=1", icon: "work" },
  ] },
  { key: "digital", title: "Digital", description: "Email, social media, subscriptions, devices", icon: "devices", choices: [
    { label: "Digital account", description: "Email, cloud or online services. Do not store passwords.", href: "/vault/digital/records?add=1&digitalType=__other", icon: "devices" },
  ] },
  // 8 areas, as on Home (owner, 18 Dec 2026): Wishes & care, and Gifts & legacies.
  { key: "funeral-wishes", title: "Wishes & care", description: "Funeral wishes and plan, personal wishes, pets", icon: "local_florist", choices: [
    { label: "Funeral wishes", description: "Burial or cremation, music, readings and who to invite.", href: "/legal/funeral-wishes?add=1", icon: "local_florist" },
    { label: "Funeral plan", description: "The provider, plan number and what it covers.", href: "/funeral-wishes/funeral-plan?add=1", icon: "receipt_long" },
    { label: "Personal wish", description: "Guidance or instructions for the people you leave behind.", href: "/personal/wishes?add=1", icon: "edit_note" },
    { label: "Pet", description: "Who looks after them, their vet, and how they like to be cared for.", href: "/personal/pets?add=1", icon: "pets" },
  ] },
  { key: "gifts", title: "Gifts & legacies", description: "Gifts to people and to charity", icon: "redeem", choices: [
    { label: "Gift to a person", description: "Money or something you'd like a particular person to have.", href: "/personal/gifts?add=1", icon: "redeem" },
    { label: "Gift to charity", description: "A charity you'd like to remember.", href: "/personal/charity-gifts?add=1", icon: "volunteer_activism" },
  ] },
  { key: "possessions", title: "Possessions", description: "Vehicles, jewellery, art and other items", icon: "inventory_2", choices: [
    { label: "Meaningful possession", description: "Jewellery, watches, collections, art or heirlooms.", href: "/vault/personal/records?add=1&possessionCategory=other", icon: "inventory_2" },
  ] },
];

