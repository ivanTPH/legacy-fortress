/**
 * Details read from an identity document (owner report 28 Dec 2026: a passport was saved but nothing was
 * offered to confirm). Passports are read from the machine-readable lines at the bottom, checked with
 * their check digits; otherwise from the printed labels. Driving licences from the licence number and 4a/4b.
 * Suggestions only: returned to the owner to confirm, never stored or logged here.
 */
import { dateAfterCue } from "./documentDates.ts";

export type IdentityFinding = {
  documentType: "passport" | "driving_licence" | null;
  documentNumber: string | null;
  /** A value from the Issuing country list ("UK", "IE", ...), or null. */
  country: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  /** True when the number and expiry passed the passport's check digits. */
  checked: boolean;
  page: number;
};

const COUNTRY_BY_CODE: Record<string, string> = { GBR: "UK", GBD: "UK", GBN: "UK", USA: "US", IRL: "IE", D: "DE", DEU: "DE", FRA: "FR", ESP: "ES", ITA: "IT", NLD: "NL", CAN: "CA", AUS: "AU" };

function checkDigit(value: string) {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    const n = ch === "<" ? 0 : /\d/.test(ch) ? Number(ch) : ch.charCodeAt(0) - 55;
    sum += n * weights[i % 3];
  }
  return String(sum % 10);
}

/** OCR often reads 0 as O and 1 as I in the number-only parts of the lines. */
const digitsOnly = (value: string) => value.replace(/[OQD]/g, "0").replace(/[IL]/g, "1").replace(/Z/g, "2").replace(/S/g, "5").replace(/B/g, "8");

function mrzDate(yymmdd: string, future: boolean) {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2)); const mm = Number(yymmdd.slice(2, 4)); const dd = Number(yymmdd.slice(4, 6));
  const year = future ? 2000 + yy : (yy > (new Date().getUTCFullYear() % 100) ? 1900 + yy : 2000 + yy);
  const date = new Date(Date.UTC(year, mm - 1, dd));
  if (date.getUTCMonth() !== mm - 1 || date.getUTCDate() !== dd) return null;
  return date.toISOString().slice(0, 10);
}

/** The second line of a passport's machine-readable zone (TD3, 44 characters). */
function readPassportMrz(text: string) {
  const lines = text.toUpperCase().split(/\n/).map((line) => line.replace(/\s+/g, "").replace(/[«‹]/g, "<"));
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const first = /P[<A-Z]([A-Z<]{3})[A-Z<]{10,}/.exec(line);
    const candidates = [lines[i + 1] ?? "", line];
    for (const raw of candidates) {
      const m = /([A-Z0-9<]{9})([0-9OQDILSZB<])([A-Z<]{3})([0-9OQDILSZB]{6})([0-9OQDILSZB])([MF<X])([0-9OQDILSZB]{6})([0-9OQDILSZB])/.exec(raw);
      if (!m) continue;
      const number = m[1].replace(/</g, "");
      const numberOk = checkDigit(m[1]) === digitsOnly(m[2]);
      const expiry = digitsOnly(m[7]);
      const expiryOk = checkDigit(expiry) === digitsOnly(m[8]);
      if (!numberOk && !expiryOk) continue;
      const nationality = (first?.[1] ?? m[3]).replace(/</g, "");
      return { number: numberOk ? number : null, country: COUNTRY_BY_CODE[nationality] ?? null, expiry: expiryOk ? mrzDate(expiry, true) : null, checked: numberOk && expiryOk };
    }
  }
  return null;
}

const ISSUE_CUES = /\b(date of issue|issue date|issued(?: on)?|valid from|4a\.?)\b/i;
const EXPIRY_CUES = /\b(date of expiry|expiry date|expiry|expires(?: on)?|valid until|valid to|4b\.?)\b/i;
const latest = (hits: Array<{ date: string }>) => hits.length ? hits.reduce((a, b) => (b.date > a.date ? b : a)).date : null;
const earliest = (hits: Array<{ date: string }>) => hits.length ? hits.reduce((a, b) => (b.date < a.date ? b : a)).date : null;

export function findIdentityDetails(pages: Array<{ page: number; text: string }>): IdentityFinding | null {
  for (const page of pages) {
    const text = page.text;
    const upper = text.toUpperCase();
    const isLicence = /DRIVING\s+LICEN[CS]E/.test(upper) || /\b[A-Z9]{5}\d{6}[A-Z9]{2}\d[A-Z]{2}\b/.test(upper.replace(/\s+/g, " "));
    const isPassport = /PASSPORT/.test(upper) || /\bP<[A-Z<]{3}/.test(upper.replace(/\s+/g, ""));
    if (!isLicence && !isPassport) continue;
    // Passports print the label above the date with other labels between, so reach a little further.
    const issueDate = earliest(dateAfterCue(text, ISSUE_CUES, 80));
    const printedExpiry = latest(dateAfterCue(text, EXPIRY_CUES, 80));
    const issueOrNull = (expiry: string | null) => (issueDate && issueDate !== expiry && (!expiry || issueDate < expiry) ? issueDate : null);
    if (isPassport && !isLicence) {
      const mrz = readPassportMrz(text);
      const labelled = /PASSPORT\s*(?:NO\.?|NUMBER)[^0-9]{0,40}?([0-9]{9}|[A-Z][0-9]{8})\b/i.exec(text)?.[1] ?? null;
      const code = /\bCODE\b[^A-Z]{0,20}([A-Z]{3})\b/.exec(upper)?.[1] ?? null;
      const finding: IdentityFinding = {
        documentType: "passport",
        documentNumber: mrz?.number ?? labelled,
        country: mrz?.country ?? (code ? COUNTRY_BY_CODE[code] ?? null : /UNITED KINGDOM|BRITISH CITIZEN/.test(upper) ? "UK" : null),
        issueDate: issueOrNull(mrz?.expiry ?? printedExpiry),
        expiryDate: mrz?.expiry ?? printedExpiry,
        checked: Boolean(mrz?.checked),
        page: page.page,
      };
      if (finding.documentNumber || finding.expiryDate) return finding;
      continue;
    }
    const licence = /\b([A-Z9]{5})\s?(\d{6})\s?([A-Z9]{2}\d[A-Z]{2})\b/.exec(upper);
    const finding: IdentityFinding = {
      documentType: "driving_licence",
      documentNumber: licence ? `${licence[1]}${licence[2]}${licence[3]}` : null,
      country: /\bUK\b|UNITED KINGDOM|DVLA/.test(upper) ? "UK" : null,
      issueDate: issueOrNull(printedExpiry),
      expiryDate: printedExpiry,
      checked: false,
      page: page.page,
    };
    if (finding.documentNumber || finding.expiryDate) return finding;
  }
  return null;
}
