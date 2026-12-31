#!/usr/bin/env node
/* Read-only look at the LIVE database (owner request, 31 Dec 2026), before any live change.
 * Runs only the fixed SELECT statements below: which migrations live has, which of the repository's
 * migrations it lacks, and how many rows each public table holds. Never row contents, names or keys.
 * Refuses unless the API host is the live one. Results go to workflow annotations. */
import { readdirSync } from "node:fs";

const LIVE_URL = "https://api.mylegacyfortress.com";
const annotate = (level, text) => console.log(`::${level} title=Live check::${String(text).replace(/[\r\n]+/g, " ").slice(0, 900)}`);
const fail = (message) => { annotate("error", message); process.exit(1); };
process.on("uncaughtException", (error) => fail(error instanceof Error ? error.message : "failed"));
process.on("unhandledRejection", (error) => fail(error instanceof Error ? error.message : "failed"));

const url = String(process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
if (url !== LIVE_URL) fail("target_is_not_live");
if (!key) fail("missing_key");

async function select(sql) {
  if (!/^\s*select\b/i.test(sql) || /;\s*\S/.test(sql)) fail("only_single_select_allowed");
  const response = await fetch(`${LIVE_URL}/pg/query`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ query: sql }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`pg_${response.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

const [identity] = await select("select (select system_identifier::text from pg_control_system()) as cluster, current_database() as db, split_part(version(), ' ', 2) as pg, (select count(*) from information_schema.tables where table_schema = 'supabase_migrations' and table_name = 'schema_migrations')::int as has_history");
annotate("notice", `cluster ${identity.cluster}, database ${identity.db}, PostgreSQL ${identity.pg}, migration history ${identity.has_history ? "present" : "absent"}`);

const repo = readdirSync("supabase/migrations").filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();
const applied = identity.has_history ? (await select("select version from supabase_migrations.schema_migrations order by version")).map((r) => String(r.version)) : [];
const appliedSet = new Set(applied);
const missing = repo.filter((f) => !appliedSet.has(f.slice(0, 14)));
const unknown = applied.filter((v) => !repo.some((f) => f.startsWith(v)));
annotate("notice", `migrations: repository ${repo.length}, live has ${applied.length}, missing ${missing.length}, on live but not in repository ${unknown.length}`);
annotate("notice", `latest on live: ${applied.at(-1) ?? "none"}; first missing: ${missing[0] ?? "none"}; last missing: ${missing.at(-1) ?? "none"}`);
if (unknown.length) annotate("warning", `on live only: ${unknown.slice(0, 40).join(", ")}`);
for (let i = 0; i < missing.length; i += 25) annotate("notice", `missing ${i + 1}-${Math.min(i + 25, missing.length)}: ${missing.slice(i, i + 25).map((f) => f.slice(0, 14)).join(", ")}`);

const counts = await select("select table_name as t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::bigint as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name");
const nonEmpty = counts.filter((r) => Number(r.n) > 0);
annotate("notice", `public tables: ${counts.length}, with rows: ${nonEmpty.length}`);
const line = nonEmpty.map((r) => `${r.t}=${r.n}`);
for (let i = 0; i < line.length; i += 30) annotate("notice", `rows ${line.slice(i, i + 30).join(", ")}`);
const [auth] = await select("select (select count(*) from auth.users)::int as users, (select count(*) from storage.objects)::int as files");
annotate("notice", `sign-in accounts ${auth.users}, stored files ${auth.files}`);
