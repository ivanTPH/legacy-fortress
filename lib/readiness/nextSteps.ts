import { NOT_POSSESSIONS_CATEGORIES } from "../vault/areas.ts";
import { assetMatchesLegalCategory } from "../legalCategories.ts";
import { getAssetsForBucket, type DashboardAssetRow } from "../dashboard/summary.ts";
import { buildGuidanceItems, PROMPT_POLICY, type GuidanceEvidence, type GuidanceItem } from "./guidance.ts";
import type { VaultPreferences } from "../vaultPreferences.ts";
import { expiryOf, identityDocumentLabel, identityDocumentStatuses } from "../records/identityDocuments.ts";
import { buildEstateSummary, formatMoney } from "../vault/estateSummary.ts";
import { buildIhtCheck, ihtSuggestion } from "../vault/ihtCheck.ts";
import { cardTypeLabel, cleanExpiry, resolveCardType } from "../vault/cards.ts";

/**
 * Next steps (owner decision 4 Nov 2026): ONE rule for the Inbox (formerly To do and the bell) and the summary email.
 * Built from what is actually in the Vault, so it never asks for something already there, and progresses
 * one step at a time (e.g. Will → people it names → invited → accepted → chosen to receive the Vault).
 *
 * Every step has two wordings: `title` for inside the app (may name people; the app is private to the
 * owner) and `emailTitle` for email (never names, records or values).
 */
