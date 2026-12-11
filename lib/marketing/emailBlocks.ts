/**
 * Offer email blocks (owner, 6 Dec 2026: build the email from blocks, like Mailchimp). Shared by the Admin designer
 * (live preview) and the server (validation, sending). No raw HTML is ever accepted: each block is plain fields,
 * text supports **bold**, *italic* and [label](https://…) links only, and everything is escaped when rendered.
 * The only personalisation is {{first_name}} (from the account, with a fallback), never anything from a Vault.
 */
export type EmailBlock =
  | { id: string; type: "logo" }
  | { id: string; type: "heading"; text: string }
  | { id: string; type: "text"; text: string }
  | { id: string; type: "image"; path: string; alt: string }
  | { id: string; type: "button"; label: string; url: string; colour: ButtonColour }
  | { id: string; type: "offer"; label: string; colour: ButtonColour }
  | { id: string; type: "divider" }
  | { id: string; type: "columns"; path: string; alt: string; text: string };

export const BUTTON_COLOURS = { brand: "#8C4A32", dark: "#1F1A17", green: "#2F6B45", blue: "#1F5FA8" } as const;
export type ButtonColour = keyof typeof BUTTON_COLOURS;

export const BLOCK_LABELS: Record<EmailBlock["type"], { label: string; icon: string }> = {
  logo: { label: "Provider logo", icon: "verified" },
  heading: { label: "Heading", icon: "title" },
  text: { label: "Text", icon: "notes" },
  image: { label: "Picture", icon: "image" },
  button: { label: "Button to the provider", icon: "smart_button" },
  offer: { label: "See the offer (code)", icon: "confirmation_number" },
  divider: { label: "Divider", icon: "horizontal_rule" },
  columns: { label: "Picture and text", icon: "view_column" },
};

export const FIRST_NAME_TOKEN = "{{first_name}}";
const MAX_BLOCKS = 40;
const LINK = /\[([^\]\n]{1,60})\]\((https:\/\/[^\s)]{1,500})\)/g;

const newId = () => Math.random().toString(36).slice(2, 10);

export function blankBlock(type: EmailBlock["type"]): EmailBlock {
  const id = newId();
  switch (type) {
    case "logo": return { id, type };
    case "heading": return { id, type, text: `Hi ${FIRST_NAME_TOKEN}` };
    case "text": return { id, type, text: "" };
    case "image": return { id, type, path: "", alt: "" };
    case "button": return { id, type, label: "Find out more", url: "", colour: "brand" };
    case "offer": return { id, type, label: "See the offer", colour: "brand" };
    case "divider": return { id, type };
    case "columns": return { id, type, path: "", alt: "", text: "" };
  }
}

/** Ready-made starting points (Admin can also save their own). */
export const BUILT_IN_TEMPLATES: Array<{ key: string; name: string; blocks: () => EmailBlock[] }> = [
  {
    key: "will_writer", name: "Will writer offer", blocks: () => [
      blankBlock("logo"),
      { ...(blankBlock("image") as Extract<EmailBlock, { type: "image" }>) },
      { id: newId(), type: "heading", text: `Hi ${FIRST_NAME_TOKEN}, protect what matters` },
      { id: newId(), type: "text", text: "Making a Will takes less time than you think. Our partner has an offer for Legacy Fortress members this month." },
      { id: newId(), type: "offer", label: "See the offer", colour: "brand" },
    ],
  },
  {
    key: "announcement", name: "Simple announcement", blocks: () => [
      { id: newId(), type: "heading", text: `Hi ${FIRST_NAME_TOKEN}` },
      { id: newId(), type: "text", text: "" },
      { id: newId(), type: "button", label: "Find out more", url: "", colour: "brand" },
    ],
  },
  {
    key: "feature", name: "Picture beside text", blocks: () => [
      blankBlock("logo"),
      { id: newId(), type: "heading", text: `Hi ${FIRST_NAME_TOKEN}` },
      { id: newId(), type: "columns", path: "", alt: "", text: "" },
      { id: newId(), type: "divider" },
      { id: newId(), type: "offer", label: "See the offer", colour: "brand" },
    ],
  },
];

function hostAllowed(url: string, providerHost: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port && (host === providerHost || host === `www.${providerHost}`);
  } catch {
    return false;
  }
}

