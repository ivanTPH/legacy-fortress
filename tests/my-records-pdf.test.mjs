import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("my records PDF: every field the owner entered, no internal IDs or file paths", async () => {
  const { buildMyRecords, renderMyRecordsPdf } = await import("../lib/vault/myRecordsPdf.ts");
  const data = buildMyRecords({
    ownerName: "Sam", ownerEmail: "sam@example.test",
    assets: [{ id: "11111111-1111-1111-1111-111111111111", owner_user_id: "22222222-2222-2222-2222-222222222222", wallet_id: "w", section_key: "finances", category_key: "bank", title: "Current account", value_minor: 150000, currency_code: "GBP", storage_path: "users/x/secret.png", metadata_json: { account_number: "12345678", sort_code: "12-34-56" } },
      { id: "gone", section_key: "finances", category_key: "bank", title: "Deleted one", deleted_at: "2026-12-01T00:00:00Z" }],
    records: [], entries: [], contacts: [{ id: "c1", full_name: "Alex", email: "alex@example.test", email_normalized: "alex@example.test" }],
    documents: [{ asset_id: "11111111-1111-1111-1111-111111111111", file_name: "statement.pdf" }], attachments: [], grants: [], nominations: [],
  });
  const money = data.sections.find((section) => section.heading === "Money");
  const fields = Object.fromEntries(money.items[0].fields.map((field) => [field.label, field.value]));
  assert.equal(fields["Account number"], "12345678");
  assert.equal(fields["Sort code"], "12-34-56");
  assert.equal(fields.Value, "£1,500.00");
  assert.deepEqual(money.items[0].files, ["statement.pdf"]);
  const all = JSON.stringify(data);
  assert.doesNotMatch(all, /22222222-2222|users\/x\/secret|Deleted one|Email normalized/);
  const bytes = await renderMyRecordsPdf(data);
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), "%PDF-");
});

test("my records PDF: only the caller's own Vault, confirmed device, in Settings and open while paused", () => {
  const route = read("app/api/privacy/my-records/route.ts");
  assert.match(route, /requireIdentityApiAccess\(request\)/);
  assert.match(route, /\.eq\(column, user\.id\)/);
  for (const table of ["documents", "attachments", "account_access_grants", "vault_nominations"]) assert.match(route, new RegExp(`from\\("${table}"\\)[^\\n]*\\.eq\\("owner_user_id", user\\.id\\)`), table);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(read("app/(app)/settings/page.tsx"), /href: "\/settings\/my-records", icon: "download", label: "Download my records"/);
  assert.match(read("components/billing/VaultPausedGate.tsx"), /OPEN_WHEN_PAUSED = \["\/settings\/my-records"/);
});
