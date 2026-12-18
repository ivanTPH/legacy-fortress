"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminNote } from "@/components/admin/AdminPrimitives";

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>;
type Status = { lapsed?: { locked: number; paused: number; closingSoon: number; dueToClose: number } | null };

/**
 * Stopped payments (12 Dec 2026): counts only. The "free plan ends" notice (8 Dec 2026) was retired on 18 Dec 2026:
 * direct customers keep a free plan of 10 records and invitations in total; partner-link customers are paid.
 */
export default function AdminPlanNotice({ authFetch }: { authFetch: AuthFetch }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const response = await authFetch("/api/internal/admin/plan-notice");
    const json = await response.json().catch(() => ({}));
    if (json?.ok) setStatus(json as Status); else setMessage(json?.message ?? "The counts couldn’t be loaded.");
  }, [authFetch]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="lf-admin-plan-notice">
      <AdminNote>Free plan: 10 records and invitations in total for direct customers (executors and attorneys don’t count). Customers who came by a partner’s link start on Premium. Helping with someone else’s vault is always free.</AdminNote>
      {message ? <p role="status" className="lf-admin-offer-message">{message}</p> : null}
      {status?.lapsed ? <>
        <h2 className="lf-admin-plan-notice-title">Paid vaults where payment stopped</h2>
        <p className="lf-admin-muted">Locked from the day Premium ends; paused 30 days later; closed 15 months after Premium ended unless someone pays, reports a death or shows a power of attorney. Vaults where a death is being handled aren’t counted. A person confirms every closure.</p>
        <dl className="lf-admin-plan-notice-counts">
          <div><dt>Locked (first 30 days)</dt><dd>{status.lapsed.locked}</dd></div>
          <div><dt>Paused</dt><dd>{status.lapsed.paused}</dd></div>
          <div><dt>Closing within 90 days</dt><dd>{status.lapsed.closingSoon}</dd></div>
          <div><dt>Due to close</dt><dd>{status.lapsed.dueToClose}</dd></div>
        </dl>
      </> : status ? <p className="lf-admin-muted">No paid vaults have stopped paying.</p> : null}
    </div>
  );
}