/** Validates blocks from the designer. Returns the clean blocks or a plain reason. */
export function validateBlocks(input: unknown, providerHost: string | null): EmailBlock[] | string {
  if (!Array.isArray(input) || input.length === 0) return "Add at least one block.";
  if (input.length > MAX_BLOCKS) return `Use up to ${MAX_BLOCKS} blocks.`;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\r\u0000]/g, "").slice(0, max) : "");
  const path = (value: unknown) => (typeof value === "string" && /^campaigns\/[0-9a-f-]{36}\.(png|jpg)$/.test(value) ? value : "");
  const colour = (value: unknown): ButtonColour => (typeof value === "string" && value in BUTTON_COLOURS ? value as ButtonColour : "brand");
  const out: EmailBlock[] = [];
  for (const raw of input as Array<Record<string, unknown>>) {
    const id = typeof raw?.id === "string" && /^[a-z0-9]{1,16}$/i.test(raw.id) ? raw.id : newId();
    switch (raw?.type) {
      case "logo": out.push({ id, type: "logo" }); break;
      case "divider": out.push({ id, type: "divider" }); break;
      case "heading": out.push({ id, type: "heading", text: text(raw.text, 150) }); break;
      case "text": out.push({ id, type: "text", text: text(raw.text, 3000) }); break;
      case "image": out.push({ id, type: "image", path: path(raw.path), alt: text(raw.alt, 150) }); break;
      case "columns": out.push({ id, type: "columns", path: path(raw.path), alt: text(raw.alt, 150), text: text(raw.text, 1500) }); break;
      case "button": out.push({ id, type: "button", label: text(raw.label, 60), url: text(raw.url, 500).trim(), colour: colour(raw.colour) }); break;
      case "offer": out.push({ id, type: "offer", label: text(raw.label, 60) || "See the offer", colour: colour(raw.colour) }); break;
      default: return "One of the blocks isn't recognised.";
    }
  }
  if (providerHost) {
    for (const link of collectLinks(out)) if (!hostAllowed(link.url, providerHost)) return `Links must go to ${providerHost} (check "${link.label}").`;
  }
  return out;
}

/** Every link to the provider, in order: buttons and text links. Each becomes one tracked link. */
export function collectLinks(blocks: EmailBlock[]) {
  const links: Array<{ label: string; url: string }> = [];
  for (const block of blocks) {
    if (block.type === "button" && block.url) links.push({ label: block.label || "Button", url: block.url });
    if (block.type === "text" || block.type === "columns") for (const match of block.text.matchAll(LINK)) links.push({ label: match[1], url: match[2] });
  }
  return links;
}

/** The checklist before sending. Each item is ok or says what to fix. */
export function checklist(input: { subject: string; preheader: string; blocks: EmailBlock[]; providerHost: string | null; offerCode: string | null }) {
  const links = collectLinks(input.blocks);
  const images = input.blocks.filter((block): block is Extract<EmailBlock, { type: "image" | "columns" }> => block.type === "image" || block.type === "columns");
  const hasAction = input.blocks.some((block) => block.type === "offer" || (block.type === "button" && block.url));
  return [
    { key: "subject", label: "Subject line", ok: input.subject.trim().length > 0 },
    { key: "preheader", label: "Preview text (shown under the subject in inboxes)", ok: input.preheader.trim().length > 0 },
    { key: "action", label: "At least one button", ok: hasAction },
    { key: "links", label: "Every link goes to the provider's website", ok: links.every((link) => (input.providerHost ? hostAllowed(link.url, input.providerHost) : false)) && input.blocks.every((block) => block.type !== "button" || Boolean(block.url)) },
    { key: "pictures", label: "Every picture is uploaded and described", ok: images.every((block) => Boolean(block.path) && block.alt.trim().length > 0) },
    { key: "text", label: "No empty text", ok: input.blocks.every((block) => (block.type !== "text" && block.type !== "heading") || block.text.trim().length > 0) },
    { key: "code", label: "Offer code set for the See the offer button", ok: !input.blocks.some((block) => block.type === "offer") || Boolean(input.offerCode) },
    { key: "unsubscribe", label: "Unsubscribe link (added automatically)", ok: true },
  ];
}

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type RenderContext = {
  firstName: string | null;
  fallback: string;
  logoUrl: string | null;
  providerName: string;
  imageUrl: (path: string) => string | null;
  /** Tracked address for the n-th link from collectLinks. */
  linkHref: (index: number) => string;
  offerPageUrl: string;
  /** Sent in a partner's name (owner, 11 Dec 2026): their logo and colour at the top. Absent = Legacy Fortress. */
  brand?: { name: string; logoUrl: string | null; color: string } | null;
};


/**
 * Escaped text with **bold**, *italic*, [label](url) and line breaks; links take their tracked address.
 * Links and formatting are read from the text as written, and the first name is put in last, already escaped,
 * so a name can never add a link or formatting (security review, 6 Dec 2026).
 */
const NAME_MARK = "\u0000NAME\u0000";
function withName(html: string, context: RenderContext) {
  return html.split(NAME_MARK).join(escape((context.firstName ?? "").replace(/\s+/g, " ").trim().slice(0, 40) || context.fallback));
}
function format(text: string) {
  return escape(text.split(FIRST_NAME_TOKEN).join(NAME_MARK)).replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
}
function inline(text: string, context: RenderContext, linkIndex: { value: number }) {
  let html = "";
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    html += format(text.slice(last, match.index));
    const href = context.linkHref(linkIndex.value);
    linkIndex.value += 1;
    html += `<a href="${escape(href)}" style="color:#8C4A32;font-weight:600">${escape(match[1])}</a>`;
    last = (match.index ?? 0) + match[0].length;
  }
  html += format(text.slice(last));
  return withName(html, context).split(/\n{2,}/).map((part) => `<p style="margin:0 0 14px">${part.replace(/\n/g, "<br>")}</p>`).join("");
}

