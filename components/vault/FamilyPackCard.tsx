"use client";

import Link from "next/link";
import Icon from "../ui/Icon";
import type { FamilyPackItem } from "../../lib/vault/familyPack";

/**
 * Your family pack on Home (owner, 17 Dec 2026). The owner sees a short card; an executor with estate access sees it
 * first, as their starting point.
 */
export default function FamilyPackCard({ items, forExecutor = false, holderName = "" }: { items: FamilyPackItem[]; forExecutor?: boolean; holderName?: string }) {
  if (!items.length) return null;
  return (
    <section className={`lf-family-pack-card${forExecutor ? " is-executor" : ""}`} aria-labelledby="lf-family-pack-title">
      <div className="lf-family-pack-head">
        <Icon name="family_restroom" size={22} />
        <div>
          <h2 id="lf-family-pack-title">{forExecutor ? "Where to start" : "Your family pack"}</h2>
          <p>{forExecutor
            ? `Everything ${holderName ? `${holderName.split(/\s+/)[0]} ` : ""}left is in this Vault. These are ready to use straight away.`
            : "Everything Legacy Fortress prepares for your family, in one place."}</p>
        </div>
        {forExecutor ? null : <Link className="lf-family-pack-all" href="/family-pack">Open</Link>}
      </div>
      <ul>
        {items.map((item) => (
          <li key={item.key}>
            <Link href={item.href}>
              <Icon name={item.icon} size={22} />
              <span><strong>{item.title}</strong><small>{item.detail}</small></span>
              <Icon name="chevron_right" size={20} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
