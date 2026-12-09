/**
 * Asset tiles (owner, 9 Dec 2026): starred (pinned) accounts first, then the owner's own order, then newest.
 * Pure helpers; the order is saved in the owner's vault preferences, never on the records themselves.
 */
export function orderTiles<T extends { id: string }>(rows: T[], order: string[] = [], pinned: string[] = []): T[] {
  const position = new Map(order.map((id, index) => [id, index]));
  const pin = new Set(pinned);
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const pa = pin.has(a.row.id) ? 0 : 1;
      const pb = pin.has(b.row.id) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const oa = position.get(a.row.id) ?? Number.MAX_SAFE_INTEGER;
      const ob = position.get(b.row.id) ?? Number.MAX_SAFE_INTEGER;
      if (oa !== ob) return oa - ob;
      return a.index - b.index;
    })
    .map((item) => item.row);
}

/** Moves one id to a new index in the list as currently shown; returns the full new order. */
export function moveTile(shownIds: string[], id: string, toIndex: number): string[] {
  const from = shownIds.indexOf(id);
  if (from < 0) return shownIds;
  const target = Math.max(0, Math.min(shownIds.length - 1, toIndex));
  const next = shownIds.filter((item) => item !== id);
  next.splice(target, 0, id);
  return next;
}

export function togglePin(pinned: string[], id: string): string[] {
  return pinned.includes(id) ? pinned.filter((item) => item !== id) : [id, ...pinned];
}

/** "•••• 9542" from a stored account number; nothing when there isn't one. */
export function lastFour(value: unknown): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : "";
}
