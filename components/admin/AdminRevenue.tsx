"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminNote } from "@/components/admin/AdminPrimitives";
import { buildCsv, downloadFile } from "@/lib/vault/spreadsheet";

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;
type Plans = Record<"paying" | "trial" | "partner_seat" | "complimentary" | "locked" | "paused" | "free", number>;
type Channel = {
  key: string; name: string; plans: Plans; accounts: number; payments: number; payingCustomers: number;
  grossPence: number; netPence: number; refused: number; refunds: number; refundedGrossPence: number;
  netAfterRefundsPence: number; rebatePence: number; explanation: string;
};
type Report = { month: string; payoutDate: string; channels: Channel[]; totals: Omit<Channel, "key" | "name" | "explanation">; tiersNote: string };

const pounds = (pence: number) => `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
const monthLabel = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Europe/London" });
const thisMonth = () => new Date().toISOString().slice(0, 7);

/**
 * Plans, revenue and partner rebates by month (owner, 18 Dec 2026). Rebates are on what was actually collected
 * after VAT and refunds; refused payments and paused vaults are explained, not hidden. Counts and money only.
 */
export default function AdminRevenue({ authFetch }: { authFetch: AuthFetch }) {
  const [month, setMonth] = useState(thisMonth());
  const [report, setReport] = useState<Report | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (value: string) => {
    setMessage("");
    const response = await authFetch(`/api/internal/admin/revenue?month=${encodeURIComponent(value)}`);
    const json = await response.json().catch(() => ({}));
    if (json?.ok) setReport(json as Report); else { setReport(null); setMessage(json?.message ?? "The report couldn’t be loaded."); }
  }, [authFetch]);
  useEffect(() => { void load(month); }, [load, month]);

  const download = async () => {
    setBusy(true);
    const response = await authFetch(`/api/internal/admin/revenue?month=${encodeURIComponent(month)}&accounts=1`);
    const json = await response.json().catch(() => ({}));
    setBusy(false);
    if (!json?.ok) { setMessage(json?.message ?? "The download couldn’t be made."); return; }
    const rows = (json.accounts ?? []) as Array<{ email: string; belongsTo: string; plan: string; paid: string; afterVatAndRefunds: string; refunded: string; refused: number }>;
    const csv = buildCsv([
      ["Account", "Belongs to", "Plan now", "Paid this month (inc. VAT)", "After VAT and refunds", "Refunded", "Refused payments"],
      ...rows.map((row) => [row.email, row.belongsTo, row.plan, row.paid, row.afterVatAndRefunds, row.refunded, row.refused]),
    ]);
    downloadFile(csv, `legacy-fortress-revenue-${month}.csv`, "text/csv;charset=utf-8");
  };

  const partners = report?.channels.filter((row) => row.key !== "direct") ?? [];
  return (
    <div className="lf-admin-plan-notice lf-admin-revenue">
      <AdminNote>Rebates are worked out on what was actually collected in the month, after VAT and refunds. Refused payments and paused vaults reduce them and are explained below. Partners are paid 30 days after the month ends. Plan counts are as they stand today.</AdminNote>
      <label className="lf-admin-offer-field">Month<input type="month" value={month} max={thisMonth()} onChange={(event) => event.target.value && setMonth(event.target.value)} /></label>
      {message ? <p role="status" className="lf-admin-offer-message">{message}</p> : null}
      {report ? <>
        <dl className="lf-admin-plan-notice-counts">
          <div><dt>Accounts</dt><dd>{report.totals.accounts.toLocaleString("en-GB")}</dd></div>
          <div><dt>Premium, paying</dt><dd>{report.totals.plans.paying.toLocaleString("en-GB")}</dd></div>
          <div><dt>Payments collected</dt><dd>{report.totals.payments.toLocaleString("en-GB")}</dd></div>
          <div><dt>Refused</dt><dd>{report.totals.refused.toLocaleString("en-GB")}</dd></div>
          <div><dt>Locked or paused</dt><dd>{(report.totals.plans.locked + report.totals.plans.paused).toLocaleString("en-GB")}</dd></div>
          <div><dt>Collected (inc. VAT)</dt><dd>{pounds(report.totals.grossPence)}</dd></div>
          <div><dt>After VAT and refunds</dt><dd>{pounds(report.totals.netAfterRefundsPence)}</dd></div>
          <div><dt>Partner rebates due {day(report.payoutDate)}</dt><dd>{pounds(report.totals.rebatePence)}</dd></div>
        </dl>

        <h2 className="lf-admin-plan-notice-title">{monthLabel(report.month)}, by who the customer belongs to</h2>
        <ul className="lf-admin-revenue-list">
          {report.channels.map((row) => <li key={row.key}><strong>{row.name}</strong><p>{row.explanation}</p></li>)}
        </ul>

        <section className="lf-pb-report" aria-label="Partner rebates">
          <h2 className="lf-admin-plan-notice-title">Partner rebates</h2>
          {partners.length ? <table>
            <thead><tr><th>Partner</th><th>Accounts</th><th>Paying customers</th><th>Collected</th><th>Refused</th><th>Refunded</th><th>After VAT and refunds</th><th>Rebate</th></tr></thead>
            <tbody>{partners.map((row) => <tr key={row.key}><td>{row.name}</td><td>{row.accounts}</td><td>{row.payingCustomers}</td><td>{pounds(row.grossPence)}</td><td>{row.refused}</td><td>{pounds(row.refundedGrossPence)}</td><td>{pounds(row.netAfterRefundsPence)}</td><td>{pounds(row.rebatePence)}</td></tr>)}</tbody>
          </table> : <p className="lf-admin-muted">No partner customers in this month.</p>}
          <p className="lf-admin-muted">{report.tiersNote} Payable on {day(report.payoutDate)}.</p>
        </section>

        <div className="lf-admin-offer-actions"><button type="button" className="lf-secondary-btn" disabled={busy} onClick={() => void download()}>{busy ? "Preparing…" : "Download by account (CSV)"}</button></div>
        <p className="lf-admin-muted">The download lists each account that paid, was refused or was refunded this month, with who it belongs to. It is recorded in the audit log.</p>
      </> : null}
    </div>
  );
}
