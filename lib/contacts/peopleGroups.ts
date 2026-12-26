/**
 * People in four groups (owner, 30 Nov 2026). Every person sits in at least one:
 *
 *   Access now        – sees records you have chosen to share today (adviser, family helping you).
 *   If I can't manage – your attorneys. Nothing is shared unless they show you can't manage and the review team
 *                       approves it; then view only, within the areas you chose.
 *   After I die       – your nominees. Nothing now; view only once your death is confirmed.
 *   Linked only       – named on your records (executors, beneficiaries, family). They can't see anything.
 *
 * Someone can be in more than one group (an attorney who is also your nominee). Grouping never grants access:
 * it only reads what is already saved.
 *
 * Who gets a link (an invitation to sign in): people in the first three groups, executors and advisers. Giving
 * someone access now (Share) can still invite them, because that is choosing "Access now" for them. Anyone named only
 * on your Will or other records does not: your executor tells them (owner, 30 Nov 2026).
 */
export type PeopleGroupKey = "access_now" | "attorney" | "after_death" | "linked_only";

export const PEOPLE_GROUPS: ReadonlyArray<{ key: PeopleGroupKey; label: string; description: string }> = [
  { key: "access_now", label: "Access now", description: "Can see the records you've shared with them today." },
  { key: "attorney", label: "If I can't manage", description: "Your attorneys. Nothing is shared unless they show you can't manage and our team approves it. Then view only." },
  { key: "after_death", label: "After I die", description: "Nothing now. View only, once your death is confirmed." },
  { key: "linked_only", label: "Linked only", description: "Named on your records. They can't see anything. Executors get a link; your executor tells everyone else." },
];

export type PeopleGroupFacts = {
  /** Records chosen for them today (shared now). */
  sharedRecordCount: number;
  /** Has a power of attorney recorded that isn't withdrawn, rejected or ended, or is recorded as your attorney. */
  isAttorney: boolean;
  /** Has an active nomination for after your death. */
  isNominee: boolean;
};

export type PersonRoleTerms = {
  contact_role?: string | null;
  relationship?: string | null;
  linked_context?: Array<{ role?: string | null; label?: string | null }> | null;
};

function terms(person: PersonRoleTerms) {
  return [person.contact_role, person.relationship, ...(person.linked_context ?? []).flatMap((item) => [item.role, item.label])]
    .map((value) => String(value ?? "").toLowerCase().replace(/[_-]+/g, " "))
    .join(" ");
}

/** Executor or replacement executor, from their role or a record they're named on. */
export function isExecutor(person: PersonRoleTerms) {
  return /\bexecutor\b/.test(terms(person));
}

/** Professional adviser (solicitor, accountant, financial adviser): they're who "Access now" is for. */
export function isAdviser(person: PersonRoleTerms) {
  return /\b(professional advisor|advisor|adviser|accountant|financial advisor|lawyer|solicitor)\b/.test(terms(person));
}

/** Joint owner or account holder: they can be sent a copy of the joint record (2 Dec 2026). */
export function isJointHolder(person: PersonRoleTerms) {
  return /\bjoint (owner|holder|account holder|borrower)\b/.test(terms(person));
}

export function isAttorneyRole(person: PersonRoleTerms) {
  return /\b(power of attorney|attorney)\b/.test(terms(person));
}

export function peopleGroupsOf(person: PersonRoleTerms, facts: PeopleGroupFacts): PeopleGroupKey[] {
  const groups: PeopleGroupKey[] = [];
  if (facts.sharedRecordCount > 0) groups.push("access_now");
  if (facts.isAttorney || isAttorneyRole(person)) groups.push("attorney");
  if (facts.isNominee) groups.push("after_death");
  if (!groups.length) groups.push("linked_only");
  return groups;
}

/** Whether this person should ever be sent a link to sign in. */
export function mayReceiveLink(person: PersonRoleTerms, facts: PeopleGroupFacts) {
  return isExecutor(person) || isAdviser(person) || isJointHolder(person) || peopleGroupsOf(person, facts).some((group) => group !== "linked_only");
}

export const NAMED_ONLY_EXPLANATION = "Named on your records only. They don't get a link and can't see anything; your executor tells them.";

/**
 * People & access is grouped by how someone helps (owner, 26 Dec 2026): executors and attorneys (legal roles),
 * loved ones, and professionals. What each person can see is shown on their row, not by the group.
 */
export type RoleGroupKey = "legal" | "loved_ones" | "professionals";
export const ROLE_GROUPS: ReadonlyArray<{ key: RoleGroupKey; label: string; description: string }> = [
  { key: "legal", label: "Executors & attorneys", description: "See your Vault only when the time comes: executors after your death, attorneys if you can't manage." },
  { key: "loved_ones", label: "Loved ones", description: "See only what you've ticked for them." },
  { key: "professionals", label: "Professionals", description: "Solicitors, accountants and advisers, for the areas you choose." },
];

export function roleGroupOf(person: PersonRoleTerms, facts?: Pick<PeopleGroupFacts, "isAttorney" | "isNominee">): RoleGroupKey {
  if (isExecutor(person) || isAttorneyRole(person) || /\btrustee\b/.test(terms(person)) || facts?.isAttorney) return "legal";
  if (isAdviser(person)) return "professionals";
  return "loved_ones";
}
