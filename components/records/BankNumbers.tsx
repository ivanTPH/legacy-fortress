"use client";

import { useEffect, useState } from "react";
import Icon from "../ui/Icon";
import { maskAllButLast } from "../ui/MaskedField";

/**
 * Account number and sort code behind one "Show" button (owner, 9 Dec 2026), hidden again after 30 seconds.
 * Each number keeps its own copy button, since they are usually pasted separately.
 */
export default function BankNumbers({ accountNumber, sortCode }: { accountNumber: string; sortCode: string }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(false), 30_000);
    return () => window.clearTimeout(timer);
  }, [shown]);
  const sort = sortCode.replace(/\D/g, "");
  const sortPretty = sort.length === 6 ? `${sort.slice(0, 2)}-${sort.slice(2, 4)}-${sort.slice(4)}` : sortCode;
  const copy = async (label: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(label); window.setTimeout(() => setCopied(""), 2000); } catch { setCopied(""); }
  };
  if (!accountNumber && !sortCode) return <p className="lf-bank-numbers-empty">No account number or sort code saved yet.</p>;
  return (
    <div className="lf-bank-numbers">
      <div className="lf-bank-numbers-head">
        <span>Account number and sort code</span>
        <button type="button" className="lf-bank-numbers-toggle" aria-pressed={shown} onClick={() => setShown(!shown)}>
          <Icon name={shown ? "visibility_off" : "visibility"} size={20} /> {shown ? "Hide" : "Show"}
        </button>
      </div>
      {[["Account number", accountNumber, accountNumber], ["Sort code", sortPretty, sortCode]].map(([label, pretty, raw]) => raw ? (
        <div key={label} className="lf-bank-numbers-row">
          <span><small>{label}</small><strong aria-live="polite">{shown ? pretty : maskAllButLast(raw)}</strong></span>
          <button type="button" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copy(label, raw.replace(/\s|-/g, ""))}><Icon name={copied === label ? "check" : "content_copy"} size={20} /></button>
        </div>
      ) : null)}
      {copied ? <p className="lf-bank-numbers-copied" role="status">{copied} copied</p> : null}
    </div>
  );
}
