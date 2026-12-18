import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * Stage C (18 Dec 2026) split the two largest screens into smaller files. Tests that check a screen's source read
 * the screen together with the files it was split into, so they keep checking the same behaviour.
 */
const PARTS = {
  "components/records/UniversalRecordWorkspace.tsx": "components/records/workspace",
  "app/(app)/dashboard/page.tsx": "app/(app)/components/dashboard",
};

export function screenSource(file, root = process.cwd()) {
  const main = readFileSync(path.join(root, file), "utf8");
  const dir = PARTS[file];
  if (!dir) return main;
  const parts = readdirSync(path.join(root, dir))
    .filter((name) => /\.(ts|tsx)$/.test(name) && (dir.endsWith("workspace") || name.startsWith("dashboard")))
    .sort()
    .map((name) => readFileSync(path.join(root, dir, name), "utf8"));
  return [main, ...parts].join("\n");
}