export type VaultFactRow = DashboardAssetRow & {
  id: string;
  kind: "asset" | "record";
  title?: string | null;
  metadata_json?: Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type VaultFacts = {
  rows: VaultFactRow[];                    // active assets and older records
  willDocumentCount: number;               // documents that are Wills but aren't on a Will record
  contacts: Array<{ id: string; name: string; role: string | null; linkedUserId: string | null }>;
  invitations: Array<{ contactId: string | null; status: string; sentAt: string | null }>;
  links: Array<{ recordId: string; personId: string; role: string }>;
  suggestions: Array<{ recordId: string; name: string; role: string | null; status: string; matchPersonId: string | null }>;
  nominations: Array<{ personId: string; status: string }>;
  /** billing_profiles.plan_source: "partner_ended" after a partner licence ends (18 Nov 2026). */
  planSource?: string | null;
  /** Replies to the person's Help messages they haven't opened yet (20 Nov 2026). */
  unreadHelpReplies?: number;
};

export type NextStep = GuidanceItem & {
  /** Wording for email: general, never personal. */
  emailTitle: string;
  /** Wording for the "Not relevant" button where something friendlier fits ("I don't have one"). */
  dismissLabel?: string;
};

const EXECUTOR_ROLES = /executor|executrix/i;
const ATTORNEY_ROLES = /attorney/i;
const STALE_INVITE_DAYS = 14;
const YEAR = 365.25 * 86400000;
/** Owner decision 5 Nov 2026: check the Will every 3 years, counted from the date it was signed. */
export const WILL_CHECK_YEARS = 3;

/**
 * Owner decision 10 Nov 2026: the Will and Power of Attorney come later, once the Vault is established with
 * everyday things (bank and savings accounts, pensions, property). Until then those two prompts wait.
 */
export const ESTABLISHED_RECORD_COUNT = 3;
export const ESTABLISHED_GATED_PROMPTS = new Set(["will", "capacity_arrangements"]);

export function vaultEstablished(facts: VaultFacts) {
  const rows = activeRows(facts);
  return getAssetsForBucket(rows, "finance").length + getAssetsForBucket(rows, "property").length >= ESTABLISHED_RECORD_COUNT;
}

/** The Will's signing date when the owner has confirmed one; otherwise when it was added or last changed. */
function willDateOf(row: VaultFactRow) {
  const signed = Date.parse(String(row.metadata_json?.will_signed_on ?? ""));
  if (Number.isFinite(signed)) return { time: signed, signed: true };
  const added = Date.parse(String(row.updated_at ?? row.created_at ?? ""));
  return Number.isFinite(added) ? { time: added, signed: false } : null;
}

/** The general (email) wording for every built-in prompt. */
const EMAIL_TITLES: Record<string, string> = {
  will: "Add your Will, if you have one",
  capacity_arrangements: "Think about who could help if you couldn't manage things yourself",
  people_i_trust: "Add the people you trust",
  digital_life: "Add your important online accounts",
  personal_possessions: "Record any possessions that matter to you",
  wishes: "Record your wishes",
  financial_administration: "Add your bank accounts and regular commitments",
  executor_after_will: "Add the executors named in your Will",
  attorney_after_capacity: "Add the people named in your Power of Attorney",
};

function activeRows(facts: VaultFacts) {
  return facts.rows.filter((row) => row.deleted_at == null && row.archived_at == null && row.status !== "archived");
}

function text(value: unknown) {
  return String(value ?? "").toLowerCase();
}

/** The counts the built-in prompts use, from the same classifiers the Legal and Dashboard pages use. */
export function evidenceFromFacts(facts: VaultFacts): GuidanceEvidence {
  const rows = activeRows(facts);
  const executorRows = rows.filter((row) => /executor/.test(`${text(row.category_key)} ${text(row.metadata_json?.executor_type)}`));
  const executorContacts = facts.contacts.filter((contact) => EXECUTOR_ROLES.test(contact.role ?? ""));
  const executorLinks = facts.links.filter((link) => EXECUTOR_ROLES.test(link.role));
  return {
    willCount: rows.filter((row) => assetMatchesLegalCategory(row, "wills")).length + facts.willDocumentCount,
    powerOfAttorneyCount: rows.filter((row) => assetMatchesLegalCategory(row, "power-of-attorney")).length,
    trustedPeopleCount: facts.contacts.length,
    executorCount: executorRows.length + executorContacts.length + executorLinks.length,
    digitalRecordCount: getAssetsForBucket(rows, "digital").length,
    possessionCount: rows.filter((row) => text(row.section_key) === "personal" && !NOT_POSSESSIONS_CATEGORIES.has(text(row.category_key))).length,
    wishesCount: rows.filter((row) => /wish|funeral|instruction/.test(`${text(row.section_key)} ${text(row.category_key)} ${text(row.title)}`)).length,
    financeRecordCount: getAssetsForBucket(rows, "finance").length,
  };
}

function names(list: string[]) {
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

type PersonStage = "suggested" | "added" | "invited" | "invited_stale" | "accepted" | "nominated";

/** Where each person named on a Will or Power of Attorney is in the journey. */
export function namedPeople(facts: VaultFacts, kind: "will" | "poa", now = new Date()) {
  const rows = activeRows(facts).filter((row) => assetMatchesLegalCategory(row, kind === "will" ? "wills" : "power-of-attorney"));
  const recordIds = new Set(rows.map((row) => row.id));
  const roleTest = kind === "will" ? EXECUTOR_ROLES : ATTORNEY_ROLES;
  const people = new Map<string, { key: string; name: string; contactId: string | null; stage: PersonStage }>();
  for (const suggestion of facts.suggestions) {
    if (!recordIds.has(suggestion.recordId) || suggestion.status !== "pending" || !roleTest.test(suggestion.role ?? "")) continue;
    const key = suggestion.matchPersonId ?? `name:${suggestion.name.toLowerCase()}`;
    if (!people.has(key)) people.set(key, { key, name: suggestion.name, contactId: suggestion.matchPersonId, stage: "suggested" });
  }
  const contactById = new Map(facts.contacts.map((contact) => [contact.id, contact]));
  const linkedIds = new Set<string>();
  for (const link of facts.links) if (recordIds.has(link.recordId) && roleTest.test(link.role)) linkedIds.add(link.personId);
  // Executors recorded as people (role on the contact) count too when a Will is recorded.
  if (rows.length) for (const contact of facts.contacts) if (roleTest.test(contact.role ?? "")) linkedIds.add(contact.id);
  for (const personId of linkedIds) {
    const contact = contactById.get(personId);
    if (!contact) continue;
    const invites = facts.invitations.filter((invite) => invite.contactId === personId);
    const nominated = facts.nominations.some((nomination) => nomination.personId === personId && nomination.status === "active");
    const accepted = Boolean(contact.linkedUserId) || invites.some((invite) => invite.status === "accepted");
    const pending = invites.find((invite) => invite.status === "pending");
    const stale = pending?.sentAt ? now.getTime() - Date.parse(pending.sentAt) > STALE_INVITE_DAYS * 86400000 : false;
    const stage: PersonStage = nominated ? "nominated" : accepted ? "accepted" : pending ? (stale ? "invited_stale" : "invited") : "added";
    people.set(personId, { key: personId, name: contact.name, contactId: personId, stage });
  }
  return { hasDocument: rows.length > 0, people: [...people.values()] };
}

function step(input: Omit<NextStep, "state" | "snoozedUntil" | "category"> & { category?: string }): NextStep {
  return { category: input.category ?? "People", state: "missing", snoozedUntil: null, ...input };
}

/** One person: their own page in People (Send invitation is there). Several: People filtered to the role. */
function peopleHref(list: Array<{ contactId: string | null }>, label: "executor" | "attorney") {
  if (list.length === 1 && list[0].contactId) return `/contacts?contact=${encodeURIComponent(list[0].contactId)}`;
  return label === "executor" ? "/contacts?group=executors" : "/people-access";
}

/** Will and Power of Attorney journeys: review → add → invite → accepted → choose what they receive. */
function peopleSteps(facts: VaultFacts, now: Date): NextStep[] {
  const steps: NextStep[] = [];
  const will = namedPeople(facts, "will", now);
  const poa = namedPeople(facts, "poa", now);
  const journey = (list: typeof will.people, label: "executor" | "attorney", docName: string, href: string) => {
    const plural = `${label}s`;
    const suggested = list.filter((person) => person.stage === "suggested");
    if (suggested.length) steps.push(step({
      key: `review_${label}s` as const, priority: "high",
      title: `Your ${docName} names ${names(suggested.map((person) => person.name))} as ${suggested.length === 1 ? `an ${label}` : plural}. Check and add them.`,
      emailTitle: `Check the ${plural} found in your ${docName}`,
      description: "We found these names when reading your document. Nothing is shared until you choose to.",
      actionLabel: "Review", href,
    }));
    const toInvite = list.filter((person) => person.stage === "added");
    if (toInvite.length) steps.push(step({
      key: `invite_${label}s` as const, priority: "high",
      title: `Invite ${names(toInvite.map((person) => person.name))}, your ${toInvite.length === 1 ? label : plural}, to connect`,
      emailTitle: `Invite your ${plural} to connect`,
      description: "Connecting doesn't show them anything. It means they're ready if they're ever needed.",
      // Owner report 18 Nov 2026: open the person (with Send invitation), not the whole People list.
      actionLabel: "Invite", href: peopleHref(toInvite, label),
    }));
    const stale = list.filter((person) => person.stage === "invited_stale");
    if (stale.length) steps.push(step({
      key: `remind_${label}s` as const, priority: "medium",
      title: `${names(stale.map((person) => person.name))} ${stale.length === 1 ? "hasn't" : "haven't"} accepted your invitation yet`,
      emailTitle: `An ${label} hasn't accepted your invitation yet`,
      description: "You can send the invitation again, or check the email address is right.",
      actionLabel: "Send again", href: peopleHref(stale, label),
    }));
    if (label === "executor") {
      const toNominate = list.filter((person) => person.stage === "accepted");
      if (toNominate.length) steps.push(step({
        key: "nominate_executors", priority: "medium",
        title: `Choose what ${names(toNominate.map((person) => person.name))} should receive after your death`,
        emailTitle: "Choose what your executors receive after your death",
        description: "Nominate them for later. Nothing opens until after your death, and only after checks.",
        actionLabel: "Choose", href: "/people-access?view=after",
      }));
    }
  };
  journey(will.people, "executor", "Will", "/legal/wills");
  journey(poa.people, "attorney", "Power of Attorney", "/legal/power-of-attorney");
  return steps;
}

/** Things most households have, suggested only next to related records, each with "I don't have one". */
function typeSteps(facts: VaultFacts): NextStep[] {
  const rows = activeRows(facts);
  const finance = getAssetsForBucket(rows, "finance");
  const has = (category: string) => finance.some((row) => text(row.category_key) === category);
  const bankTypes = finance.filter((row) => text(row.category_key) === "bank").map((row) => text(row.metadata_json?.bank_account_type ?? row.title));
  const steps: NextStep[] = [];
  if (finance.length && !has("pensions")) steps.push(step({
    key: "has_pension", category: "Finances", priority: "medium",
    title: "Do you have a pension? Most people have at least one, often from a job.",
    emailTitle: "Add your pensions, if you have any",
    description: "Workplace and personal pensions are among the hardest things for families to trace.",
    actionLabel: "Add a pension", href: "/finances/pensions?add=1", dismissLabel: "I don't have one",
  }));
  if (bankTypes.length && !bankTypes.some((type) => /sav|isa|deposit/.test(type)) && !has("investments")) steps.push(step({
    key: "has_savings", category: "Finances", priority: "low",
    title: "Do you have savings or an ISA as well as your current account?",
    emailTitle: "Add any savings accounts or ISAs",
    description: "Savings accounts and ISAs are often with a different bank from your current account.",
    actionLabel: "Add savings", href: "/finances/bank?add=1", dismissLabel: "I don't have any",
  }));
  if (finance.length && !has("insurance")) steps.push(step({
    key: "has_life_insurance", category: "Finances", priority: "low",
    title: "Do you have life insurance or other policies?",
    emailTitle: "Add any insurance policies",
    description: "Life cover, home and car policies help your family know who to contact.",
    actionLabel: "Add a policy", href: "/finances/insurance?add=1", dismissLabel: "I don't have any",
  }));
  return steps;
}

/**
 * The one list. Answers saved by the owner ("Not relevant", "Remind me later") apply to every step.
 * Ordered by priority (high, medium, low), keeping the usual order within each.
 */
/** Housekeeping once someone is set up: a yearly check-in, the 3-yearly Will check and expiring ID documents. */
function housekeepingSteps(facts: VaultFacts, now: Date): NextStep[] {
  const rows = activeRows(facts);
  const steps: NextStep[] = [];
  const times = rows.map((row) => Date.parse(String(row.created_at ?? ""))).filter(Number.isFinite);
  const firstRecord = times.length ? Math.min(...times) : null;
  if (firstRecord && now.getTime() - firstRecord > 365 * 86400000) steps.push(step({
    key: "annual_review", category: "Your Vault", priority: "medium",
    title: "It's been a year. Has anything changed?",
    emailTitle: "Take a moment to check your Vault is up to date",
    description: "A new account, a house move, a new policy or a change of executor? Two minutes now saves your family hours later.",
    actionLabel: "Review my Vault", href: "/dashboard", dismissLabel: "Nothing has changed",
  }));
  // Bank details, yearly (owner decision 17 Nov 2026): counted from the last time any bank account was added or edited.
  const banks = getAssetsForBucket(rows, "finance").filter((row) => text(row.category_key) === "bank");
  const bankTimes = banks.map((row) => Date.parse(String(row.updated_at ?? row.created_at ?? ""))).filter(Number.isFinite);
  if (bankTimes.length && now.getTime() - Math.max(...bankTimes) > 365 * 86400000) steps.push(step({
    key: "bank_details_current", category: "Finances", priority: "medium",
    title: banks.length === 1 ? "Are your bank account details still correct?" : `Are your ${banks.length} bank accounts still correct?`,
    emailTitle: "Check your bank details are still correct",
    description: "Accounts get closed, switched or renamed. If anything has changed, update it so your family isn't chasing an old account.",
    actionLabel: "Check my bank accounts", href: "/finances/bank", dismissLabel: "Yes, still correct",
  }));
  // The Will check counts from the Will's own date (read from the document and confirmed), every 3 years.
  const wills = rows.filter((row) => assetMatchesLegalCategory(row, "wills"));
  const willDates = wills.map((row) => willDateOf(row)).filter((value): value is { time: number; signed: boolean } => Boolean(value));
  const newestWill = willDates.sort((a, b) => b.time - a.time)[0];
  if (wills.length && newestWill && now.getTime() - newestWill.time > WILL_CHECK_YEARS * YEAR) {
    const years = Math.floor((now.getTime() - newestWill.time) / YEAR);
    const dated = new Date(newestWill.time).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    steps.push(step({
      key: "will_still_current", category: "Legal", priority: "medium",
      title: newestWill.signed
        ? `We noticed your Will is dated ${dated}, ${years} years ago. Has anything changed?`
        : "Is your Will still the current one? Has anything changed since you made it?",
      emailTitle: "Check your Will is still up to date",
      description: "A marriage, divorce, new child or grandchild, a house sale or a change of executor can all mean a Will needs updating. In England and Wales, getting married usually cancels an earlier Will. If you've made a new Will or a codicil, add it so your executors find the right one.",
      actionLabel: "Check my Will", href: "/legal/wills", dismissLabel: "It's still current",
    }));
  }
  // A marriage certificate dated after the Will: marriage usually revokes an earlier Will in England and Wales.
  const marriage = rows
    .filter((row) => text(row.category_key) === "identity-documents" && text(row.metadata_json?.identity_document_type) === "marriage_certificate")
    .map((row) => Date.parse(String(row.metadata_json?.identity_issue_date ?? "")))
    .filter(Number.isFinite)
    .sort((a, b) => b - a)[0];
  if (wills.length && newestWill?.signed && marriage && marriage > newestWill.time) steps.push(step({
    key: "will_after_marriage", category: "Legal", priority: "high",
    title: "Your marriage certificate is dated after your Will. Is your Will still valid?",
    emailTitle: "Check your Will after a marriage",
    description: "In England and Wales, marriage or civil partnership usually cancels a Will made before it, unless the Will says it was made with that marriage in mind. A solicitor can confirm.",
    actionLabel: "Check my Will", href: "/legal/wills", dismissLabel: "My Will allows for it",
  }));
  // Renewals (stage 4, 20 Nov 2026): an insurance policy renewing within 30 days (or lapsed in the last 30), and a
  // tenancy ending within 60 days. The step goes when the date is moved on; "Already sorted" quiets it for 45 days.
  const renewals = renewalsDue(rows, now);
  if (renewals.length) {
    const first = renewals[0];
    const when = new Date(first.time).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
    const more = renewals.length > 1 ? ` (and ${renewals.length - 1} more)` : "";
    const past = first.time < now.getTime();
    steps.push(step({
      key: "renewal_due", category: first.kind === "tenancy" ? "Property" : "Finances", priority: "medium",
      title: first.kind === "tenancy"
        ? `A tenancy ${past ? "ended" : "ends"} on ${when}${more}. Is it being renewed?`
        : `${first.label} ${past ? "was due to renew" : "renews"} on ${when}${more}. Check the price and cover.`,
      emailTitle: "Something in your Vault is due for renewal",
      description: first.kind === "tenancy"
        ? "Update the end date once it’s agreed, or note what happens next, so your family knows where things stand."
        : "Renewal is a good moment to compare quotes. When it’s renewed, update the renewal date so your family has the current policy.",
      actionLabel: first.kind === "tenancy" ? "Open the property" : "Open the policy", href: first.href, dismissLabel: "Already sorted",
    }));
  }
  // Identity documents: about 3 months before expiry, unless a newer one has been added.
  const identity = rows.filter((row) => text(row.category_key) === "identity-documents");
  const statuses = identityDocumentStatuses(identity, now);
  const due = identity
    .filter((row) => ["expiring", "expired"].includes(statuses.get(row.id) ?? ""))
    .sort((a, b) => String(expiryOf(a)).localeCompare(String(expiryOf(b))));
  if (due.length) {
    const first = due[0];
    const expiry = expiryOf(first) as string;
    const label = identityDocumentLabel(first);
    const when = new Date(`${expiry}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    const past = statuses.get(first.id) === "expired";
    steps.push(step({
      key: "id_document_expiry", category: "Legal", priority: "medium",
      title: `${due.length > 1 ? `${due.length} identity documents need renewing. ` : ""}Your ${label} ${past ? "expired" : "expires"} on ${when}. When you've renewed it, add the new one.`,
      emailTitle: "One of your identity documents needs renewing",
      description: "We'll keep the old one in your Vault and mark it as replaced once you add the new one.",
      actionLabel: "Add the new one", href: "/legal/identity-documents?add=1", dismissLabel: "I don't need to renew it",
    }));
  }
  const estate = buildEstateSummary(rows, { now });
  // Inheritance tax (owner, 17–18 Dec 2026): a suggestion, worded as a question, never a statement that tax is due.
  // The email wording says nothing about values or tax position.
  const iht = ihtSuggestion(buildIhtCheck(estate, { now }), (value) => formatMoney(value, estate.currency));
  if (iht) steps.push(step({
    key: "inheritance_tax_check", category: "Finances", priority: "low",
    title: iht,
    emailTitle: "A question about planning for your family",
    description: "Inheritance tax is usually 40% on the part of an estate above the tax-free allowances: £325,000, plus up to £175,000 if your home goes to children or grandchildren. Anything left to a husband, wife or civil partner is usually free of it. Your estate summary shows a rough check; a tax adviser can tell you where you stand.",
    actionLabel: "See the rough check", href: "/estate-summary#inheritance-tax", dismissLabel: "I've already looked into this",
  }));
  // Values over two years old (owner, 17 Dec 2026). Worded as a question: the owner knows best whether they've changed.
  const stale = estate.lines.filter((line) => line.stale && line.area !== "life_cover" && !line.id.endsWith(":mortgage"));
  if (stale.length) steps.push(step({
    key: "values_out_of_date", category: "Your Vault", priority: "low",
    title: stale.length === 1
      ? `The value of ${stale[0].title} was last updated over two years ago. Is it still about right?`
      : `${stale.length} values in your Vault were last updated over two years ago. Worth a quick look?`,
    emailTitle: "Some values in your Vault may be out of date",
    description: "Houses, savings and pensions change in value. A rough update keeps your estate summary close to the real picture.",
    actionLabel: "See my estate summary", href: "/estate-summary", dismissLabel: "They're still about right",
  }));
  // Cards expiring this month or next (17 Dec 2026): only the month and year are kept, never the card number.
  const expiring = cardsExpiring(rows, now);
  if (expiring.length) {
    const first = expiring[0];
    const more = expiring.length > 1 ? ` (and ${expiring.length - 1} more)` : "";
    steps.push(step({
      key: "card_expiry", category: "Finances", priority: "low",
      title: `${first.label} expires at the end of ${first.month}${more}. When the new one arrives, update the last four digits?`,
      emailTitle: "A card in your Vault is due to expire",
      description: "A replacement card usually has a new number. Keeping the last four digits current helps your family match it to statements.",
      actionLabel: "Open the card", href: first.href, dismissLabel: "Already updated",
    }));
  }
  return steps;
}

