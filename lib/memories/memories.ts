/**
 * Family memories (owner, 17 Dec 2026): letters, photos, short videos, voice recordings and documents for named people,
 * delivered only after the owner's death has been verified (see supabase/migrations/20261217190000_family_memories.sql).
 * These helpers are shared by the owner's screen and the recipient's, and mirror the database's own limits.
 */
export type MemoryKind = "letter" | "photo" | "video" | "audio" | "document";
export type MemoryDelivery = "after_death" | "on_date";
export type MemoryStatus = "draft" | "ready";

export type MemoryRow = {
  id: string;
  owner_user_id: string;
  kind: MemoryKind;
  title: string;
  from_name: string | null;
  body: string | null;
  storage_bucket: string | null;
  storage_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  duration_seconds: number | null;
  delivery: MemoryDelivery;
  deliver_on: string | null;
  status: MemoryStatus;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export const MEMORY_SELECT = "id,owner_user_id,kind,title,from_name,body,storage_bucket,storage_path,file_name,mime_type,size_bytes,duration_seconds,delivery,deliver_on,status,deleted_at,created_at,updated_at";
export const MEMORY_BUCKET = "family-memories";
export const MAX_FILE_BYTES = 262144000; // 250 MB, as the bucket
export const STORAGE_LIMIT_BYTES = 2147483648; // 2 GB a Vault
/** Short clips only (owner, 17 Dec 2026): two minutes for video and voice. */
export const MAX_CLIP_SECONDS = 120;
export const MAX_LETTER_CHARS = 20000;

export const KIND_LABEL: Record<MemoryKind, string> = {
  letter: "Letter",
  photo: "Photo",
  video: "Video",
  audio: "Voice recording",
  document: "Document",
};
export const KIND_ICON: Record<MemoryKind, string> = {
  letter: "edit_note",
  photo: "photo_camera",
  video: "videocam",
  audio: "mic",
  document: "description",
};

const ACCEPT: Record<Exclude<MemoryKind, "letter">, string[]> = {
  photo: ["image/jpeg", "image/png", "image/heic", "image/heif", "image/webp"],
  video: ["video/mp4", "video/quicktime", "video/webm"],
  audio: ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/webm", "audio/wav"],
  document: ["application/pdf"],
};

export function acceptFor(kind: MemoryKind) {
  return kind === "letter" ? "" : ACCEPT[kind].join(",");
}

/** The browser sometimes gives no type for HEIC or M4A files: fall back on the file name. */
export function mimeOf(file: { type?: string; name: string }) {
  const given = String(file.type ?? "").toLowerCase();
  if (given) return given === "audio/m4a" ? "audio/x-m4a" : given;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  return ({ heic: "image/heic", heif: "image/heif", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
    mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4a: "audio/x-m4a", mp3: "audio/mpeg", aac: "audio/aac", wav: "audio/wav", pdf: "application/pdf" } as Record<string, string>)[ext] ?? "";
}

/** Why a file can't be used, in plain words, or null if it's fine. */
export function fileProblem(kind: MemoryKind, file: { type?: string; name: string; size: number }, usedBytes = 0, durationSeconds: number | null = null) {
  if (kind === "letter") return null;
  const mime = mimeOf(file);
  if (!ACCEPT[kind].includes(mime)) {
    return ({ photo: "Choose a photo (JPEG, PNG, HEIC or WebP).", video: "Choose a video (MP4, MOV or WebM).", audio: "Choose a voice recording (M4A, MP3, AAC, WebM or WAV).", document: "Choose a PDF." } as const)[kind];
  }
  if (file.size > MAX_FILE_BYTES) return "That file is over 250 MB. Try a shorter clip or a smaller photo.";
  if (usedBytes + file.size > STORAGE_LIMIT_BYTES) return `That would go over your ${formatBytes(STORAGE_LIMIT_BYTES)} for memories. Delete something you no longer need, or choose a smaller file.`;
  if ((kind === "video" || kind === "audio") && durationSeconds !== null && durationSeconds > MAX_CLIP_SECONDS + 1) {
    return "Please keep clips to 2 minutes or less. A few short clips are easier for your family than one long one.";
  }
  return null;
}

/** A safe object name: users/<owner>/memories/<memory id>/<file name>, as the database requires. */
export function memoryPath(ownerId: string, memoryId: string, fileName: string) {
  const ext = (fileName.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1]) ?? "bin";
  const stem = fileName.replace(/\.[^.]*$/, "").normalize("NFKD").replace(/[^a-zA-Z0-9-_ ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "memory";
  return `users/${ownerId}/memories/${memoryId}/${stem}.${ext}`;
}

export function formatBytes(bytes: number) {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(bytes % 1073741824 === 0 ? 0 : 1)} GB`;
  if (bytes >= 1048576) return `${Math.round(bytes / 1048576)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
}

export function deliveryText(memory: Pick<MemoryRow, "delivery" | "deliver_on">) {
  if (memory.delivery === "on_date" && memory.deliver_on) {
    const when = new Date(`${memory.deliver_on}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    return `After my death, on or after ${when}`;
  }
  return "After my death";
}

/** Today's date in UK time, for the earliest choosable delivery date. */
export function todayIso(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Checks before saving, mirroring the database. */
export function memoryProblem(input: { kind: MemoryKind; title: string; body: string; hasFile: boolean; delivery: MemoryDelivery; deliverOn: string; recipients: number; ready: boolean; fromName: string }, today = todayIso()) {
  if (!input.title.trim()) return "Give it a title, such as “For Sophia”.";
  if (input.title.trim().length > 200) return "Keep the title to 200 characters.";
  if (input.fromName.trim().length > 120) return "Keep “From” to 120 characters.";
  if (input.body.length > MAX_LETTER_CHARS) return "Letters can be up to 20,000 characters. Try splitting it into two.";
  if (input.kind === "letter" && !input.body.trim() && !input.hasFile) return "Write your letter, or save it as a draft and come back to it.";
  if (input.kind !== "letter" && !input.hasFile) return `Choose a ${KIND_LABEL[input.kind].toLowerCase()} to add.`;
  if (input.delivery === "on_date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.deliverOn)) return "Choose the date it should be given.";
    if (input.deliverOn <= today) return "Choose a date in the future.";
  }
  if (input.ready && input.recipients === 0) return "Choose who it's for before marking it ready.";
  return null;
}
