/**
 * Executor letters (owner decision, 15 Dec 2026, from accountant feedback): a ready-to-send "notification of death"
 * letter for each organisation in the Vault (bank, pension, insurer, lender, investment platform), with the account
 * or policy details already filled in from the records. The executor adds their own name, address and the date of
 * death on screen (never stored). The normal process doesn't change: each organisation still asks for the death
 * certificate and, later, the grant of probate. Pure functions; the page reads the records the viewer may see.
 */
export type LetterSourceRow = Record<string, unknown>;
export type LetterCapacity = "executor" | "administrator" | "";
export type LetterDetails = {
  executorName: string; executorAddress: string; executorPhone?: string; executorEmail?: string; relationship: string; capacity?: LetterCapacity;
  dateOfDeath: string; deceasedName: string; deceasedDateOfBirth?: string; deceasedAddress: string; today: string;
};
export type LetterItem = { label: string; reference: string[]; joint?: boolean };
export type ExecutorLetter = { key: string; organisation: string; kind: LetterKind; items: LetterItem[]; blank?: boolean };
export type LetterKind = "bank" | "pension" | "insurance" | "lender" | "investment" | "other";

const PROVIDER_KEYS = ["provider_name", "provider", "bank_name", "pension_provider", "insurer_name", "mortgage_lender", "lender", "platform_provider", "company_name"];
const REFERENCE_KEYS: Array<[string, string]> = [
  ["account_number", "Account number"], ["sort_code", "Sort code"], ["policy_number", "Policy number"], ["pension_member_number", "Member number"],
  ["membership_number", "Membership number"], ["member_number", "Member number"], ["mortgage_account_number", "Mortgage account number"],
  ["loan_account_number", "Loan account number"], ["debt_reference", "Reference"], ["customer_number", "Customer number"],
  ["plan_number", "Plan number"], ["roll_number", "Roll number"], ["reference", "Reference"], ["reference_number", "Reference"],
];
/** Sections whose records are held with an organisation that needs telling. */
const LETTER_SECTIONS = new Set(["finances", "financial", "property", "business", "legal"]);

export function letterKind(section: string, category: string): LetterKind {
  const text = `${section} ${category}`.toLowerCase();
  if (/pension/.test(text)) return "pension";
  if (/insur|policy|life|protection|funeral-plan/.test(text)) return "insurance";
  if (/mortgage|loan|credit|debt|card/.test(text)) return "lender";
  if (/invest|isa|share|bond|platform|stocks/.test(text)) return "investment";
  if (/bank|saving|current|account|cash/.test(text)) return "bank";
  return "other";
}

