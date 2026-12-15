"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "../ui/Icon";
import { useViewerAccess } from "../access/ViewerAccessContext";
import { supabase } from "../../lib/supabaseClient";

/**
 * Who to contact (accountant feedback, 15 Dec 2026): each area shows the people to speak to about it (the solicitor
 * for Legal, the accountant for Business, the adviser for Money), taken from People by their role, with a gentle
 * prompt to add one if there isn't anyone yet. Executors seeing the Vault later get the same guidance. Nothing new is
 * stored: it's the owner's People, filtered by role. Shown only for the owner's own Vault or where People is shared.
 */
export type WhoToContactArea = "legal" | "finances" | "property" | "business" | "digital" | "possessions" | "wishes";
type Person = { id: string; full_name: string | null; contact_role: string | null; email: string | null; phone: string | null; relationship: string | null };

const AREAS: Record<WhoToContactArea, { roles: string[]; prompt: string; addRole: string; addLabel: string }> = {
  legal: { roles: ["lawyer", "executor", "power_of_attorney", "trustee"], prompt: "Your solicitor and executors: who holds the original Will, and who deals with your estate.", addRole: "lawyer", addLabel: "Add your solicitor" },
  finances: { roles: ["financial_advisor", "accountant"], prompt: "Your financial adviser or accountant: who knows your pensions, investments and tax.", addRole: "financial_advisor", addLabel: "Add your financial adviser" },
  property: { roles: ["lawyer", "professional_advisor"], prompt: "The solicitor or adviser who knows about your property and mortgage.", addRole: "lawyer", addLabel: "Add your solicitor" },
  business: { roles: ["accountant", "lawyer", "professional_advisor"], prompt: "Your accountant, and anyone else who knows how your business runs.", addRole: "accountant", addLabel: "Add your accountant" },
  digital: { roles: ["executor", "professional_advisor"], prompt: "Who should deal with your online accounts: usually your executor.", addRole: "executor", addLabel: "Add your executor" },
  possessions: { roles: ["executor"], prompt: "Who should look after your possessions and pets until they go where you wanted.", addRole: "executor", addLabel: "Add your executor" },
  wishes: { roles: ["executor", "lawyer"], prompt: "Who will make sure your wishes are followed: usually your executor.", addRole: "executor", addLabel: "Add your executor" },
};
const ROLE_LABEL: Record<string, string> = {
  lawyer: "Solicitor", executor: "Executor", power_of_attorney: "Attorney", trustee: "Trustee", accountant: "Accountant",
  financial_advisor: "Financial adviser", professional_advisor: "Adviser",
};

export function whoToContactRoles(area: WhoToContactArea) { return AREAS[area].roles; }

export default function WhoToContact({ area }: { area: WhoToContactArea }) {
  const { viewer } = useViewerAccess();
  const [people, setPeople] = useState<Person[] | null>(null);
  const config = AREAS[area];
  useEffect(() => {
    let active = true;
    if (!viewer.targetOwnerUserId) return;
    void supabase.from("contacts").select("id,full_name,contact_role,email,phone,relationship")
      .eq("owner_user_id", viewer.targetOwnerUserId).in("contact_role", config.roles).limit(12)
      .then(({ data, error }) => { if (active) setPeople(error ? [] : ((data ?? []) as Person[])); });
    return () => { active = false; };
  }, [viewer.targetOwnerUserId, config.roles]);
  if (people === null) return null;
  const ordered = [...people].sort((a, b) => config.roles.indexOf(a.contact_role ?? "") - config.roles.indexOf(b.contact_role ?? ""));
  if (!ordered.length && viewer.readOnly) return null;
  return (
    <section className="lf-who-contact" aria-labelledby={`who-contact-${area}`}>
      <div className="lf-who-contact-head">
        <Icon name="contact_phone" size={20} />
        <div>
          <h2 id={`who-contact-${area}`}>Who to contact</h2>
          <p>{config.prompt}</p>
        </div>
      </div>
      {ordered.length ? (
        <ul>
          {ordered.map((person) => (
            <li key={person.id}>
              <span className="lf-who-contact-name"><strong>{person.full_name || "Unnamed person"}</strong><small>{ROLE_LABEL[person.contact_role ?? ""] ?? person.relationship ?? ""}</small></span>
              <span className="lf-who-contact-ways">
                {person.phone ? <a href={`tel:${person.phone.replace(/\s+/g, "")}`} aria-label={`Call ${person.full_name ?? "them"}`}><Icon name="call" size={18} />{person.phone}</a> : null}
                {person.email ? <a href={`mailto:${person.email}`} aria-label={`Email ${person.full_name ?? "them"}`}><Icon name="mail" size={18} />{person.email}</a> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {!viewer.readOnly ? (
        <Link className="lf-who-contact-add" href={`/contacts?view=people&group=${config.addRole === "executor" ? "executors" : "advisors"}&add=1&role=${config.addRole}`}>
          <Icon name="person_add" size={18} />{ordered.length ? "Add someone else" : config.addLabel}
        </Link>
      ) : null}
    </section>
  );
}
