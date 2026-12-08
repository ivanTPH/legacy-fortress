import type { DocumentPageText } from "../documents/extraction/readDocumentText";

/** Pure matching for the Will check (8 Dec 2026): no I/O, so it can be tested on its own. */
const IGNORE = new Set(["the", "and", "for", "charity", "trust", "society", "foundation", "royal", "british", "national", "home", "children", "people", "limited", "ltd", "uk"]);

export function normaliseWillText(pages: DocumentPageText[]) {
  return ` ${pages.map((page) => page.text).join(" ").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ")} `;
}

function words(value: string) {
  return value.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
}

/** A charity is found if its number appears, or every distinctive word of its name does. */
export function willMentionsCharity(text: string, name: string, number?: string | null) {
  const digits = String(number ?? "").replace(/\D/g, "");
  if (digits.length >= 6 && text.includes(` ${digits} `)) return true;
  const key = words(name).filter((word) => word.length > 2 && !IGNORE.has(word));
  const all = words(name);
  if (all.length && text.includes(` ${all.join(" ")} `)) return true;
  return key.length > 0 && key.every((word) => text.includes(` ${word} `));
}

/** A pet wish is found if the carer's full name appears in the Will. */
export function willMentionsPerson(text: string, fullName: string) {
  const parts = words(fullName);
  return parts.length >= 2 && text.includes(` ${parts.join(" ")} `);
}

