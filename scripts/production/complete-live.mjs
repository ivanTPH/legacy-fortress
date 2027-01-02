#!/usr/bin/env node
/* Finish the LIVE setup by comparing it with TEST (owner request "Complete and test", 31 Dec 2026).
 * Reads ops/production-complete-request.json:
 *   { approvedBy, coolifyUrl, mode: "plan" | "apply",
 *     app:      { copyFromTest: [KEY], set: {KEY: value} },
 *     supabase: { copyFromTest: [KEY], set: {KEY: value}, restart: bool },
 *     deployApp: bool }
 * plan  : read-only. Lists setting NAMES missing or different on live, and values only for plainly non-secret names.
 * apply : copies the named settings from TEST to live inside Coolify (values are never printed), sets the given
 *         values, restarts the live Supabase service and redeploys the live app if asked, then runs live checks.
 * Talks only to apps/services identified by their domains; refuses if TEST/live cannot be told apart. */
import { readFileSync } from "node:fs";

const say = (t) => console.log(String(t));
const fail = (m) => { console.log(`::error title=Complete live::${String(m).slice(0, 900)}`); process.exit(1); };
process.on("unhandledRejection", (e) => fail(e instanceof Error ? e.message : "failed"));
const token = process.env.COOLIFY_API_TOKEN ?? "";
if (!token) fail("missing_token");
const req = JSON.parse(readFileSync("ops/production-complete-request.json", "utf8"));
const base = String(req.coolifyUrl ?? "").replace(/\/$/, "");
if (!/^https?:\/\/[^/\s]+$/.test(base)) fail("bad coolifyUrl");
const mode = req.mode === "apply" ? "apply" : "plan";

const SECRETISH = /(KEY|SECRET|PASS|TOKEN|JWT|PRIVATE|CREDENTIAL)/i;
const isSafe = (k) => !SECRETISH.test(k);
const show = (k, v) => (isSafe(k) ? JSON.stringify(String(v ?? "")).slice(0, 160) : (v ? "(set)" : "(empty)"));

