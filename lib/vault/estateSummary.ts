/**
 * Estate summary (owner, 17 Dec 2026): what you own and owe, from the values already in your Vault, with your share of
 * anything owned jointly and mortgages taken off. It is an estimate for planning, not a valuation or advice. Built in
 * the browser from the owner's own rows (row-level security); nothing new is stored.
 *
 * Rules, matching Home (lib/dashboard/summary.ts): life cover is paid out separately so it is shown beside the total,
 * not in it; debts and credit-card balances are taken off; gift-card and points balances count; other cards don't.
 * Added here: a mortgage recorded on a property is owed; values older than two years are marked as worth updating.
 *
 * Joint ownership (owner, 17 Dec 2026): the headline counts the full value of everything recorded, joint or not,
 * because that is what the family has to deal with. For inheritance tax only your share counts (HMRC: "their share of
 * any jointly owned assets"; a joint account is divided by the number of holders), so a second figure gives your
 * share: half, unless a different share is recorded.
 */
import {
  getAssetsForBucket,
  getDashboardAssetBucket,
  getDashboardAssetValueMajor,
  getEstateValueMajor,
  getFinanceRowCurrencyCode,
  getLifeCoverMajor,
  type DashboardAssetRow,
} from "../dashboard/summary.ts";

export type EstateArea = "property" | "money" | "pensions" | "business" | "possessions" | "digital" | "owed" | "life_cover";
export type EstateOwnership = "sole" | "joint" | "tenants_in_common" | "trust" | "company" | null;

export type EstateLine = {
  id: string;
  area: EstateArea;
  title: string;
  provider: string | null;
  ownership: EstateOwnership;
  /** The whole value as recorded (always positive; for "owed", the amount owed). */
  fullValue: number;
  /** Your share, 0 to 1. */
  share: number;
  /** What it adds to (or, for owed, takes off) the net value, at the full value. */
  counted: number;
  /** The same, at your share: what counts for inheritance tax. */
  shareCounted: number;
  currency: string;
  /** Not in the totals because it is in a different currency. */
  otherCurrency: boolean;
  valuedOn: string | null;
  stale: boolean;
  href: string;
};

export type EstateSummary = {
  currency: string;
  lines: EstateLine[];
  /** Records where a value would help, with no value yet. */
  notValued: Array<{ id: string; title: string; area: EstateArea; href: string }>;
  /** Full values (the headline). */
  totals: { assets: number; owed: number; net: number; pensions: number; lifeCover: number };
  /** Your share of joint things: what counts towards your estate for inheritance tax. */
  share: { assets: number; owed: number; net: number; pensions: number };
  staleCount: number;
  hasJoint: boolean;
  otherCurrencyCount: number;
};

export const AREA_HEADINGS: Record<EstateArea, string> = {
  property: "Property",
  money: "Money and investments",
  pensions: "Pensions",
  business: "Business",
  possessions: "Possessions",
  digital: "Digital",
  owed: "What you owe",
  life_cover: "Life cover (paid out separately)",
};
export const AREA_ORDER: EstateArea[] = ["property", "money", "pensions", "business", "possessions", "digital", "owed", "life_cover"];

export const STALE_AFTER_DAYS = 730;
const DAY = 86400000;

type Row = DashboardAssetRow & { id: string; kind?: string };

const text = (value: unknown) => String(value ?? "").trim();
const meta = (row: Row) => ((row.metadata_json ?? row.metadata ?? {}) as Record<string, unknown>);

function category(row: Row) {
  const raw = text(row.category_key).toLowerCase();
  if (["bank-account", "bank-accounts"].includes(raw)) return "bank";
  if (raw === "investment") return "investments";
  if (raw === "pension") return "pensions";
  if (["debt", "loans-liabilities"].includes(raw)) return "debts";
  return raw;
}

