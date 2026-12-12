"use client";

import { confirmDialog } from "../ui/confirmDialog";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { waitForActiveUser } from "../../lib/auth/session";
import { trackClientEvent } from "../../lib/observability/clientEvents";
import { supabase } from "../../lib/supabaseClient";
import { isMissingRelationError, toSafeSupabaseMessage } from "../../lib/supabaseErrors";
import { formatCurrency } from "../../lib/currency";
import {
  DOCUMENT_UPLOAD_ACCEPT,
  DOCUMENT_UPLOAD_MIME_TYPES,
  sanitizeFileName,
  validateUploadFile,
} from "../../lib/validation/upload";
import AttachmentGallery from "../documents/AttachmentGallery";
import { useViewerAccess } from "../access/ViewerAccessContext";
import Icon from "../ui/Icon";
import { canEditRecordForViewer } from "../../lib/access-control/viewerAccess";
import InfoTip from "../ui/InfoTip";
import { getWorkspaceHelpMessage } from "../../lib/workspaceHelp";
import { planLimitReason, showPremiumSheet } from "../../lib/billing/client";

type SectionEntry = {
  id: string;
  title: string;
  summary: string;
  estimated_value: number;
  details_text: string;
  extra_fields: Record<string, string>;
  file_path: string;
  attachments: SectionAttachment[];
  created_at: string;
};

type SectionEntryRow = {
  id: string;
  title: string | null;
  summary: string | null;
  estimated_value: number | null;
  details: Record<string, unknown> | null;
  file_path: string | null;
  created_at: string | null;
};

type SectionAttachment = {
  id: string;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
};

type SectionWorkspaceProps = {
  sectionKey: string;
  categoryKey: string;
  title: string;
  subtitle: string;
  showPageHeading?: boolean;
  addLabel?: string;
  uploadsRequireCanonicalParent?: boolean;
  uploadBlockedMessage?: string;
  detailsLabel?: string;
  extraFields?: Array<{
    key: string;
    label: string;
    inputType?: "text" | "date";
  }>;
  /** Card design (owner, 10 Dec 2026): "wish" / "wishes" for the summary card count. */
  noun?: [string, string];
  /** One line under the count on the summary card. */
  summaryHelp?: string;
  /** Where the back link on the list goes. */
  backHref?: string;
  backLabel?: string;
  /** Icon on each card and on the summary page. */
  icon?: string;
  /** Hide the estimated value where it means nothing (e.g. personal wishes). */
  showValue?: boolean;
};

const EMPTY_FORM = {
  title: "",
  summary: "",
  estimated_value: "0",
  details_text: "",
};

