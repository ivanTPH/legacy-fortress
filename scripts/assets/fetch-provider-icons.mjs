#!/usr/bin/env node
/**
 * Runs in GitHub Actions (this machine can reach the App Store; the development sandbox can't).
 * For each candidate, looks up its UK App Store listing and saves the official app icon, 192px, as
 * public/logos/apps/<key>.png only when the app's publisher matches. Writes docs/assets/provider-icons.json for review.
 */
import { writeFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { PROVIDER_ICON_CANDIDATES } from "./provider-icon-candidates.mjs";

await mkdir("public/logos/apps", { recursive: true });
await mkdir("docs/assets", { recursive: true });
const report = [];
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36";
for (const item of PROVIDER_ICON_CANDIDATES) {
  const entry = { key: item.key, search: item.search, app: null, seen: [] };
  try {
    const response = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(item.search)}&country=gb&entity=software&limit=15`);
    const results = (await response.json()).results ?? [];
    entry.seen = results.slice(0, 6).map((app) => `${app.trackName} — ${app.sellerName}`);
    const pick = results.find((app) => {
      const seller = `${app.sellerName ?? ""} ${app.artistName ?? ""}`.toLowerCase();
      return item.sellers.some((word) => seller.includes(word));
    });
    if (pick?.artworkUrl512) {
      const raw = `/tmp/${item.key}.src`;
      await writeFile(raw, Buffer.from(await (await fetch(pick.artworkUrl512)).arrayBuffer()));
      execFileSync("convert", [raw, "-resize", "192x192", "-strip", `public/logos/apps/${item.key}.png`]);
      entry.app = { name: pick.trackName, seller: pick.sellerName, url: pick.trackViewUrl };
    }
  } catch (error) { entry.error = error.message; }
  // Google Play fallback: the developer named on the app's own page must match too.
  if (!entry.app) {
    try {
      const html = await (await fetch(`https://play.google.com/store/search?q=${encodeURIComponent(item.search)}&c=apps&gl=GB&hl=en_GB`, { headers: { "User-Agent": UA } })).text();
      const ids = [...new Set([...html.matchAll(/\/store\/apps\/details\?id=([A-Za-z0-9._]+)/g)].map((match) => match[1]))].slice(0, 6);
      for (const id of ids) {
        const page = await (await fetch(`https://play.google.com/store/apps/details?id=${id}&gl=GB&hl=en_GB`, { headers: { "User-Agent": UA } })).text();
        const developer = (page.match(/\/store\/apps\/dev(?:eloper)?\?id=[^"]+"[^>]*>(?:<span>)?([^<]+)/)?.[1] ?? "").trim();
        const name = (page.match(/<meta property="og:title" content="([^"]+)"/)?.[1] ?? "").trim();
        const icon = page.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
        entry.seen.push(`play: ${name} — ${developer}`);
        if (!icon || !item.sellers.some((word) => developer.toLowerCase().includes(word))) continue;
        const raw = `/tmp/${item.key}.play`;
        await writeFile(raw, Buffer.from(await (await fetch(icon.replace(/=[^=]*$/, "=s512"))).arrayBuffer()));
        execFileSync("convert", [raw, "-resize", "192x192", "-strip", `public/logos/apps/${item.key}.png`]);
        entry.app = { name, seller: developer, url: `https://play.google.com/store/apps/details?id=${id}`, store: "play" };
        break;
      }
    } catch (error) { entry.playError = error.message; }
  }
  report.push(entry);
  console.log(`${item.key}: ${entry.app ? `${entry.app.name} (${entry.app.seller})` : "none"}`);
}
await writeFile("docs/assets/provider-icons.json", `${JSON.stringify(report, null, 2)}\n`);
