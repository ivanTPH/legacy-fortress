"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "../../../components/ui/Icon";
import { PageHeader } from "../../../components/ui/V3Primitives";
import { useViewerAccess } from "../../../components/access/ViewerAccessContext";
import { supabase } from "../../../lib/supabaseClient";
import {
  acceptFor, deliveryText, fileProblem, formatBytes, KIND_ICON, KIND_LABEL, MAX_CLIP_SECONDS, MEMORY_BUCKET, MEMORY_SELECT,
  memoryPath, memoryProblem, mimeOf, STORAGE_LIMIT_BYTES, todayIso,
  type MemoryDelivery, type MemoryKind, type MemoryRow,
} from "../../../lib/memories/memories";

/**
 * Family memories (owner, 17 Dec 2026). The owner adds letters, photos, short videos, voice recordings and documents
 * for people they choose; each is delivered only after their death has been verified (the database decides, see the
 * migration). Anyone a memory has been delivered to sees it under "Left for you". Files go straight from this device to
 * the owner's own private folder.
 */
type Person = { id: string; full_name: string | null; relationship: string | null };
type Draft = { id: string | null; kind: MemoryKind; title: string; fromName: string; body: string; file: File | null; duration: number | null; recipients: string[]; delivery: MemoryDelivery; deliverOn: string };
const EMPTY_DRAFT = (fromName: string): Draft => ({ id: null, kind: "letter", title: "", fromName, body: "", file: null, duration: null, recipients: [], delivery: "after_death", deliverOn: "" });

/** Length of a video or voice file, read on this device before it's uploaded. */
function mediaDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const kind = mimeOf(file).startsWith("video/") ? "video" : mimeOf(file).startsWith("audio/") ? "audio" : null;
    if (!kind) { resolve(null); return; }
    const element = document.createElement(kind);
    const url = URL.createObjectURL(file);
    const done = (value: number | null) => { URL.revokeObjectURL(url); resolve(value); };
    element.preload = "metadata";
    element.onloadedmetadata = () => done(Number.isFinite(element.duration) ? Math.round(element.duration) : null);
    element.onerror = () => done(null);
    element.src = url;
  });
}

