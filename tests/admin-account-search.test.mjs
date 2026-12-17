import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { queryAdminAccounts, listAuthUsersNewestFirst } from "../lib/admin/operations.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const row = (n) => ({ id: `u${n}`, email: `p${n}@mail.co.uk`, display_name: `P ${n}`, created_at: `2026-12-0${n}`, last_sign_in_at: null, email_confirmed_at: null, total_count: 2 });

test("Admin search asks the database for one page and maps the rows", async () => {
  let asked;
  const client = { rpc: async (name, args) => { asked = { name, args }; return { data: [row(2), row(1)], error: null }; } };
  const page = await queryAdminAccounts(client, { query: "  Jane ", limit: 20 });
  assert.equal(asked.name, "lf_admin_accounts");
  assert.deepEqual(asked.args, { p_query: "Jane", p_include_tests: false, p_only_ids: null, p_limit: 20, p_offset: 0 });
  assert.equal(page.total, 2);
  assert.equal(page.users[0].user_metadata.display_name, "P 2");
});

test("before the migration is applied, Admin falls back to the Auth API", async () => {
  let authCalls = 0;
  const client = {
    rpc: async () => ({ data: null, error: { message: "function not found" } }),
    auth: { admin: { listUsers: async () => { authCalls += 1; return { data: { users: [{ id: "a", created_at: "2026-01-01" }, { id: "b", created_at: "2026-02-01" }] }, error: null }; } } },
  };
  const users = await listAuthUsersNewestFirst(client);
  assert.equal(authCalls, 1);
  assert.deepEqual(users.map((user) => user.id), ["b", "a"]);
});

test("the migration is service-role only, read-only and shows no record contents", () => {
  const sql = read("supabase/migrations/20261218090000_admin_account_search.sql");
  for (const fn of ["lf_admin_accounts(text, boolean, uuid[], integer, integer)", "lf_admin_account_counts(timestamptz)", "lf_admin_test_account_ids()", "lf_admin_is_test_email(text)"]) {
    assert.ok(sql.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`), fn);
    assert.ok(sql.includes(`GRANT EXECUTE ON FUNCTION public.${fn} TO service_role;`), fn);
  }
  assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE INDEX)\b/);
  assert.doesNotMatch(sql, /public\.(assets|records|documents|contacts)\b/);
  assert.match(sql, /LIMIT least\(greatest\(coalesce\(p_limit, 20\), 1\), 5000\)/);
});
