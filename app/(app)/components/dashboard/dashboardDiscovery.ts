import type { AssetRow, DocumentRow, AttachmentRow, SectionEntrySearchRow } from "./dashboardTypes";

export function getDiscoveryAssetHref(asset: AssetRow) {
  const section = String(asset.section_key ?? "").trim();
  const category = String(asset.category_key ?? "").trim();
  let base = "";
  if (section === "finances") base = ["bank", "investments", "pensions", "insurance", "debts", "loans-liabilities", "direct-debits", "cards"].includes(category) ? getFinanceWorkspaceHref(category) : "";
  else if (section === "legal") {
    const legalHref = getLegalWorkspaceHref(category);
    base = legalHref === "/legal" ? "" : legalHref;
  }
  else if (section === "property") base = "/vault/property";
  else if (section === "business") base = "/vault/business";
  else if (section === "digital") base = "/vault/digital/records";
  else if (section === "personal") base = category === "possessions" || category === "personal-possessions" ? "/vault/personal/records" : ["beneficiaries", "subscriptions", "social-media", "tasks"].includes(category) ? `/personal/${category}` : "";
  const isLegacyRecord = asset.source_kind === "record" || asset.metadata_json?.finance_record_source === "records";
  return base ? `${base}?${isLegacyRecord ? "record" : "asset"}=${encodeURIComponent(asset.id)}` : "";
}

export function getDiscoveryAssetIcon(asset: AssetRow) {
  const section = String(asset.section_key ?? "").trim();
  if (section === "finances") return "account_balance";
  if (section === "legal") return "description";
  if (section === "property") return "home";
  if (section === "business") return "business_center";
  if (section === "digital") return "devices";
  if (section === "personal") return "inventory_2";
  return "description";
}

export function resolveDocumentSectionKey(row: DocumentRow, assets: AssetRow[]) {
  const parent = findAssetById(row.asset_id, assets);
  if (parent?.section_key) return String(parent.section_key);
  if (row.category_key === "identity-documents" || row.document_type === "identity-document") return "legal";
  return row.category_key === "photo" ? "personal" : "legal";
}

export function resolveAttachmentSectionKey(row: AttachmentRow, assets: AssetRow[], sectionEntries: SectionEntrySearchRow[]) {
  const parent = findSearchParentById(row.record_id, assets, sectionEntries);
  return String(parent?.section_key ?? "");
}

export function resolveAttachmentCategoryKey(row: AttachmentRow, assets: AssetRow[], sectionEntries: SectionEntrySearchRow[]) {
  const parent = findSearchParentById(row.record_id, assets, sectionEntries);
  return String(parent?.category_key ?? "");
}

export function findAssetById(assetId: string | null | undefined, assets: AssetRow[]) {
  return assets.find((row) => row.id === assetId) ?? null;
}

export function findSectionEntryById(entryId: string | null | undefined, sectionEntries: SectionEntrySearchRow[]) {
  return sectionEntries.find((row) => row.id === entryId) ?? null;
}

export function findSearchParentById(parentId: string | null | undefined, assets: AssetRow[], sectionEntries: SectionEntrySearchRow[]) {
  return findAssetById(parentId, assets) ?? findSectionEntryById(parentId, sectionEntries);
}

export function resolveParentLabel(assetId: string | null | undefined, assets: AssetRow[], fallback: string | null) {
  const parent = findAssetById(assetId, assets);
  return String(parent?.title ?? parent?.provider_name ?? fallback ?? "").trim() || null;
}

export function resolveSearchParentLabel(
  parentId: string | null | undefined,
  assets: AssetRow[],
  sectionEntries: SectionEntrySearchRow[],
  fallback: string | null,
) {
  const parent = findSearchParentById(parentId, assets, sectionEntries);
  const providerName = parent && "provider_name" in parent ? String(parent.provider_name ?? "").trim() : "";
  return String(parent?.title ?? providerName ?? fallback ?? "").trim() || null;
}

export function getDiscoveryDocumentHref(
  sectionKey: string | null | undefined,
  categoryKey: string | null | undefined,
  parentLabel: string | null | undefined,
) {
  const normalizedSection = String(sectionKey ?? "").trim();
  if (normalizedSection === "personal") return getPersonalWorkspaceHref(String(categoryKey ?? ""));
  if (normalizedSection === "finances") return "/finances";
  if (normalizedSection === "legal") return getLegalWorkspaceHref(String(categoryKey ?? ""), parentLabel);
  if (normalizedSection === "property") return "/property";
  if (normalizedSection === "business") return "/business";
  if (normalizedSection === "digital") return "/vault/digital";
  return "/dashboard";
}

export function getDiscoveryAttachmentHref(sectionKey: string | null | undefined, categoryKey: string | null | undefined) {
  const normalizedSection = String(sectionKey ?? "").trim();
  if (normalizedSection === "finances") return "/finances";
  if (normalizedSection === "legal") return getLegalWorkspaceHref(String(categoryKey ?? ""));
  if (normalizedSection === "property") return "/property";
  if (normalizedSection === "business") return "/business";
  if (normalizedSection === "digital") return "/vault/digital";
  if (normalizedSection === "personal") return getPersonalWorkspaceHref(String(categoryKey ?? ""));
  return "/dashboard";
}

export function getLegalWorkspaceHref(categoryKey: string, parentLabel?: string | null) {
  const normalizedCategory = String(categoryKey ?? "").trim();
  if (normalizedCategory === "identity-documents") return "/identity-documents";
  if (normalizedCategory === "power-of-attorney") return "/legal/power-of-attorney";
  if (normalizedCategory === "wills") return "/legal/wills";
  if (normalizedCategory === "death-certificate") return "/legal/death-certificate";
  if (["trusts", "funeral-wishes", "marriage-divorce-documents", "other-legal-documents"].includes(normalizedCategory)) return `/legal/${normalizedCategory}`;
  if ((parentLabel ?? "").toLowerCase().includes("identity")) return "/identity-documents";
  return "/legal";
}

export function getPersonalWorkspaceHref(categoryKey: string) {
  const normalizedCategory = String(categoryKey ?? "").trim();
  if (normalizedCategory === "social-media") return "/personal/social-media";
  if (normalizedCategory === "tasks") return "/personal/tasks";
  return "/personal";
}

export function getFinanceWorkspaceHref(categoryKey: string) {
  if (categoryKey === "investments") return "/finances/investments";
  if (categoryKey === "pensions") return "/finances/pensions";
  if (categoryKey === "insurance") return "/finances/insurance";
  if (categoryKey === "debts" || categoryKey === "loans-liabilities") return "/finances/debts";
  if (categoryKey === "direct-debits") return "/finances/direct-debits";
  if (categoryKey === "cards") return "/finances/cards";
  return "/finances/bank";
}
