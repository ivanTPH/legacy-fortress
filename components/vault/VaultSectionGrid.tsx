import Link from "next/link";
import { IconTile } from "../ui/V3Primitives";
import Icon from "../ui/Icon";

export type VaultSectionTile = {
  key: string;
  title: string;
  icon: string;
  href: string;
  count: number | null;
  value?: string;
  /** "−£185,000 owed", shown after the value in the owed colour (27 Nov 2026). */
  owed?: string | null;
  addHref?: string;
  description?: string;
  updatedAt?: string | null;
};

export default function VaultSectionGrid({ sections }: { sections: VaultSectionTile[] }) {
  // data-count lets the layout fill whole rows, so a lone tile never sits on its own (owner, 18 Dec 2026).
  return <div className="lf-v52-section-grid" data-count={sections.length} aria-label="Vault sections">
    {sections.map((section) => <article key={section.key} className="lf-v52-section-tile">
      <Link href={section.href} className="lf-v52-section-link" aria-label={`${section.title}, ${section.count === null ? section.description ?? "Open section" : section.count ? `${section.count} record${section.count === 1 ? "" : "s"}` : "No records yet"}`}>
        <IconTile icon={section.icon} size={36} />
        <strong>{section.title}</strong>
        <Icon name="chevron_right" size={20} />
      </Link>
      <div className="lf-v52-section-meta">
        <span className="lf-v52-section-meta-primary">
          <span className="lf-v52-section-count">{countLabel(section)}{section.count !== null && section.count > 0 && section.value ? <strong> · {section.value}</strong> : null}{section.count !== null && section.count > 0 && section.owed ? <strong className="lf-amount-owed"> · {section.owed}</strong> : null}</span>
          {section.count !== null && section.count > 0 && section.updatedAt ? <span className="lf-v52-section-updated">Updated {formatSectionDate(section.updatedAt)}</span> : null}
        </span>
        {section.count === 0 && section.addHref ? <Link href={section.addHref} className="lf-v52-section-add" aria-label={`Add first record in ${section.title}`} title="Add first record"><Icon name="add" size={20} /></Link> : null}
      </div>
    </article>)}
  </div>;
}

function countLabel(section: VaultSectionTile) {
  if (section.count === null) return section.description ?? "Open section";
  return section.count ? `${section.count} record${section.count === 1 ? "" : "s"}` : "No records yet";
}

function formatSectionDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date);
}
