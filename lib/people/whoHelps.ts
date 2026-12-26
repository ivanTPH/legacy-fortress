/**
 * Who helps you (owner, 26 Dec 2026): a short summary of People & access for Home and the menu badge.
 * Counts only; names stay in People & access.
 */
import { roleGroupOf, type RoleGroupKey } from "../contacts/peopleGroups.ts";

export type WhoHelpsPerson = { id: string; name: string; role: string | null; relationship: string | null; isNominee?: boolean; isAttorney?: boolean };

export function summariseWhoHelps(people: WhoHelpsPerson[]) {
  const counts: Record<RoleGroupKey, number> = { legal: 0, loved_ones: 0, professionals: 0 };
  for (const person of people) counts[roleGroupOf({ contact_role: person.role, relationship: person.relationship }, { isNominee: Boolean(person.isNominee), isAttorney: Boolean(person.isAttorney) })] += 1;
  return counts;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function whoHelpsLine(counts: Record<RoleGroupKey, number>) {
  const parts = [
    counts.legal ? plural(counts.legal, "executor or attorney", "executors and attorneys") : "",
    counts.loved_ones ? plural(counts.loved_ones, "loved one", "loved ones") : "",
    counts.professionals ? plural(counts.professionals, "professional", "professionals") : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Nobody added yet";
}

export function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase() || "?";
}