/** Cards whose expiry (MM/YY) is this month or next, soonest first. */
export function cardsExpiring(rows: VaultFactRow[], now = new Date()) {
  const thisMonth = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const due: Array<{ id: string; label: string; month: string; index: number; href: string }> = [];
  for (const row of rows) {
    const meta = (row.metadata_json ?? row.metadata ?? {}) as Record<string, unknown>;
    if (text(row.category_key) !== "cards") continue;
    const expiry = cleanExpiry(meta.card_expiry);
    if (!expiry) continue;
    const [mm, yy] = expiry.split("/").map(Number);
    const index = (2000 + yy) * 12 + (mm - 1);
    if (index < thisMonth || index > thisMonth + 1) continue;
    const kind = cardTypeLabel(resolveCardType({ category_key: row.category_key, metadata: meta }));
    const name = String(row.title ?? "").trim();
    const label = name ? `Your ${name} card`.replace(/ card card$/i, " card") : kind ? `Your ${kind.toLowerCase()}` : "A card";
    const month = new Date(Date.UTC(2000 + yy, mm - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    due.push({ id: row.id, label, month, index, href: `/finances/cards?${row.kind === "record" ? "record" : "asset"}=${encodeURIComponent(row.id)}` });
  }
  return due.sort((a, b) => a.index - b.index);
}

const RENEWAL_AHEAD_DAYS = { insurance: 30, tenancy: 60 } as const;
const RENEWAL_LAPSED_DAYS = 30;

/** Upcoming renewals, soonest first. Read only from the owner's own rows; never shown to anyone else. */
export function renewalsDue(rows: VaultFactRow[], now = new Date()) {
  const due: Array<{ id: string; kind: "insurance" | "tenancy"; label: string; time: number; href: string }> = [];
  for (const row of rows) {
    const meta = (row.metadata_json ?? {}) as Record<string, unknown>;
    const category = text(row.category_key);
    const isInsurance = category === "insurance";
    const isTenancy = !isInsurance && text(meta.occupancy_status) === "rental_property";
    const raw = isInsurance ? meta.renewal_date : isTenancy ? meta.tenancy_end_date : null;
    const time = Date.parse(`${String(raw ?? "").slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(time)) continue;
    const ahead = (time - now.getTime()) / 86400000;
    if (ahead > RENEWAL_AHEAD_DAYS[isInsurance ? "insurance" : "tenancy"] || ahead < -RENEWAL_LAPSED_DAYS) continue;
    const type = String(meta.policy_type ?? "").replace(/_/g, " ").trim().toLowerCase();
    const named = type && !/^(__other|other( insurance)?)$/.test(type) ? (/insurance|cover|protection/.test(type) ? type : `${type} insurance`) : "";
    const label = isInsurance ? (named ? `Your ${named}` : "An insurance policy") : "A tenancy";
    const base = isInsurance ? "/finances/insurance" : "/property";
    due.push({ id: row.id, kind: isInsurance ? "insurance" : "tenancy", label, time, href: `${base}?${row.kind === "asset" ? "asset" : "record"}=${encodeURIComponent(row.id)}` });
  }
  return due.sort((a, b) => a.time - b.time);
}

export type NextStepsPlan = {
  /** What to show now: calm and short (owner decision 5 Nov 2026). */
  steps: NextStep[];
  /** Everything that applies, for counts and a "show all" view. */
  all: NextStep[];
  /** "setting_up" until the critical things are answered and the Vault has some content; then "settled". */
  phase: "setting_up" | "settled";
};

/** While setting up: up to 3 at a time. Once settled: one gentle prompt at a time. */
export const VISIBLE_LIMIT = { setting_up: 3, settled: 1 } as const;

/**
 * The one plan. Answers saved by the owner follow each prompt's policy (lib/readiness/guidance.ts):
 * critical prompts come back a year after "Not now"; ordinary ones settle on "No"; housekeeping cycles.
 * Ordered by priority (high, medium, low), keeping the usual order within each.
 */
export function planNextSteps(
  facts: VaultFacts,
  preferences: Pick<VaultPreferences, "applicability" | "guidance"> = { applicability: {}, guidance: {} },
  now = new Date(),
): NextStepsPlan {
  const evidence = evidenceFromFacts(facts);
  const guidance = preferences.guidance ?? {};
  const people = peopleSteps(facts, now);
  const builtIn = buildGuidanceItems(evidence, preferences, now)
    // A specific executor or attorney step replaces the general one.
    .filter((item) => !(item.key === "executor_after_will" && people.some((entry) => String(entry.key).endsWith("_executors")))
      && !(item.key === "attorney_after_capacity" && people.some((entry) => String(entry.key).endsWith("_attorneys"))))
    // Will and Power of Attorney wait until the Vault is established (owner decision, 10 Nov 2026).
    .filter((item) => !(ESTABLISHED_GATED_PROMPTS.has(String(item.key)) && !vaultEstablished(facts)))
    .map((item) => ({ ...item, emailTitle: item.reasked ? "Have another look at something important" : EMAIL_TITLES[item.key] ?? "Take a look at your Vault" }));
  // Partner licence ended (owner decision 18 Nov 2026; 12 Dec 2026: the vault is paused 30 days later unless the member
  // starts Premium). Goes away when they start Premium.
  const partner: NextStep[] = facts.planSource === "partner_ended" ? [step({
    key: "partner_licence_ended", category: "Your plan", priority: "high",
    title: "Your organisation’s licence has ended",
    emailTitle: "Your organisation’s Legacy Fortress licence has ended",
    description: "Your Vault and everything in it are still yours, and nothing is deleted. It's locked until you start Premium, and paused 30 days after the licence ended if you haven't.",
    actionLabel: "Start Premium", href: "/account/billing?from=partner",
  })] : [];
  const helpReply: NextStep[] = (facts.unreadHelpReplies ?? 0) > 0 ? [step({
    key: "help_reply", category: "Help", priority: "high",
    title: facts.unreadHelpReplies === 1 ? "We’ve replied to your message" : `We’ve replied to your messages (${facts.unreadHelpReplies})`,
    emailTitle: "We’ve replied to your message",
    description: "Open Help to read our reply.",
    actionLabel: "Read the reply", href: "/help#messages",
  })] : [];
  const extra = [...partner, ...helpReply, ...people, ...typeSteps(facts), ...housekeepingSteps(facts, now)].filter((item) => {
    const decision = guidance[item.key];
    const policy = PROMPT_POLICY[item.key];
    if (decision?.snoozedUntil && Date.parse(decision.snoozedUntil) > now.getTime()) return false;
    // Ordinary "No" and "Already done" settle a step; critical "Not now" comes back after its year (snooze above).
    if (policy?.tier !== "critical" && policy?.tier !== "housekeeping" && (decision?.state === "not_relevant" || decision?.state === "needs_review")) return false;
    if (decision?.state === "recorded" || (policy?.tier === "critical" && decision?.state === "needs_review")) return false;
    return true;
  });
  const rank = { high: 0, medium: 1, low: 2 } as const;
  const tierRank = { critical: 0, housekeeping: 1, ordinary: 2 } as const;
  const all = [...builtIn, ...extra]
    .map((item): NextStep => ({ ...item, dismissLabel: (item as NextStep).dismissLabel ?? PROMPT_POLICY[item.key]?.dismissLabel }))
    .map((item, index) => ({ item, index }))
    .sort((a, b) => tierRank[PROMPT_POLICY[a.item.key]?.tier ?? "ordinary"] - tierRank[PROMPT_POLICY[b.item.key]?.tier ?? "ordinary"]
      || rank[a.item.priority] - rank[b.item.priority] || a.index - b.index)
    .map(({ item }) => item);
  const criticalOpen = all.some((item) => PROMPT_POLICY[item.key]?.tier === "critical");
  const phase: NextStepsPlan["phase"] = !criticalOpen && activeRows(facts).length >= 5 ? "settled" : "setting_up";
  // Settled: housekeeping first, then one ordinary idea at a time.
  return { steps: all.slice(0, VISIBLE_LIMIT[phase]), all, phase };
}

/** The steps to show now (To do, the bell and the email all use this). */
export function buildNextSteps(
  facts: VaultFacts,
  preferences: Pick<VaultPreferences, "applicability" | "guidance"> = { applicability: {}, guidance: {} },
  now = new Date(),
): NextStep[] {
  return planNextSteps(facts, preferences, now).steps;
}

/** For email: general wording only, each line once. */
export function emailLines(steps: NextStep[], limit = 5) {
  return [...new Set(steps.map((item) => item.emailTitle))].slice(0, limit);
}
