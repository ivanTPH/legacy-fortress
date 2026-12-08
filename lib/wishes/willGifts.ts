import { CHARITIES } from "./charities.mjs";

/**
 * Gifts to charity found in a Will (owner, 8 Dec 2026). Pure: reads the Will's text in memory and suggests gifts;
 * nothing is saved until the owner checks each one and adds it. A charity is recognised by its registered number or
 * by a well-known charity's name; gifts to people are never suggested.
 */
export type WillGiftSuggestion = {
  charity_name: string;
  charity_number: string;
  gift_type: "fixed_sum" | "share" | "residue" | "";
  amount?: number;
  percent?: number;
};

const words = (value: string) => ` ${value.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
const NUMBER = /charit(?:y|able)[^.;()]{0,40}?(?:number|no|registration|reg)\b\s*[:#-]?\s*(\d{6,8})\b/i;
const NAME_BEFORE = /\bto\s+(?:the\s+)?([A-Z][^()]{2,90}?)\s*(?:\(|,\s*(?:a\s+)?(?:registered|charity|of)\b|\s+(?:registered|charity\s+(?:number|no))\b)/;

/** Splits a Will into clauses without breaking "No. 220949" or "St. John". */
export function willClauses(raw: string) {
  const text = raw.replace(/\s+/g, " ").replace(/\b(No|no|NO|Reg|reg|St|Nos)\.\s*/g, "$1 ");
  return text.split(/(?<=[.;])\s+(?=[A-Z0-9(])|\s(?=\(?[0-9]{1,2}[.)]\s+[A-Z])/).map((clause) => clause.trim()).filter(Boolean);
}

function giftTerms(clause: string): Pick<WillGiftSuggestion, "gift_type" | "amount" | "percent"> {
  const pounds = clause.match(/£\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?/);
  const percent = clause.match(/(\d{1,3}(?:\.\d+)?)\s?(?:%|per\s?cent|percent)/i);
  const residue = /residu|rest of my estate|remainder of my estate/i.test(clause);
  if (percent) return { gift_type: residue ? "residue" : "share", percent: Number(percent[1]) };
  if (pounds) return { gift_type: "fixed_sum", amount: Number(`${pounds[1].replace(/,/g, "")}${pounds[2] ? `.${pounds[2]}` : ""}`) };
  if (residue) return { gift_type: "residue" };
  return { gift_type: "" };
}

export function findCharityGifts(raw: string): WillGiftSuggestion[] {
  const found = new Map<string, WillGiftSuggestion>();
  for (const clause of willClauses(raw)) {
    if (!/\b(give|bequeath|leave|devise|charit)/i.test(clause)) continue;
    const normal = words(clause);
    const known = CHARITIES.filter((charity) => normal.includes(` ${charity.number} `) || [charity.name, ...charity.terms].some((term) => normal.includes(words(term))));
    const terms = giftTerms(clause);
    // One share split between several charities can't be read reliably, so the owner fills that in.
    const shared = known.length > 1 && (terms.percent !== undefined || terms.amount !== undefined) && /equal|between|divided/i.test(clause);
    for (const charity of known) {
      if (!found.has(charity.number)) found.set(charity.number, { charity_name: charity.name, charity_number: charity.number, ...(shared ? { gift_type: terms.gift_type } : terms) });
    }
    if (known.length) continue;
    const number = clause.match(NUMBER)?.[1];
    if (!number || found.has(number)) continue;
    const name = clause.match(NAME_BEFORE)?.[1]?.replace(/\s+/g, " ").trim().replace(/[,;:]$/, "");
    if (!name) continue;
    found.set(number, { charity_name: name, charity_number: number, ...terms });
  }
  return [...found.values()];
}
