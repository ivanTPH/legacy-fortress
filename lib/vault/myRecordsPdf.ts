import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/**
 * "Download a copy of my records" (owner request, 12 Dec 2026): a complete PDF of everything the owner has recorded
 * in their own Vault, from Settings. Unlike the executor pack, this is the owner's own copy, so every field they
 * entered is included (account numbers too). Internal IDs, storage paths and system fields are left out. Documents
 * are listed by name; the files themselves stay in the Vault. Also available while a vault is paused, so the owner
 * can always take their data with them (UK GDPR right of access / portability).
 */
export type SourceRow = Record<string, unknown>;
export type MyRecordsInput = {
  ownerName: string;
  ownerEmail: string;
  assets: SourceRow[];
  records: SourceRow[];
  entries: SourceRow[];
  contacts: SourceRow[];
  documents: SourceRow[];
  attachments: SourceRow[];
  grants: SourceRow[];
  nominations: SourceRow[];
  now?: Date;
};
export type Field = { label: string; value: string };
export type RecordItem = { title: string; fields: Field[]; files: string[] };
export type RecordSection = { heading: string; items: RecordItem[] };
export type MyRecords = { ownerName: string; ownerEmail: string; preparedOn: string; sections: RecordSection[]; totals: { records: number; people: number; files: number } };

