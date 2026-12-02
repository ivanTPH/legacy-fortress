import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SUGGESTABLE_FIELDS, cleanSuggestedChanges } from "../lib/suggestions/changeFields.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("only value details can be suggested, in the app and the database", () => {
  const sql = read("supabase/migrations/20261202180000_suggested_changes.sql");
  const dbKeys = sql.match(/p_key IN \(([^)]+)\)/)[1].split(",").map((item) => item.trim().replace(/'/g, ""));
  assert.deepEqual(SUGGESTABLE_FIELDS.map((field) => field.key).sort(), dbKeys.sort());
  assert.deepEqual(cleanSuggestedChanges({ estimated_value: "£12,500.50", account_number: "123", notes: " Dec " }), { estimated_value: "12500.50", notes: "Dec" });
});

test("suggesting changes nothing; only the server applies, after the owner approved", () => {
  const sql = read("supabase/migrations/20261202180000_suggested_changes.sql");
  assert.match(sql, /lf_vault_access_private\.suggestion_owner\(p_asset_id\)/);
  assert.match(sql, /v_s\.kind <> 'change' OR v_s\.status <> 'approved' THEN RAISE EXCEPTION/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.lf_apply_change_suggestion\(uuid\) FROM PUBLIC, anon, authenticated;/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.lf_apply_change_suggestion\(uuid\) TO service_role;/);
  assert.match(sql, /write_history\(v_owner, p_asset_id, 'asset', 'suggestion_proposed'/);
  const route = read("app/api/suggestions/[suggestionId]/route.ts");
  assert.match(route, /lf_approve_suggestion[\s\S]{0,600}kind === "change"[\s\S]{0,200}lf_apply_change_suggestion/);
});

test("screens: proposer can suggest a change; owner sees now and suggested before approving", () => {
  assert.match(read("app/(app)/suggestions/page.tsx"), /Suggest a change/);
  const dialog = read("components/suggestions/SuggestionReviewDialog.tsx");
  assert.match(dialog, /Now: \$\{current\[key\]\}/);
  assert.match(dialog, /Suggested: \{value\}/);
});
