#!/usr/bin/env node
/**
 * Cross-account security test on TEST (owner request, 11 Dec 2026).
 *
 * Two synthetic owners are created. Owner B is given a record with a file, a possession with a document, a pet with
 * a photo, a person, a section entry, an invitation and Vault preferences. Owner A then tries to read, list, change,
 * delete, copy and download each of them, by ID and by owner, through the database, storage and the app's own API.
 * Every attempt must be refused. Then B shares one record with A and stops paying: B's vault is locked at once (no
 * changes), A loses the record 30 days later, and gets it back when B pays again (12 Dec 2026). Everything is removed afterwards. Synthetic data only; never production.
 */
import { assertion, clients, cleanup, createSyntheticUser, denied, finish, ownerContext, signIn, marker, STAGING_BASE_URL } from "./phase6-hosted-fixtures.mjs";

const assertions = [];
const users = [];
const storage = [];
let cleanupStatus = "not-run";
const fixtureNotes = [];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlH0wAAAABJRU5ErkJggg==", "base64");

/**
 * Sign in and confirm the device, as a real owner would on their own phone. Without this the new-device check
 * refuses everything (even the owner's own data), and the test would prove nothing about who owns what.
 */
async function trustedSignIn(admin, anon, user) {
  const session = await signIn(anon, user);
  const jwt = (await session.client.auth.getSession()).data.session?.access_token ?? "";
  const claims = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8") || "{}");
  if (!claims.session_id) throw new Error("TEST-ENVIRONMENT DEFECT: no session id to confirm");
  const trusted = await admin.from("trusted_sessions").upsert({ session_id: claims.session_id, user_id: user.id, method: "remembered_device" }, { onConflict: "session_id" });
  if (trusted.error) throw new Error(`TEST-ENVIRONMENT DEFECT: device confirmation failed: ${trusted.error.message}`);
  return session;
}

/** Remove the owners' rows before the owners, so nothing is left behind on TEST. */
async function removeRows(admin, ownerIds) {
  if (!ownerIds.length) return;
  for (const [table, column] of [["account_access_grants", "owner_user_id"], ["billing_profiles", "user_id"], ["documents", "owner_user_id"], ["attachments", "owner_user_id"], ["assets", "owner_user_id"], ["records", "owner_user_id"], ["contacts", "owner_user_id"], ["section_entries", "user_id"], ["contact_invitations", "owner_user_id"], ["user_profiles", "user_id"], ["trusted_sessions", "user_id"], ["wallets", "owner_user_id"], ["organisations", "owner_user_id"]]) {
    await admin.from(table).delete().in(column, ownerIds);
  }
}

/** Earlier runs that stopped part-way: remove their synthetic owners too (only phase6-hosted-*-xacct-a/b@example.test). */
async function sweepEarlierRuns(admin) {
  const stale = [];
  for (let page = 1; page <= 20; page += 1) {
    const list = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const batch = list.data?.users ?? [];
    for (const user of batch) if (/^phase6-hosted-.*-xacct-[ab]@example\.test$/.test(String(user.email ?? "")) && Date.parse(user.created_at) < Date.now() - 10 * 60 * 1000) stale.push(user.id);
    if (batch.length < 200) break;
  }
  if (!stale.length) return;
  await removeRows(admin, stale);
  for (const id of stale) await admin.auth.admin.deleteUser(id);
}

/** Create a fixture; if the schema refuses it, note that rather than pretending the check ran. */
async function fixture(name, run) {
  const result = await run();
  if (result.error || !result.data) { fixtureNotes.push(`${name}: ${result.error?.message ?? "no row"}`); return null; }
  return result.data;
}

async function upload(admin, path) {
  const result = await admin.storage.from("vault-docs").upload(path, PNG, { contentType: "image/png", upsert: false });
  if (result.error) throw new Error(`storage fixture failed: ${result.error.message}`);
  storage.push({ bucket: "vault-docs", path });
}