function button(label: string, href: string, colour: ButtonColour) {
  return `<p style="margin:6px 0 16px"><a href="${escape(href)}" style="display:inline-block;padding:13px 22px;border-radius:12px;background:${BUTTON_COLOURS[colour]};color:#ffffff;text-decoration:none;font-weight:600">${escape(label)}</a></p>`;
}

export function renderBlocksHtml(blocks: EmailBlock[], context: RenderContext) {
  const linkIndex = { value: 0 };
  return blocks.map((block) => {
    switch (block.type) {
      case "logo": return context.logoUrl ? `<p style="margin:0 0 16px"><img src="${escape(context.logoUrl)}" alt="${escape(context.providerName)}" style="max-height:48px;max-width:200px"></p>` : "";
      case "heading": return `<h1 style="font-size:24px;line-height:1.25;margin:0 0 12px">${withName(escape(block.text.split(FIRST_NAME_TOKEN).join(NAME_MARK)), context)}</h1>`;
      case "text": return inline(block.text, context, linkIndex);
      case "image": {
        const url = block.path ? context.imageUrl(block.path) : null;
        return url ? `<p style="margin:0 0 16px"><img src="${escape(url)}" alt="${escape(block.alt)}" style="width:100%;max-width:560px;border-radius:12px;display:block"></p>` : "";
      }
      case "columns": {
        const url = block.path ? context.imageUrl(block.path) : null;
        return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr>`
          + `<td width="44%" valign="top" style="padding-right:12px">${url ? `<img src="${escape(url)}" alt="${escape(block.alt)}" style="width:100%;border-radius:12px;display:block">` : ""}</td>`
          + `<td valign="top">${inline(block.text, context, linkIndex)}</td></tr></table>`;
      }
      case "button": {
        if (!block.url) return "";
        const href = context.linkHref(linkIndex.value);
        linkIndex.value += 1;
        return button(block.label || "Find out more", href, block.colour);
      }
      case "offer": return button(block.label || "See the offer", context.offerPageUrl, block.colour);
      case "divider": return `<hr style="border:0;border-top:1px solid #EBE4DE;margin:18px 0">`;
    }
  }).join("");
}

/** Plain-text version (for the text part of the email and the offer page). */
export function blocksToText(blocks: EmailBlock[], context: Pick<RenderContext, "firstName" | "fallback">) {
  const name = (context.firstName ?? "").trim() || context.fallback;
  const clean = (text: string) => text.replace(LINK, "$1").replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/\*([^*\n]+)\*/g, "$1").split(FIRST_NAME_TOKEN).join(name.replace(/\s+/g, " "));
  return blocks.map((block) => (block.type === "heading" || block.type === "text" || block.type === "columns" ? clean(block.text) : "")).filter(Boolean).join("\n\n");
}

/** The full email: preview text, blocks, and the footer every offer email carries. */
export function renderDesignedEmail(input: { blocks: EmailBlock[]; preheader: string; context: RenderContext; unsubscribeUrl: string; settingsUrl: string }) {
  const brand = input.context.brand ?? null;
  const brandColor = brand && /^#[0-9A-Fa-f]{6}$/.test(brand.color) ? brand.color : "#8C4A32";
  const footer = brand
    ? `You're receiving this because you chose "Send me offers" in your Legacy Fortress Vault from ${brand.name}. Legacy Fortress never shares your records with ${input.context.providerName}.`
    : `You're receiving this because you chose "Send me offers" in Legacy Fortress. Legacy Fortress never shares your records with ${input.context.providerName}.`;
  const brandHeader = brand
    ? `<div style="border-top:4px solid ${brandColor};padding-top:14px;margin:0 0 18px">${brand.logoUrl ? `<img src="${escape(brand.logoUrl)}" alt="${escape(brand.name)}" height="40" style="display:block;height:40px;width:auto;max-width:220px">` : `<strong style="font-size:18px;color:${brandColor}">${escape(brand.name)}</strong>`}</div>`
    : "";
  const html = `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(input.preheader)}</div>`
    + `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:16px;line-height:1.55;color:#1F1A17;max-width:560px;margin:0 auto;padding:20px">${brandHeader}`
    + renderBlocksHtml(input.blocks, input.context)
    + `<hr style="border:0;border-top:1px solid #EBE4DE;margin:22px 0 12px"><p style="font-size:12px;color:#6B625C;margin:0">${escape(footer)}<br><a href="${escape(input.unsubscribeUrl)}" style="color:#6B625C">Unsubscribe</a> · <a href="${escape(input.settingsUrl)}" style="color:#6B625C">Change your choices</a></p></div>`;
  const text = [blocksToText(input.blocks, input.context), `See the offer: ${input.context.offerPageUrl}`, "—", footer, `Unsubscribe: ${input.unsubscribeUrl}`].join("\n\n");
  return { html, text };
}
