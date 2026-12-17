"use client";

import Link from "next/link";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { useViewerAccess } from "../../../components/access/ViewerAccessContext";
import EmergencyCard from "../../../components/vault/EmergencyCard";
import { familyPackItems } from "../../../lib/vault/familyPack";

/** Your family pack (owner, 17 Dec 2026): see lib/vault/familyPack.ts for what is here and who sees it. */
export default function FamilyPackPage() {
  const { viewer } = useViewerAccess();
  const items = familyPackItems(viewer);
  const owner = viewer.mode === "owner";
  return (
    <section className="lf-v3-area-page lf-family-pack">
      <PageHeader
        title={owner ? "Your family pack" : "Where to start"}
        description={owner
          ? "Everything Legacy Fortress prepares for your family, in one place. Each is also linked from its own area."
          : "Ready to use straight away, from the Vault you've been given."} />
      {!items.length ? (
        <p className="lf-family-pack-empty">There&apos;s nothing here for you yet. <Link href="/dashboard">Back to Home</Link></p>
      ) : (
        <ul className="lf-family-pack-list">
          {items.map((item) => (
            <li key={item.key}>
              <Link href={item.href}>
                <span className="lf-family-pack-icon"><Icon name={item.icon} size={24} /></span>
                <span><strong>{item.title}</strong><small>{item.detail}</small></span>
                <Icon name="chevron_right" size={20} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {owner ? <EmergencyCard /> : null}
      {owner ? <p className="lf-family-pack-note"><Icon name="lightbulb" size={18} />Notifications and suggestions stay in your <Link href="/actions">Inbox</Link>.</p> : null}
    </section>
  );
}
