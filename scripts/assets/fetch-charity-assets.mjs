#!/usr/bin/env node
/**
 * Runs in GitHub Actions (the build machine can reach the App Store and the Charity Commission; this one can't).
 * For each charity in lib/wishes/charities.mjs:
 *  1. checks its number on the Charity Commission register page and that the page names it;
 *  2. looks up its UK App Store listing and saves the official app icon, 192px, as public/logos/apps/charity-<key>.png,
 *     only when the app's publisher matches the charity (otherwise it keeps the coloured tile).
 * Writes lib/wishes/charityLogos.mjs and docs/assets/charity-check.json for review.
 */
import { writeFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { CHARITIES } from "../../lib/wishes/charities.mjs";

const distinctive = (name) => name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((word) => word.length > 3 && !["the", "charity", "foundation", "trust", "society", "royal", "british", "national"].includes(word));
const report = [];
const logos = [];
await mkdir("public/logos/apps", { recursive: true });
await mkdir("docs/assets", { recursive: true });

for (const charity of CHARITIES) {
  const entry = { key: charity.key, name: charity.name, number: charity.number, register: "unchecked", app: null };
  try {
    const page = await fetch(`https://register-of-charities.charitycommission.gov.uk/charity-search/-/charity-details/${charity.number}`, { headers: { "User-Agent": "Mozilla/5.0" } });
    const html = page.ok ? await page.text() : "";
    const title = (html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
    const words = distinctive(charity.name);
    entry.registerTitle = title.slice(0, 160);
    entry.register = !page.ok ? `http_${page.status}` : words.some((word) => html.toLowerCase().includes(word)) ? "matches" : "name_not_found";
  } catch (error) { entry.register = `error_${error.message}`; }
  try {
    const search = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(charity.app)}&country=gb&entity=software&limit=10`);
    const results = (await search.json()).results ?? [];
    const words = distinctive(charity.name).concat(charity.terms.map((term) => term.toLowerCase()));
    const pick = results.find((app) => {
      const seller = `${app.sellerName ?? ""} ${app.artistName ?? ""}`.toLowerCase();
      return words.some((word) => seller.includes(word));
    });
    if (pick?.artworkUrl512) {
      const image = Buffer.from(await (await fetch(pick.artworkUrl512)).arrayBuffer());
      const raw = `/tmp/${charity.key}.src`;
      await writeFile(raw, image);
      execFileSync("convert", [raw, "-resize", "192x192", "-strip", `public/logos/apps/charity-${charity.key}.png`]);
      logos.push(charity.key);
      entry.app = { name: pick.trackName, seller: pick.sellerName, url: pick.trackViewUrl };
    }
  } catch (error) { entry.appError = error.message; }
  report.push(entry);
  console.log(`${charity.key}: register=${entry.register} app=${entry.app ? entry.app.seller : "none"}`);
}

await writeFile("lib/wishes/charityLogos.mjs", `// Written by scripts/assets/fetch-charity-assets.mjs: charities whose official app icon is in public/logos/apps.\nexport const CHARITY_LOGOS = ${JSON.stringify(logos.sort(), null, 2)};\n`);
await writeFile("docs/assets/charity-check.json", `${JSON.stringify(report, null, 2)}\n`);
