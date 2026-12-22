"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useViewerAccess } from "../../../../components/access/ViewerAccessContext";
import Icon from "../../../../components/ui/Icon";
import { RestrictedState } from "../../../../components/ui/V3Primitives";
import { FINANCE_RECORD_CHOICES } from "../../../../lib/vault/addRecordTypes";
import { missingChoices, type VaultRow } from "../../../../lib/vault/addMissing";
import { supabase } from "../../../../lib/supabaseClient";

type AddChoice = { label: string; description: string; href: string; icon: string };
type AddArea = { key: string; title: string; description: string; icon: string; choices: AddChoice[] };

const ADD_AREAS: AddArea[] = [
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

const AREA_HOME: Record<string, string> = {
  finances: "/finances", legal: "/legal", property: "/property", business: "/business", digital: "/vault/digital",
  "funeral-wishes": "/funeral-wishes", gifts: "/gifts", possessions: "/vault/personal",
};

const PEOPLE_CHOICES: AddChoice[] = [
  { label: "Trusted person", description: "Record someone before deciding whether to invite them.", href: "/contacts?group=trusted-contacts&add=1", icon: "person_add" },
  { label: "Executor", description: "Add a person named to help with your estate.", href: "/contacts?group=executors&add=1", icon: "group" },
  { label: "Family or loved one", description: "Keep a relationship clear without granting access.", href: "/contacts?group=family&add=1", icon: "family_restroom" },
];

const FINANCE_CHOICE_COPY: Record<string, { title: string; description: string }> = {
  "Bank account": { title: "Banks", description: "Current and savings accounts" },
  Pension: { title: "Pensions", description: "Workplace, personal, state" },
  Investment: { title: "Investments", description: "ISAs, shares, funds, bonds" },
  Insurance: { title: "Insurance", description: "Life, home, health, travel" },
  Debt: { title: "Loans & mortgages", description: "Mortgages, loans, car finance, buy now pay later" },
};

export default function AddToFortressPanel() {
  const { viewer } = useViewerAccess();
  const requestedArea = useSearchParams().get("area");
  // Only what isn't in the vault yet (owner, 22 Dec 2026). Until the vault is read nothing is hidden.
  const [rows, setRows] = useState<VaultRow[] | null>(null);
  const [checked, setChecked] = useState(false);
  const ownerId = viewer.mode === "linked" ? "" : viewer.sessionUserId;
  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    void (async () => {
      const [records, assets] = await Promise.all([
        supabase.from("records").select("section_key,category_key,status,policy_type:metadata->>policy_type").eq("owner_user_id", ownerId).limit(5000),
        supabase.from("assets").select("section_key,category_key,status,policy_type:metadata_json->>policy_type").eq("owner_user_id", ownerId).is("deleted_at", null).is("archived_at", null).limit(5000),
      ]);
      if (!active) return;
      setRows(records.error || assets.error ? null : [...((records.data ?? []) as VaultRow[]), ...((assets.data ?? []) as VaultRow[])]);
      setChecked(true);
    })().catch(() => { if (active) setChecked(true); });
    return () => { active = false; };
  }, [ownerId]);
  const [selectedArea, setSelectedArea] = useState<string | null>(() => ADD_AREAS.some((item) => item.key === requestedArea) ? requestedArea : null);

  if (viewer.mode === "linked") return <RestrictedState reason="Adding records is available in your own vault." />;

  const openAreas = ADD_AREAS.map((item) => ({ ...item, choices: missingChoices(item.choices, rows) })).filter((item) => item.choices.length > 0);
  const area = openAreas.find((item) => item.key === selectedArea) ?? ADD_AREAS.find((item) => item.key === selectedArea);
  const areaChoices = area ? missingChoices(area.choices, rows) : undefined;
  const choices = selectedArea === "people" ? PEOPLE_CHOICES : areaChoices;
  const areaDone = Boolean(area && areaChoices && areaChoices.length === 0);
  return <section className="lf-v52-add-flow" aria-label="Choose what to add">
    <nav className="lf-v52-add-breadcrumb" aria-label="Breadcrumb">
      {choices ? <button type="button" onClick={() => setSelectedArea(null)}><Icon name="chevron_left" size={18} />Add to my Vault</button> : <Link href="/dashboard"><Icon name="chevron_left" size={18} />Home</Link>}
    </nav>
    <header className="lf-v52-add-heading">
      <h1>{area?.title ?? (selectedArea === "people" ? "People" : "Add to my Vault")}</h1>
      <p>{areaDone ? "Everything here has been started." : choices ? "Choose what to add" : "What's not in your vault yet"}</p>
    </header>
    {areaDone && area ? <p className="lf-v52-add-summary" data-testid="add-area-done">To add more, open <Link href={AREA_HOME[area.key] ?? "/dashboard"}>{area.title}</Link> and use the Add button on the list you want.</p> : choices ? <>
      <div className="lf-v52-add-choice-grid">{choices.map((choice) => <Link key={choice.href} href={choice.href} className="lf-v52-add-choice">
        <span className="lf-v52-add-choice-head"><span className="lf-v52-add-icon"><Icon name={choice.icon} size={20} /></span><strong>{selectedArea === "finances" ? FINANCE_CHOICE_COPY[choice.label]?.title ?? choice.label : choice.label}</strong><Icon name="chevron_right" size={20} /></span>
        <small>{selectedArea === "finances" ? FINANCE_CHOICE_COPY[choice.label]?.description ?? choice.description : choice.description}</small>
      </Link>)}</div>
    </> : <>
      {checked && rows && openAreas.length === 0 ? <p className="lf-v52-add-summary" data-testid="add-all-started">Everything has been started. To add more, open an area from the menu and use its Add button.</p> : null}
      <div className="lf-v3-destination-grid lf-v52-add-area-grid">{openAreas.map((item) => <button key={item.key} type="button" className="lf-v52-add-area" onClick={() => setSelectedArea(item.key)}>
        <span className="lf-v52-add-area-head"><span className="lf-v52-add-icon"><Icon name={item.icon} size={22} /></span><strong>{item.title}</strong><Icon name="chevron_right" size={20} /></span>
        <small>{rows ? item.choices.map((choice) => item.key === "finances" ? FINANCE_CHOICE_COPY[choice.label]?.title ?? choice.label : choice.label).join(", ") : item.description}</small>
      </button>)}</div>
      <p className="lf-v52-add-summary">You only need a name to save a record. Details, values and documents can be added later.</p>
      <button type="button" className="lf-v52-add-people" onClick={() => setSelectedArea("people")}><Icon name="person_add" size={20} />Add a person<Icon name="chevron_right" size={20} /></button>
      <p className="lf-v52-add-note">Adding or inviting a person never shares your records automatically.</p>
    </>}
  </section>;
}
