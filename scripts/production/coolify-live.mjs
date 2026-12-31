#!/usr/bin/env node
/* Point the LIVE app at a tested build, set its live settings and deploy it (owner request, 31 Dec 2026).
 * Reads ops/production-app-request.json: { approvedBy, coolifyUrl, commit, settings: {KEY: value}, generate: [KEY] }.
 * Talks only to the one Coolify application whose domain is mylegacyfortress.com (never test.*), refuses otherwise.
 * Values in "generate" are random secrets made here and sent straight to Coolify; nobody sees them.
 * Waits until https://mylegacyfortress.com/api/version reports the requested commit. Output never includes keys. */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const SITE = "https://mylegacyfortress.com";
const say = (t) => console.log(String(t));
const fail = (m) => { console.log(`::error title=Live app::${String(m).slice(0, 900)}`); process.exit(1); };
process.on("uncaughtException", (e) => fail(e instanceof Error ? e.message : "failed"));
process.on("unhandledRejection", (e) => fail(e instanceof Error ? e.message : "failed"));
const token = process.env.COOLIFY_API_TOKEN ?? "";
if (!token) fail("missing_token");
const request = JSON.parse(readFileSync("ops/production-app-request.json", "utf8"));
const base = String(request.coolifyUrl ?? "").replace(/\/$/, "");
if (!/^https?:\/\/[^/\s]+$/.test(base)) fail("coolifyUrl must be the Coolify address, for example https://coolify.example.com");
if (!/^[0-9a-f]{40}$/.test(String(request.commit ?? ""))) fail("commit must be a full 40-character commit id");

async function api(method, path, body) {
  const r = await fetch(`${base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, accept: "application/json", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: r.status, ok: r.ok, data };
}

const apps = await api("GET", "/applications");
if (!apps.ok) fail(`coolify_${apps.status}: ${JSON.stringify(apps.data).slice(0, 200)}`);
const hosts = (app) => String(app.fqdn ?? "").split(",").map((d) => d.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(Boolean);
const live = apps.data.filter((app) => hosts(app).some((h) => h === "mylegacyfortress.com" || h === "www.mylegacyfortress.com") && !hosts(app).some((h) => h.startsWith("test.")));
if (live.length !== 1) fail(`expected exactly one live app, found ${live.length}`);
const app = live[0];
say(`Live app: ${app.name}; branch ${app.git_branch}; commit ${app.git_commit_sha || "HEAD"}`);

const settings = { ...(request.settings ?? {}) };
for (const key of request.generate ?? []) settings[key] = randomBytes(32).toString("hex");
const existing = await api("GET", `/applications/${app.uuid}/envs`);
const have = new Set((Array.isArray(existing.data) ? existing.data : []).filter((e) => !e.is_preview).map((e) => e.key));
for (const [key, value] of Object.entries(settings)) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) fail(`bad setting name ${key}`);
  if ((request.generate ?? []).includes(key) && have.has(key)) { say(`kept existing ${key}`); continue; }
  const r = have.has(key)
    ? await api("PATCH", `/applications/${app.uuid}/envs`, { key, value, is_preview: false })
    : await api("POST", `/applications/${app.uuid}/envs`, { key, value, is_preview: false });
  if (!r.ok) fail(`setting ${key} not saved (${r.status}): ${JSON.stringify(r.data).slice(0, 200)}`);
  say(`${have.has(key) ? "updated" : "added"} ${key}`);
}

const patch = await api("PATCH", `/applications/${app.uuid}`, { git_branch: request.branch ?? "hosted-uat-preparation-20260715", git_commit_sha: request.commit });
if (!patch.ok) fail(`branch not set (${patch.status}): ${JSON.stringify(patch.data).slice(0, 200)}`);
say(`Live app now builds ${request.branch ?? "hosted-uat-preparation-20260715"} at ${request.commit.slice(0, 12)}`);

const deploy = await api("POST", `/deploy?uuid=${app.uuid}&force=false`, { uuid: app.uuid, force: false });
if (!deploy.ok) fail(`deploy not started (${deploy.status}): ${JSON.stringify(deploy.data).slice(0, 200)}`);
say("Deploy started");
for (let i = 0; i < 90; i += 1) {
  await new Promise((r) => setTimeout(r, 20000));
  try {
    const v = await (await fetch(`${SITE}/api/version`, { cache: "no-store" })).json();
    if (v.commitSha === request.commit) { say(`Live is serving ${request.commit.slice(0, 12)} (env ${v.env})`); console.log(`::notice title=Live app::serving ${request.commit.slice(0, 12)}`); process.exit(0); }
  } catch { /* still building */ }
}
fail("live did not report the requested commit within 30 minutes");
