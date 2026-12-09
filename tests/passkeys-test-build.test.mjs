import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("passkeys switch on for TEST builds only (9 Dec 2026)", () => {
  const config = readFileSync("next.config.ts", "utf8");
  assert.match(config, /passkeysFlag === undefined && publicSupabaseUrl === "https:\/\/supabase-test\.mylegacyfortress\.com"/);
  assert.match(config, /NEXT_PUBLIC_PASSKEYS_ENABLED: passkeysEnabled \? "true" : "false"/);
  const passkeys = readFileSync("lib/auth/passkeys.ts", "utf8");
  assert.match(passkeys, /testDatabase = process\.env\.NEXT_PUBLIC_SUPABASE_URL === "https:\/\/supabase-test\.mylegacyfortress\.com"/);
  assert.match(passkeys, /legacy-fortress\\\.vercel\\\.app\|production/, "production hostnames stay excluded");
});
