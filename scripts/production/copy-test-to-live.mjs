#!/usr/bin/env node
/* Copy the kept accounts from TEST to the freshly rebuilt LIVE database (owner request, 31 Dec 2026).
 * Kept: the owner's account, the demo accounts and everything else TEST holds that isn't tied to an account
 * (partners such as Meadowlight, provider lists). Every other TEST account is left behind.
 *  export (TEST environment): reads TEST's app schemas, sign-in accounts and the kept accounts' files into copy/.
 *  import (live environment): writes them into live, then removes rows of accounts that weren't kept.
 * The passport screenshot the owner asked to leave out is skipped. Output never includes keys or row contents. */
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";

const TEST_URL = "https://supabase-test.mylegacyfortress.com";
const LIVE_URL = "https://api.mylegacyfortress.com";
const LIVE_CLUSTER = "7662004891128127525";
const KEEP_EMAILS = new Set(["ivanyardley@me.com", "staging-demo-shots@example.test", "bill.smith.demo.owner@legacyfortress.test", "bill.smith.demo.reviewer@legacyfortress.test"]);
const APP_SCHEMAS = ["public", "lf_internal", "lf_linked_people_private", "lf_memories_private", "lf_vault_access_private"];
const SKIP_FILE = /Screenshot 2026-12-28 at 16\.58\.07/i;
const PERSON = /(^|_)(user_id|owner|owner_id)$|_user_id$|^created_by$|^user_id$/;

const mode = process.argv[2];
const say = (t) => console.log(String(t));
const fail = (m) => { console.log(`::error title=Copy TEST to live::${String(m).slice(0, 900)}`); process.exit(1); };
process.on("uncaughtException", (e) => fail(e instanceof Error ? e.message : "failed"));
process.on("unhandledRejection", (e) => fail(e instanceof Error ? e.message : "failed"));
const url = String(process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
if (!key) fail("missing_key");
if (mode === "export" && url !== TEST_URL) fail("export_must_read_test");
if (mode === "import" && url !== LIVE_URL) fail("import_must_write_live");
const headers = { apikey: key, authorization: `Bearer ${key}` };

async function sql(text) {
  const r = await fetch(`${url}/pg/query`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ query: text }) });
  const body = await r.text();
  if (!r.ok) { let m = body.slice(0, 300); try { m = JSON.parse(body).error || JSON.parse(body).message || m; } catch { /* keep */ } throw new Error(`pg_${r.status}: ${String(m).slice(0, 400)}`); }
  return JSON.parse(body);
}
const tablesOf = async () => sql(`select table_schema as s, table_name as t from information_schema.tables where table_type = 'BASE TABLE' and table_schema = any(array[${APP_SCHEMAS.map((s) => `'${s}'`).join(",")}]) order by 1, 2`);

if (mode === "export") {
  mkdirSync("copy/files", { recursive: true });
  const users = await sql("select * from auth.users");
  const kept = users.filter((u) => KEEP_EMAILS.has(String(u.email ?? "").toLowerCase()));
  const keptIds = new Set(kept.map((u) => u.id));
  const dropIds = users.filter((u) => !keptIds.has(u.id)).map((u) => u.id);
  say(`TEST accounts: ${users.length}; kept ${kept.length}; left behind ${dropIds.length}`);
  const identities = await sql(`select * from auth.identities where user_id = any(array[${kept.map((u) => `'${u.id}'`).join(",")}]::uuid[])`);
  const factors = await sql(`select * from auth.mfa_factors where factor_type = 'totp' and status = 'verified' and user_id = any(array[${kept.map((u) => `'${u.id}'`).join(",")}]::uuid[])`);
  const data = {};
  const skippedPaths = new Set();
  let rows = 0;
  for (const { s, t } of await tablesOf()) {
    const all = await sql(`select * from "${s}"."${t}"`);
    const keep = all.filter((row) => {
      const people = Object.entries(row).filter(([k, v]) => PERSON.test(k) && typeof v === "string" && /^[0-9a-f-]{36}$/.test(v)).map(([, v]) => v);
      if (people.some((id) => dropIds.includes(id))) return false;
      const text = JSON.stringify(row);
      if (SKIP_FILE.test(text)) { for (const [k, v] of Object.entries(row)) if (/path|storage|object/i.test(k) && typeof v === "string") skippedPaths.add(v); return false; }
      return true;
    });
    if (keep.length) { data[`${s}.${t}`] = keep; rows += keep.length; }
  }
  // Drop rows that point (through any foreign key) at a row that isn't being copied, until nothing changes,
  // so live never holds a row whose parent was left behind on TEST.
  const fks = await sql(`select cn.nspname || '.' || cr.relname as child, pn.nspname || '.' || pr.relname as parent,
      (select string_agg(a.attname, ',' order by k.o) from unnest(c.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n) as cols,
      (select string_agg(a.attname, ',' order by k.o) from unnest(c.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n) as pcols
    from pg_constraint c join pg_class cr on cr.oid = c.conrelid join pg_namespace cn on cn.oid = cr.relnamespace
    join pg_class pr on pr.oid = c.confrelid join pg_namespace pn on pn.oid = pr.relnamespace
    where c.contype = 'f' and cn.nspname = any(array[${APP_SCHEMAS.map((x) => `'${x}'`).join(",")}])`);
  const tableRows = (name) => (name === "auth.users" ? kept : data[name] ?? []);
  const keyOf = (row, cols) => cols.map((c) => row[c]).join("|");
  for (const fk of fks) { fk.cols = String(fk.cols).split(","); fk.pcols = String(fk.pcols).split(","); }
  for (let pass = 0, changed = true; changed && pass < 20; pass += 1) {
    changed = false;
    for (const fk of fks) {
      const list = data[fk.child];
      if (!list) continue;
      const parentKeys = new Set(tableRows(fk.parent).map((r) => keyOf(r, fk.pcols)));
      const next = list.filter((row) => fk.cols.some((c) => row[c] === null || row[c] === undefined) || parentKeys.has(keyOf(row, fk.cols)));
      if (next.length !== list.length) { data[fk.child] = next; changed = true; }
    }
  }
  rows = Object.values(data).reduce((n, list) => n + list.length, 0);
  say(`Rows to copy: ${rows} in ${Object.keys(data).length} tables; files left out by request: ${skippedPaths.size}`);
  const objects = await sql("select bucket_id, name, owner_id::text as owner, metadata->>'mimetype' as type from storage.objects");
  const files = [];
  for (const o of objects) {
    const owner = o.owner || (o.name.match(/[0-9a-f-]{36}/) || [])[0];
    if (owner && dropIds.includes(owner)) continue;
    if (!owner || !keptIds.has(owner)) { if (!/^(offer-images|avatars)$/.test(o.bucket_id)) continue; }
    if (skippedPaths.has(o.name) || [...skippedPaths].some((p) => p.endsWith(o.name)) || SKIP_FILE.test(o.name)) continue;
    const r = await fetch(`${TEST_URL}/storage/v1/object/${o.bucket_id}/${o.name.split("/").map(encodeURIComponent).join("/")}`, { headers });
    if (!r.ok) { say(`file not readable: ${o.bucket_id} (${r.status})`); continue; }
    const local = `copy/files/${files.length}`;
    writeFileSync(local, Buffer.from(await r.arrayBuffer()));
    files.push({ bucket: o.bucket_id, name: o.name, type: o.type || "application/octet-stream", local });
  }
  writeFileSync("copy/data.json", JSON.stringify({ users: kept, identities, factors, data, files, dropIds }));
  say(`Export ready: ${kept.length} accounts, ${identities.length} sign-in identities, ${factors.length} authenticator apps, ${files.length} files`);
  process.exit(0);
}

