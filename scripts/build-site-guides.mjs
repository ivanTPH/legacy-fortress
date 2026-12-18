// Builds the website's family guides page (public/site/family-guides.html) from lib/guides/guides.ts, so the app
// and the website say the same thing. Run: node scripts/build-site-guides.mjs  (a test checks the page is current).
import fs from "node:fs";
import { GUIDES, GUIDES_CHECKED_ON, QUICK_TIPS } from "../lib/guides/guides.ts";

const esc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const template = fs.readFileSync(new URL("../public/site/digital-legacy.html", import.meta.url), "utf8");
const head = template.slice(0, template.indexOf("<article"));
const foot = template.slice(template.indexOf("</article>") + "</article>".length);

const H2 = "margin: 44px 0 12px; font-family: 'Newsreader', Georgia, serif; font-weight: 500; font-size: 30px; line-height: 1.2; color: #2B1714";
const UL = "margin: 0 0 12px; padding-left: 22px; display: flex; flex-direction: column; gap: 8px";

export function renderGuidesPage() {
  const guides = GUIDES.map((guide) => `
<details id="${esc(guide.slug)}" style="margin: 0 0 12px; border: 1px solid #EBE4DE; border-radius: 14px; background: #fff; padding: 4px 20px">
<summary style="cursor: pointer; padding: 14px 0; font-size: 20px; font-weight: 600; color: #2B1714">${esc(guide.title)} <span style="display: block; font-size: 15px; font-weight: 400; color: #6B5F5A">${esc(guide.summary)} · ${guide.minutes} min read</span></summary>
${guide.sections.map((section) => `<h3 style="margin: 18px 0 8px; font-size: 18px; color: #2B1714">${esc(section.heading)}</h3>
${(section.text ?? []).map((paragraph) => `<p style="margin: 0 0 12px">${esc(paragraph)}</p>`).join("\n")}
${section.points ? `<ul style="${UL}">\n${section.points.map((point) => `<li>${esc(point)}</li>`).join("\n")}\n</ul>` : ""}`).join("\n")}
<h3 style="margin: 18px 0 8px; font-size: 18px; color: #2B1714">Find out more</h3>
<ul style="${UL}">
${guide.links.map((link) => `<li><a href="${esc(link.url)}" rel="noreferrer" style="color: #7A3D27">${esc(link.label)}</a></li>`).join("\n")}
</ul>
</details>`).join("\n");
  const article = `<article style="max-width: 780px; margin: 0 auto; padding: 64px 24px 96px">
<p style="margin: 0 0 16px; font-size: 15px; font-weight: 600; color: #7A3D27">Guides</p>
<h1 style="margin: 0; font-family: 'Newsreader', Georgia, serif; font-weight: 500; font-size: 48px; line-height: 1.1; color: #2B1714">Guides for families</h1>
<p style="margin: 16px 0 0; font-size: 19px; color: #4A3F3A">Plain-English guides to the things families in the UK most often need to know: when someone dies, being an executor, probate, inheritance tax, power of attorney, your Will and your online accounts.</p>

<h2 style="${H2}">Quick tips</h2>
<ul style="${UL}">
${QUICK_TIPS.map((tip) => `<li>${esc(tip)}</li>`).join("\n")}
</ul>

<h2 style="${H2}">The guides</h2>
${guides}

<p style="margin: 32px 0 0; font-size: 15px; color: #6B5F5A">General information, checked on ${esc(GUIDES_CHECKED_ON)}. It isn't legal, tax or financial advice. Rules differ between England, Wales, Scotland and Northern Ireland; a solicitor or adviser can help with your own situation.</p>
</article>`;
  return head
    .replace(/<title>[^<]*<\/title>/, "<title>Guides for families · Legacy Fortress</title>")
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="Plain-English UK guides: what to do when someone dies, being an executor, probate, inheritance tax, power of attorney, Wills and online accounts.">`)
    .replace('data-path="/digital-legacy"', 'data-path="/family-guides"') + article + foot;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.writeFileSync(new URL("../public/site/family-guides.html", import.meta.url), renderGuidesPage());
  console.log("public/site/family-guides.html written");
}