const SECTION_HEADINGS: Array<[string, string]> = [
  ["legal", "Legal"], ["finances", "Money"], ["financial", "Money"], ["property", "Property"], ["business", "Business"],
  ["digital", "Digital"], ["personal", "Personal and possessions"], ["possessions", "Personal and possessions"],
  ["wishes", "Wishes"], ["funeral", "Wishes"], ["family", "Family"],
];
const SKIP_SECTIONS = new Set(["support", "vault"]);
const SKIP_CATEGORIES = new Set(["help_requests", "help_replies", "tasks"]);
/** System fields: never useful to the owner, and some (paths, IDs) are internal. */
const SKIP_KEYS = /^(id|.*_id|.*_ids|owner_user_id|user_id|organisation_id|wallet_id|storage_.*|.*_path|.*_token.*|.*_hash|metadata|metadata_json|section_key|category_key|title|deleted_at|synthetic_.*|source_.*|search_.*|sort_order|sort_index|position|version|row_version|.*_by|created_by.*|updated_by.*|.*_normalized|invitation_.*|unsubscribe.*)$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function words(value: unknown) {
  const text = String(value ?? "").trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

function formatValue(key: string, value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return /minor$/.test(key) ? (value / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : value.toLocaleString("en-GB");
  if (key === "status") return words(value);
  if (Array.isArray(value)) {
    const parts = value.map((item) => (typeof item === "object" && item ? Object.values(item as Record<string, unknown>).filter((v) => typeof v === "string" || typeof v === "number").join(" ") : String(item))).filter((item) => item && !UUID.test(item));
    return parts.length ? parts.join(", ") : null;
  }
  if (typeof value === "object") {
    const parts = Object.entries(value as Record<string, unknown>).filter(([k, v]) => !SKIP_KEYS.test(k) && v !== null && v !== "" && typeof v !== "object").map(([k, v]) => `${words(k)}: ${String(v)}`);
    return parts.length ? parts.join("; ") : null;
  }
  const text = String(value).trim();
  if (!text || UUID.test(text)) return null;
  if (/_at$|_on$|date/i.test(key) && /^\d{4}-\d{2}-\d{2}/.test(text)) {
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
  }
  return text;
}

/** Every field the owner entered: the row's own columns, then its form fields (metadata). */
export function fieldsOf(row: SourceRow): Field[] {
  const fields: Field[] = [];
  const seen = new Set<string>();
  const meta = (row.metadata_json ?? row.metadata ?? {}) as Record<string, unknown>;
  const add = (key: string, value: unknown) => {
    if (SKIP_KEYS.test(key) || seen.has(key)) return;
    const text = formatValue(key, value);
    if (text === null) return;
    seen.add(key);
    const label = key === "value_minor" ? "Value" : key === "currency_code" ? "Currency" : key === "created_at" ? "Added" : key === "updated_at" ? "Last changed" : words(key);
    const currency = String(row.currency_code ?? (meta as Record<string, unknown>)?.currency ?? "").toUpperCase();
    const pounds = key === "value_minor" && (currency === "GBP" || !currency) ? `£${text}` : text;
    fields.push({ label, value: pounds.slice(0, 2000) });
  };
  for (const [key, value] of Object.entries(row)) if (!["created_at", "updated_at"].includes(key)) add(key, value);
  if (meta && typeof meta === "object") for (const [key, value] of Object.entries(meta)) add(key, value);
  add("created_at", row.created_at);
  add("updated_at", row.updated_at);
  return fields;
}

export function buildMyRecords(input: MyRecordsInput): MyRecords {
  const now = input.now ?? new Date();
  const filesFor = new Map<string, string[]>();
  for (const doc of input.documents) if (doc.asset_id && !doc.deleted_at) filesFor.set(String(doc.asset_id), [...(filesFor.get(String(doc.asset_id)) ?? []), String(doc.file_name ?? "File")]);
  for (const file of input.attachments) if (file.record_id) filesFor.set(String(file.record_id), [...(filesFor.get(String(file.record_id)) ?? []), String(file.file_name ?? "File")]);
  const groups = new Map<string, RecordItem[]>();
  const known = new Map(SECTION_HEADINGS);
  const place = (heading: string, item: RecordItem) => groups.set(heading, [...(groups.get(heading) ?? []), item]);
  for (const row of [...input.assets, ...input.records, ...input.entries]) {
    if (row.deleted_at) continue;
    const section = String(row.section_key ?? "other");
    if (SKIP_SECTIONS.has(section) || SKIP_CATEGORIES.has(String(row.category_key ?? ""))) continue;
    const type = words(row.category_key);
    const archived = row.archived_at || row.status === "archived" ? " (archived)" : "";
    const title = `${String(row.title ?? "").trim() || type || "Record"}${archived}`;
    const fields = fieldsOf(row);
    if (type) fields.unshift({ label: "Type", value: type });
    place(known.get(section) ?? (words(section) || "Other"), { title, fields, files: filesFor.get(String(row.id)) ?? [] });
  }
  const contactName = new Map(input.contacts.map((row) => [String(row.id), String(row.full_name ?? "").trim() || "Someone"]));
  for (const person of input.contacts) {
    place("People", { title: String(person.full_name ?? "").trim() || "Someone", fields: fieldsOf({ ...person, full_name: undefined, linked_user_id: undefined }), files: [] });
  }
  for (const grant of input.grants) {
    const who = contactName.get(String(grant.contact_id ?? "")) ?? "A person you invited";
    place("Who can see your Vault", { title: who, fields: [
      { label: "Role", value: words(grant.assigned_role) || "Shared access" },
      { label: "Status", value: words(grant.activation_status) },
      ...(grant.source ? [{ label: "How", value: grant.source === "estate_release" ? "After your death" : grant.source === "legal_authority" ? "Power of attorney or court order" : "Shared by you" }] : []),
      ...(grant.ends_at ? [{ label: "Ends", value: formatValue("ends_at", grant.ends_at) ?? "" }] : []),
    ], files: [] });
  }
  for (const nomination of input.nominations) {
    place("Who receives your Vault after your death", { title: contactName.get(String(nomination.person_id ?? "")) ?? "A person you named", fields: [{ label: "Status", value: words(nomination.status) }], files: [] });
  }
  const order = [...new Set([...SECTION_HEADINGS.map(([, heading]) => heading), ...groups.keys()])].filter((heading) => groups.get(heading)?.length);
  const sections = order.map((heading) => ({ heading, items: (groups.get(heading) ?? []).sort((a, b) => a.title.localeCompare(b.title)) }));
  return {
    ownerName: input.ownerName.trim() || "My Vault",
    ownerEmail: input.ownerEmail,
    preparedOn: now.toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }),
    sections,
    totals: {
      records: sections.filter((s) => !["People", "Who can see your Vault", "Who receives your Vault after your death"].includes(s.heading)).reduce((sum, s) => sum + s.items.length, 0),
      people: input.contacts.length,
      files: sections.reduce((sum, s) => sum + s.items.reduce((n, item) => n + item.files.length, 0), 0),
    },
  };
}

