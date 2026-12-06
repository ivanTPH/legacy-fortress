import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUILT_IN_TEMPLATES, checklist, collectLinks, renderDesignedEmail, validateBlocks } from "../lib/marketing/emailBlocks.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const context = { firstName: null, fallback: "there", logoUrl: null, providerName: "Will Co", imageUrl: (path) => `https://img.test/${path}`, linkHref: (index) => `https://lf.test/o/${index}`, offerPageUrl: "https://lf.test/offers/x" };

test("blocks: no raw HTML, links only to the provider, first name with fallback", () => {
  const blocks = validateBlocks([
    { type: "heading", text: "Hi {{first_name}} <script>" },
    { type: "text", text: "Read **this** and [book](https://wills.example.com/book)" },
    { type: "button", label: "Go", url: "https://wills.example.com/go", colour: "green" },
    { type: "offer", label: "See the offer" },
  ], "wills.example.com");
  assert.ok(Array.isArray(blocks));
  const email = renderDesignedEmail({ blocks, preheader: "Pre", context, unsubscribeUrl: "https://lf.test/u", settingsUrl: "https://lf.test/s" });
  assert.match(email.html, /Hi there &lt;script&gt;/);
  assert.match(email.html, /<strong>this<\/strong>/);
  assert.match(email.html, /href="https:\/\/lf\.test\/o\/0"[^>]*>book<\/a>/);
  assert.match(email.html, /href="https:\/\/lf\.test\/o\/1"/);
  assert.match(email.html, /href="https:\/\/lf\.test\/offers\/x"/);
  assert.match(email.html, /Unsubscribe/);
  assert.deepEqual(collectLinks(blocks).map((link) => link.url), ["https://wills.example.com/book", "https://wills.example.com/go"]);
  const named = renderDesignedEmail({ blocks, preheader: "", context: { ...context, firstName: "Ivy" }, unsubscribeUrl: "u", settingsUrl: "s" });
  assert.match(named.html, /Hi Ivy/);
  assert.match(validateBlocks([{ type: "button", label: "x", url: "https://evil.test/" }], "wills.example.com"), /Links must go to wills\.example\.com/);
  assert.match(validateBlocks([{ type: "html", html: "<b>" }], null), /isn't recognised/);
});

test("checklist and templates", () => {
  const blocks = BUILT_IN_TEMPLATES[0].blocks();
  const items = checklist({ subject: "", preheader: "", blocks, providerHost: "wills.example.com", offerCode: null });
  assert.equal(items.find((item) => item.key === "subject").ok, false);
  assert.equal(items.find((item) => item.key === "pictures").ok, false);
  assert.equal(items.find((item) => item.key === "code").ok, false);
  assert.equal(BUILT_IN_TEMPLATES.length, 3);
});

test("designer: drag and drop plus phone controls; migration keeps campaigns locked and templates private", () => {
  const ui = read("components/admin/OfferEmailDesigner.tsx");
  const sql = read("supabase/migrations/20261206150000_offer_email_designer.sql");
  assert.match(ui, /draggable onDragStart/);
  assert.match(ui, /aria-label="Move up"/);
  assert.match(ui, /Add block/);
  assert.match(ui, /aria-pressed=\{device === "phone"\}/);
  assert.match(sql, /OR NEW\.content_blocks IS DISTINCT FROM OLD\.content_blocks/);
  assert.match(sql, /REVOKE ALL ON public\.offer_email_templates FROM PUBLIC, anon, authenticated;/);
});
