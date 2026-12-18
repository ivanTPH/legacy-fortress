"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { AddAssetLink } from "../../../components/ui/LFDesignSystem";
import VaultSectionGrid from "../../../components/vault/VaultSectionGrid";
import { formatCurrencyWhole, formatOwed } from "../../../lib/currency";
import { useViewerAccess } from "../../../components/access/ViewerAccessContext";
import { useVaultPreferences } from "../../../components/vault/VaultPreferencesContext";
import { waitForActiveUser } from "../../../lib/auth/session";
import { supabase } from "../../../lib/supabaseClient";
import { resolveWalletContextForRead } from "../../../lib/canonicalPersistence";
import { getEstateValueMajor,
  buildFinanceCategorySummary,
  getAssetsForFinanceCategory,
  getFinanceRowCurrencyCode,
  type DashboardAssetRow,
  type FinanceCategoryKey,
} from "../../../lib/dashboard/summary";
import { loadFinanceDashboardRows } from "../../../lib/dashboard/financeRows";
import { monthlyEquivalent } from "../../../lib/vault/directDebits";

/** "£84 a month" across the owner's direct debits, from each payment's own amount and frequency. */
function directDebitMonthlyText(rows: DashboardAssetRow[], currency: string) {
  if (!rows.length) return "";
  const total = rows.reduce((sum, row) => {
    const meta = ((row as { metadata?: Record<string, unknown> }).metadata ?? row.metadata_json ?? {}) as Record<string, unknown>;
    return sum + monthlyEquivalent(meta.payment_amount, meta.payment_frequency);
  }, 0);
  return total > 0 ? `${formatCurrencyWhole(total, currency)} a month` : "";
}
import { filterFinanceDashboardRowsForViewer } from "../../../lib/dashboard/financeViewerRows";
import { isVaultSubsectionEnabled, type VaultSubsectionKey } from "../../../lib/vaultPreferences";
import WhoToContact from "../../../components/vault/WhoToContact";
import {
  shouldRefreshDashboardForAssetMutation,
  subscribeToCanonicalAssetMutation,
} from "../../../lib/assets/liveSync";

type FinanceSectionCard = {
  key: FinanceCategoryKey;
  preferenceKey: VaultSubsectionKey;
  title: string;
  href: string;
  description: string;
  icon: string;
};

const FINANCE_SECTION_CARDS: FinanceSectionCard[] = [
  { key: "bank", preferenceKey: "finances_bank", title: "Banks", href: "/finances/bank", description: "Current and savings accounts.", icon: "account_balance" },
  { key: "pensions", preferenceKey: "finances_pensions", title: "Pensions", href: "/finances/pensions", description: "Track pension providers, values, and notes.", icon: "savings" },
  { key: "investments", preferenceKey: "finances_investments", title: "Investments", href: "/finances/investments", description: "Record portfolios, funds, and investment platforms.", icon: "trending_up" },
  { key: "insurance", preferenceKey: "finances_insurance", title: "Insurance", href: "/finances/insurance", description: "Capture life and protection policy references.", icon: "health_and_safety" },
  { key: "debts", preferenceKey: "finances_debts", title: "Loans & mortgages", href: "/finances/debts", description: "Mortgages, loans, car finance and what's owed.", icon: "real_estate_agent" },
  { key: "cards", preferenceKey: "finances_cards", title: "Cards", href: "/finances/cards", description: "Credit, debit, loyalty and gift cards.", icon: "wallet" },
  { key: "direct-debits", preferenceKey: "finances_direct_debits", title: "Direct debits", href: "/finances/direct-debits", description: "Regular payments and what should happen to them.", icon: "event_repeat" },
];

