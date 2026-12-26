"use client";

import Link from "next/link";
import Icon from "../ui/Icon";
import { initialsOf, summariseWhoHelps, whoHelpsLine } from "../../lib/people/whoHelps";
import { usePeopleSummary } from "./usePeopleSummary";

/** Home: a way into People & access (owner, 26 Dec 2026). Counts and initials only. */
export default function WhoHelpsYouCard({ ownerId }: { ownerId: string }) {
  const summary = usePeopleSummary(ownerId);
  if (!summary) return null;
  const { snapshot, waiting } = summary;
  const nominees = new Set(snapshot.nominations.filter((n) => n.status === "active").map((n) => n.personId));
  const attorneys = new Set(snapshot.authorities.map((a) => a.personId));
  const people = snapshot.people.map((p) => ({ id: p.id, name: p.name, role: p.role, relationship: p.relationship, isNominee: nominees.has(p.id), isAttorney: attorneys.has(p.id) }));
  const counts = summariseWhoHelps(people);
  return (
    <Link href="/people-access" className="lf-who-helps" aria-label={`Who helps you: ${whoHelpsLine(counts)}${waiting ? `. ${waiting} waiting for you` : ""}. Open People & access`}>
      <Icon name="group" size={26} />
      <span className="lf-who-helps-text"><strong>Who helps you</strong><small>{people.length ? whoHelpsLine(counts) : "Add the people who'll help: your executor, loved ones and professionals."}</small></span>
      {people.length ? <span className="lf-who-helps-faces" aria-hidden="true">{people.slice(0, 4).map((p) => <span key={p.id}>{initialsOf(p.name)}</span>)}{people.length > 4 ? <span>+{people.length - 4}</span> : null}</span> : null}
      {waiting ? <span className="lf-who-helps-waiting">{waiting} waiting for you</span> : null}
      <Icon name="chevron_right" size={18} />
    </Link>
  );
}
