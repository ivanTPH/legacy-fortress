"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { GUIDES, GUIDES_CHECKED_ON, QUICK_TIPS } from "../../../lib/guides/guides";

/**
 * Useful tips and UK guides (owner, 18 Dec 2026). General information, each guide linking to the official source.
 * The same content appears on the public website (public/site/guides.html).
 */
export default function GuidesPage() {
  const [open, setOpen] = useState("");
  // Print (or save as PDF from the print window): one guide, or all of them opened out (18 Dec 2026).
  const [printing, setPrinting] = useState<"" | "all" | string>("");
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting("");
    window.addEventListener("afterprint", done);
    const timer = window.setTimeout(() => window.print(), 60);
    return () => { window.clearTimeout(timer); window.removeEventListener("afterprint", done); };
  }, [printing]);
  // Opening /guides#probate goes straight to that guide.
  useEffect(() => {
    const slug = window.location.hash.replace(/^#/, "");
    if (slug && GUIDES.some((guide) => guide.slug === slug)) {
      setOpen(slug);
      requestAnimationFrame(() => document.getElementById(slug)?.scrollIntoView({ block: "start" }));
    }
  }, []);

  return (
    <section className={`lf-v3-area-page lf-guides${printing ? " is-printing" : ""}`}>
      <PageHeader title="Guides and tips" description="Plain-English guides to the things families in the UK most often need to know."
        action={<button type="button" className="lf-sg-secondary lf-guides-print-all" onClick={() => setPrinting("all")}><Icon name="print" size={18} />Print or save all as PDF</button>} />

      <section className={`lf-guides-tips${printing && printing !== "all" ? " lf-guides-no-print" : ""}`} aria-labelledby="guides-tips">
        <h2 id="guides-tips"><Icon name="tips_and_updates" size={20} />Quick tips</h2>
        <ul>{QUICK_TIPS.map((tip) => <li key={tip}>{tip}</li>)}</ul>
      </section>

      <ul className="lf-guides-list">
        {GUIDES.map((guide) => {
          const expanded = open === guide.slug || printing === "all" || printing === guide.slug;
          const printed = printing === "all" || printing === guide.slug;
          return (
            <li key={guide.slug} id={guide.slug} className={[expanded ? "is-open" : "", printing && !printed ? "lf-guides-no-print" : ""].filter(Boolean).join(" ") || undefined}>
              <button type="button" className="lf-guides-head" aria-expanded={expanded} aria-controls={`guide-${guide.slug}`} onClick={() => setOpen(expanded ? "" : guide.slug)}>
                <Icon name={guide.icon} size={24} />
                <span><strong>{guide.title}</strong><small>{guide.summary} · {guide.minutes} min read</small></span>
                <Icon name={expanded ? "expand_less" : "expand_more"} size={22} />
              </button>
              {expanded ? (
                <div id={`guide-${guide.slug}`} className="lf-guides-body">
                  {guide.sections.map((section) => (
                    <section key={section.heading}>
                      <h3>{section.heading}</h3>
                      {section.text?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                      {section.points ? <ul>{section.points.map((point) => <li key={point}>{point}</li>)}</ul> : null}
                    </section>
                  ))}
                  <div className="lf-guides-links">
                    <h3>Find out more</h3>
                    <ul>{guide.links.map((link) => <li key={link.url}><a href={link.url} target="_blank" rel="noreferrer">{link.label}<Icon name="open_in_new" size={16} /></a></li>)}</ul>
                  </div>
                  <div className="lf-guides-actions lf-guides-no-print">
                    {guide.inApp ? <Link className="lf-sg-secondary" href={guide.inApp.href}>{guide.inApp.label}<Icon name="arrow_forward" size={18} /></Link> : null}
                    <button type="button" className="lf-sg-secondary" onClick={() => setPrinting(guide.slug)}><Icon name="print" size={18} />Print or save as PDF</button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <p className="lf-estate-small">General information, checked on {GUIDES_CHECKED_ON}. It isn&apos;t legal, tax or financial advice. Rules differ between England, Wales, Scotland and Northern Ireland; a solicitor or adviser can help with your own situation.</p>
    </section>
  );
}