// ---- PDF ----
const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 50;
const INK = rgb(0.169, 0.09, 0.078);
const MUTED = rgb(0.42, 0.37, 0.35);
const RULE = rgb(0.89, 0.85, 0.83);

/** The standard PDF fonts only cover Western European characters: anything else becomes "?" rather than failing. */
function safeText(font: PDFFont, text: string) {
  let out = "";
  for (const char of text.replace(/\r/g, "").replace(/\t/g, " ")) {
    try { font.encodeText(char); out += char; } catch { out += char === "\n" ? "\n" : "?"; }
  }
  return out;
}

function wrap(font: PDFFont, text: string, size: number, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) { line = candidate; continue; }
      if (line) lines.push(line);
      // A single word longer than the line (a long reference or link) is broken.
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > width) {
        let cut = rest.length;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut -= 1;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

export async function renderMyRecordsPdf(data: MyRecords) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Legacy Fortress: ${data.ownerName}'s records`);
  pdf.setAuthor("Legacy Fortress");
  pdf.setCreator("Legacy Fortress");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = A4.width - MARGIN * 2;
  let page: PDFPage = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;
  const newPage = () => { page = pdf.addPage([A4.width, A4.height]); y = A4.height - MARGIN; };
  const ensure = (height: number) => { if (y - height < MARGIN + 24) newPage(); };
  const write = (text: string, font: PDFFont, size: number, color = INK, indent = 0, gap = 4) => {
    for (const line of wrap(font, safeText(font, text), size, width - indent)) {
      ensure(size + gap);
      page.drawText(line, { x: MARGIN + indent, y: y - size, size, font, color });
      y -= size + gap;
    }
  };

  write("Legacy Fortress", bold, 11, MUTED);
  y -= 6;
  write(`${data.ownerName}: a complete copy of my records`, bold, 20);
  write(`Prepared ${data.preparedOn}${data.ownerEmail ? ` for ${data.ownerEmail}` : ""}`, regular, 10, MUTED);
  y -= 8;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  write(`${count(data.totals.records, "record", "records")}, ${count(data.totals.people, "person", "people")} and ${count(data.totals.files, "attached file", "attached files")} listed. The files themselves stay in your Vault; open each record to download them.`, regular, 10);
  write("This copy contains everything you recorded, including account and policy numbers. Keep it somewhere safe.", bold, 10);
  y -= 10;
  if (!data.sections.length) write("Nothing has been recorded in this Vault yet.", regular, 11);

  for (const section of data.sections) {
    ensure(60);
    y -= 8;
    write(section.heading, bold, 15);
    page.drawLine({ start: { x: MARGIN, y: y + 2 }, end: { x: A4.width - MARGIN, y: y + 2 }, thickness: 0.8, color: RULE });
    y -= 6;
    for (const item of section.items) {
      ensure(40);
      write(item.title, bold, 11.5, INK, 0, 3);
      for (const field of item.fields) write(`${field.label}: ${field.value}`, regular, 9.5, INK, 12, 3);
      if (item.files.length) write(`Files: ${item.files.join(", ")}`, regular, 9.5, MUTED, 12, 3);
      y -= 8;
    }
  }

  const pages = pdf.getPages();
  pages.forEach((current, index) => {
    const footer = safeText(regular, `Legacy Fortress · ${data.ownerName} · Confidential · Page ${index + 1} of ${pages.length}`);
    current.drawText(footer, { x: MARGIN, y: MARGIN - 20, size: 8, font: regular, color: MUTED });
  });
  return pdf.save();
}
