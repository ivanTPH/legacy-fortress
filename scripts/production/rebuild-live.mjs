#!/usr/bin/env node
/* Rebuild the LIVE database from the repository's migrations (owner request, 31 Dec 2026).
 * Live was built by hand and has no migration history, so the missing migrations can't be applied on top.
 * Reads ops/production-rebuild-request.json: { approvedBy, mode: "plan" | "rebuild", manifestSha256 }.
 *  plan:    read-only. Lists what a rebuild would remove and prints the migration manifest checksum.
 *  rebuild: saves the current rows to backup/ (kept as a private 7-day workflow file), empties live's storage
 *           buckets, removes the hand-built schemas and sign-in accounts, then applies every migration in order,
 *           recording each in supabase_migrations.schema_migrations.
 * Refuses unless the API host and database cluster are live's, the data is as small as the owner was shown,
 * and the manifest checksum matches the one the owner approved. Output never includes keys. */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const LIVE_URL = "https://api.mylegacyfortress.com";
const LIVE_CLUSTER = "7662004891128127525";
const LIMITS = { publicRows: 200, users: 10, files: 50 };
const KEEP_SCHEMAS = new Set(["auth", "storage", "extensions", "graphql", "graphql_public", "realtime", "_realtime", "supabase_functions", "supabase_migrations", "vault", "pgsodium", "pgsodium_masks", "net", "_analytics", "cron", "pgbouncer", "information_schema", "_supavisor"]);

const say = (text) => console.log(String(text));
const fail = (message) => { console.log(`::error title=Live rebuild::${String(message).slice(0, 900)}`); process.exit(1); };
process.on("uncaughtException", (e) => fail(e instanceof Error ? e.message : "failed"));
process.on("unhandledRejection", (e) => fail(e instanceof Error ? e.message : "failed"));

const url = String(process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
if (url !== LIVE_URL) fail("target_is_not_live");
if (!key) fail("missing_key");
const request = JSON.parse(readFileSync("ops/production-rebuild-request.json", "utf8"));
if (!["plan", "rebuild"].includes(request.mode)) fail("invalid_mode");
const headers = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };

async function sql(text) {
  const response = await fetch(`${LIVE_URL}/pg/query`, { method: "POST", headers, body: JSON.stringify({ query: text }) });
  const body = await response.text();
  if (!response.ok) {
    let message = body.slice(0, 300);
    try { message = JSON.parse(body).error || JSON.parse(body).message || message; } catch { /* keep */ }
    throw new Error(`pg_${response.status}: ${String(message).slice(0, 400)}`);
  }
  return JSON.parse(body);
}
async function storage(method, path, payload) {
  // Storage refuses a JSON content type with an empty body, so send "{}" on POST and no content type otherwise.
  const { "content-type": _json, ...bare } = headers;
  const body = method === "POST" ? JSON.stringify(payload ?? {}) : undefined;
  const response = await fetch(`${LIVE_URL}/storage/v1${path}`, { method, headers: body ? headers : bare, body });
  const text = await response.text();
  if (!response.ok) throw new Error(`storage_${response.status} ${path}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// Manifest: every migration file and its checksum, in order. The owner approves its single checksum.
const files = readdirSync("supabase/migrations").filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();
const manifest = files.map((f) => `${f} ${createHash("sha256").update(readFileSync(`supabase/migrations/${f}`)).digest("hex")}`).join("\n");
const manifestSha = createHash("sha256").update(manifest).digest("hex");
say(`Migrations: ${files.length}, first ${files[0]}, last ${files.at(-1)}`);
say(`Manifest sha256: ${manifestSha}`);

const [who] = await sql("select (select system_identifier::text from pg_control_system()) as cluster, current_user as role");
if (who.cluster !== LIVE_CLUSTER) fail(`cluster_is_not_live (${who.cluster})`);
say(`Database: live cluster ${who.cluster}, connected as ${who.role}`);

const schemas = (await sql("select nspname as n from pg_namespace where nspname not like 'pg\\_%' order by 1")).map((r) => r.n);
const drop = schemas.filter((s) => !KEEP_SCHEMAS.has(s));
const counts = await sql("select table_schema as s, table_name as t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint as n from information_schema.tables where table_type = 'BASE TABLE' and table_schema = any(string_to_array('" + drop.join(",") + "', ',')) order by 1, 2");
const publicRows = counts.reduce((sum, r) => sum + Number(r.n), 0);
const [auth] = await sql("select (select count(*) from auth.users)::int as users, (select count(*) from storage.objects)::int as files, (select count(*) from storage.buckets)::int as buckets");
say(`Would remove: schemas ${drop.join(", ") || "none"}; ${counts.length} tables holding ${publicRows} rows; ${auth.users} sign-in accounts; ${auth.files} stored files in ${auth.buckets} buckets`);
for (const r of counts.filter((r) => Number(r.n) > 0)) say(`  ${r.s}.${r.t}: ${r.n} rows`);
if (publicRows > LIMITS.publicRows || auth.users > LIMITS.users || auth.files > LIMITS.files) fail(`more data than expected: ${publicRows} rows, ${auth.users} accounts, ${auth.files} files; stopping`);

if (request.mode === "plan") { say("Plan only: nothing changed."); process.exit(0); }
if (request.manifestSha256 !== manifestSha) fail("manifest_not_approved");

// 1. Backup of what is there now (private workflow file, 7 days).
mkdirSync("backup", { recursive: true });
const backup = { takenAt: new Date().toISOString(), cluster: who.cluster, tables: {}, users: [] };
for (const r of counts.filter((r) => Number(r.n) > 0)) backup.tables[`${r.s}.${r.t}`] = await sql(`select * from "${r.s}"."${r.t}"`);
backup.users = await sql("select id, email, created_at from auth.users");
writeFileSync("backup/live-before-rebuild.json", JSON.stringify(backup));
say(`Backup saved: ${Object.keys(backup.tables).length} tables, ${backup.users.length} accounts`);

// 2. Empty and remove storage buckets through the Storage API (direct deletes are blocked by Supabase).
for (const bucket of await storage("GET", "/bucket")) {
  await storage("POST", `/bucket/${encodeURIComponent(bucket.id)}/empty`);
  await storage("DELETE", `/bucket/${encodeURIComponent(bucket.id)}`);
  say(`Removed bucket ${bucket.id}`);
}

// 3. Remove the hand-built schemas and accounts, then restore Supabase's standard public schema grants.
const reset = [
  ...drop.map((s) => `drop schema if exists "${s}" cascade;`),
  "delete from auth.users;",
  "create schema if not exists public;",
  "alter schema public owner to pg_database_owner;",
  "grant usage on schema public to postgres, anon, authenticated, service_role;",
  "grant all on schema public to postgres, service_role;",
  ...["postgres", "supabase_admin"].flatMap((role) => ["tables", "functions", "sequences"].map((kind) => `alter default privileges for role ${role} in schema public grant all on ${kind} to postgres, anon, authenticated, service_role;`)),
  "create schema if not exists supabase_migrations;",
  "create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);",
].join("\n");
await sql(reset);
say("Live schemas reset");

// 4. Apply every migration in order, each in one transaction with its history row.
let applied = 0;
for (const file of files) {
  const text = readFileSync(`supabase/migrations/${file}`, "utf8");
  const record = `\ninsert into supabase_migrations.schema_migrations (version, name) values ('${file.slice(0, 14)}', '${file.slice(15, -4)}') on conflict do nothing;`;
  try { await sql(`${text}\n${record}`); applied += 1; }
  catch (error) { fail(`stopped at ${file} after ${applied} applied: ${error instanceof Error ? error.message : "failed"}`); }
}
const [after] = await sql("select (select count(*) from supabase_migrations.schema_migrations)::int as history, (select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')::int as tables, (select count(*) from storage.buckets)::int as buckets");
say(`Rebuilt: ${applied} migrations applied, history ${after.history}, public tables ${after.tables}, buckets ${after.buckets}`);
console.log(`::notice title=Live rebuild::${applied} migrations applied; ${after.tables} public tables; ${after.buckets} buckets`);
