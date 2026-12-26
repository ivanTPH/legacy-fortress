"use client";

import Link from "next/link";
import Icon from "../ui/Icon";
import { grantIsOpen } from "../../lib/vaultAccess/vaultAccess";
import { usePeopleSummary } from "./usePeopleSummary";

/**
 * On a record (owner, 26 Dec 2026): who can see it now, and who is nominated for the whole Vault after a death,
 * with a way into People & access. Read only: sharing is changed in People & access.
 */
export function sharedWithFor(snapshot: NonNullable<ReturnType<typeof usePeopleSummary>>["snapshot"], itemId: string) {
  const nameOf = new Map(snapshot.people.map((p) => [p.id, p.name]));
  const now = [...new Set(snapshot.grants.filter((g) => grantIsOpen(g) && (g.assetIds.includes(itemId) || g.recordIds.includes(itemId)) && g.personId).map((g) => g.personId as string))];
  const later = [...new Set(snapshot.nominations.filter((n) => n.status === "active" && n.scope === "whole_vault").map((n) => n.personId))].filter((id) => !now.includes(id));
  return { now: now.map((id) => ({ id, name: nameOf.get(id) ?? "Someone" })), later: later.map((id) => ({ id, name: nameOf.get(id) ?? "Someone" })) };
}

export default function SharedWithLine({ ownerId, itemId }: { ownerId: string; itemId: string }) {
  const summary = usePeopleSummary(ownerId);
  if (!summary) return null;
  const { now, later } = sharedWithFor(summary.snapshot, itemId);
  const first = now[0] ?? later[0];
  return (
    <Link className="lf-shared-with" href={first ? `/people-access?view=people&contact=${encodeURIComponent(first.id)}` : "/people-access"}>
      <Icon name="group" size={18} />
      <span>
        <small>Shared with</small>
        <strong>{now.length ? now.map((p) => p.name).join(", ") : "Nobody now"}{later.length ? <> · <span className="lf-shared-with-later">after your death: {later.map((p) => p.name).join(", ")}</span></> : null}</strong>
      </span>
      <span className="lf-shared-with-manage">Manage</span>
    </Link>
  );
}