async function api(method, path, body) {
  const r = await fetch(`${base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, accept: "application/json", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: r.status, ok: r.ok, data };
}
const must = async (method, path, body) => { const r = await api(method, path, body); if (!r.ok) fail(`${method} ${path} ${r.status}: ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };

const hostsOf = (s) => (JSON.stringify(s).match(/[a-z0-9.-]+\.mylegacyfortress\.com|mylegacyfortress\.com/g) ?? []);
const apps = await must("GET", "/applications");
const appHosts = (a) => String(a.fqdn ?? "").split(",").map((d) => d.trim().replace(/^https?:\/\//, "").replace(/[/:].*$/, ""));
const liveApps = apps.filter((a) => appHosts(a).some((h) => h === "mylegacyfortress.com" || h === "www.mylegacyfortress.com"));
const testApps = apps.filter((a) => appHosts(a).includes("test.mylegacyfortress.com"));
if (liveApps.length !== 1 || testApps.length !== 1) fail(`apps: live ${liveApps.length}, test ${testApps.length}`);
const liveApp = liveApps[0]; const testApp = testApps[0];

const services = await must("GET", "/services");
const supa = services.filter((s) => /supabase/i.test(`${s.name} ${s.service_type ?? ""}`));
const detailed = [];
for (const s of supa) detailed.push({ s, hosts: hostsOf(await must("GET", `/services/${s.uuid}`)) });
const liveSupa = detailed.filter((d) => d.hosts.includes("api.mylegacyfortress.com"));
const testSupa = detailed.filter((d) => d.hosts.includes("supabase-test.mylegacyfortress.com"));
if (liveSupa.length !== 1 || testSupa.length !== 1) fail(`supabase services: live ${liveSupa.length}, test ${testSupa.length} (${detailed.map((d) => d.s.name).join(", ")})`);
const live = { app: liveApp.uuid, supa: liveSupa[0].s.uuid }; const test = { app: testApp.uuid, supa: testSupa[0].s.uuid };
say(`Live app ${liveApp.name} · live Supabase ${liveSupa[0].s.name} · TEST app ${testApp.name} · TEST Supabase ${testSupa[0].s.name}`);

async function envs(kind, uuid) {
  const list = await must("GET", `/${kind}/${uuid}/envs`);
  const m = new Map();
  for (const e of Array.isArray(list) ? list : []) if (!e.is_preview) m.set(e.key, e.real_value ?? e.value ?? "");
  return m;
}
const E = {
  liveApp: await envs("applications", live.app), testApp: await envs("applications", test.app),
  liveSupa: await envs("services", live.supa), testSupa: await envs("services", test.supa),
};
const redacted = [...E.testApp.values()].filter((v) => /^\*+$/.test(String(v))).length;
say(`Values readable: ${redacted ? `NO (${redacted} redacted)` : "yes"}`);

function compare(label, l, t) {
  say(`\n== ${label} ==`);
  const keys = [...new Set([...l.keys(), ...t.keys()])].sort();
  for (const k of keys) {
    const lv = l.get(k); const tv = t.get(k);
    if (!l.has(k)) say(`MISSING on live: ${k}  test=${show(k, tv)}`);
    else if (!t.has(k)) say(`live only: ${k}  live=${show(k, lv)}`);
    else if (String(lv) !== String(tv)) say(`differs: ${k}  live=${show(k, lv)}  test=${show(k, tv)}`);
  }
}
compare("App settings", E.liveApp, E.testApp);
// Values of non-secret settings, read one by one (the list call may leave values out).
for (const [label, kind, uuid] of [["TEST app", "applications", test.app], ["live app", "applications", live.app]]) {
  const r = await api("GET", `/${kind}/${uuid}/envs`);
  const sample = (Array.isArray(r.data) ? r.data : []).find((e) => e.key === "NEXT_PUBLIC_SUPABASE_URL");
  say(`${label} env fields: ${sample ? Object.keys(sample).join(",") : "none"}; NEXT_PUBLIC_SUPABASE_URL ${sample ? JSON.stringify(sample.value ?? sample.real_value ?? null).slice(0, 80) : "-"}`);
}
// Supabase compose: which GOTRUE settings each auth container receives (placeholders only, no values).
for (const [label, uuid] of [["TEST", test.supa], ["live", live.supa]]) {
  const d = await must("GET", `/services/${uuid}`);
  const raw = String(d.docker_compose_raw ?? "");
  const lines = raw.split("\n").filter((l) => /GOTRUE_(HOOK|MFA|PASSWORD|EXTERNAL|SITE_URL|URI_ALLOW|MAILER_AUTOCONFIRM|SMTP)/.test(l)).map((l) => l.trim().replace(/(SECRET[^=:]*[=:]\s*)(?!\$\{)\S+/i, "$1(hidden)"));
  say(`\n== ${label} Supabase compose auth lines (${raw.length} chars) ==\n${lines.join("\n")}`);
}
compare("Supabase settings", E.liveSupa, E.testSupa);

async function liveChecks() {
  say("\n== Live checks ==");
  const get = async (u, h = {}) => { try { const r = await fetch(u, { headers: h, redirect: "manual" }); return { s: r.status, t: await r.text() }; } catch (e) { return { s: 0, t: String(e) }; } };
  const v = await get("https://mylegacyfortress.com/api/version"); say(`version ${v.s} ${v.t.slice(0, 160)}`);
  for (const p of ["/", "/sign-in", "/sign-up", "/demo", "/admin", "/how-it-works", "/pricing", "/partners", "/privacy", "/terms"]) {
    const r = await get(`https://mylegacyfortress.com${p}`); say(`page ${p} ${r.s}`);
  }
  const anon = process.env.SUPABASE_ANON_KEY ?? "";
  const st = await get("https://api.mylegacyfortress.com/auth/v1/settings", { apikey: anon });
  try { const j = JSON.parse(st.t); say(`auth settings: providers ${Object.entries(j.external ?? {}).filter(([, on]) => on).map(([k]) => k).join(",")} · signup_disabled ${j.disable_signup} · mailer_autoconfirm ${j.mailer_autoconfirm}`); } catch { say(`auth settings ${st.s}`); }
  const hl = await get("https://api.mylegacyfortress.com/auth/v1/health", { apikey: anon }); say(`auth health ${hl.s} ${hl.t.slice(0, 120)}`);
  const auth = await get(`https://api.mylegacyfortress.com/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent("https://mylegacyfortress.com/auth/callback")}`, { apikey: anon });
  say(`google authorize ${auth.s}`);
}

if (mode === "plan") { await liveChecks(); say("\nPlan only: nothing changed."); process.exit(0); }

async function upsert(kind, uuid, have, key, value) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) fail(`bad name ${key}`);
  const body = { key, value: String(value), is_preview: false };
  const r = have.has(key) ? await api("PATCH", `/${kind}/${uuid}/envs`, body) : await api("POST", `/${kind}/${uuid}/envs`, body);
  if (!r.ok) fail(`${key} not saved (${r.status}): ${JSON.stringify(r.data).slice(0, 200)}`);
  say(`${have.has(key) ? "updated" : "added"} ${key} = ${show(key, value)}`);
}
for (const [kind, uuid, have, src, spec] of [
  ["applications", live.app, E.liveApp, E.testApp, req.app ?? {}],
  ["services", live.supa, E.liveSupa, E.testSupa, req.supabase ?? {}],
]) {
  for (const key of spec.copyFromTest ?? []) {
    const v = src.get(key);
    if (v === undefined || v === "" || /^\*+$/.test(String(v))) fail(`cannot copy ${key}: not readable on TEST`);
    await upsert(kind, uuid, have, key, v);
  }
  for (const [key, value] of Object.entries(spec.set ?? {})) await upsert(kind, uuid, have, key, value);
}
// Live app: switch Auto Deploy off so live changes only through an approved release (owner, 2 Jan 2027).
if (req.liveApp && typeof req.liveApp.autoDeploy === "boolean") {
  const r = await api("PATCH", `/applications/${live.app}`, { is_auto_deploy_enabled: req.liveApp.autoDeploy });
  if (!r.ok) fail(`auto deploy not changed (${r.status}): ${JSON.stringify(r.data).slice(0, 200)}`);
  const after = await must("GET", `/applications/${live.app}`);
  say(`Live app Auto Deploy is now ${after.is_auto_deploy_enabled ? "on" : "off"}`);
}
// TEST sign-in service: settings such as its public address, then a restart (TEST only).
if (req.testSupabase) {
  for (const [key, value] of Object.entries(req.testSupabase.set ?? {})) await upsert("services", test.supa, E.testSupa, key, value);
  if (req.testSupabase.restart) {
    const r = await api("POST", `/services/${test.supa}/restart`); if (!r.ok) { const g = await api("GET", `/services/${test.supa}/restart`); if (!g.ok) fail(`TEST supabase restart ${r.status}/${g.status}`); }
    say("TEST Supabase restarting"); await new Promise((r) => setTimeout(r, 120000));
    const h = await fetch("https://supabase-test.mylegacyfortress.com/auth/v1/health", { headers: { apikey: process.env.TEST_SUPABASE_ANON_KEY ?? "" } }).then((r) => `${r.status}`).catch((e) => String(e));
    say(`TEST auth health after restart: ${h}`);
  }
}
if (req.supabase?.restart) {
  const r = await api("POST", `/services/${live.supa}/restart`); if (!r.ok) { const g = await api("GET", `/services/${live.supa}/restart`); if (!g.ok) fail(`supabase restart ${r.status}/${g.status}`); }
  say("Live Supabase restarting"); await new Promise((r) => setTimeout(r, 90000));
}
if (req.deployApp) {
  const d = await api("POST", `/deploy?uuid=${live.app}&force=false`, { uuid: live.app, force: false });
  if (!d.ok) fail(`deploy ${d.status}`);
  say("Live app redeploying"); const startedAt = Date.now();
  let before = null; try { before = (await (await fetch("https://mylegacyfortress.com/api/version")).json()).timestamp; } catch { /* building */ }
  for (let i = 0; i < 75; i += 1) {
    await new Promise((r) => setTimeout(r, 20000));
    try { const v = await (await fetch("https://mylegacyfortress.com/api/version", { cache: "no-store" })).json(); if (v.timestamp && v.timestamp !== before && Date.parse(v.timestamp) > startedAt - 60000) { say(`redeployed (${v.buildId})`); break; } } catch { /* building */ }
  }
}
await liveChecks();
