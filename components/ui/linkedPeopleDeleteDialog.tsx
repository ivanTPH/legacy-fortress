"use client";

import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Icon from "./Icon";

/**
 * Deleting a record that has people linked to it (owner, 29 Nov 2026). Before anything is deleted the owner
 * decides, person by person, whether to give them a role on another record (e.g. Executor on the new will) or to
 * keep them in People without this role. Nobody is lost: the person, their relationship and any vault access stay.
 *
 * Resolves null when cancelled, otherwise one decision per link.
 */
export type LinkedPersonOnDelete = {
  linkId: string;
  personId: string;
  name: string;
  role: string;
  relationship?: string | null;
  /** How many other records this person already has a role on. */
  otherRoles: number;
};

export type LinkedPersonDecision =
  | { linkId: string; personId: string; action: "move"; targetRecordId: string; targetRecordType: "asset" | "record"; role: string }
  | { linkId: string; personId: string; action: "keep" }
  | { linkId: string; personId: string; action: "access" };

/** Anything in the vault a role can move to: a will, a bank account, a property, a policy... */
export type LinkedPeopleTarget = { id: string; title: string; group: string; recordType: "asset" | "record"; roles: string[] };

export type LinkedPeopleDeleteOptions = {
  recordTitle: string;
  people: LinkedPersonOnDelete[];
  /** Everything else in the vault a role can move to, grouped by area (Legal, Finances, Property...). */
  targets: LinkedPeopleTarget[];
  /** The roles this person had here, used to preselect the same role elsewhere when it exists. */
  kindLabel: string;
};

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

type Choice = { action: "move" | "keep" | "access"; targetRecordId: string; role: string };

function LinkedPeopleDeleteBox({ recordTitle, people, targets, kindLabel, onDone }: LinkedPeopleDeleteOptions & { onDone: (value: LinkedPersonDecision[] | null) => void }) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>(() => Object.fromEntries(people.map((person) => [person.linkId, {
    // Re-roling is the default when there's somewhere to move the role to (owner: "otherwise they are just wasted
    // data contacts").
    action: targets.length ? "move" : "keep",
    targetRecordId: targets[0]?.id ?? "",
    role: pickRole(targets[0], person.role),
  }])));
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onDone(null); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onDone]);
  const set = (linkId: string, patch: Partial<Choice>) => setChoices((prev) => ({ ...prev, [linkId]: { ...prev[linkId], ...patch } }));
  const incomplete = people.some((person) => choices[person.linkId].action === "move" && (!choices[person.linkId].targetRecordId || !choices[person.linkId].role));
  const submit = () => onDone(people.map((person): LinkedPersonDecision => {
    const choice = choices[person.linkId];
    if (choice.action === "move") {
      const target = targets.find((item) => item.id === choice.targetRecordId);
      return { linkId: person.linkId, personId: person.personId, action: "move", targetRecordId: choice.targetRecordId, targetRecordType: target?.recordType ?? "record", role: choice.role };
    }
    return { linkId: person.linkId, personId: person.personId, action: choice.action };
  }));
  const groups = [...new Set(targets.map((target) => target.group))];
  return (
    <div className="lf-confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onDone(null); }}>
      <div className="lf-confirm lf-linked-delete" role="dialog" aria-modal="true" aria-labelledby="lf-linked-delete-title">
        <span className="lf-confirm-icon" aria-hidden="true"><Icon name="group" size={22} /></span>
        <h2 id="lf-linked-delete-title">Before deleting “{recordTitle}”</h2>
        <p>{people.length === 1 ? "1 person is" : `${people.length} people are`} linked to it. Choose what happens to each role. They stay in your People, with their relationship and any vault access, whatever you choose.</p>
        <ul className="lf-linked-delete-list">
          {people.map((person) => {
            const choice = choices[person.linkId];
            const name = `lf-linked-delete-${person.linkId}`;
            return (
              <li key={person.linkId}>
                <strong>{person.name}</strong>
                <span className="lf-linked-delete-meta">{[person.role, person.relationship].filter(Boolean).join(" · ")}</span>
                {targets.length ? (
                  <label className="lf-linked-delete-option">
                    <input type="radio" name={name} checked={choice.action === "move"} onChange={() => set(person.linkId, { action: "move" })} />
                    <span>Give them a role on something else in your vault</span>
                  </label>
                ) : null}
                {choice.action === "move" && targets.length ? (
                  <div className="lf-linked-delete-move">
                    <label>
                      <span>In your vault</span>
                      <select value={choice.targetRecordId} onChange={(event) => {
                        const target = targets.find((item) => item.id === event.target.value);
                        set(person.linkId, { targetRecordId: event.target.value, role: pickRole(target, choice.role || person.role) });
                      }}>
                        {groups.map((group) => (
                          <optgroup key={group} label={group}>
                            {targets.filter((target) => target.group === group).map((target) => <option key={target.id} value={target.id}>{target.title}</option>)}
                          </optgroup>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Role</span>
                      <select value={choice.role} onChange={(event) => set(person.linkId, { role: event.target.value })}>
                        {(targets.find((item) => item.id === choice.targetRecordId)?.roles ?? []).filter((role) => role !== "Other").map((role) => <option key={role} value={role}>{role}</option>)}
                      </select>
                    </label>
                  </div>
                ) : null}
                <label className="lf-linked-delete-option">
                  <input type="radio" name={name} checked={choice.action === "keep"} onChange={() => set(person.linkId, { action: "keep" })} />
                  <span>Keep them in People without this role</span>
                </label>
                <label className="lf-linked-delete-option">
                  <input type="radio" name={name} checked={choice.action === "access"} onChange={() => set(person.linkId, { action: "access" })} />
                  <span>Choose what they can see in your vault next (the whole vault, Finances...)</span>
                </label>
                {choice.action === "keep" && person.otherRoles === 0 ? (
                  <p className="lf-linked-delete-note">{person.name} won&apos;t have a role on anything else. You can give them one later from People.</p>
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

/** The same role on the new record when it has one (Executor stays Executor), otherwise that record's first role. */
function pickRole(target: LinkedPeopleTarget | undefined, current: string) {
  const roles = (target?.roles ?? []).filter((role) => role !== "Other");
  return roles.find((role) => role.toLowerCase() === current.toLowerCase()) ?? roles[0] ?? "";
}
