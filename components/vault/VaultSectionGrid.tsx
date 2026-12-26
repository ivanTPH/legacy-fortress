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
  /** When set, decides whether the + shows (owner, 24 Dec 2026: Home shows it while the area still has something missing). */
  showAdd?: boolean;
  description?: string;
  updatedAt?: string | null;
};

/**
 * Area tiles. Each tile has two tidy lines (owner, 18 Dec 2026: "cluttered"): the figure that matters first (the
 * value held and owed, or the record count), then a quiet line with the count and when it was last updated.
 * With an odd number of areas, an "Add to my Vault" tile completes the last row, so no area sits on its own.
 */
export default function VaultSectionGrid({ sections, addTile }: { sections: VaultSectionTile[]; addTile?: { href: string; label: string } | null }) {
  const withAdd = Boolean(addTile) && sections.length % 2 === 1;
  return <div className="lf-v52-section-grid" data-count={sections.length + (withAdd ? 1 : 0)} aria-label="Vault sections">
    {sections.map((section) => {
      const hasRecords = section.count !== null && section.count > 0;
      const hasMoney = hasRecords && Boolean(section.value || section.owed);
      const updated = hasRecords && section.updatedAt ? `Updated ${formatSectionDate(section.updatedAt)}` : null;
      return <article key={section.key} className="lf-v52-section-tile" data-long={section.title.length > 16 || undefined}>
        <Link href={section.href} className="lf-v52-section-link" aria-label={`${section.title}, ${section.count === null ? section.description ?? "Open section" : section.count ? `${section.count} record${section.count === 1 ? "" : "s"}` : "No records yet"}`}>
          <IconTile icon={section.icon} size={36} />
          <strong>{section.title}</strong>
          <Icon name="chevron_right" size={20} />
        </Link>
        <div className="lf-v52-section-meta">
          <span className="lf-v52-section-meta-primary">
            {hasMoney ? (
              <span className="lf-v52-section-money">
                {section.value ? <span className="lf-v52-section-held"><strong>{section.value.replace(/\s+held$/, "")}</strong> held</span> : null}
                {section.owed ? <span className="lf-v52-section-owed lf-amount-owed"><strong>{section.owed.replace(/\s*owed$/i, "")}</strong> owed</span> : null}
              </span>
            ) : (
              <span className="lf-v52-section-count">{countLabel(section)}</span>
            )}
            {hasMoney || updated ? (
              <span className="lf-v52-section-updated">{[hasMoney ? countLabel(section) : null, updated].filter(Boolean).join(" · ")}</span>
            ) : null}
          </span>
          {(section.showAdd ?? section.count === 0) && section.addHref ? <Link href={section.addHref} className="lf-v52-section-add" aria-label={section.count ? `Add to ${section.title}` : `Add first record in ${section.title}`} title={section.count ? `Add to ${section.title}` : "Add first record"}><Icon name="add" size={20} /></Link> : null}
        </div>
      </article>;
    })}
    {withAdd && addTile ? <article className="lf-v52-section-tile is-add">
      <Link href={addTile.href} className="lf-v52-section-link">
        <span className="lf-v52-section-add-icon"><Icon name="add" size={22} /></span>
        <strong>{addTile.label}</strong>
        <Icon name="chevron_right" size={20} />
      </Link>
      <div className="lf-v52-section-meta"><span className="lf-v52-section-meta-primary"><span className="lf-v52-section-count">Add a record, a person or a document</span></span></div>
    </article> : null}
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
