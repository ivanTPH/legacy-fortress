"use client";

import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Icon from "./Icon";

/**
 * Deleting a record that has people linked to it (owner, 29 Nov 2026). The owner decides, person by person, starting
 * from the person rather than the record:
 *   1. another role: pick the role first (Executor, Beneficiary, Joint owner...), then only the records that role
 *      fits are offered (an executor only moves to another will);
 *   2. keep them as family, a friend or an adviser: they stay in People with the relationship chosen;
 *   3. remove them from People completely (warned when they've accepted, can see the vault or act elsewhere).
 * Access is never given here: "then choose what they can see" opens their Vault access page afterwards.
 */
export type LinkedPersonOnDelete = {
  linkId: string;
  personId: string;
  name: string;
  role: string;
  relationship?: string | null;
  contactRole?: string | null;
  /** Roles they hold on other records, e.g. "Executor on Last Will (2019)". */
  otherRoles: string[];
  /** They accepted an invitation and/or can see some of the vault. */
  connected: boolean;
  canSeeVault: boolean;
  /** Set when they can't be removed here (named attorney, nominated for later) — the reason is shown. */
  removeBlockedReason?: string | null;
};

export type LinkedPersonDecision =
  | { linkId: string; personId: string; action: "move"; targetRecordId: string; targetRecordType: "asset" | "record"; role: string; thenAccess: boolean }
  | { linkId: string; personId: string; action: "keep"; contactRole: string; relationship: string; thenAccess: boolean }
  | { linkId: string; personId: string; action: "remove" };

/** Anything in the vault a role can move to: a will, a bank account, a property, a policy... */
export type LinkedPeopleTarget = { id: string; title: string; group: string; recordType: "asset" | "record"; roles: string[] };

export type LinkedPeopleDeleteOptions = {
  recordTitle: string;
  people: LinkedPersonOnDelete[];
  targets: LinkedPeopleTarget[];
  kindLabel: string;
};

/** People-level roles, as in People › relationship. Changing one never gives access. */
export const PERSON_ROLE_OPTIONS = [
  { value: "friend_or_family", label: "Family or friend" },
  { value: "executor", label: "Executor" },
  { value: "trustee", label: "Trustee" },
  { value: "lawyer", label: "Solicitor" },
  { value: "accountant", label: "Accountant" },
  { value: "financial_advisor", label: "Financial adviser" },
  { value: "professional_advisor", label: "Other professional adviser" },
];

/**
 * The short list of roles offered here (owner, 29 Nov 2026: "too many options and no family or friend"). Each maps
 * to the record roles it can be saved as; "Family or friend" keeps them in People with a relationship instead.
 */
const SHORT_ROLES: Array<{ label: string; recordRoles: string[] }> = [
  { label: "Executor", recordRoles: ["Executor"] },
  // Older entries say "Reserve executor"; it is the same role.
  { label: "Replacement executor", recordRoles: ["Replacement executor", "Reserve executor"] },
  { label: "Trustee", recordRoles: ["Trustee"] },
  { label: "Attorney", recordRoles: ["Attorney"] },
  { label: "Replacement attorney", recordRoles: ["Replacement attorney"] },
  { label: "Beneficiary", recordRoles: ["Beneficiary"] },
  { label: "Joint holder", recordRoles: ["Joint account holder", "Joint owner", "Joint borrower", "Joint holder"] },
  { label: "Professional adviser", recordRoles: ["Solicitor", "Accountant", "Financial adviser", "Adviser"] },
];
export const FAMILY_OR_FRIEND = "Family or friend";

export function linkedPeopleDeleteDialog(options: LinkedPeopleDeleteOptions): Promise<LinkedPersonDecision[] | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const host = document.createElement("div");
    host.className = "lf-confirm-host";
    document.body.appendChild(host);
    const root = createRoot(host);
    const previousFocus = document.activeElement as HTMLElement | null;
    const finish = (value: LinkedPersonDecision[] | null) => {
      root.unmount();
      host.remove();
      previousFocus?.focus?.();
      resolve(value);
    };
    root.render(<LinkedPeopleDeleteBox {...options} onDone={finish} />);
  });
}

type Choice = {
  action: "move" | "keep" | "remove";
  role: string;
  targetRecordId: string;
  contactRole: string;
  relationship: string;
  thenAccess: boolean;
  removeConfirmed: boolean;
};

/** Short roles that have at least one record to go on, plus Family or friend (which needs no record). */
function rolesOffered(targets: LinkedPeopleTarget[]) {
  return [...SHORT_ROLES.filter((role) => targetsFor(targets, role.label).length).map((role) => role.label), FAMILY_OR_FRIEND];
}

function recordRolesFor(shortRole: string) {
  return SHORT_ROLES.find((role) => role.label === shortRole)?.recordRoles ?? [shortRole];
}