/** Held jointly: a joint bank account, or property owned as joint tenants (passes to the other owner). */
function isJoint(row: LetterSourceRow, meta: Record<string, unknown>) {
  return ["account_type", "ownership_type", "ownership"].some((key) => /^joint(_account)?$/i.test(text(meta[key]) || text(row[key])));
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");

export function buildExecutorLetters(rows: LetterSourceRow[]): ExecutorLetter[] {
  const byOrganisation = new Map<string, ExecutorLetter>();
  for (const row of rows) {
    if (row.deleted_at || row.archived_at) continue;
    const section = text(row.section_key);
    if (!LETTER_SECTIONS.has(section)) continue;
    const meta = ((row.metadata_json ?? row.metadata ?? {}) as Record<string, unknown>) || {};
    const organisation = PROVIDER_KEYS.map((key) => text(row[key]) || text(meta[key])).find(Boolean) ?? "";
    if (!organisation) continue;
    const category = text(row.category_key);
    const reference = REFERENCE_KEYS.map(([key, label]) => {
      const value = text(meta[key]) || text(row[key]);
      return value ? `${label}: ${value}` : "";
    }).filter(Boolean);
    const label = text(row.title) || category.replace(/[-_]+/g, " ") || "Account";
    const joint = isJoint(row, meta);
    const key = organisation.toLowerCase();
    const letter = byOrganisation.get(key) ?? { key, organisation, kind: letterKind(section, category), items: [] };
    letter.items.push({ label, reference, joint });
    byOrganisation.set(key, letter);
  }
  return [...byOrganisation.values()].sort((a, b) => a.organisation.localeCompare(b.organisation));
}

/**
 * What each organisation is asked to do (owner, 15 Dec 2026). Probate and inheritance tax need the value at the
 * date of death, so that is what's asked for, with any interest or growth since. "Hold" rather than "freeze": banks
 * put a sole account on hold once told, and most will still pay the funeral bill from it.
 */
const ASKS: Record<LetterKind, string[]> = {
  bank: [
    "place the accounts on hold and stop any payments in or out, apart from those I agree",
    "pay the funeral bill from these funds if I send it to you, as most banks allow",
    "tell me the balance of each account at the date of death, and any interest added since",
    "send me any forms you need to close the accounts and release the money to the estate",
  ],
  pension: [
    "note the death on your records and stop any pension payments",
    "tell me the value of the pension at the date of death, and whether any lump sum or survivor's pension is payable, and to whom",
    "tell me whether any pension was overpaid, and send me any forms you need",
  ],
  insurance: [
    "note the death on your records",
    "tell me whether a claim can be made under each policy, the amount payable, and send me a claim form",
    "tell me of any premiums now due or to be refunded",
  ],
  lender: [
    "note the death on your records and stop interest and charges where you can",
    "tell me the amount owed at the date of death, and any interest or charges added since",
    "tell me whether any insurance pays off the debt, and what you need from me",
  ],
  investment: [
    "place the holdings on hold and stop any regular payments in or out",
    "tell me the value of each holding at the date of death, and its value now",
    "send me any forms you need to transfer or sell the holdings for the estate",
  ],
  other: [
    "note the death on your records and place the account on hold",
    "tell me the value, or the amount owed, at the date of death, and any change since",
    "send me any forms you need to close or transfer the account",
  ],
};
const JOINT_ASKS = [
  "update your records for any account held jointly; I understand these usually pass to the surviving holder, so please do not place them on hold unless you need to",
];

/** A letter for an organisation that isn't in the Vault: everything left to fill in. */
export function blankExecutorLetter(): ExecutorLetter {
  return { key: "blank", organisation: "[Name of the organisation]", kind: "other", blank: true, items: [{ label: "[Account, policy or plan]", reference: ["[Account or policy number]"] }] };
}

const CAPACITY_TEXT: Record<Exclude<LetterCapacity, "">, string> = {
  executor: "an executor of their estate",
  administrator: "the administrator of their estate",
};

/** The letter as lines of text, with any detail not given left in [square brackets] to fill in. */
export function executorLetterLines(letter: ExecutorLetter, details: LetterDetails): string[] {
  const or = (value: string | undefined, placeholder: string) => (value ?? "").trim() || `[${placeholder}]`;
  const deceased = or(details.deceasedName, "full name of the person who died");
  const capacity = details.relationship.trim() || (details.capacity ? CAPACITY_TEXT[details.capacity] : "") || "[an executor / the administrator] of their estate";
  const dob = (details.deceasedDateOfBirth ?? "").trim();
  const contact = [details.executorPhone?.trim() ? `Phone: ${details.executorPhone.trim()}` : "", details.executorEmail?.trim() ? `Email: ${details.executorEmail.trim()}` : ""].filter(Boolean);
  const anyJoint = letter.items.some((item) => item.joint);
  const allJoint = letter.items.length > 0 && letter.items.every((item) => item.joint);
  const soleOnly = (ask: string) => (anyJoint ? ask.replace(/^(place the (?:accounts?|holdings) on hold)/, "$1 (apart from any held jointly)") : ask);
  const asks = allJoint ? ["note the death on your records", ...JOINT_ASKS] : [...ASKS[letter.kind].map(soleOnly), ...(anyJoint ? JOINT_ASKS : [])];
  return [
    or(details.executorName, "your name"),
    ...or(details.executorAddress, "your address").split(/\r?\n/),
    ...contact,
    "",
    details.today,
    "",
    letter.organisation,
    "Bereavement team",
    "",
    "Dear Sir or Madam,",
    "",
    `Notification of death: ${deceased}`,
    "",
    `I am writing to let you know that ${deceased}${dob ? ` (born ${dob})` : ""}${details.deceasedAddress.trim() ? `, of ${details.deceasedAddress.trim().replace(/\s*\r?\n\s*/g, ", ")},` : ""} died on ${or(details.dateOfDeath, "date of death")}. I am ${capacity}.`,
    "",
    "Your records should show the following:",
    ...letter.items.map((item) => `  • ${item.label}${item.reference.length ? ` (${item.reference.join(", ")})` : ""}${item.joint ? " (held jointly)" : ""}`),
    "",
    "Please:",
    ...asks.map((ask) => `  • ${ask};`),
    "  • cancel any direct debits and standing orders, apart from those I agree.",
    "",
    "I enclose a copy of the death certificate. I will send a copy of the grant of probate (or letters of administration) when I have it, if you need it.",
    "",
    "Please send all correspondence about these accounts to me at the address above.",
    "",
    "Yours faithfully,",
    "",
    "",
    or(details.executorName, "your name"),
  ];
}

export function renderExecutorLetter(letter: ExecutorLetter, details: LetterDetails) {
  return executorLetterLines(letter, details).join("\n");
}
