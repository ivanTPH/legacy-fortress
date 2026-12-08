"use client";

import { useState } from "react";
import WishesRecordsWorkspace, { WILL_STATUS_OPTIONS, type WishField, type WishRow } from "../../../../components/wishes/WishesRecordsWorkspace";
import CharityMark from "../../../../components/wishes/CharityMark";
import { CHARITY_REGISTER_URL, searchCharities } from "../../../../lib/wishes/charities.mjs";

const GIFT_TYPES = [
  { value: "fixed_sum", label: "A fixed sum of money" },
  { value: "share", label: "A share of my estate (%)" },
  { value: "residue", label: "What’s left after other gifts (all or part of the residue)" },
  { value: "item", label: "A particular item" },
];

const FIELDS: WishField[] = [
  { key: "charity_name", label: "Charity", kind: "text", required: true, placeholder: "Full registered name" },
  { key: "charity_number", label: "Registered charity number", kind: "text", placeholder: "e.g. 220949", help: "A Will should name the charity’s full name and number." },
  { key: "gift_type", label: "What you’re leaving", kind: "select", options: GIFT_TYPES, required: true },
  { key: "amount", label: "Amount (£)", kind: "number", showWhen: { key: "gift_type", in: ["fixed_sum"] } },
  { key: "percent", label: "Share (%)", kind: "number", showWhen: { key: "gift_type", in: ["share", "residue"] } },
  { key: "item", label: "Item", kind: "text", showWhen: { key: "gift_type", in: ["item"] } },
  { key: "purpose", label: "Anything you’d like it used for (optional)", kind: "textarea", help: "Kept as a wish, so the gift doesn’t fail if the charity can’t use it exactly that way." },
  { key: "in_will", label: "Is this gift in your Will?", kind: "select", options: WILL_STATUS_OPTIONS },
];

function giftLine(metadata: Record<string, unknown>) {
  const type = String(metadata.gift_type ?? "");
  if (type === "fixed_sum" && metadata.amount) return `£${Number(metadata.amount).toLocaleString("en-GB")}`;
  if ((type === "share" || type === "residue") && metadata.percent) return `${Number(metadata.percent)}% ${type === "residue" ? "of what’s left" : "of my estate"}`;
  if (type === "item" && metadata.item) return String(metadata.item);
  return GIFT_TYPES.find((option) => option.value === type)?.label ?? "";
}

function CharityPicker({ form, setValue }: { form: Record<string, string>; setValue: (key: string, value: string) => void }) {
  const [query, setQuery] = useState("");
  const matches = searchCharities(query, 6);
  return <div className="lf-wishes-field">
    <span>Find a charity</span>
    <input type="search" value={query} placeholder="Start typing, e.g. Red Cross" onChange={(event) => setQuery(event.target.value)} />
    <div className="lf-charity-picks">{matches.map((charity) => <button key={charity.key} type="button" className={`lf-charity-pick${form.charity_number === charity.number ? " is-selected" : ""}`}
      onClick={() => { setValue("charity_name", charity.name); setValue("charity_number", charity.number); setQuery(""); }}>
      <CharityMark name={charity.name} number={charity.number} size={28} /><span>{charity.name}<small>No. {charity.number}</small></span>
    </button>)}</div>
    <small>Not listed? Type its name and number below – you’ll find both on the <a href="https://register-of-charities.charitycommission.gov.uk/charity-search" target="_blank" rel="noreferrer">Charity Commission register</a>.</small>
  </div>;
}

function Summary({ rows }: { rows: WishRow[] }) {
  const shares = rows.filter((row) => ["share", "residue"].includes(String(row.metadata.gift_type))).reduce((total, row) => total + Number(row.metadata.percent ?? 0), 0);
  const sums = rows.filter((row) => row.metadata.gift_type === "fixed_sum").reduce((total, row) => total + Number(row.metadata.amount ?? 0), 0);
  return <div className="lf-wishes-summary">
    <p><strong>{rows.length} {rows.length === 1 ? "gift" : "gifts"} to charity</strong>{sums ? ` · £${sums.toLocaleString("en-GB")} in fixed sums` : ""}{shares ? ` · ${shares}% in shares` : ""}</p>
    {shares >= 10 ? <p>Leaving 10% or more of your net estate to charity can lower the Inheritance Tax rate on the rest from 40% to 36%. Ask your will-writer or adviser to check how this applies to you.</p> : null}
  </div>;
}

export default function CharityGiftsPage() {
  return <WishesRecordsWorkspace
    categorySlug="charity-gifts"
    title="Gifts to charity"
    description="Charities you’d like to leave something to."
    addLabel="Add a gift"
    emptyText="No gifts to charity added yet."
    guidance={<p>A gift to charity only happens if it’s in your Will, signed and witnessed. Record your gifts here so your executors know your wishes, then make sure your Will says the same. When you add or update your Will, we check it for each charity and show the result below.</p>}
    fields={FIELDS}
    titleFrom={(form) => form.charity_name ?? ""}
    formExtras={(form, setValue) => <CharityPicker form={form} setValue={setValue} />}
    validate={(form) => form.charity_number && !/^\d{6,8}$/.test(form.charity_number.trim()) ? "A registered charity number is 6 to 8 digits." : null}
    renderSummary={(rows) => <Summary rows={rows} />}
    renderCardTop={(row) => <div className="lf-wishes-card-row">
      <CharityMark name={row.title} number={String(row.metadata.charity_number ?? "")} />
      <span>
        <strong className="lf-wishes-card-title">{row.title}</strong>
        <span className="lf-wishes-card-sub">{giftLine(row.metadata)}</span>
        {row.metadata.charity_number ? <a className="lf-wishes-card-sub" href={CHARITY_REGISTER_URL()} target="_blank" rel="noreferrer">Registered charity {String(row.metadata.charity_number)} ✓</a> : null}
      </span>
    </div>}
  />;
}
