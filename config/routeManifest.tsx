import type { ReactNode } from "react";
import {
  BriefcaseIcon,
  BuildingIcon,
  ContactsIcon,
  DashboardIcon,
  DigitalIcon,
  DocumentIcon,
  FuneralWishesIcon,
  HelpIcon,
  PossessionsIcon,
  SettingsIcon,
  WalletIcon,
} from "../app/(app)/components/NavIcons";
import Icon from "../components/ui/Icon";
import type { VaultCategoryGroupKey, VaultSubsectionKey } from "../lib/vaultPreferences";

export type AppRouteNode = {
  id: string;
  label: string;
  path: string;
  description?: string;
  icon?: ReactNode;
  vaultCategoryKey?: VaultCategoryGroupKey;
  vaultSubsectionKey?: VaultSubsectionKey;
  children?: AppRouteNode[];
  enabled?: boolean;
};

const on = true;

export const APP_ROUTE_MANIFEST: AppRouteNode[] = [
  {
    id: "dashboard",
    label: "Home",
    path: "/dashboard",
    description: "Overview",
    icon: <DashboardIcon />,
    enabled: on,
  },
  {
    id: "add-to-fortress",
    label: "Add to my Vault",
    path: "/add",
    description: "Add a record to your vault",
    icon: <Icon name="add_circle" size={18} />,
    enabled: on,
  },
  {
    id: "action-centre",
    // Inbox (owner, 10 Nov 2026): things to do and updates in one list. The path stays /actions.
    label: "Inbox",
    path: "/actions",
    description: "Things to do and updates about your Vault",
    icon: <Icon name="inbox" size={18} />,
    enabled: on,
  },
  {
    id: "finances",
    label: "Finances",
    path: "/finances",
    icon: <WalletIcon />,
    vaultCategoryKey: "finances",
    enabled: on,
    children: [
      { id: "finances-bank", label: "Banks", path: "/finances/bank", vaultSubsectionKey: "finances_bank", enabled: on },
      { id: "finances-pensions", label: "Pensions", path: "/finances/pensions", vaultSubsectionKey: "finances_pensions", enabled: on },
      { id: "finances-investments", label: "Investments", path: "/finances/investments", vaultSubsectionKey: "finances_investments", enabled: on },
      { id: "finances-insurance", label: "Insurance", path: "/finances/insurance", vaultSubsectionKey: "finances_insurance", enabled: on },
      { id: "finances-debts", label: "Debts", path: "/finances/debts", vaultSubsectionKey: "finances_debts", enabled: on },
    ],
  },
  {
    id: "legal",
    label: "Legal",
    path: "/legal",
    icon: <DocumentIcon />,
    vaultCategoryKey: "legal",
    enabled: on,
    children: [
      { id: "legal-wills", label: "Wills", path: "/legal/wills", vaultSubsectionKey: "legal_wills", enabled: on },
      { id: "legal-trusts", label: "Trusts", path: "/legal/trusts", vaultSubsectionKey: "legal_trusts", enabled: on },
      { id: "legal-poa", label: "Power of Attorney", path: "/legal/power-of-attorney", vaultSubsectionKey: "legal_power_of_attorney", enabled: on },
      { id: "legal-identity", label: "Identity documents", path: "/identity-documents", vaultSubsectionKey: "legal_identity_documents", enabled: on },
      { id: "legal-other", label: "Other legal documents", path: "/legal/other-legal-documents", vaultSubsectionKey: "legal_other_legal_documents", enabled: on },
    ],
  },
  {
    id: "property",
    label: "Property",
    path: "/property",
    icon: <BuildingIcon />,
    vaultCategoryKey: "property",
    enabled: on,
    children: [
      { id: "property-records", label: "Property records", path: "/vault/property", vaultSubsectionKey: "property_records", enabled: on },
      { id: "property-documents", label: "Property documents", path: "/property/documents", vaultSubsectionKey: "property_documents", enabled: on },
    ],
  },
  {
    id: "business",
    label: "Business",
    path: "/business",
    icon: <BriefcaseIcon />,
    vaultCategoryKey: "business",
    enabled: on,
    children: [
      // The list itself (15 Dec 2026): pointing at "/business" made Business its own parent, so back went nowhere.
      { id: "business-interests", label: "Business interests", path: "/vault/business", vaultSubsectionKey: "business_interests", enabled: on },
      { id: "business-employment", label: "Employment", path: "/employment", vaultSubsectionKey: "business_employment", enabled: on },
    ],
  },
  {
    id: "digital",
    label: "Digital",
    path: "/vault/digital",
    icon: <DigitalIcon />,
    vaultCategoryKey: "digital",
    enabled: on,
  },
  {
    id: "possessions",
    label: "Possessions",
    path: "/vault/personal",
    icon: <PossessionsIcon />,
    vaultCategoryKey: "personal",
    vaultSubsectionKey: "personal_possessions",
    enabled: on,
  },
  {
    // Wishes & care (was Funeral & wishes, 8 Dec 2026; 8 areas in the same order as Home, owner 18 Dec 2026).
    // Each record is stored once (a funeral plan stays a policy under Insurance) and simply shows here too.
    id: "funeral-wishes",
    label: "Wishes & care",
    path: "/funeral-wishes",
    icon: <FuneralWishesIcon />,
    enabled: on,
    children: [
      { id: "funeral-wishes-funeral", label: "Funeral wishes", path: "/legal/funeral-wishes", enabled: on },
      { id: "funeral-wishes-plan", label: "Funeral plan", path: "/funeral-wishes/funeral-plan", enabled: on },
      { id: "funeral-wishes-personal", label: "Personal wishes", path: "/personal/wishes", vaultSubsectionKey: "personal_wishes", enabled: on },
      { id: "funeral-wishes-pets", label: "Pets", path: "/personal/pets", enabled: on },
    ],
  },
  {
    // Gifts & legacies (owner, 18 Dec 2026): gifts to people and to charity.
    id: "gifts",
    label: "Gifts & legacies",
    path: "/gifts",
    icon: <Icon name="redeem" size={18} />,
    enabled: on,
    children: [
      { id: "gifts-people", label: "Gifts to people", path: "/personal/gifts", enabled: on },
      { id: "gifts-charity", label: "Gifts to charity", path: "/personal/charity-gifts", enabled: on },
    ],
  },
  {
    id: "people-contacts",
    label: "People & access",
    path: "/people-access",
    icon: <ContactsIcon />,
    enabled: on,
  },
  {
    id: "linked-fortresses",
    label: "Linked Fortresses",
    path: "/linked-fortresses",
    icon: <Icon name="account_tree" size={18} />,
    enabled: on,
  },
  {
    id: "support",
    label: "Help",
    path: "/support",
    icon: <HelpIcon />,
    enabled: on,
  },
];

export const ACCOUNT_ROUTE_MANIFEST: AppRouteNode[] = [
  {
    id: "account-profile",
    label: "Settings",
    path: "/settings",
    icon: <SettingsIcon />,
    enabled: on,
    children: [
      { id: "settings-profile", label: "Profile", path: "/profile", enabled: on },
      { id: "settings-appearance", label: "Appearance", path: "/account/appearance", enabled: on },
      { id: "settings-accessibility", label: "Accessibility", path: "/account/accessibility", enabled: on },
      { id: "settings-security", label: "Security", path: "/account/security", enabled: on },
      { id: "settings-billing", label: "Billing and Account", path: "/account/billing", enabled: on },
      { id: "settings-my-vault", label: "My Vault", path: "/account/my-vault", enabled: on },
      { id: "settings-terms", label: "Terms and Conditions", path: "/account/terms", enabled: on },
      { id: "settings-comms", label: "Communications preferences", path: "/account/communications-preferences", enabled: on },
      { id: "settings-reminders", label: "Reminder preferences", path: "/account/reminder-preferences", enabled: on },
    ],
  },
];
