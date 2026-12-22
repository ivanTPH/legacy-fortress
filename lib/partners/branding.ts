/**
 * Partner branding and links (owner, 8 Dec 2026). Pure helpers: no I/O, safe in the browser and the server.
 * A brand only changes how the app looks (logo, colours, icon style); it never changes data, functions or access.
 */
export type PartnerBrand = {
  organisationId: string;
  displayName: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  iconStyle: "rounded" | "outlined";
  supportEmail: string | null;
  supportPhone: string | null;
  welcomeText: string | null;
  /** Partner imagery (owner, 22 Dec 2026): Legacy Fortress's own illustrations, chosen per partner. */
  scene: PartnerScene | null;
  companion: PartnerCompanion | null;
};

export const PARTNER_SCENES = [
  { value: "family", label: "Grandparents with their grandchild on a garden bench" },
  { value: "walk", label: "An older couple walking their dog" },
] as const;
export const PARTNER_COMPANIONS = [
  { value: "robin", label: "Robin" },
  { value: "hedgehog", label: "Hedgehog" },
] as const;
export type PartnerScene = (typeof PARTNER_SCENES)[number]["value"];
export type PartnerCompanion = (typeof PARTNER_COMPANIONS)[number]["value"];
export const sceneOf = (value: unknown): PartnerScene | null => PARTNER_SCENES.some((item) => item.value === value) ? value as PartnerScene : null;
export const companionOf = (value: unknown): PartnerCompanion | null => PARTNER_COMPANIONS.some((item) => item.value === value) ? value as PartnerCompanion : null;
export const sceneImage = (scene: PartnerScene) => `/partner-art/${scene}.svg`;
export const companionImage = (companion: PartnerCompanion) => `/partner-art/${companion}.svg`;
/** A preview code is 4–20 letters or numbers; it is compared case-insensitively. */
export const PREVIEW_CODE = /^[A-Za-z0-9]{4,20}$/;

export const DEFAULT_PRIMARY = "#8C4A32";
const HEX = /^#[0-9A-Fa-f]{6}$/;
export const CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

export function normaliseCode(value: unknown) {
  const code = String(value ?? "").trim().toLowerCase();
  return CODE_PATTERN.test(code) ? code : null;
}

function channel(value: number) {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
export function luminance(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** White or near-black text, whichever reads better on the colour. */
export function textOn(hex: string) {
  return contrastRatio(hex, "#FFFFFF") >= contrastRatio(hex, "#1B1411") ? "#FFFFFF" : "#1B1411";
}

export type BrandInput = {
  displayName?: unknown; primaryColor?: unknown; accentColor?: unknown; iconStyle?: unknown;
  supportEmail?: unknown; supportPhone?: unknown; welcomeText?: unknown; logoPath?: unknown;
  scene?: unknown; companion?: unknown; previewCode?: unknown;
};

/** Checks what an admin typed. Colours must stay readable for older eyes: 4.5:1 for text on buttons and on white. */
export function validateBrand(input: BrandInput) {
  const problems: string[] = [];
  const displayName = String(input.displayName ?? "").trim();
  if (displayName.length < 2 || displayName.length > 80) problems.push("Give the partner a display name (2–80 characters).");
  const primaryColor = String(input.primaryColor ?? "").trim();
  const accentColor = String(input.accentColor ?? "").trim();
  if (!HEX.test(primaryColor)) problems.push("Main colour must be a colour code like #00573F.");
  if (!HEX.test(accentColor)) problems.push("Accent colour must be a colour code like #00573F.");
  if (HEX.test(primaryColor) && contrastRatio(primaryColor, textOn(primaryColor)) < 4.5) problems.push("The main colour is too light or too mid-toned for readable button text. Choose a deeper shade.");
  if (HEX.test(accentColor) && contrastRatio(accentColor, "#FFFFFF") < 4.5) problems.push("The accent colour is too light to read as text or links on white. Choose a deeper shade.");
  const iconStyle = input.iconStyle === "outlined" ? "outlined" : "rounded";
  const supportEmail = String(input.supportEmail ?? "").trim() || null;
  if (supportEmail && (supportEmail.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail))) problems.push("Support email doesn’t look right.");
  const supportPhone = String(input.supportPhone ?? "").trim() || null;
  if (supportPhone && (supportPhone.length > 40 || !/^[0-9+() -]{6,40}$/.test(supportPhone))) problems.push("Support phone doesn’t look right.");
  const welcomeText = String(input.welcomeText ?? "").trim() || null;
  if (welcomeText && welcomeText.length > 400) problems.push("Keep the welcome message under 400 characters.");
  const logoPath = String(input.logoPath ?? "").trim() || null;
  if (logoPath && !/^partners\/[0-9a-f-]{36}\.(png|jpg)$/.test(logoPath)) problems.push("Upload the logo again.");
  const previewCode = String(input.previewCode ?? "").trim();
  if (previewCode && !PREVIEW_CODE.test(previewCode)) problems.push("A preview code is 4–20 letters or numbers.");
  return { ok: problems.length === 0, problems, value: { displayName, primaryColor: primaryColor.toUpperCase(), accentColor: accentColor.toUpperCase(), iconStyle, supportEmail, supportPhone, welcomeText, logoPath, scene: sceneOf(input.scene), companion: companionOf(input.companion), previewCode: previewCode || null } };
}

/** The theme variables a brand sets. Only colours from a validated brand ever reach the page. */
export function brandCssVariables(brand: Pick<PartnerBrand, "primaryColor" | "accentColor">): Record<string, string> {
  if (!HEX.test(brand.primaryColor) || !HEX.test(brand.accentColor)) return {};
  return {
    "--lf-primary-bg": brand.primaryColor,
    "--lf-primary-text": textOn(brand.primaryColor),
    "--lf-link": brand.accentColor,
    "--lf-focus": brand.accentColor,
    "--lf-tint-icon": brand.accentColor,
  };
}

/** Banded commission (owner, 7 Dec 2026): each rate applies only to the customers within its band. */
export const PARTNER_TIERS = [
  { from: 0, rate: 0.20 }, { from: 20000, rate: 0.25 }, { from: 40000, rate: 0.30 },
  { from: 60000, rate: 0.35 }, { from: 80000, rate: 0.40 }, { from: 100000, rate: 0.50 },
];
export function bandedCommission(customers: number, revenuePerCustomer: number, tiers = PARTNER_TIERS) {
  let total = 0;
  tiers.forEach((tier, index) => {
    const upper = tiers[index + 1]?.from ?? Number.POSITIVE_INFINITY;
    const inBand = Math.max(0, Math.min(customers, upper) - tier.from);
    total += inBand * revenuePerCustomer * tier.rate;
  });
  return Math.round(total * 100) / 100;
}
