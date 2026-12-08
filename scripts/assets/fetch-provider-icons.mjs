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
  report.push(entry);
  console.log(`${item.key}: ${entry.app ? `${entry.app.name} (${entry.app.seller})` : "none"}`);
}
await writeFile("docs/assets/provider-icons.json", `${JSON.stringify(report, null, 2)}\n`);
