"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import Icon from "@/components/ui/Icon";
import { BLOCK_LABELS, BUTTON_COLOURS, FIRST_NAME_TOKEN, blankBlock, type EmailBlock } from "@/lib/marketing/emailBlocks";

/**
 * The offer email designer (owner, 6 Dec 2026: "more like Mailchimp"). Drag blocks in from the side (or tap
 * "Add block" on a phone), drag by the handle or use the arrows to reorder, edit each block in place, and watch
 * the phone or desktop preview update as you type.
 */
type Upload = (file: File) => Promise<{ path: string; url: string | null } | null>;
type Preview = (blocks: EmailBlock[]) => Promise<string | null>;

const ORDER: Array<EmailBlock["type"]> = ["heading", "text", "image", "button", "offer", "columns", "logo", "divider"];
const DRAG_NEW = "application/x-lf-new-block";
const DRAG_MOVE = "application/x-lf-move-block";

export default function OfferEmailDesigner({ blocks, setBlocks, upload, preview, providerHost }: {
  blocks: EmailBlock[]; setBlocks: (next: EmailBlock[]) => void; upload: Upload; preview: Preview; providerHost: string | null;
}) {
  const [device, setDevice] = useState<"phone" | "desktop">("phone");
  const [html, setHtml] = useState<string>("");
  const [selected, setSelected] = useState<string | null>(blocks[0]?.id ?? null);
  const [adding, setAdding] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const timer = window.setTimeout(() => { void preview(blocks).then((value) => { if (value !== null) setHtml(value); }); }, 300);
    return () => window.clearTimeout(timer);
  }, [blocks, preview]);

  const insert = (type: EmailBlock["type"], at: number) => {
    const block = blankBlock(type);
    const next = [...blocks];
    next.splice(Math.max(0, Math.min(at, next.length)), 0, block);
    setBlocks(next);
    setSelected(block.id);
    setAdding(null);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= blocks.length || from === to) return;
    const next = [...blocks];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setBlocks(next);
  };
  const change = (id: string, patch: Partial<EmailBlock>) => setBlocks(blocks.map((block) => (block.id === id ? ({ ...block, ...patch } as EmailBlock) : block)));
  const remove = (id: string) => setBlocks(blocks.filter((block) => block.id !== id));
  const duplicate = (index: number) => {
    const copy = { ...blocks[index], id: Math.random().toString(36).slice(2, 10) } as EmailBlock;
    const next = [...blocks];
    next.splice(index + 1, 0, copy);
    setBlocks(next);
    setSelected(copy.id);
  };

  function onDrop(event: DragEvent, at: number) {
    event.preventDefault();
    setDropAt(null);
    const type = event.dataTransfer.getData(DRAG_NEW) as EmailBlock["type"];
    if (type) { insert(type, at); return; }
    const from = Number(event.dataTransfer.getData(DRAG_MOVE));
    if (Number.isInteger(from)) move(from, from < at ? at - 1 : at);
  }

  async function uploadInto(id: string, file: File) {
    const result = await upload(file);
    if (!result) return;
    change(id, { path: result.path } as Partial<EmailBlock>);
    if (result.url) setImageUrls((current) => ({ ...current, [result.path]: result.url! }));
  }

  const dropZone = (at: number) => (
    <div
      className={`lf-designer-drop ${dropAt === at ? "is-over" : ""}`}
      onDragOver={(event) => { event.preventDefault(); setDropAt(at); }}
      onDragLeave={() => setDropAt((current) => (current === at ? null : current))}
      onDrop={(event) => onDrop(event, at)}
    >
      {adding === at ? (
        <div className="lf-designer-chooser" role="menu" aria-label="Add a block">
          {ORDER.map((type) => <button key={type} type="button" role="menuitem" onClick={() => insert(type, at)}><Icon name={BLOCK_LABELS[type].icon} size={16} /> {BLOCK_LABELS[type].label}</button>)}
          <button type="button" className="lf-designer-chooser-close" onClick={() => setAdding(null)}>Close</button>
        </div>
      ) : <button type="button" className="lf-designer-add" onClick={() => setAdding(at)} aria-label="Add a block here"><Icon name="add" size={16} /> Add block</button>}
    </div>
  );

  return (
    <div className="lf-designer">
      <aside className="lf-designer-palette" aria-label="Blocks">
        <p className="lf-designer-hint">Drag a block into the email, or tap one to add it at the end.</p>
        {ORDER.map((type) => (
          <button key={type} type="button" draggable onDragStart={(event) => { event.dataTransfer.setData(DRAG_NEW, type); event.dataTransfer.effectAllowed = "copy"; }} onClick={() => insert(type, blocks.length)}>
            <Icon name={BLOCK_LABELS[type].icon} size={18} /> {BLOCK_LABELS[type].label}
          </button>
        ))}
      </aside>

      <section className="lf-designer-canvas" aria-label="Email blocks">
        {dropZone(0)}
        {blocks.map((block, index) => (
          <div key={block.id}>
            <article
              className={`lf-designer-block ${selected === block.id ? "is-selected" : ""}`}
              onClick={() => setSelected(block.id)}
            >
              <header>
                <span
                  className="lf-designer-handle"
                  draggable
                  onDragStart={(event) => { event.dataTransfer.setData(DRAG_MOVE, String(index)); event.dataTransfer.effectAllowed = "move"; }}
                  aria-label={`Drag to move ${BLOCK_LABELS[block.type].label}`}
                  title="Drag to move"
                ><Icon name="drag_indicator" size={18} /></span>
                <strong><Icon name={BLOCK_LABELS[block.type].icon} size={16} /> {BLOCK_LABELS[block.type].label}</strong>
                <span className="lf-designer-tools">
                  <button type="button" aria-label="Move up" disabled={index === 0} onClick={() => move(index, index - 1)}><Icon name="arrow_upward" size={16} /></button>
                  <button type="button" aria-label="Move down" disabled={index === blocks.length - 1} onClick={() => move(index, index + 1)}><Icon name="arrow_downward" size={16} /></button>
                  <button type="button" aria-label="Duplicate" onClick={() => duplicate(index)}><Icon name="content_copy" size={16} /></button>
                  <button type="button" aria-label="Delete" onClick={() => remove(block.id)}><Icon name="delete" size={16} /></button>
                </span>
              </header>
              {selected === block.id ? <BlockFields block={block} change={(patch) => change(block.id, patch)} uploadInto={(file) => uploadInto(block.id, file)} imageUrl={"path" in block && block.path ? imageUrls[block.path] ?? null : null} providerHost={providerHost} />
                : <p className="lf-designer-summary">{summary(block)}</p>}
            </article>
            {dropZone(index + 1)}
          </div>
        ))}
      </section>

      <section className="lf-designer-preview" aria-label="Preview">
        <div className="lf-designer-device" role="group" aria-label="Preview size">
          <button type="button" aria-pressed={device === "phone"} onClick={() => setDevice("phone")}><Icon name="smartphone" size={16} /> Phone</button>
          <button type="button" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")}><Icon name="desktop_windows" size={16} /> Desktop</button>
        </div>
        <iframe title="Email preview" sandbox="" srcDoc={html} className={`is-${device}`} />
        <p className="lf-designer-hint">Preview uses the name &ldquo;Sam&rdquo;. Links aren&apos;t live here.</p>
      </section>
    </div>
  );
}

