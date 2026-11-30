"use client";

import { confirmDialog } from "../ui/confirmDialog";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
import AttachmentGallery, { AttachmentGallerySummary } from "../documents/AttachmentGallery";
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
  showPageHeading = false,
  addLabel = "Add record",
  uploadsRequireCanonicalParent = false,
  uploadBlockedMessage = "Choose a saved record before uploading so the file is attached to the right item.",
  detailsLabel = "Details",
  extraFields = [],
}: SectionWorkspaceProps) {
  const router = useRouter();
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

  async function remove(id: string) {
    if (viewer.mode === "linked") {
      setStatus("This shared view is read-only. The vault owner controls changes.");
      return;
    }
    if (tableUnavailable) return;
    const ok = await confirmDialog({ title: "Delete this record?", body: "This can’t be undone.", confirmLabel: "Delete", tone: "danger" });
    if (!ok) return;

    const user = await requireUser(router);
    if (!user) return;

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
      return;
    }

    setStatus("Record deleted.");
    setRows((prev) => prev.filter((row) => row.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setForm(EMPTY_FORM);
      setExtraFieldValues({});
      setShowForm(false);
    }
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

  return (
    <section style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "grid", gap: 6 }}>
        {showPageHeading ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <h1 style={{ margin: 0, fontSize: 28 }}>{title}</h1>
            {helpMessage ? <InfoTip label={`Explain ${title}`} message={helpMessage} /> : null}
          </div>
        ) : null}
        <p style={{ margin: showPageHeading ? "6px 0 0" : 0, color: "var(--lf-text-secondary)" }}>{subtitle}</p>
        {viewer.mode === "linked" ? (
          <div style={linkedPanelChipStyle}>
            <Icon name="visibility_lock" size={14} />
            {viewer.readOnly ? "Read-only shared panel" : "Shared panel"}
          </div>
        ) : null}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {canCreateRecords ? <button style={primaryBtn} onClick={() => setShowForm(true)} disabled={tableUnavailable}>{addLabel}</button> : null}
        {showForm ? <button style={ghostBtn} onClick={() => { setShowForm(false); setEditingId(null); setForm(EMPTY_FORM); setExtraFieldValues({}); }}>Cancel</button> : null}
        <span style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>Total tracked value: {formatCurrency(totalValue, "GBP")}</span>
      </div>

      {status ? <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>{status}</div> : null}

      {showForm && !tableUnavailable ? (
        <section style={cardStyle}>
          <h2 style={{ margin: 0, fontSize: 17 }}>{editingId ? "Edit record" : "Add record"}</h2>
          <div className="lf-content-grid">
            <label style={fieldStyle}><span style={labelStyle}>Title</span><input style={inputStyle} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
            <label style={fieldStyle}><span style={labelStyle}>Summary</span><input style={inputStyle} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></label>
            <label style={fieldStyle}><span style={labelStyle}>Estimated value</span><input type="number" style={inputStyle} value={form.estimated_value} onChange={(e) => setForm({ ...form, estimated_value: e.target.value })} /></label>
            {extraFields.map((field) => (
              <label key={field.key} style={fieldStyle}>
                <span style={labelStyle}>{field.label}</span>
                <input
                  type={field.inputType ?? "text"}
                  style={inputStyle}
                  value={extraFieldValues[field.key] ?? ""}
                  onChange={(e) => setExtraFieldValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                />
              </label>
            ))}
            <label style={fieldStyle}><span style={labelStyle}>{detailsLabel}</span><textarea style={textAreaStyle} value={form.details_text} onChange={(e) => setForm({ ...form, details_text: e.target.value })} /></label>
          </div>
          {(!editingId ? canCreateRecords : canEditRow(editingId)) ? <button style={primaryBtn} disabled={saving} onClick={() => void save()}>{saving ? "Saving..." : editingId ? "Save changes" : "Save record"}</button> : null}
        </section>
      ) : null}

      {loading || tableUnavailable || rows.length > 0 ? (
      <section style={cardStyle}>
        <h2 style={{ margin: 0, fontSize: 17 }}>Saved records</h2>
        {!loading && !tableUnavailable && rows.length > 0 ? (
          <label style={fieldStyle}>
            <span style={labelStyle}>
              <Icon name="search" size={16} />
              Search
            </span>
            <input
              style={inputStyle}
              placeholder="Search title, summary, details, or attachments..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        ) : null}
        {loading ? <div style={{ color: "var(--lf-text-secondary)" }}>Loading records...</div> : null}
        {!loading && tableUnavailable ? <div style={{ color: "var(--lf-text-secondary)" }}>Section table unavailable. Run latest migrations and refresh.</div> : null}
        {!loading && !tableUnavailable && rows.length === 0 ? (
          <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, lineHeight: 1.45 }}>
            No saved records yet. Use this section to keep your details together in your vault, then start with <strong>{addLabel.toLowerCase()}</strong>.
          </div>
        ) : null}
        {!loading && !tableUnavailable && rows.length > 0 && filteredRows.length === 0 ? (
          <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
            No matching records. Try another title, detail, or attachment name.
          </div>
        ) : null}
        {!loading && !tableUnavailable ? (
          <div style={{ display: "grid", gap: 10 }}>
            {filteredRows.map((row) => (
              <article key={row.id} style={selectedEntryId === row.id ? selectedRowCardStyle : rowCardStyle} data-record-id={row.id}>
                <div style={{ display: "grid", gap: 3 }}>
                  <div style={{ fontWeight: 700 }}>{row.title || "Untitled record"}</div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>{row.summary || "No summary provided."}</div>
                  <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                    Added {formatDate(row.created_at)} · {formatCurrency(row.estimated_value, "GBP")}
                  </div>
                  {extraFields.length > 0 ? (
                    <div style={{ color: "var(--lf-text-secondary)", fontSize: 13, display: "grid", gap: 2 }}>
                      {extraFields.map((field) => (
                        <div key={`${row.id}-${field.key}`}>
                          {field.label}: {row.extra_fields[field.key] || "Not set"}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {row.attachments.length > 0 ? (
                    <AttachmentGallerySummary
                      items={row.attachments.map((item) => ({
                        id: item.id,
                        fileName: item.file_name,
                        mimeType: item.mime_type,
                        createdAt: item.created_at,
                      }))}
                    />
                  ) : null}
                  {!directUploadsEnabled ? (
                    <div style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
                      Parent asset required: attach documents from the relevant asset workspace.
                    </div>
                  ) : null}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {canEditRow(row.id) ? <button style={ghostBtn} onClick={() => startEdit(row)}>Edit record</button> : null}
                  {viewer.mode !== "linked" ? <button style={dangerBtn} onClick={() => void remove(row.id)}>Delete record</button> : null}
                  {!directUploadsEnabled ? (
                    <button
                      type="button"
                      style={ghostBtn}
                      onClick={() => setStatus(uploadBlockedMessage)}
                    >
                      Attach from asset
                    </button>
                  ) : canEditRow(row.id) ? (
                    <label style={ghostBtn}>
                      {uploadingFor === row.id ? "Uploading..." : "Upload file"}
                      <input
                        type="file"
                        accept={DOCUMENT_UPLOAD_ACCEPT}
                        style={{ display: "none" }}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) void uploadLegacyAttachment(row.id, file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </label>
                  ) : null}
                </div>
                <AttachmentGallery
                  items={row.attachments.map((item) => ({
                    id: item.id,
                    fileName: item.file_name,
                    mimeType: item.mime_type,
                    createdAt: item.created_at,
                    attachment: item,
                  }))}
                  emptyText="No attachments yet."
                  onResolvePreviewUrl={(entry) => resolveAttachmentUrl(entry.attachment)}
                  onDownload={(entry) => void downloadAttachment(entry.attachment)}
                  onPrint={(entry) => void printAttachment(entry.attachment)}
                  onReplace={canEditRow(row.id) ? (entry, file) => void replaceLegacyAttachment(row.id, entry.attachment, file) : undefined}
                  replaceAccept={DOCUMENT_UPLOAD_ACCEPT}
                  onRemove={canEditRow(row.id) ? (entry) => void removeAttachment(row.id, entry.attachment) : undefined}
                />
              </article>
            ))}
          </div>
        ) : null}
      </section>
      ) : null}
    </section>
  );
}

async function requireUser(router: ReturnType<typeof useRouter>) {
  const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
  if (!user) {
    router.replace("/sign-in");
    return null;
  }
  return user;
}

function formatDate(value: string) {
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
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

const cardStyle: CSSProperties = {
  border: "1px solid var(--lf-border)",
  borderRadius: 16,
  background: "var(--lf-surface-card)",
  padding: 14,
  display: "grid",
  gap: 12,
};

const rowCardStyle: CSSProperties = {
  border: "1px solid var(--lf-divider)",
  borderRadius: 12,
  background: "var(--lf-surface-card)",
  padding: 12,
  display: "grid",
  gap: 10,
};

const selectedRowCardStyle: CSSProperties = {
  ...rowCardStyle,
  borderColor: "var(--lf-focus)",
  boxShadow: "0 0 0 2px rgba(37, 99, 235, 0.12)",
};

const fieldStyle: CSSProperties = {
  display: "grid",
  gap: 6,
};

const labelStyle: CSSProperties = {
  color: "var(--lf-text-secondary)",
  fontSize: 13,
};

const inputStyle: CSSProperties = {
  border: "1px solid var(--lf-border-input)",
  borderRadius: 10,
  padding: "9px 10px",
  fontSize: 14,
  width: "100%",
};

const textAreaStyle: CSSProperties = {
  ...inputStyle,
  minHeight: 90,
  resize: "vertical",
};

const primaryBtn: CSSProperties = {
  border: "1px solid var(--lf-primary-bg)",
  background: "var(--lf-primary-bg)",
  color: "var(--lf-primary-text)",
  borderRadius: 10,
  padding: "8px 12px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
};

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

const ghostBtn: CSSProperties = {
  border: "1px solid var(--lf-border-input)",
  background: "var(--lf-surface-card)",
  color: "var(--lf-text)",
  borderRadius: 10,
  padding: "8px 12px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

const dangerBtn: CSSProperties = {
  ...ghostBtn,
  borderColor: "var(--lf-status-rejected-bg)",
  color: "var(--lf-status-rejected-text)",
  background: "#fff1f2",
};