function amount(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(String(value ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function ownershipOf(row: Row): EstateOwnership {
  const m = meta(row);
  const account = text(m.account_type).toLowerCase();
  if (account === "joint_account" || account === "joint") return "joint";
  const owned = text(m.ownership_type ?? m.ownership).toLowerCase();
  if (owned === "joint" || owned === "joint_tenants") return "joint";
  if (owned === "tenants_in_common") return "tenants_in_common";
  if (owned === "trust") return "trust";
  if (owned === "company") return "company";
  if (owned === "sole") return "sole";
  return null;
}

/** Your share: a recorded percentage if there is one, half if jointly owned, otherwise all of it. */
function shareOf(row: Row, ownership: EstateOwnership) {
  const m = meta(row);
  const recorded = amount(m.ownership_share_percentage ?? m.ownership_share ?? m.ownership_percentage ?? m.ownership_percent);
  if (recorded > 0 && recorded <= 100 && (ownership === "joint" || ownership === "tenants_in_common")) return recorded / 100;
  if (ownership === "joint" || ownership === "tenants_in_common") return 0.5;
  return 1;
}

function currencyOf(row: Row, fallback: string) {
  const code = getDashboardAssetBucket(row) === "finance" ? getFinanceRowCurrencyCode(row) : text(row.currency_code ?? meta(row).currency_code ?? meta(row).currency).toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : fallback;
}

function valuedOnOf(row: Row) {
  const m = meta(row);
  const raw = text(m.valuation_date ?? m.last_updated_on ?? m.balance_date) || text(row.updated_at ?? row.created_at);
  const time = Date.parse(raw.length === 10 ? `${raw}T00:00:00Z` : raw);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null;
}

/** Where the record opens. */
export function estateRecordHref(row: Row) {
  const param = row.kind === "record" ? "record" : "asset";
  const bucket = getDashboardAssetBucket(row);
  const cat = category(row);
  const base = bucket === "property" ? "/property"
    : bucket === "business" ? "/vault/business"
    : bucket === "digital" ? "/vault/digital"
    : bucket === "finance" ? (["bank", "investments", "pensions", "insurance", "debts", "cards"].includes(cat) ? `/finances/${cat}` : "/finances")
    : "/vault/personal";
  return `${base}?${param}=${encodeURIComponent(row.id)}`;
}

function areaOf(row: Row, estateValue: number): EstateArea | null {
  const bucket = getDashboardAssetBucket(row);
  const cat = category(row);
  if (bucket === "tasks") return null;
  if (cat === "direct-debits" || cat === "identity-documents") return null;
  if (bucket === "finance") {
    if (cat === "insurance") return "life_cover";
    if (cat === "pensions") return "pensions";
    if (estateValue < 0) return "owed";
    return "money";
  }
  if (bucket === "property") return "property";
  if (bucket === "business") return "business";
  if (bucket === "digital") return "digital";
  return "possessions";
}

/** Areas where a missing value is worth a gentle mention (digital accounts and possessions often have none). */
const VALUE_EXPECTED = new Set(["bank", "investments", "pensions", "property", "properties", "business-interests", "business"]);

export function buildEstateSummary(rowsIn: Row[], options: { currency?: string; now?: Date } = {}): EstateSummary {
  const now = options.now ?? new Date();
  const rows = getAssetsForBucket(rowsIn, "finance").concat(
    getAssetsForBucket(rowsIn, "property"), getAssetsForBucket(rowsIn, "business"),
    getAssetsForBucket(rowsIn, "digital"), getAssetsForBucket(rowsIn, "other"),
  ) as Row[];
  // The main currency: what most of the value is in, or the owner's own setting.
  const counts = new Map<string, number>();
  for (const row of rows) if (getDashboardAssetValueMajor(row)) counts.set(currencyOf(row, "GBP"), (counts.get(currencyOf(row, "GBP")) ?? 0) + 1);
  const currency = options.currency && /^[A-Z]{3}$/.test(options.currency) ? options.currency : [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "GBP";

  const lines: EstateLine[] = [];
  const notValued: EstateSummary["notValued"] = [];
  // A mortgage recorded both on the property and as a debt is counted once (the debt record wins).
  const mortgageDebtLenders = new Set(rows
    .filter((row) => category(row) === "debts" && /mortgage/i.test(`${text(meta(row).debt_type)} ${text(row.title)}`))
    .map((row) => text(row.provider_name ?? meta(row).creditor_name ?? meta(row).provider_name).toLowerCase())
    .filter(Boolean));

  for (const row of rows) {
    const estateValue = getEstateValueMajor(row);
    const area = areaOf(row, estateValue);
    if (!area) continue;
    const cat = category(row);
    const rowCurrency = currencyOf(row, currency);
    const otherCurrency = rowCurrency !== currency;
    const valuedOn = valuedOnOf(row);
    const stale = Boolean(valuedOn && now.getTime() - Date.parse(`${valuedOn}T00:00:00Z`) > STALE_AFTER_DAYS * DAY);
    const ownership = ownershipOf(row);
    const share = shareOf(row, ownership);
    const m = meta(row);
    const provider = text(row.provider_name ?? m.provider_name ?? m.bank_name ?? m.pension_provider ?? m.insurer_name ?? m.creditor_name) || null;
    const title = text(row.title) || provider || "Record";
    const href = estateRecordHref(row);
    const full = area === "life_cover" ? getLifeCoverMajor(row) : Math.abs(estateValue);

    if (!full) {
      if (VALUE_EXPECTED.has(cat) || area === "property" || area === "business") notValued.push({ id: row.id, title, area, href });
    } else {
      const sign = area === "life_cover" ? 0 : area === "owed" ? -1 : 1;
      lines.push({ id: row.id, area, title, provider, ownership, fullValue: full, share, counted: sign * full, shareCounted: sign * full * share, currency: rowCurrency, otherCurrency, valuedOn, stale, href });
    }

    // A mortgage recorded on the property itself.
    const mortgage = area === "property" ? Math.abs(amount(m.mortgage_balance ?? m.mortgage_balance_major)) : 0;
    const lender = text(m.mortgage_lender) || null;
    if (mortgage > 0 && text(m.mortgage_status).toLowerCase() !== "paid_off" && !(lender && mortgageDebtLenders.has(lender.toLowerCase()))) {
      lines.push({
        id: `${row.id}:mortgage`, area: "owed", title: `Mortgage on ${title}`, provider: lender, ownership, fullValue: mortgage, share,
        counted: -mortgage, shareCounted: -mortgage * share, currency: rowCurrency, otherCurrency, valuedOn, stale, href,
      });
    }
  }

  const inTotal = lines.filter((line) => !line.otherCurrency);
  const sum = (filter: (line: EstateLine) => boolean, pick: (line: EstateLine) => number = (line) => line.counted) => inTotal.filter(filter).reduce((total, line) => total + pick(line), 0);
  const assets = sum((line) => line.counted > 0);
  const owed = -sum((line) => line.counted < 0);
  const pickShare = (line: EstateLine) => line.shareCounted;
  const shareAssets = sum((line) => line.shareCounted > 0, pickShare);
  const shareOwed = -sum((line) => line.shareCounted < 0, pickShare);
  return {
    currency,
    lines: lines.sort((a, b) => AREA_ORDER.indexOf(a.area) - AREA_ORDER.indexOf(b.area) || b.fullValue - a.fullValue),
    notValued,
    totals: {
      assets,
      owed,
      net: assets - owed,
      pensions: sum((line) => line.area === "pensions"),
      lifeCover: inTotal.filter((line) => line.area === "life_cover").reduce((total, line) => total + line.fullValue, 0),
    },
    share: { assets: shareAssets, owed: shareOwed, net: shareAssets - shareOwed, pensions: sum((line) => line.area === "pensions", pickShare) },
    staleCount: lines.filter((line) => line.stale && line.area !== "life_cover").length,
    hasJoint: lines.some((line) => line.share < 1),
    otherCurrencyCount: lines.filter((line) => line.otherCurrency).length,
  };
}

export function formatMoney(value: number, currency = "GBP") {
  try { return new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0 }).format(Math.round(value)); }
  catch { return `${Math.round(value)}`; }
}

export const OWNERSHIP_LABEL: Record<Exclude<EstateOwnership, null>, string> = {
  sole: "In your name",
  joint: "Joint",
  tenants_in_common: "Tenants in common",
  trust: "In a trust",
  company: "Company owned",
};

/** The rows for the spreadsheet and CSV: no account, policy or reference numbers, just what and how much. */
export function estateSheetRows(summary: EstateSummary) {
  const header = ["Area", "Record", "Provider", "Ownership", "Value", "Your share", "Your share's value", "Currency", "Valued on", "Note"];
  const body = summary.lines.map((line) => [
    AREA_HEADINGS[line.area],
    line.title,
    line.provider ?? "",
    line.ownership ? OWNERSHIP_LABEL[line.ownership] : "",
    line.area === "owed" ? -line.fullValue : line.fullValue,
    line.share,
    line.shareCounted,
    line.currency,
    line.valuedOn ?? "",
    [line.area === "life_cover" ? "Not in the total" : "", line.otherCurrency ? "Different currency, not in the total" : "", line.stale ? "Value over two years old" : ""].filter(Boolean).join("; "),
  ] as Array<string | number>);
  for (const item of summary.notValued) body.push([AREA_HEADINGS[item.area], item.title, "", "", "", "", "", "", "", "No value recorded"]);
  return [header, ...body];
}