function MemoryView({ memory, recipientsText }: { memory: MemoryRow; recipientsText?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const show = async () => {
    setOpen(!open);
    if (url || !memory.storage_path || open) return;
    const signed = await supabase.storage.from(MEMORY_BUCKET).createSignedUrl(memory.storage_path, 900);
    if (signed.error || !signed.data?.signedUrl) setError("This file couldn't be opened just now. Please try again.");
    else setUrl(signed.data.signedUrl);
  };
  const mime = memory.mime_type ?? "";
  return (
    <div className="lf-memory-view">
      <button type="button" className="lf-memory-open" aria-expanded={open} onClick={() => void show()}>
        <Icon name={KIND_ICON[memory.kind]} size={22} />
        <span><strong>{memory.title}</strong><small>{[KIND_LABEL[memory.kind], memory.from_name ? `From ${memory.from_name}` : null, recipientsText].filter(Boolean).join(" · ")}</small></span>
        <Icon name={open ? "expand_less" : "expand_more"} size={20} />
      </button>
      {open ? (
        <div className="lf-memory-body">
          {memory.body ? <p className="lf-memory-letter">{memory.body}</p> : null}
          {error ? <p role="alert">{error}</p> : null}
          {memory.storage_path && !url && !error ? <p role="status">Opening…</p> : null}
          {/* A short-lived private link, so next/image (which caches) isn't used. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url && mime.startsWith("image/") ? <img src={url} alt={memory.title} /> : null}
          {url && mime.startsWith("video/") ? <video src={url} controls playsInline preload="metadata" /> : null}
          {url && mime.startsWith("audio/") ? <audio src={url} controls preload="metadata" /> : null}
          {url && mime === "application/pdf" ? <a href={url} target="_blank" rel="noreferrer"><Icon name="open_in_new" size={18} />Open {memory.file_name ?? "the document"}</a> : null}
        </div>
      ) : null}
    </div>
  );
}

function VoiceRecorder({ onDone }: { onDone: (file: File, seconds: number) => void }) {
  const [state, setState] = useState<"idle" | "recording" | "unsupported">("idle");
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | null>(null);
  const stop = useCallback(() => { if (recorder.current?.state === "recording") recorder.current.stop(); }, []);
  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); }, []);
  useEffect(() => { if (seconds >= MAX_CLIP_SECONDS) stop(); }, [seconds, stop]);
  const start = async () => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) { setState("unsupported"); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/mp4", "audio/webm"].find((candidate) => MediaRecorder.isTypeSupported?.(candidate)) ?? "";
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      rec.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (timer.current) window.clearInterval(timer.current);
        const mime = (rec.mimeType || type || "audio/webm").split(";")[0];
        const file = new File(chunks, `Voice recording.${mime.includes("mp4") ? "m4a" : "webm"}`, { type: mime === "audio/mp4" ? "audio/mp4" : mime });
        setState("idle");
        onDone(file, Math.max(1, Math.round((Date.now() - started) / 1000)));
      };
      const started = Date.now();
      rec.start();
      recorder.current = rec;
      setSeconds(0);
      setState("recording");
      timer.current = window.setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 500);
    } catch {
      setState("unsupported");
    }
  };
  if (state === "unsupported") return <p className="lf-memory-hint">Recording isn&apos;t available here. You can record on your phone&apos;s voice memo app and choose the file instead.</p>;
  return state === "recording"
    ? <button type="button" className="lf-sg-secondary is-recording" onClick={stop}><Icon name="stop_circle" size={20} />Stop ({Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} of 2:00)</button>
    : <button type="button" className="lf-sg-secondary" onClick={() => void start()}><Icon name="mic" size={20} />Record now</button>;
}

export default function MemoriesPage() {
  const { viewer } = useViewerAccess();
  const me = viewer.sessionUserId;
  const owner = viewer.mode === "owner";
  const [mine, setMine] = useState<MemoryRow[] | null>(null);
  const [received, setReceived] = useState<MemoryRow[]>([]);
  const [links, setLinks] = useState<Array<{ memory_id: string; contact_id: string }>>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [used, setUsed] = useState(0);
  const [profileName, setProfileName] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // Premium only (owner, 17 Dec 2026); the database enforces it too. null while loading.
  const [premium, setPremium] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    if (!me) return;
    const [all, rec, contacts, storage, profile, plan] = await Promise.all([
      supabase.from("family_memories").select(MEMORY_SELECT).is("deleted_at", null).order("created_at", { ascending: false }).limit(500),
      owner ? supabase.from("family_memory_recipients").select("memory_id,contact_id").eq("owner_user_id", me).limit(2000) : Promise.resolve({ data: [], error: null }),
      owner ? supabase.from("contacts").select("id,full_name,relationship").eq("owner_user_id", me).order("full_name").limit(500) : Promise.resolve({ data: [], error: null }),
      owner ? supabase.rpc("lf_my_memory_storage") : Promise.resolve({ data: null, error: null }),
      owner ? supabase.from("user_profiles").select("display_name").eq("user_id", me).maybeSingle() : Promise.resolve({ data: null, error: null }),
      owner ? supabase.from("billing_profiles").select("account_plan").eq("user_id", me).maybeSingle() : Promise.resolve({ data: null, error: null }),
    ]);
    setPremium((plan.data as { account_plan?: string } | null)?.account_plan === "premium");
    if (all.error) { setError("Family memories couldn't be loaded just now. Please try again later."); setMine([]); return; }
    const rows = (all.data ?? []) as MemoryRow[];
    setMine(rows.filter((row) => row.owner_user_id === me));
    setReceived(rows.filter((row) => row.owner_user_id !== me));
    setLinks(((rec.data ?? []) as Array<{ memory_id: string; contact_id: string }>));
    setPeople(((contacts.data ?? []) as Person[]).filter((person) => person.full_name?.trim()));
    const usage = Array.isArray(storage.data) ? storage.data[0] : storage.data;
    setUsed(Number((usage as { used_bytes?: number } | null)?.used_bytes ?? 0));
    setProfileName(String((profile.data as { display_name?: string } | null)?.display_name ?? "").trim().split(/\s+/)[0] ?? "");
  }, [me, owner]);

  useEffect(() => { void load(); }, [load]);

  const nameOf = (contactId: string) => people.find((person) => person.id === contactId)?.full_name ?? "Someone";
  const recipientsOf = (memoryId: string) => links.filter((link) => link.memory_id === memoryId).map((link) => link.contact_id);

  const edit = (memory: MemoryRow) => setDraft({
    id: memory.id, kind: memory.kind, title: memory.title, fromName: memory.from_name ?? "", body: memory.body ?? "", file: null, duration: memory.duration_seconds,
    recipients: recipientsOf(memory.id), delivery: memory.delivery, deliverOn: memory.deliver_on ?? "",
  });

  const save = async (ready: boolean) => {
    if (!draft || !me) return;
    const existing = draft.id ? mine?.find((row) => row.id === draft.id) ?? null : null;
    const hasFile = Boolean(draft.file || existing?.storage_path);
    const problem = memoryProblem({ kind: draft.kind, title: draft.title, body: draft.body, hasFile, delivery: draft.delivery, deliverOn: draft.deliverOn, recipients: draft.recipients.length, ready, fromName: draft.fromName })
      ?? (draft.file ? fileProblem(draft.kind, draft.file, used, draft.duration) : null);
    if (problem) { setError(problem); return; }
    setBusy(true); setError(""); setMessage("");
    const id = draft.id ?? crypto.randomUUID();
    let path: string | null = existing?.storage_path ?? null;
    let uploaded: string | null = null;
    try {
      if (draft.file) {
        path = memoryPath(me, id, draft.file.name);
        const up = await supabase.storage.from(MEMORY_BUCKET).upload(path, draft.file, { upsert: false, contentType: mimeOf(draft.file) });
        if (up.error) throw new Error(/row-level|policy/i.test(up.error.message) ? "There isn't room for that file, or your Vault can't be changed just now." : "The file couldn't be uploaded. Please try again.");
        uploaded = path;
      }
      const fields = {
        kind: draft.kind, title: draft.title.trim(), from_name: draft.fromName.trim() || null, body: draft.body.trim() ? draft.body : null,
        delivery: draft.delivery, deliver_on: draft.delivery === "on_date" ? draft.deliverOn : null, status: ready ? "ready" : "draft",
        ...(draft.file ? { storage_bucket: MEMORY_BUCKET, storage_path: path, file_name: draft.file.name.slice(0, 200), mime_type: mimeOf(draft.file), size_bytes: draft.file.size, duration_seconds: draft.duration } : {}),
      };
      const result = existing
        ? await supabase.from("family_memories").update(fields).eq("id", id).eq("owner_user_id", me)
        : await supabase.from("family_memories").insert({ id, owner_user_id: me, ...fields });
      if (result.error) throw new Error(/PLAN_LIMIT/.test(result.error.message) ? "Your Vault is locked until Premium restarts, so nothing new can be added." : "It couldn't be saved. Please try again.");
      if (existing?.storage_path && draft.file && existing.storage_path !== path) await supabase.storage.from(MEMORY_BUCKET).remove([existing.storage_path]);
      const before = new Set(existing ? recipientsOf(id) : []);
      const after = new Set(draft.recipients);
      const add = [...after].filter((contactId) => !before.has(contactId));
      const remove = [...before].filter((contactId) => !after.has(contactId));
      if (add.length) {
        const added = await supabase.from("family_memory_recipients").insert(add.map((contact_id) => ({ memory_id: id, owner_user_id: me, contact_id })));
        if (added.error) throw new Error("It was saved, but the people couldn't be added. Please open it and try again.");
      }
      if (remove.length) await supabase.from("family_memory_recipients").delete().eq("memory_id", id).in("contact_id", remove);
      uploaded = null;
      setDraft(null);
      setMessage(ready ? "Saved. It will be given to the people you chose after your death." : "Saved as a draft. Only you can see it.");
      await load();
    } catch (caught) {
      if (uploaded && !existing) await supabase.storage.from(MEMORY_BUCKET).remove([uploaded]);
      setError(caught instanceof Error ? caught.message : "It couldn't be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (memory: MemoryRow) => {
    setBusy(true); setError("");
    const result = await supabase.from("family_memories").delete().eq("id", memory.id).eq("owner_user_id", me);
    if (result.error) { setError("It couldn't be deleted. Please try again."); setBusy(false); return; }
    if (memory.storage_path) await supabase.storage.from(MEMORY_BUCKET).remove([memory.storage_path]);
    setConfirmDelete(null); setBusy(false); setMessage("Deleted."); await load();
  };

  const chooseFile = async (file: File | null) => {
    if (!draft) return;
    const duration = file ? await mediaDuration(file) : null;
    const problem = file ? fileProblem(draft.kind, file, used, duration) : null;
    setError(problem ?? "");
    setDraft({ ...draft, file: problem ? null : file, duration });
  };

  return (
    <section className="lf-v3-area-page lf-memories">
      <PageHeader title="Family memories" description={owner
        ? "Letters, photos, short videos and voice recordings for the people you love. Each is given to the people you choose, only after your death."
        : "Memories left for you."} />

      {received.length ? (
        <section className="lf-memory-group is-received" aria-labelledby="memories-received">
          <h2 id="memories-received"><Icon name="favorite" size={20} />Left for you</h2>
          <ul>{received.map((memory) => <li key={memory.id}><MemoryView memory={memory} /></li>)}</ul>
        </section>
      ) : null}

      {error ? <p className="lf-memory-error" role="alert">{error}</p> : null}
      {message ? <p className="lf-memory-message" role="status">{message}</p> : null}

      {owner ? (
        <>
          <div className="lf-memory-toolbar">
            {!draft && premium ? <button type="button" className="lf-sg-primary" onClick={() => { setError(""); setMessage(""); setDraft(EMPTY_DRAFT(profileName)); }}><Icon name="add" size={20} />Add a memory</button> : null}
            <span className="lf-memory-space" aria-label="Space used">{formatBytes(used)} of {formatBytes(STORAGE_LIMIT_BYTES)} used</span>
          </div>

          {premium === false ? (
            <div className="lf-memory-premium">
              <Icon name="workspace_premium" size={22} />
              <p>Family memories is part of Premium. With Premium you can leave letters, photos, short videos and voice recordings for the people you love.{mine?.length ? " The memories you've already made are kept and will still be given as you chose." : ""} <Link href="/account/billing">See Premium</Link></p>
            </div>
          ) : null}

          {draft && premium ? (
            <form className="lf-memory-form" onSubmit={(event) => { event.preventDefault(); void save(true); }}>
              <fieldset className="lf-memory-kinds" disabled={Boolean(draft.id)}>
                <legend>What would you like to leave?</legend>
                {(Object.keys(KIND_LABEL) as MemoryKind[]).map((kind) => (
                  <label key={kind} className={draft.kind === kind ? "is-current" : undefined}>
                    <input type="radio" name="kind" value={kind} checked={draft.kind === kind} onChange={() => { setError(""); setDraft({ ...draft, kind, file: null, duration: null }); }} />
                    <Icon name={KIND_ICON[kind]} size={20} />{KIND_LABEL[kind]}
                  </label>
                ))}
              </fieldset>
              <label className="lf-memory-field"><span>Title</span><input value={draft.title} maxLength={200} placeholder="e.g. For Sophia, on your wedding day" onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
              <label className="lf-memory-field"><span>From</span><input value={draft.fromName} maxLength={120} placeholder="How you'd sign it, e.g. Dad" onChange={(event) => setDraft({ ...draft, fromName: event.target.value })} /></label>
              {draft.kind === "letter" ? (
                <label className="lf-memory-field"><span>Your letter</span><textarea rows={10} value={draft.body} maxLength={20000} placeholder="Dear…" onChange={(event) => setDraft({ ...draft, body: event.target.value })} /></label>
              ) : (
                <div className="lf-memory-field">
                  <span>{KIND_LABEL[draft.kind]}</span>
                  <div className="lf-memory-file">
                    <label className="lf-sg-secondary">
                      <Icon name={KIND_ICON[draft.kind]} size={20} />{draft.kind === "photo" ? "Take or choose a photo" : draft.kind === "video" ? "Record or choose a video" : draft.kind === "audio" ? "Choose a recording" : "Choose a PDF"}
                      <input type="file" accept={acceptFor(draft.kind)} {...(draft.kind === "photo" || draft.kind === "video" ? { capture: "user" as const } : {})} onChange={(event) => void chooseFile(event.target.files?.[0] ?? null)} className="lf-visually-hidden" />
                    </label>
                    {draft.kind === "audio" ? <VoiceRecorder onDone={(file, secs) => { setError(""); setDraft((current) => current ? { ...current, file, duration: secs } : current); }} /> : null}
                  </div>
                  <small className="lf-memory-hint">
                    {draft.file ? `${draft.file.name} · ${formatBytes(draft.file.size)}${draft.duration ? ` · ${Math.floor(draft.duration / 60)}:${String(draft.duration % 60).padStart(2, "0")}` : ""}`
                      : draft.id && mine?.find((row) => row.id === draft.id)?.file_name ? `Current file: ${mine.find((row) => row.id === draft.id)?.file_name}. Choose another to replace it.`
                      : draft.kind === "video" || draft.kind === "audio" ? "Up to 2 minutes. Short clips are easier to keep and to watch." : "Up to 250 MB."}
                  </small>
                  <label className="lf-memory-field"><span>A few words with it (optional)</span><textarea rows={3} value={draft.body} maxLength={20000} onChange={(event) => setDraft({ ...draft, body: event.target.value })} /></label>
                </div>
              )}
              <fieldset className="lf-memory-people">
                <legend>Who is it for?</legend>
                {people.length ? people.map((person) => (
                  <label key={person.id}>
                    <input type="checkbox" checked={draft.recipients.includes(person.id)} onChange={(event) => setDraft({ ...draft, recipients: event.target.checked ? [...draft.recipients, person.id] : draft.recipients.filter((id) => id !== person.id) })} />
                    <span>{person.full_name}{person.relationship ? <small> · {person.relationship.replace(/_/g, " ")}</small> : null}</span>
                  </label>
                )) : <p className="lf-memory-hint">Add the people you&apos;d like to leave memories for in <Link href="/contacts">People</Link> first.</p>}
              </fieldset>
              <fieldset className="lf-memory-when">
                <legend>When should it be given?</legend>
                <label><input type="radio" name="delivery" checked={draft.delivery === "after_death"} onChange={() => setDraft({ ...draft, delivery: "after_death", deliverOn: "" })} />After my death</label>
                <label><input type="radio" name="delivery" checked={draft.delivery === "on_date"} onChange={() => setDraft({ ...draft, delivery: "on_date" })} />After my death, on a special date</label>
                {draft.delivery === "on_date" ? <label className="lf-memory-field"><span>Date</span><input type="date" min={todayIso()} value={draft.deliverOn} onChange={(event) => setDraft({ ...draft, deliverOn: event.target.value })} /></label> : null}
                <small className="lf-memory-hint">Nothing is given while you&apos;re alive. After your death has been confirmed, each person sees what&apos;s for them once they&apos;ve checked their ID.</small>
              </fieldset>
              <div className="lf-memory-actions">
                <button type="submit" className="lf-sg-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
                <button type="button" className="lf-sg-secondary" disabled={busy} onClick={() => void save(false)}>Save as a draft</button>
                <button type="button" className="lf-sg-text-button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
              </div>
            </form>
          ) : null}

          {mine === null ? <p role="status">Loading your memories…</p> : !mine.length && !draft && premium ? (
            <div className="lf-memory-empty"><Icon name="favorite" size={22} /><p>Nothing here yet. A short letter, a favourite photo or a two-minute video can mean a great deal later. You can save a draft and come back to it.</p></div>
          ) : mine.length ? (
            <section className="lf-memory-group" aria-labelledby="memories-mine">
              <h2 id="memories-mine">Your memories</h2>
              <ul>
                {mine.map((memory) => {
                  const names = recipientsOf(memory.id).map(nameOf);
                  return (
                    <li key={memory.id} className={memory.status === "draft" ? "is-draft" : undefined}>
                      <MemoryView memory={memory} recipientsText={names.length ? `For ${names.join(", ")}` : "No one chosen yet"} />
                      <div className="lf-memory-meta">
                        <span className={`lf-memory-status is-${memory.status}`}>{memory.status === "draft" ? "Draft, only you can see it" : deliveryText(memory)}</span>
                        <span className="lf-memory-row-actions">
                          {premium ? <button type="button" className="lf-sg-text-button" onClick={() => { setError(""); setMessage(""); edit(memory); }}>Edit</button> : null}
                          {confirmDelete === memory.id ? (
                            <>
                              <span>Delete for good? This can&apos;t be undone.</span>
                              <button type="button" className="lf-sg-danger-text" disabled={busy} onClick={() => void remove(memory)}>Delete</button>
                              <button type="button" className="lf-sg-text-button" onClick={() => setConfirmDelete(null)}>Keep it</button>
                            </>
                          ) : <button type="button" className="lf-sg-text-button" onClick={() => setConfirmDelete(memory.id)}>Delete</button>}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </>
      ) : !received.length ? <p className="lf-memory-hint">There&apos;s nothing here for you. <Link href="/dashboard">Back to Home</Link></p> : null}
    </section>
  );
}