function summary(block: EmailBlock) {
  switch (block.type) {
    case "heading": case "text": return block.text.trim() ? block.text.slice(0, 90) : "Empty — tap to write";
    case "image": return block.path ? (block.alt || "Picture (add a description)") : "No picture yet — tap to upload";
    case "columns": return block.path ? (block.text.slice(0, 60) || "Add the text") : "No picture yet — tap to upload";
    case "button": return block.url ? `${block.label} → ${block.url}` : `${block.label} — add the web address`;
    case "offer": return `${block.label} → the Legacy Fortress offer page`;
    case "logo": return "The provider's official logo";
    case "divider": return "A line";
  }
}

function BlockFields({ block, change, uploadInto, imageUrl, providerHost }: {
  block: EmailBlock; change: (patch: Partial<EmailBlock>) => void; uploadInto: (file: File) => void; imageUrl: string | null; providerHost: string | null;
}) {
  const area = useRef<HTMLTextAreaElement | null>(null);
  const wrap = (before: string, after = before, placeholder = "text") => {
    if (!("text" in block)) return;
    const element = area.current;
    const start = element?.selectionStart ?? block.text.length;
    const end = element?.selectionEnd ?? block.text.length;
    const chosen = block.text.slice(start, end) || placeholder;
    change({ text: `${block.text.slice(0, start)}${before}${chosen}${after}${block.text.slice(end)}` } as Partial<EmailBlock>);
  };
  const addLink = () => {
    const address = providerHost ? `https://${providerHost}/` : "https://";
    wrap("[", `](${address})`, "link text");
  };
  const textTools = (
    <div className="lf-designer-toolbar" role="toolbar" aria-label="Text formatting">
      <button type="button" onClick={() => wrap("**")} aria-label="Bold"><Icon name="format_bold" size={18} /></button>
      <button type="button" onClick={() => wrap("*")} aria-label="Italic"><Icon name="format_italic" size={18} /></button>
      <button type="button" onClick={addLink} aria-label="Add a link"><Icon name="link" size={18} /></button>
      <button type="button" onClick={() => wrap(FIRST_NAME_TOKEN, "", "")} className="lf-designer-token">+ First name</button>
    </div>
  );
  const colourPicker = (value: string) => (
    <label className="lf-admin-offer-field">Button colour
      <select value={value} onChange={(event) => change({ colour: event.target.value } as Partial<EmailBlock>)}>
        {Object.keys(BUTTON_COLOURS).map((key) => <option key={key} value={key}>{key === "brand" ? "Legacy Fortress" : key[0].toUpperCase() + key.slice(1)}</option>)}
      </select>
    </label>
  );
  const picture = (path: string, alt: string) => (
    <>
      <label className="lf-admin-offer-field">Picture (PNG or JPEG, up to 2 MB)<input type="file" accept="image/png,image/jpeg" onChange={(event) => { const file = event.target.files?.[0]; if (file) uploadInto(file); }} /></label>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {imageUrl ? <img src={imageUrl} alt="" className="lf-admin-offer-image" /> : path ? <p className="lf-admin-muted">Picture uploaded.</p> : null}
      <label className="lf-admin-offer-field">Description for screen readers<input value={alt} maxLength={150} onChange={(event) => change({ alt: event.target.value } as Partial<EmailBlock>)} placeholder="Couple signing a Will at a kitchen table" /></label>
    </>
  );
  switch (block.type) {
    case "heading":
      return (
        <div className="lf-designer-fields">
          <input aria-label="Heading" value={block.text} maxLength={150} onChange={(event) => change({ text: event.target.value })} />
          <div className="lf-designer-toolbar"><button type="button" className="lf-designer-token" onClick={() => change({ text: `${block.text}${FIRST_NAME_TOKEN}` })}>+ First name</button></div>
        </div>
      );
    case "text":
      return (
        <div className="lf-designer-fields">
          {textTools}
          <textarea ref={area} aria-label="Text" rows={5} maxLength={3000} value={block.text} onChange={(event) => change({ text: event.target.value })} placeholder="Write the message. Don't mention anyone's records or amounts." />
          <p className="lf-designer-hint">**bold**, *italic*, [link text](web address). Links must go to {providerHost ?? "the provider's website"} and are counted.</p>
        </div>
      );
    case "image": return <div className="lf-designer-fields">{picture(block.path, block.alt)}</div>;
    case "columns":
      return (
        <div className="lf-designer-fields">
          {picture(block.path, block.alt)}
          {textTools}
          <textarea ref={area} aria-label="Text beside the picture" rows={4} maxLength={1500} value={block.text} onChange={(event) => change({ text: event.target.value })} />
        </div>
      );
    case "button":
      return (
        <div className="lf-designer-fields">
          <label className="lf-admin-offer-field">Button text<input value={block.label} maxLength={60} onChange={(event) => change({ label: event.target.value })} /></label>
          <label className="lf-admin-offer-field">Web address<input value={block.url} placeholder={providerHost ? `https://${providerHost}/…` : "https://…"} onChange={(event) => change({ url: event.target.value })} /></label>
          {colourPicker(block.colour)}
        </div>
      );
    case "offer":
      return (
        <div className="lf-designer-fields">
          <label className="lf-admin-offer-field">Button text<input value={block.label} maxLength={60} onChange={(event) => change({ label: event.target.value })} /></label>
          {colourPicker(block.colour)}
          <p className="lf-designer-hint">Opens the Legacy Fortress offer page, where people take the code (counted as a claim).</p>
        </div>
      );
    case "logo": return <p className="lf-designer-hint">Shows the provider&apos;s official logo (add it under Providers).</p>;
    case "divider": return <p className="lf-designer-hint">A thin line between sections.</p>;
  }
}