export default function SectionWorkspace({
  sectionKey,
  categoryKey,
  title,
  subtitle,
  addLabel = "Add record",
  uploadsRequireCanonicalParent = false,
  uploadBlockedMessage = "Choose a saved record before uploading so the file is attached to the right item.",
  detailsLabel = "Details",
  extraFields = [],
  noun = ["record", "records"],
  summaryHelp,
  backHref = "/dashboard",
  backLabel = "Home",
  icon = "description",
  showValue = true,
}: SectionWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const searchParams = useSearchParams();
  const { viewer } = useViewerAccess();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<SectionEntry[]>([]);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [extraFieldValues, setExtraFieldValues] = useState<Record<string, string>>({});
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const [tableUnavailable, setTableUnavailable] = useState(false);
  const directUploadsEnabled = !uploadsRequireCanonicalParent;
  const selectedEntryId = String(searchParams.get("record") ?? "").trim();
  const canCreateRecords = viewer.mode !== "linked";
  const canEditRow = (recordId: string) => canEditRecordForViewer(recordId, viewer);
  const helpMessage = getWorkspaceHelpMessage(sectionKey, categoryKey);

  useEffect(() => {
    if (searchParams.get("add") !== "1") return;
    if (!canCreateRecords || showForm || editingId) return;
    setShowForm(true);
  }, [canCreateRecords, editingId, searchParams, showForm]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setStatus("");
      const user = await requireUser(router);
      if (!user) return;

      const { data, error } = await supabase
        .from("section_entries")
        .select("id,title,summary,estimated_value,details,file_path,created_at")
        .eq("user_id", viewer.targetOwnerUserId || user.id)
        .eq("section_key", sectionKey)
        .eq("category_key", categoryKey)
        .order("created_at", { ascending: false });

      if (!mounted) return;

      if (error) {
        setRows([]);
        if (isMissingRelationError(error, "section_entries")) {
          setTableUnavailable(true);
          trackClientEvent("schema.drift.detected", { relation: "section_entries", source: "workspace.load" });
          setStatus("This section is temporarily unavailable while data tables are being prepared. Please try again shortly.");
        } else {
          setStatus(`⚠️ Could not load records: ${toSafeSupabaseMessage(error, "Unknown error")}`);
        }
      } else {
        setTableUnavailable(false);
        const mapped = ((data ?? []) as SectionEntryRow[]).map((row) => ({
          id: row.id,
          title: row.title ?? "",
          summary: row.summary ?? "",
          estimated_value: Number(row.estimated_value ?? 0),
          details_text: String((row.details?.details_text as string | undefined) ?? ""),
          extra_fields: readSectionExtraFields(row),
          file_path: row.file_path ?? "",
          attachments: readSectionAttachments(row),
          created_at: row.created_at ?? "",
        }));
        setRows(mapped);
      }
      setLoading(false);
    }
    void load();
    return () => {
      mounted = false;
    };
  }, [categoryKey, router, sectionKey, viewer.targetOwnerUserId]);

  const totalValue = useMemo(
    () => rows.reduce((sum, row) => sum + Number(row.estimated_value ?? 0), 0),
    [rows],
  );
  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) =>
      [
        row.title,
        row.summary,
        row.details_text,
        ...Object.values(row.extra_fields),
        ...row.attachments.map((item) => item.file_name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [rows, search]);

  async function reload() {
    if (tableUnavailable) return;
    const user = await requireUser(router);
    if (!user) return;
    const { data, error } = await supabase
      .from("section_entries")
      .select("id,title,summary,estimated_value,details,file_path,created_at")
      .eq("user_id", viewer.targetOwnerUserId || user.id)
      .eq("section_key", sectionKey)
      .eq("category_key", categoryKey)
      .order("created_at", { ascending: false });
    if (error) {
      if (isMissingRelationError(error, "section_entries")) {
        setTableUnavailable(true);
        trackClientEvent("schema.drift.detected", { relation: "section_entries", source: "workspace.reload" });
        setStatus("This section is temporarily unavailable while data tables are being prepared.");
      }
      return;
    }
    setRows(
      ((data ?? []) as SectionEntryRow[]).map((row) => ({
        id: row.id,
        title: row.title ?? "",
        summary: row.summary ?? "",
        estimated_value: Number(row.estimated_value ?? 0),
        details_text: String((row.details?.details_text as string | undefined) ?? ""),
        extra_fields: readSectionExtraFields(row),
        file_path: row.file_path ?? "",
        attachments: readSectionAttachments(row),
        created_at: row.created_at ?? "",
      })),
    );
  }

  async function save() {
    if (!editingId && !canCreateRecords) {
      setStatus("This shared view is read-only. The vault owner controls who can add records.");
      return;
    }
    if (editingId && !canEditRow(editingId)) {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    if (tableUnavailable) {
      setStatus("Cannot save yet. Section data table is unavailable.");
      return;
    }
    setSaving(true);
    setStatus("");
    const user = await requireUser(router);
    if (!user) {
      setSaving(false);
      return;
    }

    const payload = {
      user_id: user.id,
      section_key: sectionKey,
      category_key: categoryKey,
      title: form.title.trim() || null,
      summary: form.summary.trim() || null,
      estimated_value: Number(form.estimated_value || 0),
      details: {
        details_text: form.details_text.trim() || "",
        extra_fields: extraFieldValues,
        attachments: editingId ? rows.find((row) => row.id === editingId)?.attachments ?? [] : [],
      },
      updated_at: new Date().toISOString(),
    };

    const result = editingId
      ? await supabase.from("section_entries").update(payload).eq("id", editingId).eq("user_id", user.id)
      : await supabase.from("section_entries").insert(payload);

    if (result.error) {
      if (isMissingRelationError(result.error, "section_entries")) {
        setTableUnavailable(true);
        trackClientEvent("schema.drift.detected", { relation: "section_entries", source: "workspace.save" });
        setStatus("Cannot save right now because this section table is unavailable.");
      } else if (planLimitReason(result.error)) {
        // Free plan: every record counts towards the 6 (owner, 30 Nov 2026). Offer Premium in place.
        setStatus("You've reached the free plan's record limit. Your other records are safe.");
        showPremiumSheet(planLimitReason(result.error) === "type" ? "type" : "records");
      } else {
        setStatus(`❌ Save failed: ${toSafeSupabaseMessage(result.error, "Unknown error")}`);
      }
      setSaving(false);
      return;
    }

    setStatus(editingId ? "Changes saved securely." : "Record added securely.");
    setForm(EMPTY_FORM);
    setExtraFieldValues({});
    setEditingId(null);
    setShowForm(false);
    await reload();
    setSaving(false);
  }

  async function remove(id: string): Promise<boolean> {
    if (viewer.mode === "linked") {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return false;
    }
    if (tableUnavailable) return false;
    const ok = await confirmDialog({ title: "Delete this record?", body: "This can’t be undone.", confirmLabel: "Delete", tone: "danger" });
    if (!ok) return false;

    const user = await requireUser(router);
    if (!user) return false;

    const current = rows.find((row) => row.id === id);
    if (current?.file_path) {
      await supabase.storage.from("vault-docs").remove([current.file_path]);
    }

    const { error } = await supabase.from("section_entries").delete().eq("id", id).eq("user_id", user.id);
    if (error) {
      if (isMissingRelationError(error, "section_entries")) {
        setTableUnavailable(true);
        trackClientEvent("schema.drift.detected", { relation: "section_entries", source: "workspace.delete" });
        setStatus("Cannot delete right now because this section table is unavailable.");
      } else {
        setStatus(`❌ Delete failed: ${toSafeSupabaseMessage(error, "Unknown error")}`);
      }
      return false;
    }

    setStatus("Record deleted.");
    setRows((prev) => prev.filter((row) => row.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setForm(EMPTY_FORM);
      setExtraFieldValues({});
      setShowForm(false);
    }
    return true;
  }

  function startEdit(row: SectionEntry) {
    if (!canEditRow(row.id)) {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    setEditingId(row.id);
    setForm({
      title: row.title,
      summary: row.summary,
      estimated_value: String(row.estimated_value),
      details_text: row.details_text,
    });
    setExtraFieldValues(row.extra_fields);
    setShowForm(true);
  }

  async function uploadLegacyAttachment(rowId: string, file: File) {
    if (!canEditRow(rowId)) {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    if (tableUnavailable) {
      setStatus("Upload unavailable until section data tables are ready.");
      return;
    }
    const validation = validateUploadFile(file, {
      allowedMimeTypes: DOCUMENT_UPLOAD_MIME_TYPES,
      maxBytes: 10 * 1024 * 1024,
    });
    if (!validation.ok) {
      setStatus(`❌ ${validation.error}. Allowed: PDF, DOCX, XLSX, CSV, JPG, PNG up to 10MB.`);
      return;
    }

    const user = await requireUser(router);
    if (!user) return;

    setUploadingFor(rowId);
    setStatus("");
    const filePath = `users/${user.id}/section/${sectionKey}/${categoryKey}/${Date.now()}-${sanitizeFileName(file.name)}`;
    const upload = await supabase.storage.from("vault-docs").upload(filePath, file, { upsert: false });
    if (upload.error) {
      setUploadingFor(null);
      setStatus(`❌ Upload failed: ${upload.error.message}`);
      return;
    }

    const existingRow = rows.find((row) => row.id === rowId) ?? null;
    const nextAttachment: SectionAttachment = {
      id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      storage_bucket: "vault-docs",
      storage_path: filePath,
      file_name: file.name,
      mime_type: file.type || inferMimeTypeFromPath(file.name),
      size_bytes: file.size,
      created_at: new Date().toISOString(),
    };

    const nextAttachments = [...(existingRow?.attachments ?? []), nextAttachment];

    const { error } = await supabase
      .from("section_entries")
      .update({
        file_path: existingRow?.file_path || filePath,
        details: {
          details_text: existingRow?.details_text ?? "",
          extra_fields: existingRow?.extra_fields ?? {},
          attachments: nextAttachments,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", rowId)
      .eq("user_id", user.id);

    setUploadingFor(null);
    if (error) {
      if (isMissingRelationError(error, "section_entries")) {
        setTableUnavailable(true);
        trackClientEvent("schema.drift.detected", { relation: "section_entries", source: "workspace.upload" });
        setStatus("File uploaded but record linkage is unavailable because the section table is missing.");
      } else {
        setStatus(`❌ Upload linked failed: ${toSafeSupabaseMessage(error, "Unknown error")}`);
      }
      return;
    }

    setStatus("File uploaded securely.");
    await reload();
  }

  async function resolveAttachmentUrl(item: SectionAttachment) {
    const signed = await supabase.storage.from(item.storage_bucket).createSignedUrl(item.storage_path, 120);
    return signed.error || !signed.data?.signedUrl ? null : signed.data.signedUrl;
  }

  async function downloadAttachment(item: SectionAttachment) {
    const { data, error } = await supabase.storage.from(item.storage_bucket).download(item.storage_path);
    if (error || !data) {
      setStatus(`❌ Download failed: ${error?.message ?? "Unknown error"}`);
      return;
    }
    const url = URL.createObjectURL(data);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = item.file_name || item.storage_path.split("/").pop() || "document";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  async function printAttachment(item: SectionAttachment) {
    if (!isPrintableMimeType(item.mime_type)) {
      setStatus("Print is available for PDF and image files only.");
      return;
    }

    const signedUrl = await resolveAttachmentUrl(item);
    if (!signedUrl) {
      setStatus(`❌ Could not prepare ${item.file_name || "this file"} for print.`);
      return;
    }

    try {
      const response = await fetch(signedUrl);
      if (!response.ok) {
        setStatus(`❌ Could not prepare file for print: ${response.status} ${response.statusText}`);
        return;
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const printFrame = document.createElement("iframe");
      printFrame.style.position = "fixed";
      printFrame.style.right = "0";
      printFrame.style.bottom = "0";
      printFrame.style.width = "0";
      printFrame.style.height = "0";
      printFrame.style.border = "0";
      printFrame.src = objectUrl;
      printFrame.onload = () => {
        try {
          printFrame.contentWindow?.focus();
          printFrame.contentWindow?.print();
        } finally {
          setTimeout(() => {
            printFrame.remove();
            URL.revokeObjectURL(objectUrl);
          }, 30_000);
        }
      };
      document.body.appendChild(printFrame);
    } catch (error) {
      setStatus(`❌ Could not print file: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }

  async function removeAttachment(rowId: string, item: SectionAttachment) {
    if (viewer.mode === "linked") {
      setStatus("Linked users cannot remove owner attachments. Document contribution must preserve the original.");
      return;
    }
    if (!canEditRow(rowId)) {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    const user = await requireUser(router);
    if (!user) return;
    const row = rows.find((entry) => entry.id === rowId);
    if (!row) return;

    const storageResult = await supabase.storage.from(item.storage_bucket).remove([item.storage_path]);
    if (storageResult.error) {
      setStatus(`❌ Could not remove file from storage: ${storageResult.error.message}`);
      return;
    }

    const nextAttachments = row.attachments.filter((attachment) => attachment.id !== item.id);
    const nextFilePath =
      row.file_path === item.storage_path
        ? nextAttachments[0]?.storage_path ?? ""
        : row.file_path;

    const { error } = await supabase
      .from("section_entries")
      .update({
        file_path: nextFilePath || null,
        details: {
          details_text: row.details_text,
          extra_fields: row.extra_fields,
          attachments: nextAttachments,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", rowId)
      .eq("user_id", user.id);

    if (error) {
      setStatus(`❌ Could not remove attachment metadata: ${toSafeSupabaseMessage(error, "Unknown error")}`);
      return;
    }

    setStatus("Attachment removed.");
    await reload();
  }

  async function replaceLegacyAttachment(rowId: string, item: SectionAttachment, file: File) {
    if (viewer.mode === "linked") {
      setStatus("Linked users cannot replace owner attachments. Upload a new contribution when that permission is available.");
      return;
    }
    if (!canEditRow(rowId)) {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    if (tableUnavailable) {
      setStatus("Upload unavailable until section data tables are ready.");
      return;
    }
    const validation = validateUploadFile(file, {
      allowedMimeTypes: DOCUMENT_UPLOAD_MIME_TYPES,
      maxBytes: 10 * 1024 * 1024,
    });
    if (!validation.ok) {
      setStatus(`❌ ${validation.error}. Allowed: PDF, DOCX, XLSX, CSV, JPG, PNG up to 10MB.`);
      return;
    }

    const user = await requireUser(router);
    if (!user) return;
    const row = rows.find((entry) => entry.id === rowId);
    if (!row) return;

    setUploadingFor(rowId);
    setStatus("");
    const filePath = `users/${user.id}/section/${sectionKey}/${categoryKey}/${Date.now()}-${sanitizeFileName(file.name)}`;
    const upload = await supabase.storage.from("vault-docs").upload(filePath, file, { upsert: false });
    if (upload.error) {
      setUploadingFor(null);
      setStatus(`❌ Upload failed: ${upload.error.message}`);
      return;
    }

    await supabase.storage.from(item.storage_bucket).remove([item.storage_path]);

    const nextAttachment: SectionAttachment = {
      id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      storage_bucket: "vault-docs",
      storage_path: filePath,
      file_name: file.name,
      mime_type: file.type || inferMimeTypeFromPath(file.name),
      size_bytes: file.size,
      created_at: new Date().toISOString(),
    };
    const nextAttachments = row.attachments.map((attachment) => attachment.id === item.id ? nextAttachment : attachment);
    const nextFilePath = row.file_path === item.storage_path ? filePath : row.file_path || filePath;

    const { error } = await supabase
      .from("section_entries")
      .update({
        file_path: nextFilePath || null,
        details: {
          details_text: row.details_text,
          extra_fields: row.extra_fields,
          attachments: nextAttachments,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", rowId)
      .eq("user_id", user.id);

    setUploadingFor(null);
    if (error) {
      setStatus(`❌ Could not replace attachment metadata: ${toSafeSupabaseMessage(error, "Unknown error")}`);
      return;
    }

    setStatus(`Attachment replaced with ${file.name}.`);
    await reload();
  }

  const selectedRow = selectedEntryId ? rows.find((row) => row.id === selectedEntryId) ?? null : null;
  const closeForm = () => { setShowForm(false); setEditingId(null); setForm(EMPTY_FORM); setExtraFieldValues({}); };
  const valueText = (value: number) => {
    const text = formatCurrency(value, "GBP");
    const dot = text.lastIndexOf(".");
    return dot < 0 ? text : <>{text.slice(0, dot)}<span className="lf-asset-tile-pence">{text.slice(dot)}</span></>;
  };
  const formView = showForm && !tableUnavailable ? (
    <section className="lf-wishes-form lf-section-form">
      <h2>{editingId ? "Edit" : addLabel}</h2>
      <label className="lf-wishes-field"><span>Title</span><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
      <label className="lf-wishes-field"><span>Summary</span><input value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></label>
      {showValue ? <label className="lf-wishes-field"><span>Estimated value (£)</span><input type="number" inputMode="decimal" value={form.estimated_value} onChange={(e) => setForm({ ...form, estimated_value: e.target.value })} /></label> : null}
      {extraFields.map((field) => (
        <label key={field.key} className="lf-wishes-field">
          <span>{field.label}</span>
          <input type={field.inputType ?? "text"} value={extraFieldValues[field.key] ?? ""} onChange={(e) => setExtraFieldValues((prev) => ({ ...prev, [field.key]: e.target.value }))} />
        </label>
      ))}
      <label className="lf-wishes-field"><span>{detailsLabel}</span><textarea rows={4} value={form.details_text} onChange={(e) => setForm({ ...form, details_text: e.target.value })} /></label>
      <div className="lf-wishes-actions">
        {(!editingId ? canCreateRecords : canEditRow(editingId)) ? <button type="button" className="lf-primary-btn" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</button> : null}
        <button type="button" className="lf-secondary-btn" onClick={closeForm} disabled={saving}>Cancel</button>
      </div>
    </section>
  ) : null;

  const statusLine = status ? <p className={/^(Changes saved securely|Record added securely|Record deleted)/.test(status) ? "lf-wishes-saved" : "lf-section-status"} role="status">{status}</p> : null;

  // One-page summary of an entry (owner, 9 Dec 2026): details, documents, then Delete at the bottom.
  if (selectedEntryId) {
    return (
      <section className="lf-wishes-page lf-v52-record-page" aria-label="Record detail">
        <div className="lf-v52-record-page-nav">
          <Link href={pathname} className="lf-v52-record-page-back"><Icon name="chevron_left" size={20} /> {title.replace(/^Personal · /, "")}</Link>
          {selectedRow && canEditRow(selectedRow.id) && !showForm ? <button type="button" className="lf-v52-record-page-edit" onClick={() => { startEdit(selectedRow); window.scrollTo({ top: 0 }); }}><Icon name="edit" size={18} /> Edit</button> : null}
        </div>
        {statusLine}
        {loading ? <p className="lf-muted-note">Loading…</p> : !selectedRow ? <p className="lf-muted-note">This record isn’t available. It may have been removed.</p> : showForm ? formView : <>
          <div className="lf-v52-record-page-heading">
            <span className="lf-wishes-pet-mark lf-section-mark" aria-hidden="true"><Icon name={icon} size={22} /></span>
            <div><h1>{selectedRow.title || "Untitled record"}</h1><p>{[selectedRow.summary || null, `Added ${formatDay(selectedRow.created_at)}`].filter(Boolean).join(" · ")}</p></div>
          </div>
          <section className="lf-v52-account-details lf-wishes-details">
            <h2>Details</h2>
            <dl className="lf-v52-account-rows">
              {showValue && selectedRow.estimated_value ? <div><dt>Estimated value</dt><dd>{formatCurrency(selectedRow.estimated_value, "GBP")}</dd></div> : null}
              {extraFields.map((field) => selectedRow.extra_fields[field.key] ? <div key={field.key}><dt>{field.label}</dt><dd>{selectedRow.extra_fields[field.key]}</dd></div> : null)}
              {selectedRow.details_text ? <div><dt>{detailsLabel}</dt><dd className="lf-section-details-text">{selectedRow.details_text}</dd></div> : null}
              {!selectedRow.details_text && !extraFields.some((field) => selectedRow.extra_fields[field.key]) && !(showValue && selectedRow.estimated_value) ? <div><dt>{detailsLabel}</dt><dd>Nothing added yet</dd></div> : null}
            </dl>
          </section>
          <section className="lf-wishes-details lf-section-documents">
            <div className="lf-v52-record-documents-heading"><h2>Documents</h2>{!directUploadsEnabled
              ? <button type="button" className="lf-secondary-btn" onClick={() => setStatus(uploadBlockedMessage)}><Icon name="note_add" size={20} /> Add document</button>
              : canEditRow(selectedRow.id) ? <label className="lf-secondary-btn lf-section-add-doc"><Icon name="note_add" size={20} /> {uploadingFor === selectedRow.id ? "Uploading…" : "Add document"}
                <input type="file" accept={DOCUMENT_UPLOAD_ACCEPT} onChange={(event) => { const file = event.target.files?.[0]; event.currentTarget.value = ""; if (file) void uploadLegacyAttachment(selectedRow.id, file); }} /></label> : null}</div>
            <AttachmentGallery
              items={selectedRow.attachments.map((item) => ({ id: item.id, fileName: item.file_name, mimeType: item.mime_type, createdAt: item.created_at, attachment: item }))}
              emptyText="No documents yet."
              onResolvePreviewUrl={(entry) => resolveAttachmentUrl(entry.attachment)}
              onDownload={(entry) => void downloadAttachment(entry.attachment)}
              onPrint={(entry) => void printAttachment(entry.attachment)}
              onReplace={canEditRow(selectedRow.id) ? (entry, file) => void replaceLegacyAttachment(selectedRow.id, entry.attachment, file) : undefined}
              replaceAccept={DOCUMENT_UPLOAD_ACCEPT}
              onRemove={canEditRow(selectedRow.id) ? (entry) => void removeAttachment(selectedRow.id, entry.attachment) : undefined}
            />
          </section>
          {viewer.mode !== "linked" ? <button type="button" className="lf-bank-delete" onClick={() => void remove(selectedRow.id).then((removed) => { if (removed) router.push(pathname); })}><Icon name="delete" size={22} /><span>Delete</span></button> : null}
        </>}
      </section>
    );
  }

  return (
    <section className="lf-wishes-page">
      <div className="lf-v52-category-heading">
        <Link href={backHref} className="lf-v52-record-page-back"><Icon name="chevron_left" size={20} /> {backLabel}</Link>
        <div className="lf-v52-category-title-row">
          <span className="lf-section-title-row"><h1>{title.replace(/^Personal · /, "")}</h1>{helpMessage ? <InfoTip label={`Explain ${title}`} message={helpMessage} /> : null}</span>
          {canCreateRecords && !showForm ? <button type="button" className="lf-v52-category-add lf-round-add" onClick={() => setShowForm(true)} disabled={tableUnavailable} aria-label={addLabel}><Icon name="add" size={20} /> <span className="lf-add-label-wide">{addLabel}</span></button> : null}
        </div>
        {/* The same white summary card as the asset pages (owner, 9 Dec 2026). */}
        <div className="lf-asset-summary">
          <div><strong>{rows.length} {rows.length === 1 ? noun[0] : noun[1]}</strong><small>{summaryHelp ?? subtitle}</small></div>
          {showValue && totalValue ? <span className="lf-asset-summary-total"><small>Total</small><strong>{valueText(totalValue)}</strong></span> : null}
        </div>
        {viewer.mode === "linked" ? (
          <div style={linkedPanelChipStyle}>
            <Icon name="visibility_lock" size={14} />
            {viewer.readOnly ? "Read-only shared panel" : "Shared panel"}
          </div>
        ) : null}
      </div>

      {statusLine}
      {formView}

      {!showForm && rows.length > 5 ? (
        <label className="lf-wishes-field lf-section-search">
          <span className="lf-section-search-label"><Icon name="search" size={16} /> Search</span>
          <input placeholder="Search title, summary, details, or documents…" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
      ) : null}
      {loading ? <p className="lf-muted-note">Loading…</p> : null}
      {!loading && tableUnavailable ? <p className="lf-muted-note">This section isn’t available just now. Please try again later.</p> : null}
      {!loading && !tableUnavailable && rows.length === 0 && !showForm ? (
        <div className="lf-wishes-empty"><p>Nothing added yet.</p>{canCreateRecords ? <button type="button" className="lf-primary-btn" onClick={() => setShowForm(true)}>{addLabel}</button> : null}</div>
      ) : null}
      {!loading && !tableUnavailable && rows.length > 0 && filteredRows.length === 0 ? <p className="lf-muted-note">No matching records. Try another word.</p> : null}
      {!loading && !tableUnavailable && !showForm && filteredRows.length > 0 ? (
        <ul className="lf-wishes-list lf-asset-tiles">
          {filteredRows.map((row) => (
            <li key={row.id} className="lf-asset-tile" data-record-id={row.id}>
              <button type="button" className="lf-asset-tile-main" onClick={() => { setMenuFor(null); router.push(`${pathname}?record=${encodeURIComponent(row.id)}`); }} aria-label={`${row.title || "Untitled record"}. Open`}>
                <span className="lf-asset-tile-logo"><span className="lf-wishes-pet-mark" aria-hidden="true"><Icon name={icon} size={20} /></span></span>
                <span className="lf-asset-tile-type">{row.title || "Untitled record"}</span>
                {row.summary ? <span className="lf-asset-tile-ref">{row.summary}</span> : null}
                <span className="lf-asset-tile-foot">
                  <small>{row.attachments.length ? `${row.attachments.length} document${row.attachments.length === 1 ? "" : "s"} · ` : ""}Added {formatDay(row.created_at)}</small>
                  {showValue && row.estimated_value ? <strong className="lf-asset-tile-value">{valueText(row.estimated_value)}</strong> : null}
                </span>
              </button>
              {viewer.mode !== "linked" ? <div className="lf-asset-tile-tools">
                <button type="button" className="lf-asset-tile-more" aria-haspopup="menu" aria-expanded={menuFor === row.id} aria-label={`More for ${row.title || "this record"}`} onClick={() => setMenuFor(menuFor === row.id ? null : row.id)}>
                  <Icon name="more_vert" size={22} />
                </button>
              </div> : null}
              {menuFor === row.id ? <div className="lf-asset-tile-menu" role="menu" aria-label={`${row.title || "Record"} actions`}>
                {canEditRow(row.id) ? <button type="button" role="menuitem" onClick={() => { setMenuFor(null); startEdit(row); window.scrollTo({ top: 0 }); }}><Icon name="edit" size={20} /> Edit</button> : null}
                {!directUploadsEnabled
                  ? <button type="button" role="menuitem" onClick={() => { setMenuFor(null); setStatus(uploadBlockedMessage); }}><Icon name="note_add" size={20} /> Add document</button>
                  : canEditRow(row.id) ? <label role="menuitem" className="lf-asset-tile-menu-file"><Icon name="note_add" size={20} /> {uploadingFor === row.id ? "Uploading…" : "Add document"}
                    <input type="file" accept={DOCUMENT_UPLOAD_ACCEPT} onChange={(event) => { const file = event.target.files?.[0]; event.currentTarget.value = ""; setMenuFor(null); if (file) void uploadLegacyAttachment(row.id, file); }} /></label> : null}
                <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenuFor(null); void remove(row.id); }}><Icon name="delete" size={20} /> Delete</button>
              </div> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function formatDay(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

async function requireUser(router: ReturnType<typeof useRouter>) {
  const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
  if (!user) {
    router.replace("/sign-in");
    return null;
  }
  return user;
}


function readSectionAttachments(row: SectionEntryRow): SectionAttachment[] {
  const details = row.details ?? {};
  const configured = Array.isArray(details.attachments)
    ? details.attachments
        .map((item) => normalizeSectionAttachment(item))
        .filter((item): item is SectionAttachment => Boolean(item))
    : [];

  const legacyPath = String(row.file_path ?? "").trim();
  if (!legacyPath) return configured;
  if (configured.some((item) => item.storage_path === legacyPath)) return configured;

  return [
    {
      id: `legacy-${row.id}`,
      storage_bucket: "vault-docs",
      storage_path: legacyPath,
      file_name: legacyPath.split("/").pop() || "legacy-file",
      mime_type: inferMimeTypeFromPath(legacyPath),
      size_bytes: 0,
      created_at: String(row.created_at ?? ""),
    },
    ...configured,
  ];
}

function readSectionExtraFields(row: SectionEntryRow) {
  const details = row.details ?? {};
  const extraFields = details.extra_fields;
  if (!extraFields || typeof extraFields !== "object" || Array.isArray(extraFields)) return {};
  return Object.fromEntries(
    Object.entries(extraFields as Record<string, unknown>).map(([key, value]) => [key, String(value ?? "")]),
  );
}

function normalizeSectionAttachment(value: unknown): SectionAttachment | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const storagePath = String(item.storage_path ?? "").trim();
  if (!storagePath) return null;
  return {
    id: String(item.id ?? storagePath),
    storage_bucket: String(item.storage_bucket ?? "vault-docs"),
    storage_path: storagePath,
    file_name: String(item.file_name ?? storagePath.split("/").pop() ?? "attachment"),
    mime_type: String(item.mime_type ?? inferMimeTypeFromPath(storagePath)),
    size_bytes: Number(item.size_bytes ?? 0),
    created_at: String(item.created_at ?? ""),
  };
}

function inferMimeTypeFromPath(path: string) {
  const lower = path.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".doc")) return "application/msword";
  if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (lower.endsWith(".xls")) return "application/vnd.ms-excel";
  if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (lower.endsWith(".csv")) return "text/csv";
  return "application/octet-stream";
}

function isPrintableMimeType(mimeType: string) {
  const normalized = String(mimeType ?? "").toLowerCase();
  return normalized === "application/pdf" || normalized.startsWith("image/");
}









const linkedPanelChipStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  width: "fit-content",
  marginTop: 8,
  borderRadius: 999,
  border: "1px solid var(--lf-border-input)",
  background: "var(--lf-surface-page)",
  color: "var(--lf-text-secondary)",
  padding: "4px 10px",
  fontSize: 13,
  fontWeight: 700,
};


