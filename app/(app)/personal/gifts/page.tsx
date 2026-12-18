"use client";

import Icon from "../../../../components/ui/Icon";
import WishesRecordsWorkspace, { WILL_STATUS_OPTIONS, type WishField, type WishRow } from "../../../../components/wishes/WishesRecordsWorkspace";

// Gifts to people (owner, 18 Dec 2026): money, a share or a particular item left to a person — part of Gifts & legacies.
// Stored as an ordinary asset (section "personal", category "gifts"), so access, sharing and recently deleted work as usual.
const GIFT_TYPES = [
  { value: "fixed_sum", label: "A sum of money" },
  { value: "item", label: "A particular item" },
  { value: "share", label: "A share of my estate (%)" },
  { value: "residue", label: "What’s left after other gifts (all or part)" },
];

const FIELDS: WishField[] = [
  { key: "recipient_person_id", label: "Who it’s for", kind: "person", help: "Choose from your contacts, or type their name below." },
  { key: "recipient_name", label: "Their name (if not in your contacts)", kind: "text", placeholder: "Full name" },
  { key: "relationship", label: "Relationship to you", kind: "text", placeholder: "e.g. Granddaughter, godson, friend" },
  { key: "gift_type", label: "What you’re leaving", kind: "select", options: GIFT_TYPES, required: true },
  { key: "amount", label: "Amount (£)", kind: "number", showWhen: { key: "gift_type", in: ["fixed_sum"] } },
  { key: "percent", label: "Share (%)", kind: "number", showWhen: { key: "gift_type", in: ["share", "residue"] } },
  { key: "item", label: "Item", kind: "text", placeholder: "e.g. My mother’s engagement ring", showWhen: { key: "gift_type", in: ["item"] } },
  { key: "backup_person_id", label: "If they die before you, it goes to", kind: "person", help: "Optional. Your Will decides this – say the same there." },
  { key: "notes", label: "A note to go with it (optional)", kind: "textarea", placeholder: "Why it matters, or where to find it" },
  { key: "in_will", label: "Is this gift in your Will?", kind: "select", options: WILL_STATUS_OPTIONS },
];

function giftToPersonLine(metadata: Record<string, unknown>) {
  const type = String(metadata.gift_type ?? "");
  if (type === "fixed_sum" && metadata.amount) return `£${Number(metadata.amount).toLocaleString("en-GB")}`;
  if ((type === "share" || type === "residue") && metadata.percent) return `${Number(metadata.percent)}% ${type === "residue" ? "of what’s left" : "of my estate"}`;
  if (type === "item" && metadata.item) return String(metadata.item);
  return GIFT_TYPES.find((option) => option.value === type)?.label ?? "";
}

export default function GiftsToPeoplePage() {
  return <WishesRecordsWorkspace
    categorySlug="gifts"
    back={{ href: "/gifts", label: "Gifts & legacies" }}
    title="Gifts to people"
    description="Money or things you’d like particular people to have."
    addLabel="Add a gift"
    emptyText="No gifts to people added yet."
    guidance={<p>A gift only happens if it’s in your Will, signed and witnessed. Record your gifts here so your executors know your wishes, then make sure your Will says the same. Smaller keepsakes can also go in a letter of wishes.</p>}
    fields={FIELDS}
    titleFrom={(form, people) => people.get(form.recipient_person_id ?? "") || form.recipient_name || ""}
    validate={(form) => !form.recipient_person_id && !String(form.recipient_name ?? "").trim() ? "Choose who the gift is for, or type their name." : null}
    noun={["gift", "gifts"]}
    summaryHelp="Add the people you’d like to remember so your executors know your wishes."
    summaryTotal={(rows: WishRow[]) => {
      const sums = rows.filter((row) => row.metadata.gift_type === "fixed_sum").reduce((total, row) => total + Number(row.metadata.amount ?? 0), 0);
      return sums ? { label: "Sums of money", value: `£${sums.toLocaleString("en-GB")}` } : null;
    }}
    renderLogo={() => <span className="lf-wishes-pet-mark" aria-hidden="true"><Icon name="redeem" size={20} /></span>}
    cardLine={(row) => [giftToPersonLine(row.metadata), row.metadata.relationship ? String(row.metadata.relationship) : null].filter(Boolean).join(" · ")}
    cardAmount={(row) => row.metadata.gift_type === "fixed_sum" && row.metadata.amount ? `£${Number(row.metadata.amount).toLocaleString("en-GB")}` : null}
  />;
}