export default function FinancesOverviewPage() {
  const router = useRouter();
  const { viewer } = useViewerAccess();
  const { preferences } = useVaultPreferences();
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);
  const [currency, setCurrency] = useState("GBP");
  const [assetRows, setAssetRows] = useState<DashboardAssetRow[]>([]);

  useEffect(() => {
    return subscribeToCanonicalAssetMutation((detail) => {
      if (!shouldRefreshDashboardForAssetMutation(detail)) return;
      setRefreshToken((prev) => prev + 1);
    });
  }, []);

  useEffect(() => {
    let mounted = true;

    async function load() {
      setLoading(true);
      setStatus("");

      try {
        const user = await waitForActiveUser(supabase, { attempts: 6, delayMs: 130 });
        if (!user) {
          router.replace("/sign-in");
          return;
        }

        const ownerUserId = viewer.targetOwnerUserId || user.id;
        const wallet = await resolveWalletContextForRead(supabase, ownerUserId);
        const assetsRes = await loadFinanceDashboardRows(supabase, {
          userId: ownerUserId,
          walletId: wallet.walletId,
          select: "id,section_key,category_key,status,archived_at,deleted_at,created_at,updated_at,title,provider_name,provider_key,value_minor,currency_code,metadata_json",
        });

        if (!mounted) return;
        if (assetsRes.error) {
          setStatus(`⚠️ Could not load finance summary: ${assetsRes.error.message}`);
          setAssetRows([]);
          return;
        }

        const rows = filterFinanceDashboardRowsForViewer((assetsRes.data ?? []) as DashboardAssetRow[], viewer);
        setAssetRows(rows);
        const firstCurrency =
          rows.find((row) => row.currency_code)?.currency_code
          || rows
            .map((row) => `${(row.metadata_json ?? row.metadata ?? {})["currency_code"] ?? (row.metadata_json ?? row.metadata ?? {})["currency"] ?? ""}`.trim().toUpperCase())
            .find(Boolean)
          || "GBP";
        setCurrency(firstCurrency);
      } catch (error) {
        if (!mounted) return;
        setStatus(`⚠️ Could not load finance summary: ${error instanceof Error ? error.message : "Unknown error"}`);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void load();

    return () => {
      mounted = false;
    };
  }, [refreshToken, router, viewer]);

  const summaries = useMemo(
    () => FINANCE_SECTION_CARDS.map((section) => ({
      ...section,
      summary: buildFinanceCategorySummary(assetRows, {
        categoryKey: section.key,
        currency,
        href: section.href,
        itemLimit: Number.POSITIVE_INFINITY,
      }),
    })).filter((section) => isVaultSubsectionEnabled(preferences, section.preferenceKey)),
    [assetRows, currency, preferences],
  );
  const populated = summaries.filter((section) => section.summary.includedCount > 0);
  const recordCount = populated.reduce((sum, section) => sum + section.summary.includedCount, 0);
  // Estimated value: life cover on its own, debts taken off, whole pounds (owner decision 10 Nov 2026).
  const sectionTotal = (key: string) => populated.filter((section) => section.key === key).reduce((sum, section) => sum + section.summary.totalMajor, 0);
  const lifeCover = sectionTotal("insurance");
  // Direct debits are outgoings, never part of the estimated value.
  const total = populated.reduce((sum, section) => sum + (section.key === "insurance" || section.key === "direct-debits" ? 0 : section.key === "debts" ? -Math.abs(section.summary.totalMajor) : section.key === "cards" ? getAssetsForFinanceCategory(assetRows, "cards").reduce((cardSum, row) => cardSum + getEstateValueMajor(row), 0) : section.summary.totalMajor), 0);
  const currencies = new Set(assetRows.map((row) => getFinanceRowCurrencyCode(row) || currency));
  // Held and owed shown separately, never a bare negative total (owner, 27 Nov 2026).
  const cardRows = getAssetsForFinanceCategory(assetRows, "cards");
  const cardsOwed = cardRows.reduce((sum, row) => sum + Math.max(0, -getEstateValueMajor(row)), 0);
  const cardsHeld = cardRows.reduce((sum, row) => sum + Math.max(0, getEstateValueMajor(row)), 0);
  const owed = Math.abs(sectionTotal("debts")) + cardsOwed;
  const held = total + owed;
  const lifeCoverText = lifeCover > 0 ? ` · ${formatCurrencyWhole(lifeCover, currency)} life cover` : "";
  // The owed figure takes the owed colour here too (27 Nov 2026).
  const totalText = currencies.size > 1 ? "Multiple currencies"
    : owed > 0 ? <>{formatCurrencyWhole(held, currency)} held · <span className="lf-amount-owed">{formatOwed(owed, currency)}</span>{lifeCoverText}</>
    : `${formatCurrencyWhole(total, currency)} estimated value${lifeCoverText}`;
  return <section className="lf-v3-area-page lf-v52-finance-page">
    <PageHeader title="Finances" description={loading ? "Loading records…" : <>{recordCount} record{recordCount === 1 ? "" : "s"} · {totalText}</>}
      action={viewer.mode !== "linked" ? <AddAssetLink href="/add?area=finances" label="Add to Finances" /> : undefined}>
      <nav className="lf-v52-finance-breadcrumb" aria-label="Breadcrumb"><Link href="/dashboard">Home</Link><Icon name="chevron_right" size={18} /><span aria-current="page">Finances</span></nav>
      {viewer.mode === "owner" && !loading && recordCount ? <Link className="lf-v3-value-link" href="/estate-summary">See your estate summary</Link> : null}
    </PageHeader>
    {status ? <p role="alert">{status}</p> : null}
    {loading ? <p role="status" className="lf-visually-hidden">Loading finance summary…</p> : null}
    <VaultSectionGrid sections={(viewer.mode === "linked" ? populated : summaries).map((section) => ({
      key: section.href, title: section.title, icon: section.icon, href: section.href,
      count: section.summary.includedCount,
      value: section.key === "direct-debits" ? directDebitMonthlyText(getAssetsForFinanceCategory(assetRows, section.key), currency) : new Set(getAssetsForFinanceCategory(assetRows, section.key).map((row) => getFinanceRowCurrencyCode(row) || currency)).size > 1
        ? "Multiple currencies"
        : section.key === "debts" ? undefined
        : section.key === "cards" ? (cardsHeld > 0 ? formatCurrencyWhole(cardsHeld, currency) : undefined)
        : section.summary.valueText,
      owed: section.key === "debts" && section.summary.totalMajor ? formatOwed(section.summary.totalMajor, currency)
        : section.key === "cards" && cardsOwed > 0 ? formatOwed(cardsOwed, currency) : null,
      addHref: viewer.mode === "linked" ? undefined : `${section.href}?add=1`,
      updatedAt: section.summary.addedAt,
    }))} addTile={viewer.mode === "linked" ? null : { href: "/add", label: "Add to my Vault" }} />
    {!loading && viewer.mode === "linked" && !recordCount ? <p>No finance records are assigned to you.</p> : null}
    <WhoToContact area="finances" />
    </section>;
}