function targetsFor(targets: LinkedPeopleTarget[], shortRole: string) {
  const accepted = recordRolesFor(shortRole);
  return targets.filter((target) => target.roles.some((role) => accepted.includes(role)));
}

/** The person's current record role as one of the short roles ("Joint account holder" → "Joint holder"). */
function shortRoleOf(recordRole: string) {
  return SHORT_ROLES.find((role) => role.recordRoles.some((item) => item.toLowerCase() === recordRole.toLowerCase()))?.label ?? "";
}

function LinkedPeopleDeleteBox({ recordTitle, people, targets, kindLabel, onDone }: LinkedPeopleDeleteOptions & { onDone: (value: LinkedPersonDecision[] | null) => void }) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const roles = rolesOffered(targets);
  const [choices, setChoices] = useState<Record<string, Choice>>(() => Object.fromEntries(people.map((person) => {
    // Their current role carries over only if it exists somewhere else (an executor moves to another will).
    const current = shortRoleOf(person.role);
    const sameRoleTargets = current ? targetsFor(targets, current) : [];
    const choice: Choice = {
      action: sameRoleTargets.length ? "move" : "keep",
      role: sameRoleTargets.length ? current : "",
      targetRecordId: sameRoleTargets[0]?.id ?? "",
      contactRole: person.contactRole && PERSON_ROLE_OPTIONS.some((option) => option.value === person.contactRole) ? person.contactRole : "friend_or_family",
      relationship: person.relationship ?? "",
      thenAccess: false,
      removeConfirmed: false,
    };
    return [person.linkId, choice];
  })));
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onDone(null); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onDone]);
  const set = (linkId: string, patch: Partial<Choice>) => setChoices((prev) => ({ ...prev, [linkId]: { ...prev[linkId], ...patch } }));
  const needsRemoveConfirm = (person: LinkedPersonOnDelete) => person.connected || person.canSeeVault || person.otherRoles.length > 0;
  const incomplete = people.some((person) => {
    const choice = choices[person.linkId];
    if (choice.action === "move") return !choice.role || !choice.targetRecordId;
    if (choice.action === "remove") return Boolean(person.removeBlockedReason) || (needsRemoveConfirm(person) && !choice.removeConfirmed);
    return false;
  });
  const submit = () => onDone(people.map((person): LinkedPersonDecision => {
    const choice = choices[person.linkId];
    if (choice.action === "move") {
      const target = targets.find((item) => item.id === choice.targetRecordId);
      // Save as the record's own wording of that role (e.g. "Joint owner" on a property).
      const recordRole = target?.roles.find((role) => recordRolesFor(choice.role).includes(role)) ?? choice.role;
      return { linkId: person.linkId, personId: person.personId, action: "move", targetRecordId: choice.targetRecordId, targetRecordType: target?.recordType ?? "record", role: recordRole, thenAccess: choice.thenAccess };
    }
    if (choice.action === "remove") return { linkId: person.linkId, personId: person.personId, action: "remove" };
    return { linkId: person.linkId, personId: person.personId, action: "keep", contactRole: choice.contactRole, relationship: choice.relationship.trim(), thenAccess: choice.thenAccess };
  }));
  return (
    <div className="lf-confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onDone(null); }}>
      <div className="lf-confirm lf-linked-delete" role="dialog" aria-modal="true" aria-labelledby="lf-linked-delete-title">
        <span className="lf-confirm-icon" aria-hidden="true"><Icon name="group" size={22} /></span>
        <h2 id="lf-linked-delete-title">Before deleting “{recordTitle}”</h2>
        <p>{people.length === 1 ? "1 person is" : `${people.length} people are`} named on it. Choose what happens to each of them.</p>
        <ul className="lf-linked-delete-list">
          {people.map((person) => {
            const choice = choices[person.linkId];
            const name = `lf-linked-delete-${person.linkId}`;
            const roleTargets = choice.role ? targetsFor(targets, choice.role) : [];
            const groups = [...new Set(roleTargets.map((target) => target.group))];
            const sameRoleMissing = !shortRoleOf(person.role) || !targetsFor(targets, shortRoleOf(person.role)).length;
            return (
              <li key={person.linkId}>
                <strong>{person.name}</strong>
                <span className="lf-linked-delete-meta">{[`${person.role} on this ${kindLabel}`, person.relationship].filter(Boolean).join(" · ")}</span>
                {person.otherRoles.length ? <span className="lf-linked-delete-meta">Also {person.otherRoles.slice(0, 3).join("; ")}{person.otherRoles.length > 3 ? ` and ${person.otherRoles.length - 3} more` : ""}</span> : null}

                {roles.length ? (
                  <label className="lf-linked-delete-option">
                    <input type="radio" name={name} checked={choice.action === "move"} onChange={() => set(person.linkId, { action: "move" })} />
                    <span>Give them a role on something else</span>
                  </label>
                ) : null}
                {choice.action === "move" ? (
                  <div className="lf-linked-delete-move">
                    <label>
                      <span>Role</span>
                      <select value={choice.role} onChange={(event) => {
                        // "Family or friend" isn't a record role: it keeps them in People with a relationship.
                        if (event.target.value === FAMILY_OR_FRIEND) { set(person.linkId, { action: "keep", contactRole: "friend_or_family" }); return; }
                        const nextTargets = targetsFor(targets, event.target.value);
                        set(person.linkId, { role: event.target.value, targetRecordId: nextTargets[0]?.id ?? "" });
                      }}>
                        <option value="" disabled>Choose a role</option>
                        {roles.map((role) => <option key={role} value={role}>{role}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>On</span>
                      <select value={choice.targetRecordId} disabled={!choice.role} onChange={(event) => set(person.linkId, { targetRecordId: event.target.value })}>
                        {!choice.role ? <option value="">Choose a role first</option> : null}
                        {groups.map((group) => (
                          <optgroup key={group} label={group}>
                            {roleTargets.filter((target) => target.group === group).map((target) => <option key={target.id} value={target.id}>{target.title}</option>)}
                          </optgroup>
                        ))}
                      </select>
                    </label>
                    {sameRoleMissing && /executor|attorney|trustee/i.test(person.role) ? (
                      <p className="lf-linked-delete-note lf-linked-delete-span">You have no other {/attorney/i.test(person.role) ? "power of attorney" : "will"} to name them on. Add it first and name them there, or keep them in People for now.</p>
                    ) : null}
                    <label className="lf-linked-delete-check lf-linked-delete-span">
                      <input type="checkbox" checked={choice.thenAccess} onChange={(event) => set(person.linkId, { thenAccess: event.target.checked })} />
                      <span>Then choose what they can see in my vault (all of it, Finances, particular records…)</span>
                    </label>
                  </div>
                ) : null}

                <label className="lf-linked-delete-option">
                  <input type="radio" name={name} checked={choice.action === "keep"} onChange={() => set(person.linkId, { action: "keep" })} />
                  <span>Keep them in People as family, a friend or an adviser</span>
                </label>
                {choice.action === "keep" ? (
                  <div className="lf-linked-delete-move">
                    <label>
                      <span>They are</span>
                      <select value={choice.contactRole} onChange={(event) => set(person.linkId, { contactRole: event.target.value })}>
                        {PERSON_ROLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>Relationship (optional)</span>
                      <input value={choice.relationship} placeholder="e.g. Wife, Son, Friend" onChange={(event) => set(person.linkId, { relationship: event.target.value })} />
                    </label>
                    <label className="lf-linked-delete-check lf-linked-delete-span">
                      <input type="checkbox" checked={choice.thenAccess} onChange={(event) => set(person.linkId, { thenAccess: event.target.checked })} />
                      <span>Then choose what they can see in my vault (all of it, Finances, particular records…)</span>
                    </label>
                  </div>
                ) : null}

                <label className="lf-linked-delete-option">
                  <input type="radio" name={name} checked={choice.action === "remove"} onChange={() => set(person.linkId, { action: "remove" })} />
                  <span>Remove them from People completely</span>
                </label>
                {choice.action === "remove" ? (
                  person.removeBlockedReason ? (
                    <p className="lf-linked-delete-warning" role="alert">{person.removeBlockedReason}</p>
                  ) : needsRemoveConfirm(person) ? (
                    <label className="lf-linked-delete-check lf-linked-delete-warning">
                      <input type="checkbox" checked={choice.removeConfirmed} onChange={(event) => set(person.linkId, { removeConfirmed: event.target.checked })} />
                      <span>
                        {[
                          person.connected ? `${person.name} has accepted your invitation` : "",
                          person.canSeeVault ? "they can see part of your vault, which ends now" : "",
                          person.otherRoles.length ? `their other ${person.otherRoles.length === 1 ? "role ends" : `${person.otherRoles.length} roles end`} too` : "",
                        ].filter(Boolean).join("; ")}. Tick to confirm.
                      </span>
                    </label>
                  ) : (
                    <p className="lf-linked-delete-note">They&apos;re removed from People. A record of past activity is kept.</p>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
        <p className="lf-linked-delete-note">The {kindLabel} goes to Settings › Recently deleted for 30 days. Restoring it brings back its documents, not these roles.</p>
        <div className="lf-confirm-actions">
          <button ref={cancelRef} type="button" className="lf-confirm-cancel" onClick={() => onDone(null)}>Cancel</button>
          <button type="button" className="lf-confirm-ok is-danger" disabled={incomplete} onClick={submit}>Delete {kindLabel}</button>
        </div>
      </div>
    </div>
  );
}
