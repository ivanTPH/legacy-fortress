"use client";

import Link from "next/link";
import Icon from "../ui/Icon";

/**
 * In an emergency (accountant feedback, 15 Dec 2026): the Vault is useful long before it's needed for an estate.
 * Lost your passport abroad, or your bank card? The copies and numbers are one tap away, behind Face ID. This card
 * only links to the owner's own areas; nothing new is stored.
 */
const LINKS = [
  { href: "/identity-documents", icon: "badge", title: "Passport and ID", detail: "Copies of your passport, driving licence and other ID" },
  { href: "/finances/bank", icon: "credit_card_off", title: "Lost or stolen cards", detail: "Your banks, account details and who to call" },
  { href: "/finances/insurance", icon: "health_and_safety", title: "Insurance", detail: "Travel, home and car policies, and claim numbers" },
  { href: "/contacts?view=people&group=family", icon: "contact_emergency", title: "Emergency contacts", detail: "Family and the people to call first" },
] as const;

export default function EmergencyCard() {
  return (
    <section className="lf-emergency" aria-labelledby="lf-emergency-title">
      <div className="lf-emergency-head">
        <Icon name="emergency" size={22} />
        <div>
          <h2 id="lf-emergency-title">In an emergency</h2>
          <p>Lost your passport on holiday, or your bank card? Everything you need is here.</p>
        </div>
      </div>
      <ul>
        {LINKS.map((link) => (
          <li key={link.href}>
            <Link href={link.href}>
              <Icon name={link.icon} size={22} />
              <span><strong>{link.title}</strong><small>{link.detail}</small></span>
              <Icon name="chevron_right" size={20} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