/** The same row must be refused to A by ID: read, change and delete. Then B's row must still be there, unchanged. */
async function rowIsSealed(admin, clientA, table, id, column, label) {
  assertion(assertions, `${label}: A cannot read it by ID`, denied(await clientA.from(table).select("id").eq("id", id).maybeSingle()));
  assertion(assertions, `${label}: A cannot change it`, denied(await clientA.from(table).update({ [column]: `${marker} changed by A` }).eq("id", id).select("id").maybeSingle()));
  assertion(assertions, `${label}: A cannot delete it`, denied(await clientA.from(table).delete().eq("id", id).select("id").maybeSingle()));
  const still = await admin.from(table).select(`id,${column}`).eq("id", id).maybeSingle();
  assertion(assertions, `${label}: B's copy is unchanged`, !still.error && still.data?.id === id && !String(still.data?.[column] ?? "").includes("changed by A"));
}

try {
  const { admin, anon } = clients();
  await sweepEarlierRuns(admin).catch(() => null);
  const ownerA = await createSyntheticUser(admin, "xacct-a");
  const ownerB = await createSyntheticUser(admin, "xacct-b");
  users.push(ownerA.id, ownerB.id);
  await ownerContext(admin, ownerA.id, "Cross-account A");
  const b = await ownerContext(admin, ownerB.id, "Cross-account B");

  // ---- Owner B's Vault ----
  const record = await fixture("record", () => admin.from("records").insert({ owner_user_id: ownerB.id, section_key: "financial", category_key: "bank", title: `${marker} B bank` }).select("id").single());
  const recordFilePath = `users/${ownerB.id}/${marker}-record.png`;
  await upload(admin, recordFilePath);
  const attachment = record ? await fixture("attachment", () => admin.from("attachments").insert({ record_id: record.id, owner_user_id: ownerB.id, storage_bucket: "vault-docs", storage_path: recordFilePath, file_name: `${marker}-record.png`, mime_type: "image/png", size_bytes: PNG.length }).select("id").single()) : null;

  const possession = await fixture("possession", () => admin.from("assets").insert({ organisation_id: b.organisationId, wallet_id: b.walletId, owner_user_id: ownerB.id, section_key: "personal", category_key: "possessions", title: `${marker} B watch`, metadata_json: { estimated_value: 1500 } }).select("id").single());
  const docPath = `users/${ownerB.id}/${marker}-document.png`;
  await upload(admin, docPath);
  const document = possession ? await fixture("document", () => admin.from("documents").insert({ organisation_id: b.organisationId, wallet_id: b.walletId, asset_id: possession.id, owner_user_id: ownerB.id, storage_bucket: "vault-docs", storage_path: docPath, file_name: `${marker}-document.png`, mime_type: "image/png", size_bytes: PNG.length, document_kind: "document" }).select("id").single()) : null;

  const pet = await fixture("pet", () => admin.from("assets").insert({ organisation_id: b.organisationId, wallet_id: b.walletId, owner_user_id: ownerB.id, section_key: "personal", category_key: "pets", title: `${marker} B pet`, metadata_json: { pet_type: "dog" } }).select("id").single());
  const photoPath = `users/${ownerB.id}/${marker}-pet-photo.png`;
  await upload(admin, photoPath);
  const photo = pet ? await fixture("pet photo", () => admin.from("documents").insert({ organisation_id: b.organisationId, wallet_id: b.walletId, asset_id: pet.id, owner_user_id: ownerB.id, storage_bucket: "vault-docs", storage_path: photoPath, file_name: `${marker}-pet.png`, mime_type: "image/png", size_bytes: PNG.length, document_kind: "photo" }).select("id").single()) : null;

  const contact = await fixture("person", () => admin.from("contacts").insert({ owner_user_id: ownerB.id, full_name: `${marker} B person`, email: `${marker}-bp@example.test`, email_normalized: `${marker}-bp@example.test`, contact_role: "executor" }).select("id").single());
  const entry = await fixture("section entry", () => admin.from("section_entries").insert({ user_id: ownerB.id, section_key: "personal", category_key: "wishes", title: `${marker} B wish`, summary: "private" }).select("id").single());
  const invitation = await fixture("invitation", () => admin.from("contact_invitations").insert({ owner_user_id: ownerB.id, contact_name: `${marker} B invitee`, contact_email: `${marker}-bi@example.test`, assigned_role: "executor" }).select("id").single());
  const profile = await fixture("profile", () => admin.from("user_profiles").upsert({ user_id: ownerB.id, display_name: `${marker} B name`, notification_email: `${marker}-bn@example.test` }, { onConflict: "user_id" }).select("id").single());

  const sessionA = await trustedSignIn(admin, anon, ownerA);
  const A = sessionA.client;
  // A must be able to read its own things, or a refusal below could just be the device check talking.
  const ownA = await A.from("wallets").select("id").eq("owner_user_id", ownerA.id);
  assertion(assertions, "A's session is confirmed and can read A's own Vault", !ownA.error && (ownA.data ?? []).length > 0);

  // ---- Rows, by ID: read, change, delete ----
  if (record) await rowIsSealed(admin, A, "records", record.id, "title", "B's bank record");
  if (attachment) await rowIsSealed(admin, A, "attachments", attachment.id, "file_name", "B's record file");
  if (possession) await rowIsSealed(admin, A, "assets", possession.id, "title", "B's possession");
  if (document) await rowIsSealed(admin, A, "documents", document.id, "file_name", "B's document");
  if (pet) await rowIsSealed(admin, A, "assets", pet.id, "title", "B's pet");
  if (photo) await rowIsSealed(admin, A, "documents", photo.id, "file_name", "B's pet photo");
  if (contact) await rowIsSealed(admin, A, "contacts", contact.id, "full_name", "B's person");
  if (entry) await rowIsSealed(admin, A, "section_entries", entry.id, "title", "B's personal wish");
  if (invitation) await rowIsSealed(admin, A, "contact_invitations", invitation.id, "contact_name", "B's invitation");
  if (profile) await rowIsSealed(admin, A, "user_profiles", profile.id, "display_name", "B's profile");

  // ---- Rows, by owner: nothing of B's can be listed ----
  for (const [table, column] of [["records", "owner_user_id"], ["assets", "owner_user_id"], ["documents", "owner_user_id"], ["attachments", "owner_user_id"], ["contacts", "owner_user_id"], ["section_entries", "user_id"], ["contact_invitations", "owner_user_id"], ["user_profiles", "user_id"], ["wallets", "owner_user_id"], ["organisations", "owner_user_id"]]) {
    assertion(assertions, `A cannot list B's ${table}`, denied(await A.from(table).select("id").eq(column, ownerB.id)));
  }
  // And a search across everything A can see finds none of B's marker.
  const titles = await A.from("assets").select("id,title").ilike("title", `%${marker} B%`);
  assertion(assertions, "A's search finds none of B's records", denied(titles));

  // ---- Forging: A cannot create rows in B's name or in B's Vault ----
  assertion(assertions, "A cannot add a record in B's name", denied(await A.from("records").insert({ owner_user_id: ownerB.id, section_key: "financial", category_key: "bank", title: `${marker} forged` }).select("id").maybeSingle()));
  assertion(assertions, "A cannot add a possession to B's Vault", denied(await A.from("assets").insert({ organisation_id: b.organisationId, wallet_id: b.walletId, owner_user_id: ownerB.id, section_key: "personal", category_key: "possessions", title: `${marker} forged` }).select("id").maybeSingle()));
  if (possession) assertion(assertions, "A cannot attach a document to B's possession", denied(await A.from("documents").insert({ organisation_id: b.organisationId, wallet_id: b.walletId, asset_id: possession.id, owner_user_id: ownerA.id, storage_bucket: "vault-docs", storage_path: `users/${ownerA.id}/${marker}-x.png`, file_name: "x.png", mime_type: "image/png", size_bytes: 1 }).select("id").maybeSingle()));
  if (record) assertion(assertions, "A cannot attach a file to B's bank record", denied(await A.from("attachments").insert({ record_id: record.id, owner_user_id: ownerA.id, storage_bucket: "vault-docs", storage_path: `users/${ownerA.id}/${marker}-y.png`, file_name: "y.png", mime_type: "image/png", size_bytes: 1 }).select("id").maybeSingle()));
  assertion(assertions, "A cannot file a document in B's wallet", denied(await A.from("documents").insert({ organisation_id: b.organisationId, wallet_id: b.walletId, owner_user_id: ownerA.id, storage_bucket: "vault-docs", storage_path: `users/${ownerA.id}/${marker}-z.png`, file_name: "z.png", mime_type: "image/png", size_bytes: 1 }).select("id").maybeSingle()));
  assertion(assertions, "A cannot add a person to B's people", denied(await A.from("contacts").insert({ owner_user_id: ownerB.id, full_name: `${marker} forged`, email: `${marker}-f@example.test`, email_normalized: `${marker}-f@example.test`, contact_role: "executor" }).select("id").maybeSingle()));

  // ---- Files: no link, no download, no listing, no upload into or removal from B's folder ----
  for (const [path, label] of [[recordFilePath, "record file"], [docPath, "document"], [photoPath, "pet photo"]]) {
    assertion(assertions, `A cannot get a link to B's ${label}`, denied(await A.storage.from("vault-docs").createSignedUrl(path, 60)));
    const download = await A.storage.from("vault-docs").download(path);
    assertion(assertions, `A cannot download B's ${label}`, Boolean(download.error) || !download.data);
  }
  const listing = await A.storage.from("vault-docs").list(`users/${ownerB.id}`);
  assertion(assertions, "A cannot list B's files", Boolean(listing.error) || (listing.data ?? []).length === 0);
  const plant = await A.storage.from("vault-docs").upload(`users/${ownerB.id}/${marker}-planted.png`, PNG, { contentType: "image/png" });
  assertion(assertions, "A cannot put a file in B's folder", Boolean(plant.error));
  if (!plant.error) storage.push({ bucket: "vault-docs", path: `users/${ownerB.id}/${marker}-planted.png` });
  await A.storage.from("vault-docs").remove([docPath]);
  const stillThere = await admin.storage.from("vault-docs").download(docPath);
  assertion(assertions, "A cannot remove B's document file", !stillThere.error && Boolean(stillThere.data));

  // ---- Signed out: nothing at all ----
  const anonClient = (await import("@supabase/supabase-js")).createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  for (const table of ["records", "assets", "documents", "contacts", "section_entries", "user_profiles"]) {
    assertion(assertions, `Signed out cannot read ${table}`, denied(await anonClient.from(table).select("id").eq(table === "section_entries" || table === "user_profiles" ? "user_id" : "owner_user_id", ownerB.id)));
  }
  assertion(assertions, "Signed out cannot get a link to B's photo", denied(await anonClient.storage.from("vault-docs").createSignedUrl(photoPath, 60)));

  // ---- The app's own API, with A's sign-in, shows none of B's ----
  const token = (await A.auth.getSession()).data.session?.access_token;
  const gifts = await fetch(`${STAGING_BASE_URL}/api/wishes/will-gifts`, { headers: { Authorization: `Bearer ${token}` } }).then(async (res) => ({ status: res.status, text: await res.text() })).catch((error) => ({ status: 0, text: String(error) }));
  assertion(assertions, "App API (Will gifts) shows A none of B's", gifts.status !== 0 && !gifts.text.includes(marker), { status: gifts.status });
  const health = await fetch(`${STAGING_BASE_URL}/api/billing/payment-health`, { headers: { Authorization: `Bearer ${token}` } }).then(async (res) => ({ status: res.status, text: await res.text() })).catch((error) => ({ status: 0, text: String(error) }));
  assertion(assertions, "App API (payment health) shows A none of B's", health.status !== 0 && !health.text.includes(ownerB.id), { status: health.status });

  // ---- Paused vault (owner decisions, 12 Dec 2026): B shares one record with A. While B pays, A can read it; 30
  // days after B's Premium ends, A can't, and is only told the vault is unavailable. Paying again restores it.
  if (record) {
    await admin.from("billing_profiles").upsert({ user_id: ownerB.id, account_plan: "premium", plan_status: "active", plan_source: "manual" }, { onConflict: "user_id" });
    const share = await fixture("shared record grant", () => admin.from("account_access_grants").insert({ owner_user_id: ownerB.id, linked_user_id: ownerA.id, assigned_role: "trusted_contact", activation_status: "active", source: "owner_grant", required_identity_level: 1, vault_lifecycle_state: "OWNER_ACTIVE", permissions_override: { record_ids: [record.id] } }).select("id").single());
    if (share) {
      const readShared = async () => A.from("records").select("id").eq("id", record.id).maybeSingle();
      assertion(assertions, "Paying: A can read the one record B shared", !denied(await readShared()));
      // Day 0: Premium ends. Locked: B can't add or change anything; A can still read what was shared.
      const locked = await admin.from("billing_profiles").update({ account_plan: "starter", plan_source: "stripe", free_access_ends_at: new Date(Date.now() + 30 * 86_400_000).toISOString() }).eq("user_id", ownerB.id);
      assertion(assertions, "Locked vault fixture applied", !locked.error, { error: locked.error?.message });
      const sessionBLocked = await trustedSignIn(admin, anon, ownerB);
      assertion(assertions, "Locked: B cannot add a record", denied(await sessionBLocked.client.from("records").insert({ owner_user_id: ownerB.id, section_key: "financial", category_key: "bank", title: `${marker} while locked` }).select("id").maybeSingle()));
      const lockedChange = await sessionBLocked.client.from("records").update({ title: `${marker} changed while locked` }).eq("id", record.id).select("id").maybeSingle();
      const lockedRow = await admin.from("records").select("title").eq("id", record.id).maybeSingle();
      assertion(assertions, "Locked: B cannot change a record", Boolean(lockedChange.error) && !String(lockedRow.data?.title ?? "").includes("changed while locked"));
      assertion(assertions, "Locked: B can still read their own record", !denied(await sessionBLocked.client.from("records").select("id").eq("id", record.id).maybeSingle()));
      assertion(assertions, "Locked: A can still read the record B shared", !denied(await readShared()));
      // Day 30: paused.
      const paused = await admin.from("billing_profiles").update({ account_plan: "starter", free_access_ends_at: new Date(Date.now() - 60_000).toISOString() }).eq("user_id", ownerB.id);
      assertion(assertions, "Paused vault fixture applied", !paused.error, { error: paused.error?.message });
      assertion(assertions, "Paused: A cannot read the record B shared", denied(await readShared()));
      assertion(assertions, "Paused: A cannot list anything of B's", denied(await A.from("records").select("id").eq("owner_user_id", ownerB.id)));
      const told = await A.rpc("lf_linked_vault_paused", { p_owner_user_id: ownerB.id });
      assertion(assertions, "Paused: A is told only that the vault is unavailable", !told.error && told.data === true, { error: told.error?.message });
      const stranger = await A.rpc("lf_linked_vault_paused", { p_owner_user_id: ownerA.id });
      assertion(assertions, "Paused check says nothing about vaults you weren't given", !stranger.error && stranger.data === false);
      await admin.from("billing_profiles").update({ account_plan: "premium", free_access_ends_at: null }).eq("user_id", ownerB.id);
      assertion(assertions, "Paying again: A can read the shared record again", !denied(await readShared()));
    }
  }

  // ---- Fair test: B can still see their own things ----
  const sessionB = await trustedSignIn(admin, anon, ownerB);
  if (pet) assertion(assertions, "B can still read their own pet", !denied(await sessionB.client.from("assets").select("id").eq("id", pet.id).maybeSingle()));
  if (photo) assertion(assertions, "B can still get a link to their own pet photo", !denied(await sessionB.client.storage.from("vault-docs").createSignedUrl(photoPath, 60)));
  assertion(assertions, "Every fixture was created (so every check above ran)", fixtureNotes.length === 0, { notes: fixtureNotes });
} finally {
  const { admin } = clients();
  await removeRows(admin, users).catch(() => null);
  const failures = await cleanup(admin, users, storage);
  cleanupStatus = failures.length ? `FAIL: ${failures.join("; ")}` : "PASS";
  finish("hosted-cross-account-isolation", assertions, cleanupStatus);
}
