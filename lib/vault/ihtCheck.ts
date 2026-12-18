import type { EstateSummary } from "./estateSummary.ts";

/**
 * Inheritance tax check (owner, 17–18 Dec 2026): "use our notification section to suggest rather than state –
 * 'looks like your estate may be over the inheritance tax threshold, have you thought about this?'".
 *
 * A rough guide from the values in the Vault, worked out on this device; nothing is stored. Not tax advice: it
 * never says tax WILL be due, because it can't know who inherits, gifts made, reliefs or trusts.
 *
 * UK rules used (GOV.UK, checked 18 Dec 2026; flagged for review by a tax adviser):
 *   - Basic tax-free threshold (nil-rate band): £325,000 each.
 *   - Residence nil-rate band: up to £175,000 more when a home goes to children or grandchildren; reduced by £1 for
 *     every £2 an estate is over £2 million.
 *   - Thresholds fixed until April 2031. Unused thresholds can pass to a surviving spouse or civil partner.
 *   - Anything left to a spouse or civil partner is usually exempt. The rate above the thresholds is usually 40%.
 *   - From 6 April 2027 most unused pension funds and pension death benefits count towards the estate.
 */
export const NIL_RATE_BAND = 325_000;
export const RESIDENCE_NIL_RATE_BAND = 175_000;
export const TAPER_THRESHOLD = 2_000_000;
export const IHT_RATE = 0.4;
export const PENSIONS_COUNT_FROM = "2027-04-06";

export type IhtOptions = {
  /** The home goes to children or grandchildren (direct descendants). */
  homeToChildren?: boolean;
  now?: Date;
};

export type IhtCheck = {
  /** Your share, net of what you owe, without pensions (as the rules stand before April 2027). */
  estateWithoutPensions: number;
  /** Your share including pensions (as the rules stand from 6 April 2027). */
  estateWithPensions: number;
  pensions: number;
  pensionsCountNow: boolean;
  /** The figure the check uses today. */
  estimate: number;
  hasHome: boolean;
  allowance: number;
  residenceBand: number;
  over: number;
  roughTax: number;
  /** below: under the allowance; close: within 10% of it; over: above it. */
  level: "below" | "close" | "over";
  /** True when pensions only take it over once they count (from April 2027). */
  overOncePensionsCount: boolean;
};

/** Residence band after the taper: £1 less for every £2 over £2 million. */
export function residenceBandFor(estate: number, available = RESIDENCE_NIL_RATE_BAND) {
  return Math.max(0, available - Math.max(0, estate - TAPER_THRESHOLD) / 2);
}

/**
 * One person's allowances. A spouse or civil partner is explained in words, not added in: what's left to them is
 * usually exempt, and their unused allowances pass on, so the real test comes on the second death with both estates.
 */
export function allowanceFor(estate: number, options: { hasHome: boolean; homeToChildren?: boolean }) {
  const residence = options.hasHome && options.homeToChildren ? residenceBandFor(estate) : 0;
  return { allowance: NIL_RATE_BAND + residence, residenceBand: residence };
}

export function buildIhtCheck(summary: EstateSummary, options: IhtOptions = {}): IhtCheck {
  const now = options.now ?? new Date();
  const pensionsCountNow = now.getTime() >= Date.parse(`${PENSIONS_COUNT_FROM}T00:00:00Z`);
  const net = summary.hasJoint ? summary.share.net : summary.totals.net;
  const pensions = Math.max(0, summary.hasJoint ? summary.share.pensions : summary.totals.pensions);
  const estateWithPensions = Math.max(0, net);
  const estateWithoutPensions = Math.max(0, net - pensions);
  const estimate = pensionsCountNow ? estateWithPensions : estateWithoutPensions;
  const hasHome = summary.lines.some((line) => line.area === "property" && line.ownership !== "company" && line.counted > 0);
  const homeToChildren = options.homeToChildren ?? hasHome;
  const { allowance, residenceBand } = allowanceFor(estimate, { hasHome, homeToChildren });
  const over = Math.max(0, estimate - allowance);
  const later = allowanceFor(estateWithPensions, { hasHome, homeToChildren }).allowance;
  return {
    estateWithoutPensions, estateWithPensions, pensions, pensionsCountNow, estimate, hasHome, allowance, residenceBand,
    over, roughTax: Math.round(over * IHT_RATE),
    level: over > 0 ? "over" : estimate >= allowance * 0.9 ? "close" : "below",
    overOncePensionsCount: !pensionsCountNow && over === 0 && estateWithPensions > later,
  };
}

/** The Inbox suggestion: only when the estimate is over, or pensions will take it over from April 2027. */
export function ihtSuggestion(check: IhtCheck, formatMoney: (value: number) => string) {
  if (check.level !== "over" && !check.overOncePensionsCount) return null;
  const about = formatMoney(Math.round((check.overOncePensionsCount ? check.estateWithPensions : check.estimate) / 1000) * 1000);
  return check.overOncePensionsCount
    ? `From April 2027 most pensions count towards inheritance tax. With yours included, your estate looks to be about ${about}, which may be over the tax-free threshold. Have you thought about this?`
    : `Your estate looks to be about ${about}, which may be over the inheritance tax threshold. Have you thought about this?`;
}
