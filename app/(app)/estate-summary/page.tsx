"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { useViewerAccess } from "../../../components/access/ViewerAccessContext";
import { supabase } from "../../../lib/supabaseClient";
import {
  AREA_HEADINGS,
  AREA_ORDER,
  buildEstateSummary,
  estateSheetRows,
  formatMoney,
  OWNERSHIP_LABEL,
  type EstateLine,
} from "../../../lib/vault/estateSummary";
import { buildCsv, buildXlsx, downloadFile, XLSX_MIME } from "../../../lib/vault/spreadsheet";
import type { DashboardAssetRow } from "../../../lib/dashboard/summary";

/**
 * Estate summary (owner, 17 Dec 2026): what you own and owe, from the values in your Vault, with your share of joint
 * things and mortgages taken off. Owner only, read from their own rows; Excel and CSV are made on this device.
 * An estimate for planning: not a valuation, and not financial or tax advice.
 */
const SELECT = "id,section_key,category_key,status,archived_at,deleted_at,created_at,updated_at,title,provider_name,provider_key,value_minor,currency_code,metadata_json";

function valuedOnText(line: EstateLine) {
  if (!line.valuedOn) return null;
  const when = new Date(`${line.valuedOn}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  return line.stale ? `Value from ${when}. Worth updating?` : `Value from ${when}`;
}

export default function EstateSummaryPage() {
  const { viewer } = useViewerAccess();
  const [rows, setRows] = useState<Array<DashboardAssetRow & { id: string }> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const owner = viewer.sessionUserId;
    if (viewer.mode !== "owner" || !owner) return;
    let active = true;
    void supabase.from("assets").select(SELECT).eq("owner_user_id", owner).is("deleted_at", null).limit(3000).then(({ data, error: loadError }) => {
      if (!active) return;
      if (loadError) { setError("We couldn't load your records just now. Please try again."); setRows([]); return; }
      setRows(((data ?? []) as unknown) as Array<DashboardAssetRow & { id: string }>);
    });
    return () => { active = false; };
  }, [viewer.mode, viewer.sessionUserId]);

  const summary = useMemo(() => (rows ? buildEstateSummary(rows) : null), [rows]);
  const money = (value: number, currency = summary?.currency ?? "GBP") => formatMoney(value, currency);
  const stamp = new Date().toISOString().slice(0, 10);

  if (viewer.mode !== "owner") {
    return (
      <section className="lf-v3-area-page lf-estate">
        <PageHeader title="Estate summary" description="Only the owner of a Vault can see its estate summary." />
        <p><Link href="/dashboard">Back to Home</Link></p>
      </section>
    );
  }

  const download = (kind: "xlsx" | "csv") => {
    if (!summary) return;
    const records = estateSheetRows(summary);
    if (kind === "csv") { downloadFile(buildCsv(records), `Estate summary ${stamp}.csv`, "text/csv;charset=utf-8"); return; }
    const overview = [
      ["Estate summary", ""],
      ["Prepared on", new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })],
      ["Currency", summary.currency],
      ["What you own", Math.round(summary.totals.assets)],
      ["What you owe", -Math.round(summary.totals.owed)],
      ["Estimated net value", Math.round(summary.totals.net)],
      ["Of which pensions", Math.round(summary.totals.pensions)],
      ...(summary.hasJoint ? [["Your share, for inheritance tax (joint things at your share)", Math.round(summary.share.net)]] : []),
      ["Life cover, paid out separately (not in the total)", Math.round(summary.totals.lifeCover)],
      ["", ""],
      ["This is an estimate from the values in your Vault. It isn't a valuation, or financial or tax advice.", ""],
    ];
    downloadFile(buildXlsx([
      { name: "Summary", rows: overview, money: [1], widths: [52, 18] },
      { name: "Records", rows: records, money: [4, 6], percent: [5], widths: [26, 34, 24, 18, 14, 11, 14, 10, 12, 36] },
    ]), `Estate summary ${stamp}.xlsx`, XLSX_MIME);
  };

  return (
    <section className="lf-v3-area-page lf-estate">
      <PageHeader title="Estate summary" description="What you own and owe, from the values in your Vault. An estimate to help you plan." />
      {error ? <p className="lf-estate-error" role="alert">{error}</p> : null}
      {!summary ? <p role="status">Adding up your records…</p> : (
        <>
          <div className="lf-estate-totals" aria-label="Totals">
            <div><span>What you own</span><strong>{money(summary.totals.assets)}</strong></div>
            <div><span>What you owe</span><strong className="lf-amount-owed">{summary.totals.owed ? `\u2212${money(summary.totals.owed)}` : money(0)}</strong></div>
            <div className="is-net"><span>Estimated net value</span><strong>{money(summary.totals.net)}</strong></div>
          </div>
          <ul className="lf-estate-notes">
            {summary.totals.pensions > 0 ? <li>Includes {money(summary.totals.pensions)} in pensions.</li> : null}
            {summary.totals.lifeCover > 0 ? <li>Plus {money(summary.totals.lifeCover)} of life cover, paid out separately and not in the total.</li> : null}

            {summary.otherCurrencyCount ? <li>{summary.otherCurrencyCount} {summary.otherCurrencyCount === 1 ? "record is" : "records are"} in another currency and not in the total.</li> : null}
          </ul>

          {summary.hasJoint ? (
            <div className="lf-estate-share">
              <div><span>Your share, for inheritance tax</span><strong>{money(summary.share.net)}</strong></div>
              <p>Things you own jointly usually pass straight to the other owner. For inheritance tax only your share counts: half, unless you&apos;ve recorded a different share. Anything left to a husband, wife or civil partner is normally free of inheritance tax.</p>
            </div>
          ) : null}

          <div className="lf-estate-toolbar">
            <button type="button" className="lf-sg-secondary" onClick={() => download("xlsx")} disabled={!summary.lines.length && !summary.notValued.length}><Icon name="table_view" size={18} />Download as Excel</button>
            <button type="button" className="lf-sg-secondary" onClick={() => download("csv")} disabled={!summary.lines.length && !summary.notValued.length}><Icon name="download" size={18} />Download as CSV</button>
            <Link className="lf-sg-secondary" href="/settings/my-records"><Icon name="picture_as_pdf" size={18} />All my records as a PDF</Link>
          </div>

          {!summary.lines.length ? (
            <div className="lf-estate-empty"><Icon name="account_balance_wallet" size={22} /><p>No values recorded yet. Add a value to your bank accounts, property, pensions or investments and they&apos;ll be added up here. <Link href="/finances">Go to Finances</Link></p></div>
          ) : AREA_ORDER.filter((area) => summary.lines.some((line) => line.area === area)).map((area) => {
            const lines = summary.lines.filter((line) => line.area === area);
            const subtotal = lines.filter((line) => !line.otherCurrency).reduce((sum, line) => sum + (area === "life_cover" ? line.fullValue : line.counted), 0);
            return (
              <section key={area} className={`lf-estate-area is-${area}`} aria-labelledby={`estate-${area}`}>
                <header><h2 id={`estate-${area}`}>{AREA_HEADINGS[area]}</h2><span className={area === "owed" ? "lf-amount-owed" : undefined}>{area === "owed" ? `\u2212${money(-subtotal)}` : money(subtotal)}</span></header>
                <ul>
                  {lines.map((line) => (
                    <li key={line.id}>
                      <Link href={line.href}>
                        <span className="lf-estate-what">
                          <strong>{line.title}</strong>
                          <small>
                            {[line.provider, line.ownership && line.ownership !== "sole" ? OWNERSHIP_LABEL[line.ownership] : null].filter(Boolean).join(" · ")}
                            {valuedOnText(line) ? <span className={line.stale ? "is-stale" : undefined}>{line.provider || (line.ownership && line.ownership !== "sole") ? " · " : ""}{valuedOnText(line)}</span> : null}
                          </small>
                        </span>
                        <span className="lf-estate-value">
                          <strong className={line.area === "owed" ? "lf-amount-owed" : undefined}>{line.area === "owed" ? "\u2212" : ""}{money(line.fullValue, line.currency)}</strong>
                          {line.share < 1 ? <small>your share {money(Math.abs(line.shareCounted), line.currency)} ({Math.round(line.share * 100)}%)</small> : null}
                          {line.otherCurrency ? <small>not in the total</small> : null}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          {summary.notValued.length ? (
            <section className="lf-estate-area is-missing" aria-labelledby="estate-missing">
              <header><h2 id="estate-missing">No value yet</h2><span>{summary.notValued.length}</span></header>
              <p className="lf-estate-hint">Adding even a rough value helps this summary, and helps your family understand the estate.</p>
              <ul>
                {summary.notValued.map((item) => (
                  <li key={item.id}><Link href={item.href}><span className="lf-estate-what"><strong>{item.title}</strong><small>{AREA_HEADINGS[item.area]}</small></span><span className="lf-estate-value"><small>Add a value</small></span></Link></li>
                ))}
              </ul>
            </section>
          ) : null}

          <p className="lf-estate-small">This is an estimate from the values you&apos;ve entered. It isn&apos;t a valuation, or financial or tax advice. Account and policy numbers are never included in the downloads.</p>
        </>
      )}
    </section>
  );
}