if (mode === "import") {
  const [who] = await sql("select (select system_identifier::text from pg_control_system()) as cluster, (select count(*) from supabase_migrations.schema_migrations)::int as history, (select count(*) from auth.users)::int as users");
  if (who.cluster !== LIVE_CLUSTER) fail("cluster_is_not_live");
  if (who.history < 125) fail(`live not rebuilt yet (history ${who.history})`);
  if (who.users > 0) fail(`live already has ${who.users} accounts; copy runs once, on a fresh rebuild`);
  const dump = JSON.parse(readFileSync("copy/data.json", "utf8"));
  const tag = "$lfcopy$";
  const lit = (v) => { const j = JSON.stringify(v); if (j.includes(tag)) fail("data contains the quoting tag"); return `${tag}${j}${tag}`; };
  const columns = async (s, t) => (await sql(`select attname as c from pg_attribute where attrelid = '"${s}"."${t}"'::regclass and attnum > 0 and not attisdropped and attgenerated = '' order by attnum`)).map((r) => `"${r.c}"`);
  async function put(s, t, rows) {
    if (!rows.length) return 0;
    const cols = await columns(s, t);
    const present = cols.filter((c) => Object.prototype.hasOwnProperty.call(rows[0], c.slice(1, -1)));
    for (let i = 0; i < rows.length; i += 300) {
      const chunk = rows.slice(i, i + 300);
      await sql(`set session_replication_role = replica;\ninsert into "${s}"."${t}" (${present.join(",")}) overriding system value select ${present.join(",")} from json_populate_recordset(null::"${s}"."${t}", ${lit(chunk)}::json) on conflict do nothing;\nset session_replication_role = origin;`);
    }
    return rows.length;
  }
  await put("auth", "users", dump.users);
  await put("auth", "identities", dump.identities);
  await put("auth", "mfa_factors", dump.factors);
  say(`Accounts copied: ${dump.users.length}`);
  let rows = 0;
  const live = new Set((await tablesOf()).map((r) => `${r.s}.${r.t}`));
  for (const [name, list] of Object.entries(dump.data)) {
    if (!live.has(name)) { say(`not on live, skipped: ${name}`); continue; }
    const [s, t] = name.split(".");
    rows += await put(s, t, list);
  }
  // Serial and identity columns continue after the copied rows.
  await sql(`do $$ declare r record; begin for r in select pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) as seq, table_schema as s, table_name as t, column_name as c from information_schema.columns where table_schema = any(array[${APP_SCHEMAS.map((s) => `'${s}'`).join(",")}]) and pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) is not null loop execute format('select setval(%L, greatest(1, coalesce((select max(%I) from %I.%I), 0)))', r.seq, r.c, r.s, r.t); end loop; end $$;`);
  say(`Rows copied: ${rows}`);
  let copied = 0;
  for (const f of dump.files) {
    const r = await fetch(`${LIVE_URL}/storage/v1/object/${f.bucket}/${f.name.split("/").map(encodeURIComponent).join("/")}`, { method: "POST", headers: { ...headers, "content-type": f.type, "x-upsert": "true" }, body: readFileSync(f.local) });
    if (r.ok) copied += 1; else say(`file not written: ${f.bucket} (${r.status})`);
  }
  say(`Files copied: ${copied} of ${dump.files.length}`);
  const [after] = await sql("select (select count(*) from auth.users)::int as users, (select count(*) from storage.objects)::int as files");
  console.log(`::notice title=Copy TEST to live::${after.users} accounts, ${rows} rows, ${after.files} files on live`);
  process.exit(0);
}
fail("mode must be export or import");
