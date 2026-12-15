/**
 * Executor letters (owner decision, 15 Dec 2026, from accountant feedback): a ready-to-send "notification of death"
 * letter for each organisation in the Vault (bank, pension, insurer, lender, investment platform), with the account
 * or policy details already filled in from the records. The executor adds their own name, address and the date of
 * death on screen (never stored). The normal process doesn't change: each organisation still asks for the death
 * certificate and, later, the grant of probate. Pure functions; the page reads the records the viewer may see.
 */
export type LetterSourceRow = Record<string, unknown>;
export type LetterDetails = { executorName: string; executorAddress: string; relationship: string; dateOfDeath: string; deceasedName: string; deceasedAddress: string; today: string };
export type ExecutorLetter = { key: string; organisation: string; kind: LetterKind; items: Array<{ label: string; reference: string[] }> };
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
    const key = organisation.toLowerCase();
    const letter = byOrganisation.get(key) ?? { key, organisation, kind: letterKind(section, category), items: [] };
    letter.items.push({ label, reference });
    byOrganisation.set(key, letter);
  }
  return [...byOrganisation.values()].sort((a, b) => a.organisation.localeCompare(b.organisation));
}

const ASKS: Record<LetterKind, string[]> = {
  bank: ["note the death on your records and stop any payments in or out, apart from those I agree", "tell me the balance of each account at the date of death, including any interest", "send me any forms you need to close the accounts and release the money to the estate"],
  pension: ["note the death on your records and stop any payments", "tell me whether any lump sum or survivor's pension is payable, and to whom", "tell me whether any pension was overpaid, and send me any forms you need"],
  insurance: ["note the death on your records", "tell me whether a claim can be made under each policy, and send me a claim form", "tell me the amount payable and any premiums now due or to be refunded"],
  lender: ["note the death on your records and stop interest and charges where you can", "tell me the amount owed at the date of death", "tell me whether there is any insurance that pays off the debt, and what you need from me"],
  investment: ["note the death on your records and stop any regular payments in or out", "tell me the value of each holding at the date of death", "send me any forms you need to transfer or sell the holdings for the estate"],
  other: ["note the death on your records and stop any payments", "tell me the value or amount owed at the date of death", "send me any forms you need to close the account"],
};

/** The letter as plain text, with any detail not given left in [square brackets] to fill in. */
export function renderExecutorLetter(letter: ExecutorLetter, details: LetterDetails) {
  const or = (value: string, placeholder: string) => value.trim() || `[${placeholder}]`;
  const deceased = or(details.deceasedName, "full name of the person who died");
  const lines = [
    or(details.executorName, "your name"),
    or(details.executorAddress, "your address"),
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
    `I am writing to let you know that ${deceased}${details.deceasedAddress.trim() ? `, of ${details.deceasedAddress.trim()},` : ""} died on ${or(details.dateOfDeath, "date of death")}. I am ${or(details.relationship, "an executor of their estate")}.`,
    "",
    `Our records show the following with you:`,
    ...letter.items.flatMap((item) => [`  • ${item.label}${item.reference.length ? ` (${item.reference.join(", ")})` : ""}`]),
    "",
    "Please:",
    ...ASKS[letter.kind].map((ask) => `  • ${ask};`),
    "",
    "I enclose a copy of the death certificate. I will send a copy of the grant of probate (or letters of administration) when I have it, if you need it.",
    "",
    "Please send all correspondence to me at the address above.",
    "",
    "Yours faithfully,",
    "",
    "",
    or(details.executorName, "your name"),
  ];
  return lines.join("\n");
}
