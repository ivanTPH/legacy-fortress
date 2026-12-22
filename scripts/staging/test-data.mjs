#!/usr/bin/env node
/**
 * TEST test-data clear-out (owner, 28 Nov 2026). TEST Supabase only.
 *
 *   mode "inventory": read only. Lists accounts that look like test data, grouped, and the ones always kept.
 *   mode "delete":    deletes exactly the emails listed in the request (the owner approves the list first). Each
 *                     must still match a test pattern and must not be a kept account; anything else is refused.
 *
 * Always kept: the release-check accounts (uat.*@local.test), the demo screenshot account and the owner's own
 * main address. Real customers' accounts never match a test pattern.
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (URL.replace(/\/$/, "") !== "https://supabase-test.mylegacyfortress.com") throw new Error("TEST only");
const admin = createClient(URL, process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
// The release workflow passes its own clean-up request here (owner, 22 Dec 2026); otherwise the owner-approved file.
const request = JSON.parse(process.env.TEST_DATA_REQUEST || readFileSync("ops/test-data-request.json", "utf8"));

// The public "Bill Smith" demo (lib/demo/config.ts) signs in with the two legacyfortress.test accounts.
const KEEP = new Set(["staging-demo-shots@example.test", "ivanyardley@me.com", "bill.smith.demo.owner@legacyfortress.test", "bill.smith.demo.reviewer@legacyfortress.test"]);
const isKept = (email) => KEEP.has(email) || /^uat\.[a-z]+@local\.test$/.test(email);
function groupOf(email) {
  const [local, domain = ""] = email.split("@");
  if (/^ivanyardley\+/i.test(local)) return "Your ivanyardley+ test aliases";
  if (/^phase3b-idv-|-(owner|recipient|attacker)$/.test(local)) return "Release ID-check runs (throwaway)";
  if (/vault-access|probate|quorum|va-|pq-/.test(local)) return "Release access and probate runs (throwaway)";
  if (/^journeys-\d+-[0-9a-f]{8}-/.test(local)) return "Release journeys runs (throwaway)";
  if (/^staging-admin-boundary-\d+-offers-\d+$/.test(local)) return "Release Offers recipients (throwaway)";
  if (/^staging-admin-boundary-\d+/.test(local)) return "Release Admin check runs (throwaway)";
  if (/\.synthetic$/.test(local)) return "Synthetic demo people";
  if (/^example\.(test|com|net|org)$/.test(domain) || /\.(test|invalid|localhost)$/.test(domain)) return "Other test addresses";
  return null;
}

const users = [];
for (let page = 1; page <= 100; page += 1) {
  const result = await admin.auth.admin.listUsers({ page, perPage: 1000 });
  if (result.error) throw new Error(result.error.message);
  users.push(...result.data.users);
  if (result.data.users.length < 1000) break;
}

const groups = new Map();
const kept = [];
let real = 0;
const realDomains = new Map();
for (const user of users) {
  const email = String(user.email ?? "").toLowerCase();
  if (isKept(email)) { kept.push(email); continue; }
  const group = groupOf(email);
  if (!group) { real += 1; const domain = email.split("@")[1] || "(no email)"; realDomains.set(domain, (realDomains.get(domain) ?? 0) + 1); continue; }
  groups.set(group, [...(groups.get(group) ?? []), { id: user.id, email, created: String(user.created_at ?? "").slice(0, 10), createdAt: String(user.created_at ?? "") }]);
}

if (request.mode === "inventory") {
  console.log(`TestData: total_accounts=${users.length} real_or_unmatched=${real} kept=${kept.length}`);
  console.log(`TestData: kept ${kept.sort().join(", ")}`);
  // Accounts that don't look like tests: email domains and counts only, never addresses.
  console.log(`TestData: not-test domains ${[...realDomains].sort((a, b) => b[1] - a[1]).map(([domain, n]) => `${domain}=${n}`).join(", ")}`);
  for (const [group, rows] of [...groups].sort()) {
    console.log(`TestData: group "${group}" count=${rows.length}`);
    // Throwaway release runs are listed by count only; named groups are listed in full for the owner to check.
    if (!/throwaway/.test(group)) for (const row of rows.sort((a, b) => a.email.localeCompare(b.email))) console.log(`TestData:   ${row.email} (created ${row.created})`);
  }
} else if (request.mode === "delete") {
  const approved = new Set((request.emails ?? []).map((email) => String(email).toLowerCase()));
  const approvedGroups = new Set(request.groups ?? []);
  let deleted = 0;
  let refused = 0;
  let skippedRecent = 0;
  for (const [group, rows] of groups) {
    for (const row of rows) {
      if (!approved.has(row.email) && !approvedGroups.has(group)) continue;
      // Leave accounts from the last two hours: a release check may be using them right now.
      if (Date.parse(row.createdAt) > Date.now() - 2 * 60 * 60 * 1000) { skippedRecent += 1; continue; }
      if (isKept(row.email)) { refused += 1; continue; }
      const result = await admin.auth.admin.deleteUser(row.id);
      if (result.error) { refused += 1; console.log(`TestData: could not delete ${row.email}: ${result.error.message}`); } else deleted += 1;
    }
  }
  console.log(`TestData: deleted=${deleted} refused=${refused} left_recent=${skippedRecent}`);
} else if (request.mode === "delete-with-test-rows" || request.mode === "clear-release-accounts") {
  // Owner request (22 Dec 2026): the throwaway release-check accounts that "delete" could not remove, because the
  // database keeps rows they created (test offers, access cases, legal authorities, nominations). For each approved
  // test account: delete those rows first, but ONLY rows where every person on the row is also a test account (or
  // empty); any row that touches a real account (including the owner's) is left and reported. Then delete the account.
  const approvedGroups = new Set(request.groups ?? []);
  const testIds = new Set();
  if (request.mode === "clear-release-accounts") {
    // Owner decision (22 Dec 2026 22:24): the release checks' throwaway accounts (every @example.test address and the
    // release groups) are removed at the end of each release, and once now for the backlog. Kept accounts never.
    for (const user of users) {
      const email = String(user.email ?? "").toLowerCase();
      if (!email || isKept(email)) continue;
      if (email.endsWith("@example.test") || String(groupOf(email) ?? "").startsWith("Release ")) testIds.add(user.id);
    }
    // Offers made only by synthetic accounts (owner-approved database change 20261222230000): removed first.
    let campaigns = 0;
    for (const id of testIds) {
      const purged = await admin.rpc("lf_purge_synthetic_offers", { p_user: id });
      if (purged.error) { if (!/function|schema cache/i.test(purged.error.message)) console.log(`TestData: offers not purged for ${id.slice(0, 8)}: ${purged.error.message}`); }
      else campaigns += Number(purged.data ?? 0);
    }
    console.log(`TestData: release accounts found=${testIds.size} synthetic_campaigns_removed=${campaigns}`);
  } else {
    for (const [group, rows] of groups) if (approvedGroups.has(group)) for (const row of rows) if (!isKept(row.email) && Date.parse(row.createdAt) <= Date.now() - 2 * 60 * 60 * 1000) testIds.add(row.id);
  }
  const allIds = new Set(users.map((user) => user.id));
  const isPersonColumn = (key) => /(^|_)(user_id|by|owner)$|_user_id$|^created_by$|^updated_by$/.test(key);
  const touchesReal = (row) => Object.entries(row).some(([key, value]) => isPersonColumn(key) && typeof value === "string" && allIds.has(value) && !testIds.has(value));
  // Children before parents, so one test row never blocks another.
  const BLOCKERS = [
    ["access_operations_case_notes", ["created_by"]], ["identity_verification_review_notes", ["created_by"]],
    ["legal_authority_reviews", ["reviewer_user_id"]], ["legal_authority_use_requests", ["reviewed_by"]],
    ["vault_nomination_records", ["created_by"]], ["record_links", ["created_by"]],
    ["vault_nominations", ["created_by", "cancelled_by"]], ["legal_authorities", ["activated_by", "created_by"]],
    ["access_operations_cases", ["created_by", "updated_by"]], ["verification_requests", ["reviewed_by"]],
    ["admin_offer_campaigns", ["created_by", "approved_by", "sent_by"]], ["offer_email_templates", ["created_by"]],
    ["offer_segments", ["created_by"]], ["offer_providers", ["created_by"]],
  ];
  const ids = [...testIds];
  let rowsDeleted = 0;
  let rowsKept = 0;
  for (const [table, columns] of BLOCKERS) {
    for (const column of columns) {
      for (let start = 0; start < ids.length; start += 100) {
        const chunk = ids.slice(start, start + 100);
        const found = await admin.from(table).select("*").in(column, chunk);
        if (found.error) { console.log(`TestData: ${table}.${column} not read: ${found.error.message}`); break; }
        const safe = found.data.filter((row) => !touchesReal(row));
        rowsKept += found.data.length - safe.length;
        for (const row of found.data) if (touchesReal(row)) console.log(`TestData: kept ${table} row ${String(row.id ?? "").slice(0, 8)} (involves a real account)`);
        if (!safe.length || !safe.every((row) => row.id)) continue;
        const removed = await admin.from(table).delete().in("id", safe.map((row) => row.id));
        if (removed.error) console.log(`TestData: ${table} rows not deleted: ${removed.error.message}`); else rowsDeleted += safe.length;
      }
    }
  }
  let deleted = 0;
  let refused = 0;
  for (const id of ids) {
    const result = await admin.auth.admin.deleteUser(id);
    if (result.error) { refused += 1; if (refused <= 15) console.log(`TestData: still could not delete ${id.slice(0, 8)}: ${result.error.message}`); } else deleted += 1;
  }
  console.log(`TestData: test_rows_deleted=${rowsDeleted} rows_kept_real=${rowsKept} accounts_deleted=${deleted} still_refused=${refused}`);
} else if (request.mode === "delete-all-except-kept") {
  // Owner decision (22 Dec 2026 07:34, "Confirm delete all except mine and the demo accounts"): a fresh start on TEST.
  // Keeps the owner, the demo accounts and the release-check accounts (isKept). Lists the real people's addresses
  // first, so the owner can invite them back. Rows that involve a kept account are never touched.
  const keptIds = new Set(users.filter((user) => isKept(String(user.email ?? "").toLowerCase())).map((user) => user.id));
  const recentCut = Date.now() - 30 * 60 * 1000;
  const doomed = users.filter((user) => !keptIds.has(user.id) && Date.parse(String(user.created_at ?? "")) <= recentCut);
  const doomedIds = new Set(doomed.map((user) => user.id));
  for (const user of doomed) {
    const email = String(user.email ?? "").toLowerCase();
    if (email && !groupOf(email)) console.log(`TestData: real ${email} (created ${String(user.created_at ?? "").slice(0, 10)}, confirmed ${user.email_confirmed_at ? "yes" : "no"}, last sign-in ${String(user.last_sign_in_at ?? "never").slice(0, 10)})`);
  }
  const isPersonColumn = (key) => /(^|_)(user_id|by|owner)$|_user_id$|^created_by$|^updated_by$/.test(key);
  const touchesKept = (row) => Object.entries(row).some(([key, value]) => isPersonColumn(key) && typeof value === "string" && keptIds.has(value));
  async function purge(table, column, ids) {
    let removed = 0;
    for (let start = 0; start < ids.length; start += 100) {
      const found = await admin.from(table).select("*").in(column, ids.slice(start, start + 100));
      if (found.error) return removed; // table or column not present: nothing to do
      const safe = found.data.filter((row) => row.id && !touchesKept(row));
      if (!safe.length) continue;
      const gone = await admin.from(table).delete().in("id", safe.map((row) => row.id));
      if (gone.error) console.log(`TestData: ${table}.${column} rows not deleted: ${gone.error.message} ${gone.error.details ?? ""}`); else removed += safe.length;
    }
    return removed;
  }
  let deleted = 0;
  let refusedIds = [];
  for (const user of doomed) {
    const result = await admin.auth.admin.deleteUser(user.id);
    if (result.error) refusedIds.push(user.id); else deleted += 1;
  }
  console.log(`TestData: first pass deleted=${deleted} refused=${refusedIds.length}`);
  if (refusedIds.length) {
    // Children before parents. Rows created by, decided by or owned by an account being deleted.
    const TABLES = [
      ["access_operations_case_notes", ["created_by"]], ["identity_verification_review_notes", ["created_by"]],
      ["legal_authority_reviews", ["reviewer_user_id", "owner_user_id"]], ["legal_authority_use_requests", ["reviewed_by", "owner_user_id"]],
      ["vault_nomination_records", ["created_by", "owner_user_id"]], ["record_links", ["created_by", "owner_user_id"]],
      ["legal_authorities", ["activated_by", "created_by", "owner_user_id"]], ["vault_nominations", ["created_by", "cancelled_by", "owner_user_id"]],
      ["access_operations_cases", ["created_by", "updated_by", "owner_user_id"]], ["verification_requests", ["reviewed_by"]],
      ["admin_offer_campaigns", ["created_by", "approved_by", "sent_by", "partner_decided_by"]], ["offer_email_templates", ["created_by"]],
      ["offer_segments", ["created_by"]], ["offer_providers", ["created_by"]],
    ];
    let rows = 0;
    for (const [table, columns] of TABLES) for (const column of columns) rows += await purge(table, column, refusedIds);
    console.log(`TestData: rows removed so far=${rows}`);
    const still = [];
    for (const id of refusedIds) {
      const result = await admin.auth.admin.deleteUser(id);
      if (result.error) still.push(id); else deleted += 1;
    }
    // Last resort for what remains: remove the account's own top-level records one table at a time, reporting the
    // database's reason if any is held, so the exact blocker is known.
    for (const id of still.slice(0, 400)) {
      for (const [table, column] of [["contact_invitations", "owner_user_id"], ["contacts", "owner_user_id"], ["documents", "owner_user_id"], ["extraction_suggestions", "owner_user_id"], ["wallets", "owner_user_id"], ["assets", "owner_user_id"], ["records", "owner_user_id"]]) {
        const gone = await admin.from(table).delete().eq(column, id);
        if (gone.error) console.log(`TestData: blocker ${id.slice(0, 8)} ${table}: ${gone.error.message} ${gone.error.details ?? ""}`);
      }
      const result = await admin.auth.admin.deleteUser(id);
      if (result.error) refusedIds = [...refusedIds]; else deleted += 1;
    }
  }
  const left = [];
  for (let page = 1; page <= 100; page += 1) {
    const result = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (result.error) break;
    left.push(...result.data.users);
    if (result.data.users.length < 1000) break;
  }
  console.log(`TestData: deleted=${deleted} accounts_left=${left.length}`);
  for (const user of left) if (!keptIds.has(user.id)) console.log(`TestData: left ${String(user.email ?? "(no email)").replace(/^(.{3}).*@/, "$1…@")} ${user.id.slice(0, 8)}`);
} else if (request.mode === "owner-partner-undo") {
  // Owner report (22 Dec 2026 16:51): opening the Meadowlight test link and then signing in tied the owner's own account
  // to the test partner (a bug: links must only apply to new sign-ups). Undo exactly that, on the owner's account only:
  // remove a still-pending link to the TEST partner, and put back the free allowance the link set to 0. Logs before/after.
  const owner = users.find((user) => String(user.email ?? "").toLowerCase() === "ivanyardley@me.com");
  if (!owner) throw new Error("owner account not found");
  const org = await admin.from("enterprise_organisations").select("id").eq("legal_name", "Meadowlight Funeral Plans (TEST partner, fictional)").maybeSingle();
  if (org.error || !org.data) throw new Error("test partner not found");
  const show = async (when) => {
    const ref = await admin.from("partner_referrals").select("organisation_id,status,code_id,referred_at").eq("user_id", owner.id).maybeSingle();
    const plan = await admin.from("billing_profiles").select("account_plan,plan_source,plan_status,record_limit,invitation_limit").eq("user_id", owner.id).maybeSingle();
    const r = ref.data ? `${ref.data.organisation_id === org.data.id ? "TEST partner" : "another partner"} ${ref.data.status} since ${ref.data.referred_at}` : "none";
    console.log(`TestData: ${when}: partner link=${r} | plan=${plan.data ? `${plan.data.account_plan}/${plan.data.plan_source}/${plan.data.plan_status} records=${plan.data.record_limit} invitations=${plan.data.invitation_limit}` : "none"}`);
    return { ref: ref.data, plan: plan.data };
  };
  const before = await show("before");
  if (before.ref && before.ref.organisation_id === org.data.id && before.ref.status === "pending") {
    const removed = await admin.from("partner_referrals").delete().eq("user_id", owner.id).eq("organisation_id", org.data.id).eq("status", "pending");
    if (removed.error) throw new Error(`link not removed: ${removed.error.message}`);
  }
  const plan = before.plan;
  if (plan && plan.account_plan !== "premium" && plan.plan_source === "manual" && Number(plan.record_limit) === 0) {
    // Every existing free account was given 10 on 20 Dec 2026 (the owner-approved free-ten migration), so 10 restores it.
    const restored = await admin.from("billing_profiles").update({ record_limit: 10, invitation_limit: 10, updated_at: new Date().toISOString() }).eq("user_id", owner.id).eq("record_limit", 0);
    if (restored.error) throw new Error(`allowance not restored: ${restored.error.message}`);
  }
  await show("after");
} else if (request.mode === "seed-test-partner") {
  // Owner request (22 Dec 2026): a test partner to show white-label branding. Meadowlight Funeral Plans is a made-up
  // brand (not a real company's name, logo or colours), clearly marked as a test. Safe to run again: it updates
  // the same organisation. Creates no customers and changes no accounts.
  const LEGAL = "Meadowlight Funeral Plans (TEST partner, fictional)";
  const found = await admin.from("enterprise_organisations").select("id").eq("legal_name", LEGAL).maybeSingle();
  let orgId = found.data?.id;
  if (!orgId) {
    const made = await admin.from("enterprise_organisations").insert({ legal_name: LEGAL, trading_name: "Meadowlight Funeral Plans", organisation_type: "funeral_provider", status: "active" }).select("id").single();
    if (made.error) throw new Error(`Organisation not created: ${made.error.message}`);
    orgId = made.data.id;
  }
  const logoPath = `partners/${orgId}.png`;
  const logo = (await import("node:fs")).readFileSync("ops/assets/meadowlight-logo.png");
  const upload = await admin.storage.from("offer-images").upload(logoPath, logo, { contentType: "image/png", upsert: true });
  if (upload.error) throw new Error(`Logo not uploaded: ${upload.error.message}`);
  const brand = {
    organisation_id: orgId, display_name: "Meadowlight Funeral Plans", logo_path: logoPath,
    primary_color: "#2F5D50", accent_color: "#7A3E5D", icon_style: "rounded",
    support_email: "hello@meadowlight.example", support_phone: "01632 960000",
    welcome_text: "Welcome from Meadowlight. Your funeral plan, your wishes and the things your family will need, kept safe in one place.",
    status: "published", updated_at: new Date().toISOString(),
    // Partner imagery and a preview code (owner, 22 Dec 2026): the family picture, a robin, and code pc5454.
    scene: "family", companion: "robin",
    preview_code_hash: (await import("node:crypto")).createHash("sha256").update("pc5454").digest("hex"),
  };
  const saved = await admin.from("partner_brands").upsert(brand, { onConflict: "organisation_id" });
  if (saved.error) throw new Error(`Brand not saved: ${saved.error.message}`);
  const code = await admin.from("partner_referral_codes").upsert({ organisation_id: orgId, code: "meadowlight-test", label: "Test partner link", status: "active" }, { onConflict: "code" });
  if (code.error) throw new Error(`Link not saved: ${code.error.message}`);
  console.log(`TestData: test partner ready org=${orgId.slice(0, 8)} link=/p/meadowlight-test`);
} else if (request.mode === "bin-owner-records") {
  // Owner request (28 Nov 2026): move named synthetic records in the owner's own account to Recently deleted
  // (restorable for 30 days), exactly as the app's Delete does, and report any database error so the cause of a
  // failed in-app delete is known. Only the owner's own account, only the section, category and exact title given.
  const owner = users.find((user) => String(user.email ?? "").toLowerCase() === "ivanyardley@me.com");
  if (!owner) throw new Error("owner account not found");
  const { section, category, title } = request;
  if (!section || !category || !title) throw new Error("section, category and title are required");
  const found = await admin.from("records").select("*").eq("owner_user_id", owner.id).eq("section_key", section).eq("category_key", category).eq("title", title);
  if (found.error) throw new Error(found.error.message);
  const assets = await admin.from("assets").select("id", { count: "exact", head: true }).eq("owner_user_id", owner.id).eq("section_key", section).eq("title", title).is("deleted_at", null);
  console.log(`TestData: matching records=${found.data.length} matching assets=${assets.count ?? "?"}`);
  for (const row of found.data) {
    const attachments = await admin.from("attachments").select("*").eq("record_id", row.id).eq("owner_user_id", owner.id);
    const contacts = await admin.from("record_contacts").select("*").eq("record_id", row.id).eq("owner_user_id", owner.id);
    console.log(`TestData: record ${row.id.slice(0, 8)} attachments=${attachments.data?.length ?? attachments.error?.message} contacts=${contacts.data?.length ?? contacts.error?.message}`);
    const bin = await admin.from("deleted_items").insert({
      owner_user_id: owner.id, item_id: row.id, title: String(row.title || row.provider_name || "").slice(0, 200), section_key: row.section_key, category_key: row.category_key,
      record_row: row, attachment_rows: attachments.data ?? [], contact_rows: contacts.data ?? [],
    }).select("id").single();
    if (bin.error) { console.log(`TestData: could not add to Recently deleted: ${bin.error.message} (${bin.error.code ?? ""})`); continue; }
    const removed = await admin.from("records").delete().eq("id", row.id).eq("owner_user_id", owner.id);
    if (removed.error) {
      console.log(`TestData: delete refused: ${removed.error.message} (${removed.error.code ?? ""}) ${removed.error.details ?? ""}`);
      await admin.from("deleted_items").delete().eq("id", bin.data.id);
      continue;
    }
    console.log(`TestData: moved to Recently deleted (${bin.data.id.slice(0, 8)})`);
  }
} else if (request.mode === "legacy-named-inventory") {
  // Owner request (29 Nov 2026), read only: on the owner's wills and powers of attorney, compare the old saved contact
  // list (record_contacts, which fed the "executor · Bob Smith" line) with the people actually named (record_links).
  const owner = users.find((user) => String(user.email ?? "").toLowerCase() === "ivanyardley@me.com");
  if (!owner) throw new Error("owner account not found");
  const records = await admin.from("records").select("id,title,category_key,summary").eq("owner_user_id", owner.id).eq("section_key", "legal").in("category_key", ["wills", "power-of-attorney"]);
  if (records.error) throw new Error(records.error.message);
  for (const record of records.data) {
    const legacy = await admin.from("record_contacts").select("contact_name,contact_role,contact_id").eq("owner_user_id", owner.id).eq("record_id", record.id);
    const links = await admin.from("record_links").select("person_id,role").eq("owner_user_id", owner.id).eq("record_type", "record").eq("record_id", record.id).is("removed_at", null);
    const ids = (links.data ?? []).map((link) => link.person_id);
    const people = ids.length ? await admin.from("contacts").select("id,full_name").in("id", ids) : { data: [] };
    const named = (links.data ?? []).map((link) => `${(people.data ?? []).find((person) => person.id === link.person_id)?.full_name ?? "?"} (${link.role})`);
    const namedNames = new Set(named.map((text) => text.replace(/ \(.*$/, "").toLowerCase()));
    const old = (legacy.data ?? []).map((row) => `${row.contact_name || "(no name)"} (${row.contact_role || "no role"})${namedNames.has(String(row.contact_name ?? "").toLowerCase()) ? " - also named" : " - NOT named"}`);
    console.log(`TestData: ${record.category_key} "${record.title}" | saved line: "${record.summary ?? ""}" | named now: ${named.join(", ") || "nobody"} | old list: ${old.join(", ") || "empty"}`);
  }
} else if (request.mode === "drop-legacy-named") {
  // Owner decision (29 Nov 2026): drop named people from the OLD saved list on one of the owner's wills/powers of
  // attorney (they're not named on it). Only the exact record title and names given; also clears the stale saved line.
  const owner = users.find((user) => String(user.email ?? "").toLowerCase() === "ivanyardley@me.com");
  if (!owner) throw new Error("owner account not found");
  const names = (request.names ?? []).map((name) => String(name).trim().toLowerCase()).filter(Boolean);
  if (!request.title || !names.length) throw new Error("title and names are required");
  const records = await admin.from("records").select("id,summary").eq("owner_user_id", owner.id).eq("section_key", "legal").in("category_key", ["wills", "power-of-attorney"]).eq("title", request.title);
  if (records.error) throw new Error(records.error.message);
  for (const record of records.data) {
    const legacy = await admin.from("record_contacts").select("id,contact_name").eq("owner_user_id", owner.id).eq("record_id", record.id);
    const drop = (legacy.data ?? []).filter((row) => names.includes(String(row.contact_name ?? "").trim().toLowerCase()));
    if (drop.length) {
      const removed = await admin.from("record_contacts").delete().eq("owner_user_id", owner.id).in("id", drop.map((row) => row.id));
      console.log(`TestData: removed ${drop.length} old entr${drop.length === 1 ? "y" : "ies"}${removed.error ? ` (error: ${removed.error.message})` : ""}`);
    }
    const remaining = (legacy.data ?? []).length - drop.length;
    if (!remaining) {
      const cleared = await admin.from("records").update({ summary: null }).eq("owner_user_id", owner.id).eq("id", record.id);
      console.log(`TestData: cleared the old saved line${cleared.error ? ` (error: ${cleared.error.message})` : ""}`);
    }
  }
} else if (request.mode === "owner-activity-audit") {
  // Owner request (30 Nov 2026), read only: are the Inbox and notifications driven by what the owner actually did?
  // Reports kinds, names of the owner's own People and times only; no record contents.
  const owner = users.find((user) => String(user.email ?? "").toLowerCase() === "ivanyardley@me.com");
  if (!owner) throw new Error("owner account not found");
  const contacts = await admin.from("contacts").select("id,full_name,linked_user_id,invite_status").eq("owner_user_id", owner.id);
  const nameOf = new Map((contacts.data ?? []).map((row) => [row.id, row.full_name]));
  const noms = await admin.from("vault_nominations").select("person_id,status,notify_person,created_at,updated_at").eq("owner_user_id", owner.id).order("created_at", { ascending: false });
  for (const row of noms.data ?? []) console.log(`TestData: nomination ${nameOf.get(row.person_id) ?? "?"} status=${row.status} tell_them=${row.notify_person} created=${row.created_at} updated=${row.updated_at}`);
  // Notifications the owner's nominated people received about nominations (kind and time only).
  const nominated = new Set((noms.data ?? []).map((row) => row.person_id));
  for (const person of (contacts.data ?? []).filter((row) => nominated.has(row.id))) {
    if (!person.linked_user_id) { console.log(`TestData: ${person.full_name} has no account yet, so no in-app notification is possible`); continue; }
    const got = await admin.from("user_notifications").select("kind,created_at,read_at").eq("recipient_user_id", person.linked_user_id).in("kind", ["nomination_added", "nomination_ended", "release_approved"]).order("created_at", { ascending: false }).limit(10);
    console.log(`TestData: ${person.full_name} nomination notifications=${JSON.stringify((got.data ?? []).map((x) => ({ kind: x.kind, at: x.created_at, read: Boolean(x.read_at) })))}${got.error ? ` error ${got.error.message}` : ""}`);
  }
  const events = await admin.from("invitation_events").select("event_type,created_at,contact_invitations(contact_name)").eq("owner_user_id", owner.id).order("created_at", { ascending: false }).limit(15);
  for (const row of events.data ?? []) console.log(`TestData: owner inbox event ${row.event_type} for ${row.contact_invitations?.contact_name ?? "?"} at=${row.created_at}`);
  for (const row of (contacts.data ?? []).filter((item) => /bob smith/i.test(String(item.full_name ?? "")))) {
    const inv = await admin.from("contact_invitations").select("invitation_status,created_at,sent_at,contact_email").eq("owner_user_id", owner.id).eq("contact_id", row.id).order("created_at", { ascending: false });
    const links = await admin.from("record_links").select("record_id,role,removed_at").eq("owner_user_id", owner.id).eq("person_id", row.id);
    const grants = await admin.from("account_access_grants").select("activation_status").eq("owner_user_id", owner.id).eq("contact_id", row.id);
    console.log(`TestData: Bob Smith contact invite_status=${row.invite_status} invitations=${JSON.stringify((inv.data ?? []).map((x) => ({ status: x.invitation_status, created: x.created_at, sent: x.sent_at, email_domain: String(x.contact_email ?? "").split("@")[1] ?? "" })))} roles=${JSON.stringify((links.data ?? []).map((x) => ({ role: x.role, active: !x.removed_at })))} access=${JSON.stringify((grants.data ?? []).map((x) => x.activation_status))}`);
  }
} else if (request.mode === "synthetic-inventory" || request.mode === "synthetic-tidy") {
  // Owner request (6 Dec 2026, "Yes" to tidying TEST): leftovers from automatic release checks only.
  // inventory: read only, counts and names of what a tidy would remove. tidy: removes exactly those, and only
  // throwaway release accounts older than two hours (a check may be using newer ones). Never kept accounts,
  // never the owner's own accounts or aliases, never "Other test addresses" or "Synthetic demo people".
  const THROWAWAY = new Set([...groups.keys()].filter((group) => /throwaway/.test(group)));
  // A tidy uses the inventory's own cut-off (request.before), so it never takes accounts the owner wasn't shown.
  const cutoff = Math.min(Date.now() - 2 * 60 * 60 * 1000, request.before ? Date.parse(request.before) : Infinity);
  const throwaway = [...groups].filter(([group]) => THROWAWAY.has(group)).flatMap(([, rows]) => rows).filter((row) => Date.parse(row.createdAt) < cutoff && !isKept(row.email));
  const ids = new Set(throwaway.map((row) => row.id));
  const inIds = async (table, column, select = "id") => {
    let found = 0;
    const list = [...ids];
    for (let start = 0; start < list.length; start += 200) {
      const res = await admin.from(table).select(select, { count: "exact", head: true }).in(column, list.slice(start, start + 200));
      if (!res.error) found += res.count ?? 0;
    }
    return found;
  };
  // Offer data made by release checks, also limited to before the cut-off (later runs' data stays until a later tidy).
  const before = new Date(cutoff).toISOString();
  const campaigns = await admin.from("admin_offer_campaigns").select("id,name,status,created_by").like("name", "Synthetic campaign %").lt("created_at", before);
  const providers = await admin.from("offer_providers").select("id,name").like("name", "Synthetic Will Co %").lt("created_at", before);
  const templates = await admin.from("offer_email_templates").select("id,name").like("name", "Synthetic%").lt("created_at", before);
  const counts = {
    accounts: throwaway.length,
    attorney_requests: await inIds("legal_authority_use_requests", "owner_user_id"),
    powers_of_attorney: await inIds("legal_authorities", "owner_user_id"),
    joint_copies: await inIds("joint_record_copies", "owner_user_id"),
    nominations: await inIds("vault_nominations", "owner_user_id"),
    suggestions: await inIds("record_suggestions", "owner_user_id"),
    death_reports: await inIds("death_reports", "owner_user_id"),
    probate_cases: await inIds("probate_cases", "owner_user_id"),
    records: await inIds("records", "owner_user_id"),
    assets: await inIds("assets", "owner_user_id"),
    offer_campaigns: (campaigns.data ?? []).length,
    offer_providers: (providers.data ?? []).length,
    offer_templates: (templates.data ?? []).length,
  };
  for (const [group, rows] of [...groups].filter(([group]) => THROWAWAY.has(group)).sort()) console.log(`TestData: throwaway group "${group}" older_than_2h=${rows.filter((row) => Date.parse(row.createdAt) < cutoff).length} newer=${rows.filter((row) => Date.parse(row.createdAt) >= cutoff).length}`);
  console.log(`TestData: would_remove ${Object.entries(counts).map(([key, value]) => `${key}=${value}`).join(" ")}`);
  console.log(`TestData: campaigns ${(campaigns.data ?? []).map((row) => `${row.name} [${row.status}]`).join("; ") || "none"}`);
  console.log(`TestData: providers ${(providers.data ?? []).map((row) => row.name).join("; ") || "none"}`);
  console.log(`TestData: not touched: ${[...groups.keys()].filter((group) => !THROWAWAY.has(group)).map((group) => `${group}=${groups.get(group).length}`).join(", ")}; kept=${kept.length}; real_or_unmatched=${real}`);
  if (request.mode === "synthetic-tidy") {
    if (!request.expect || !request.before) throw new Error("refused: a tidy needs the approved count and cut-off");
    if (counts.accounts > Number(request.expect.accounts)) throw new Error(`refused: approved ${request.expect.accounts} accounts, found ${counts.accounts}`);
    if (counts.offer_campaigns > Number(request.expect.offer_campaigns ?? 0) || counts.offer_providers > Number(request.expect.offer_providers ?? 0)) throw new Error("refused: more offer data than approved");
    let removedCampaigns = 0; let removedProviders = 0; let removedTemplates = 0; let removedAccounts = 0; let failedAccounts = 0;
    for (const row of campaigns.data ?? []) { const gone = await admin.from("admin_offer_campaigns").delete().eq("id", row.id); if (!gone.error) removedCampaigns += 1; }
    for (const row of providers.data ?? []) { const gone = await admin.from("offer_providers").delete().eq("id", row.id); if (!gone.error) removedProviders += 1; }
    for (const row of templates.data ?? []) { const gone = await admin.from("offer_email_templates").delete().eq("id", row.id); if (!gone.error) removedTemplates += 1; }
    for (const row of throwaway) {
      const result = await admin.auth.admin.deleteUser(row.id);
      if (result.error) { failedAccounts += 1; if (failedAccounts <= 5) console.log(`TestData: could not remove one account (${result.error.message.slice(0, 100)})`); } else removedAccounts += 1;
    }
    console.log(`TestData: removed campaigns=${removedCampaigns} providers=${removedProviders} templates=${removedTemplates} accounts=${removedAccounts} accounts_not_removed=${failedAccounts}`);
  }
} else if (request.mode === "tidy-demo-blank-contacts") {
  // Owner request (3 Dec 2026, "Do all please"): remove the blank "Contact" people left by earlier phone checks on the
  // synthetic screenshot account only. Only rows named exactly "Contact" with no email, phone, linked user,
  // invitation, access, nomination, authority or active role on a record.
  const demo = users.find((user) => String(user.email ?? "").toLowerCase() === "staging-demo-shots@example.test");
  if (!demo) throw new Error("synthetic screenshot account not found");
  const rows = await admin.from("contacts").select("id,full_name,email,phone,linked_user_id").eq("owner_user_id", demo.id).eq("full_name", "Contact");
  if (rows.error) throw new Error(rows.error.message);
  let removed = 0; let kept = 0;
  for (const row of rows.data ?? []) {
    if (row.email || row.phone || row.linked_user_id) { kept += 1; continue; }
    const [inv, grants, noms, auths, links] = await Promise.all([
      admin.from("contact_invitations").select("id", { count: "exact", head: true }).eq("owner_user_id", demo.id).eq("contact_id", row.id),
      admin.from("account_access_grants").select("id", { count: "exact", head: true }).eq("owner_user_id", demo.id).eq("contact_id", row.id),
      admin.from("vault_nominations").select("id", { count: "exact", head: true }).eq("owner_user_id", demo.id).eq("person_id", row.id),
      admin.from("legal_authorities").select("id", { count: "exact", head: true }).eq("owner_user_id", demo.id).eq("person_id", row.id),
      admin.from("record_links").select("id", { count: "exact", head: true }).eq("owner_user_id", demo.id).eq("person_id", row.id).is("removed_at", null),
    ]);
    if ((inv.count ?? 0) + (grants.count ?? 0) + (noms.count ?? 0) + (auths.count ?? 0) + (links.count ?? 0) > 0) { kept += 1; continue; }
    const unlink = await admin.from("record_contacts").update({ contact_id: null }).eq("owner_user_id", demo.id).eq("contact_id", row.id);
    if (unlink.error) { kept += 1; continue; }
    const gone = await admin.from("contacts").delete().eq("owner_user_id", demo.id).eq("id", row.id);
    if (gone.error) { console.log(`TestData: kept one (${gone.error.message.slice(0, 80)})`); kept += 1; continue; }
    removed += 1;
  }
  console.log(`TestData: blank "Contact" people on the synthetic account: found=${(rows.data ?? []).length} removed=${removed} kept=${kept}`);
} else if (request.mode === "remove-owner-contact") {
  // Owner request (30 Nov 2026 10:43, "Yes remove bob"): remove one leftover test person from the owner's People,
  // exactly as People › Remove person does (lib/contacts/canonicalContacts.ts deleteCanonicalContact). Refuses unless
  // there is exactly one match, they never joined, and they have no access, nomination or authority.
  const owner = users.find((user) => String(user.email ?? "").toLowerCase() === "ivanyardley@me.com");
  if (!owner) throw new Error("owner account not found");
  const name = String(request.contactName ?? "").trim();
  if (name !== "Bob Smith") throw new Error("only the approved contact (Bob Smith) may be removed");
  const matches = await admin.from("contacts").select("id,full_name,linked_user_id,invite_status").eq("owner_user_id", owner.id).ilike("full_name", name);
  if (matches.error) throw new Error(matches.error.message);
  if ((matches.data ?? []).length !== 1) throw new Error(`expected exactly one ${name}, found ${(matches.data ?? []).length}`);
  const person = matches.data[0];
  if (person.linked_user_id) throw new Error("this person has joined; refusing");
  const grants = await admin.from("account_access_grants").select("id,activation_status").eq("owner_user_id", owner.id).eq("contact_id", person.id);
  const noms = await admin.from("vault_nominations").select("id").eq("owner_user_id", owner.id).eq("person_id", person.id);
  const auths = await admin.from("legal_authorities").select("id").eq("owner_user_id", owner.id).eq("person_id", person.id);
  const links = await admin.from("record_links").select("id,removed_at").eq("owner_user_id", owner.id).eq("person_id", person.id);
  const invs = await admin.from("contact_invitations").select("id,invitation_status").eq("owner_user_id", owner.id).eq("contact_id", person.id);
  console.log(`TestData: found ${person.full_name} invite_status=${person.invite_status} invitations=${(invs.data ?? []).length} grants=${JSON.stringify((grants.data ?? []).map((g) => g.activation_status))} nominations=${(noms.data ?? []).length} authorities=${(auths.data ?? []).length} record_links=${(links.data ?? []).length} (active ${(links.data ?? []).filter((l) => !l.removed_at).length})`);
  if ((grants.data ?? []).some((g) => g.activation_status === "active") || (noms.data ?? []).length || (auths.data ?? []).length || (links.data ?? []).some((l) => !l.removed_at)) throw new Error("this person still has access, a nomination, an authority or a role; refusing");
  const invitationIds = (invs.data ?? []).map((row) => row.id);
  const steps = [
    ["access grants (by person)", admin.from("account_access_grants").delete().eq("owner_user_id", owner.id).eq("contact_id", person.id)],
    ...(invitationIds.length ? [["access grants (by invitation)", admin.from("account_access_grants").delete().eq("owner_user_id", owner.id).in("invitation_id", invitationIds)]] : []),
    ["invitations", admin.from("contact_invitations").delete().eq("owner_user_id", owner.id).eq("contact_id", person.id)],
    ["record contacts (unlink)", admin.from("record_contacts").update({ contact_id: null }).eq("owner_user_id", owner.id).eq("contact_id", person.id)],
    ["contact", admin.from("contacts").delete().eq("owner_user_id", owner.id).eq("id", person.id)],
  ];
  for (const [label, step] of steps) {
    const result = await step;
    if (result.error) throw new Error(`${label}: ${result.error.message}`);
    console.log(`TestData: removed ${label}`);
  }
  const after = await admin.from("contacts").select("id").eq("owner_user_id", owner.id).eq("id", person.id);
  console.log(`TestData: ${name} still present=${Boolean(after.data?.length)}`);
} else {
  throw new Error("mode must be inventory or delete");
}
