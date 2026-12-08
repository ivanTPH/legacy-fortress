import { CHARITY_LOGOS } from "./charityLogos.mjs";

/**
 * Well-known UK charities people often leave gifts to (owner, 8 Dec 2026). Each has its registered charity number
 * for England and Wales, so a gift can name it exactly as a Will should. Logos are the charities' official app
 * icons from their UK App Store listings, the same approach as banks (public/logos/apps/charity-*.png); a charity
 * without an app gets a tile in its colour with its initial. Numbers are checked against the Charity Commission
 * register (8 Dec 2026); people should still confirm the number with their will-writer.
 */
const RAW = [
  { key: "british-red-cross", name: "British Red Cross", number: "220949", color: "#EE2A24", app: "British Red Cross", terms: ["red cross", "british red cross"] },
  { key: "save-the-children", name: "Save the Children UK", number: "213890", color: "#DA291C", app: "Save the Children UK", terms: ["save the children"] },
  { key: "cancer-research-uk", name: "Cancer Research UK", number: "1089464", color: "#2E008B", app: "Cancer Research UK", terms: ["cancer research", "cruk"] },
  { key: "macmillan", name: "Macmillan Cancer Support", number: "261017", color: "#00A651", app: "Macmillan Cancer Support", terms: ["macmillan"] },
  { key: "rnli", name: "RNLI (Royal National Lifeboat Institution)", number: "209603", color: "#FFB400", app: "RNLI", terms: ["rnli", "lifeboat"] },
  { key: "rspca", name: "RSPCA", number: "219099", color: "#0067B1", app: "RSPCA", terms: ["rspca"] },
  { key: "dogs-trust", name: "Dogs Trust", number: "227523", color: "#F7A700", app: "Dogs Trust", terms: ["dogs trust"] },
  { key: "cats-protection", name: "Cats Protection", number: "203644", color: "#702F8A", app: "Cats Protection", terms: ["cats protection"] },
  { key: "blue-cross", name: "Blue Cross", number: "224392", color: "#003C71", app: "Blue Cross pets", terms: ["blue cross"] },
  { key: "pdsa", name: "PDSA", number: "208217", color: "#00873E", app: "PDSA", terms: ["pdsa", "people's dispensary for sick animals"] },
  { key: "battersea", name: "Battersea Dogs & Cats Home", number: "206394", color: "#00395D", app: "Battersea", terms: ["battersea"] },
  { key: "oxfam", name: "Oxfam", number: "202918", color: "#61A534", app: "Oxfam", terms: ["oxfam"] },
  { key: "nspcc", name: "NSPCC", number: "216401", color: "#00A73F", app: "NSPCC", terms: ["nspcc"] },
  { key: "bhf", name: "British Heart Foundation", number: "225971", color: "#E2001A", app: "British Heart Foundation", terms: ["british heart foundation", "bhf"] },
  { key: "marie-curie", name: "Marie Curie", number: "207994", color: "#FFD200", app: "Marie Curie", terms: ["marie curie"] },
  { key: "age-uk", name: "Age UK", number: "1128267", color: "#00539F", app: "Age UK", terms: ["age uk"] },
  { key: "barnardos", name: "Barnardo's", number: "216250", color: "#0A4F8F", app: "Barnardo's", terms: ["barnardo", "barnardos"] },
  { key: "guide-dogs", name: "Guide Dogs", number: "209617", color: "#000000", app: "Guide Dogs", terms: ["guide dogs"] },
  { key: "alzheimers-society", name: "Alzheimer's Society", number: "296645", color: "#7A2582", app: "Alzheimer's Society", terms: ["alzheimer"] },
  { key: "shelter", name: "Shelter", number: "263710", color: "#E30613", app: "Shelter", terms: ["shelter"] },
  { key: "samaritans", name: "Samaritans", number: "219432", color: "#00A651", app: "Samaritans", terms: ["samaritans"] },
  { key: "help-for-heroes", name: "Help for Heroes", number: "1120920", color: "#002B49", app: "Help for Heroes", terms: ["help for heroes"] },
  { key: "royal-british-legion", name: "The Royal British Legion", number: "219279", color: "#E4002B", app: "Royal British Legion", terms: ["british legion", "royal british legion", "poppy appeal"] },
  { key: "wwf-uk", name: "WWF-UK", number: "1081247", color: "#000000", app: "WWF", terms: ["wwf", "world wildlife fund"] },
  { key: "mind", name: "Mind", number: "219830", color: "#1300C1", app: "Mind charity", terms: ["mind"] },
  { key: "unicef-uk", name: "UNICEF UK", number: "1072612", color: "#1CABE2", app: "UNICEF UK", terms: ["unicef"] },
  { key: "msf-uk", name: "Médecins Sans Frontières UK", number: "1026588", color: "#EE0000", app: "MSF", terms: ["medecins sans frontieres", "médecins sans frontières", "msf", "doctors without borders"] },
  { key: "sue-ryder", name: "Sue Ryder", number: "1052076", color: "#00594F", app: "Sue Ryder", terms: ["sue ryder"] },
  { key: "stroke-association", name: "Stroke Association", number: "211015", color: "#7D2248", app: "Stroke Association", terms: ["stroke association"] },
  { key: "parkinsons-uk", name: "Parkinson's UK", number: "258197", color: "#00B2A9", app: "Parkinson's UK", terms: ["parkinson"] },
  { key: "diabetes-uk", name: "Diabetes UK", number: "215199", color: "#00A6DE", app: "Diabetes UK", terms: ["diabetes uk"] },
  { key: "prostate-cancer-uk", name: "Prostate Cancer UK", number: "1005541", color: "#00A1DE", app: "Prostate Cancer UK", terms: ["prostate cancer uk"] },
  { key: "breast-cancer-now", name: "Breast Cancer Now", number: "1160558", color: "#E5007E", app: "Breast Cancer Now", terms: ["breast cancer now"] },
  { key: "gosh-charity", name: "Great Ormond Street Hospital Charity", number: "1160024", color: "#0072CE", app: "GOSH Charity", terms: ["great ormond street", "gosh"] },
  { key: "national-trust", name: "National Trust", number: "205846", color: "#3C6E47", app: "National Trust", terms: ["national trust"] },
  { key: "rspb", name: "RSPB", number: "207076", color: "#006A3A", app: "RSPB", terms: ["rspb", "royal society for the protection of birds"] },
];

