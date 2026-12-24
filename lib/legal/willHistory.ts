/**
 * Wills over time (owner, 24 Dec 2026). A new Will that replaces the current one doesn't delete it: the old one is
 * marked replaced (kept, date-ordered, folded under "Earlier Wills", clearly not current). An extra Will (for example
 * for property abroad) sits beside the current one. A change to a Will is a codicil attached to it.
 */
export type WillRow = { id: string; created_at?: string | null; updated_at?: string | null; metadata?: Record<string, unknown> | null };
export type WillIntent = "replace" | "extra" | "change";

export const WILL_INTENTS: Array<{ value: WillIntent; title: string; help: string }> = [
  { value: "replace", title: "A new Will that replaces my current one", help: "Your current Will moves to Earlier Wills, marked as replaced. Nothing is deleted." },
  { value: "extra", title: "An extra Will", help: "For example a separate Will for property abroad. Both stay current." },
  { value: "change", title: "A change to my existing Will", help: "A codicil. It's attached to the Will it changes, with its date." },
];

export const isReplacedWill = (row: WillRow) => String(row.metadata?.will_status ?? "") === "replaced";

const dateOf = (row: WillRow) => String(row.metadata?.will_signed_on ?? row.created_at ?? "");

/** Current Wills first (newest first); earlier ones in date order, newest first, each with when it was replaced. */
export function splitWills<T extends WillRow>(rows: T[]) {
  const byDate = (a: T, b: T) => dateOf(b).localeCompare(dateOf(a));
  return {
    current: rows.filter((row) => !isReplacedWill(row)).sort(byDate),
    earlier: rows.filter(isReplacedWill).sort(byDate),
  };
}

/** The metadata that marks a Will as replaced by a newer one. */
export function replacedMetadata(replacedBy: string, on = new Date()) {
  const day = `${on.getFullYear()}-${String(on.getMonth() + 1).padStart(2, "0")}-${String(on.getDate()).padStart(2, "0")}`;
  return { will_status: "replaced", replaced_on: day, replaced_by: replacedBy };
}

/** Undo: back to current (if it was replaced by mistake). */
export const currentMetadata = () => ({ will_status: "current", replaced_on: null, replaced_by: null });