const LOGOS = new Set(Array.isArray(CHARITY_LOGOS) ? CHARITY_LOGOS : []);

export const CHARITIES = RAW.map((charity) => ({ ...charity, logo: LOGOS.has(charity.key) ? `/logos/apps/charity-${charity.key}.png` : null }));

/** The register is searched by number on its own page; its record pages use internal ids, so we link to the search. */
export const CHARITY_REGISTER_URL = () => "https://register-of-charities.charitycommission.gov.uk/charity-search";

export function findCharity(query) {
  const value = String(query ?? "").trim().toLowerCase();
  if (!value) return null;
  return CHARITIES.find((charity) => charity.key === value || charity.number === value || charity.name.toLowerCase() === value)
    ?? CHARITIES.find((charity) => charity.terms.some((term) => value.includes(term))) ?? null;
}

export function searchCharities(query, limit = 8) {
  const value = String(query ?? "").trim().toLowerCase();
  if (!value) return CHARITIES.slice(0, limit);
  return CHARITIES.filter((charity) => charity.name.toLowerCase().includes(value) || charity.number.startsWith(value) || charity.terms.some((term) => term.includes(value))).slice(0, limit);
}

export function charityInitial(name) {
  return String(name ?? "?").trim().charAt(0).toUpperCase() || "?";
}
