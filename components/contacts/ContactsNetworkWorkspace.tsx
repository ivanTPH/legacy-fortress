"use client";

import { confirmDialog } from "../ui/confirmDialog";
import HelpTip from "../ui/HelpTip";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createPortal } from "react-dom";
import { supabase } from "../../lib/supabaseClient";
import { planLimitReason, requirePremium, showPremiumSheet } from "../../lib/billing/client";
import { waitForActiveUser } from "../../lib/auth/session";
import {
  loadCanonicalContactsForOwner,
  loadCanonicalContactInvitationsForOwner,
  syncCanonicalContact,
  updateCanonicalContactProjectionCaches,
  type CanonicalContactContext,
  type CanonicalContactInviteStatus,
  type CanonicalContactSourceType,
  type CanonicalContactVerificationStatus,
} from "../../lib/contacts/canonicalContacts";
import { normalizeContactGroupKey, resolveContactGroupKey } from "../../lib/contacts/contactGrouping";
import { buildContactLinkValidationKey, evaluateContactLinkValidation, flattenSearchableValue } from "../../lib/contacts/contactLinkValidation";
import { buildLinkedContactRecordHref } from "../../lib/contacts/contactRouting";
import {
  groupLinkedDocumentSources,
  resolveLinkedPreviewTargets,
  type LinkedDocumentSourceItem,
} from "../../lib/contacts/linkedDocumentPreview";
import { resolveContactStatusBadge } from "../../lib/contacts/contactStatus";
import { fetchCanonicalAssets } from "../../lib/assets/fetchCanonicalAssets";
import { resolveWalletContextForRead } from "../../lib/canonicalPersistence";
import { getLegalLinkedContactDefinition, resolveLegalCategoryForAsset } from "../../lib/legalCategories";
import { getStoredFileSignedUrl } from "../../lib/assets/documentLinks";
import { loadPeopleScopeResourcesForOwner, removePeopleContact } from "../../lib/contacts/contactRepository";
import { sendContactInvite } from "../../lib/contacts/sendContactInvite";
import { buildScopedPermissionPayload, normalizeContactPermissionsOverride } from "../../lib/contacts/contactPermissions";
import { resolveOwnerAccessEligibility, type OwnerAccessEligibility } from "../../lib/contacts/accessEligibility";
import ContactInvitationManager from "../../app/(app)/components/dashboard/ContactInvitationManager";
import { useViewerAccess } from "../access/ViewerAccessContext";
import Icon from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import InfoTip from "../ui/InfoTip";
import { Button, Chip, EmptyState, PageHeader, Sheet } from "../ui/V3Primitives";
import DocumentPreviewDialog, { type DocumentPreviewDialogItem } from "../documents/DocumentPreviewDialog";
import { loadPersonRecordLinks, type PersonRecordLink } from "../../lib/linkedPeople/recordLinkedPeople";
import { firstName, grantIsOpen, loadVaultAccess, type VaultAccessSnapshot } from "../../lib/vaultAccess/vaultAccess";
import { ROLE_RULES, type CollaboratorRole, type SectionKey } from "../../lib/access-control/roles";
import { cancelWaitingInvitation, resendWaitingInvitation, toAccessActivationStatus, toCollaboratorRole } from "../../lib/contacts/invitationActions";
import PersonAvatar, { usePeoplePhotos } from "../ui/PersonAvatar";
import { NAMED_ONLY_EXPLANATION, ROLE_GROUPS, mayReceiveLink, roleGroupOf, type PeopleGroupFacts, type RoleGroupKey } from "../../lib/contacts/peopleGroups";

type ContactRow = {
  id: string;
  linked_user_id: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  contact_role: string | null;
  relationship: string | null;
  invite_status: CanonicalContactInviteStatus;
  verification_status: CanonicalContactVerificationStatus;
  source_type: CanonicalContactSourceType;
  linked_context: Array<{
    source_kind?: string;
    source_id?: string;
    section_key?: string | null;
    category_key?: string | null;
    label?: string | null;
    role?: string | null;
  }>;
  validation_overrides?: Record<string, { manually_confirmed?: boolean; updated_at?: string }>;
  updated_at: string;
};

type LinkedDocumentPreview = {
  contactId: string;
  item: DocumentPreviewDialogItem;
};

const GROUPS = [
  { key: "executors", label: "Executors", description: "People expected to help administer the estate, trustee duties, or formal authority roles." },
  { key: "family", label: "Family", description: "Family or emergency contacts someone should be able to find first." },
  { key: "advisors", label: "Advisors", description: "Solicitors, accountants, financial advisers, and similar professional contacts." },
  { key: "beneficiaries", label: "Beneficiaries", description: "People named to receive assets, gifts, or beneficiary-linked instructions." },
  { key: "trusted_contacts", label: "Trusted contacts", description: "Other important people linked to live records, providers, or practical next steps." },
] as const;

const RELATIONSHIP_ROLE_GROUPS = [
  {
    label: "Personal",
    options: [{ value: "friend_or_family", label: "Friend or family" }],
  },
  {
    label: "Estate and legal",
    options: [
      { value: "executor", label: "Executor" },
      { value: "power_of_attorney", label: "Attorney / Power of Attorney" },
      { value: "trustee", label: "Trustee" },
    ],
  },
  {
    label: "Professional",
    options: [
      { value: "lawyer", label: "Solicitor / lawyer" },
      { value: "accountant", label: "Accountant" },
      { value: "financial_advisor", label: "Financial adviser" },
      { value: "professional_advisor", label: "Professional adviser" },
    ],
  },
] as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ContactAccessSummary = { count: number; recordKeys: string[]; readOnly: boolean; activationStatus: string; linkedUserId: string | null };
type SharingResource = { key: string; sectionKey: string; label: string };

export default function ContactsNetworkWorkspace({ embedded = false, sharingView = false, basePath = "/contacts", pendingByContact = {} }: { embedded?: boolean; sharingView?: boolean; basePath?: string; pendingByContact?: Record<string, string> }) {
  // People's own photos once they have accepted and linked their account (27 Nov 2026).
  const peoplePhotos = usePeoplePhotos();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { viewer } = useViewerAccess();
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [accessByContact, setAccessByContact] = useState<Record<string, ContactAccessSummary> | null>(null);
  const [sharingResources, setSharingResources] = useState<SharingResource[] | null>(null);
  const [sharingError, setSharingError] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  // Power of attorney and after-death nominations, for the four People groups (owner, 30 Nov 2026).
  const [arrangements, setArrangements] = useState<{ attorneys: Set<string>; nominees: Set<string> }>({ attorneys: new Set(), nominees: new Set() });
  const peopleFilterRef = useRef<HTMLDetailsElement | null>(null);
  const [validationSourceText, setValidationSourceText] = useState<Record<string, string>>({});
  const [, setConfirmingValidationKey] = useState("");
  const [, setAssociationAlerts] = useState<string[]>([]);
  const [addContactGroupKey, setAddContactGroupKey] = useState<string | null>(null);
  const [dismissedContactId, setDismissedContactId] = useState<string | null>(null);
  const lastContactTriggerRef = useRef<HTMLElement | null>(null);
  const [documentPreview, setDocumentPreview] = useState<LinkedDocumentPreview | null>(null);
  const [previewTargetsByContextKey, setPreviewTargetsByContextKey] = useState<Map<string, LinkedDocumentSourceItem[]>>(new Map());
  const [, setOpeningDocumentKey] = useState("");
  const [nextOfKinDraft, setNextOfKinDraft] = useState({ fullName: "", relationship: "", email: "", phone: "" });
  const [savingNextOfKin, setSavingNextOfKin] = useState(false);
  const [sendingInviteId, setSendingInviteId] = useState<string | null>(null);

  useEffect(() => {
    function dismissOnOutsidePointer(event: PointerEvent) {
      const panel = peopleFilterRef.current;
      if (panel?.open && !panel.contains(event.target as Node)) panel.open = false;
    }
    function dismissOnEscape(event: KeyboardEvent) {
      const panel = peopleFilterRef.current;
      if (event.key !== "Escape" || !panel?.open) return;
      panel.open = false;
      panel.querySelector("summary")?.focus();
    }
    document.addEventListener("pointerdown", dismissOnOutsidePointer);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOnOutsidePointer);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, []);

  const loadContacts = useCallback(async (isMounted: () => boolean = () => true) => {
      setLoading(true);
      setStatus("");
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
      if (!user) {
        router.replace("/sign-in");
        return;
      }

      if (!isMounted()) return;
      try {
        const ownerUserId = viewer.targetOwnerUserId || user.id;
        const [loaded, invitations, grantResult, authorityResult, nominationResult] = await Promise.all([
          loadCanonicalContactsForOwner(supabase, ownerUserId),
          loadCanonicalContactInvitationsForOwner(supabase, ownerUserId),
          supabase.from("account_access_grants")
            .select("contact_id,linked_user_id,activation_status,permissions_override")
            .eq("owner_user_id", ownerUserId),
          supabase.from("legal_authorities").select("person_id,status").eq("owner_user_id", ownerUserId),
          supabase.from("vault_nominations").select("person_id,status").eq("owner_user_id", ownerUserId).eq("status", "active"),
        ]);
        if (!isMounted()) return;
        setArrangements({
          attorneys: new Set(((authorityResult.data ?? []) as Array<{ person_id: string; status: string }>).filter((row) => !["withdrawn", "rejected", "ended"].includes(row.status)).map((row) => row.person_id)),
          nominees: new Set(((nominationResult.data ?? []) as Array<{ person_id: string }>).map((row) => row.person_id)),
        });
        setContacts(mergeContactsWithInvitations(loaded as ContactRow[], invitations));
        if (grantResult.error) {
          setAccessByContact(null);
        } else {
          const next: Record<string, ContactAccessSummary> = {};
          for (const grant of grantResult.data ?? []) {
            if (!["accepted", "pending_verification", "verification_submitted", "verified", "active"].includes(String(grant.activation_status ?? ""))) continue;
            const permissions = normalizeContactPermissionsOverride(grant.permissions_override);
            const keys = [...permissions.asset_ids.map((id) => `asset:${id}`), ...permissions.record_ids.map((id) => `record:${id}`)];
            for (const key of [grant.contact_id, grant.linked_user_id]) {
              if (!key) continue;
              const previous = next[key];
              const recordKeys = [...new Set([...(previous?.recordKeys ?? []), ...keys])];
              next[key] = { count: recordKeys.length, recordKeys, readOnly: previous?.readOnly !== false && permissions.read_only, activationStatus: grant.activation_status, linkedUserId: grant.linked_user_id };
            }
          }
          setAccessByContact(next);
        }
        if (sharingView) {
          try {
            setSharingError(false);
            const resources = await loadPeopleScopeResourcesForOwner(supabase, ownerUserId);
            if (isMounted()) setSharingResources(resources.map((resource) => ({ key: `${resource.source_kind}:${resource.id}`, sectionKey: normalizeAccessSectionKey(resource.section_key) ?? "other", label: resource.title || (resource.source_kind === "asset" ? resource.provider_name : resource.summary) || "Unnamed record" })));
          } catch {
            if (isMounted()) { setSharingError(true); setSharingResources([]); }
          }
        }
      } catch (error) {
        if (!isMounted()) return;
        setStatus(`We couldn’t load your people: ${error instanceof Error ? error.message : "unknown error"}. Please try again.`);
        setContacts([]);
        setAccessByContact(null);
      }
      if (isMounted()) setLoading(false);
  }, [router, sharingView, viewer.targetOwnerUserId]);

  // Never an endless "Loading people…" (owner report 26 Dec 2026): after 20 seconds, say so and offer to try again.
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    if (!loading) { setSlowLoad(false); return; }
    const timer = window.setTimeout(() => setSlowLoad(true), 20_000);
    return () => window.clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    let mounted = true;

    queueMicrotask(() => {
      void loadContacts(() => mounted);
    });
    return () => {
      mounted = false;
    };
  }, [loadContacts]);

  async function sendExistingContactInvite(contact: ContactRow) {
    if (viewer.readOnly || !contact.email || contact.invite_status !== "not_invited" || sendingInviteId) return;
    const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
    const ownerId = viewer.targetOwnerUserId || user?.id || "";
    if (!ownerId || !user) {
      setStatus("Your session has expired. Please sign in again.");
      return;
    }
    setSendingInviteId(contact.id);
    setStatus("");
    try {
      await sendContactInvite(supabase, {
        ownerUserId: ownerId,
        ownerEmail: user.email,
        contactId: contact.id,
        contactName: contact.full_name,
        contactEmail: contact.email,
        contactRelationship: contact.relationship,
        assignedRole: toCollaboratorRole(contact.contact_role),
        invitedAt: new Date().toISOString(),
        activationStatus: "invited",
        origin: typeof window === "undefined" ? null : window.location.origin,
      });
      setContacts((current) => current.map((item) => item.id === contact.id ? { ...item, invite_status: "invite_sent" } : item));
      setStatus(`Invitation request submitted for ${contact.email}. Delivery is not yet confirmed.`);
    } catch {
      setStatus("Could not send this invitation.");
    } finally {
      setSendingInviteId(null);
    }
  }

  useEffect(() => {
    function handleContactsUpdated() {
      void loadContacts();
    }
    window.addEventListener("lf:contacts-updated", handleContactsUpdated);
    return () => window.removeEventListener("lf:contacts-updated", handleContactsUpdated);
  }, [loadContacts]);

  useEffect(() => {
    let cancelled = false;

    async function loadValidationEvidence() {
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
      const ownerUserId = viewer.targetOwnerUserId || user?.id;
      if (!ownerUserId) return;

      const contexts = contacts.flatMap((contact) => contact.linked_context ?? []);
      const assetIds = Array.from(new Set(
        contexts
          .filter((item) => item.source_kind === "asset")
          .map((item) => String(item.source_id ?? "").trim())
          .filter((id) => UUID_PATTERN.test(id)), // a label such as "trustee-context" isn't a record (owner report 26 Dec 2026)
      ));
      const recordIds = Array.from(new Set(
        contexts
          .filter((item) => item.source_kind === "record")
          .map((item) => String(item.source_id ?? "").trim())
          .filter((id) => UUID_PATTERN.test(id)), // a label such as "trustee-context" isn't a record (owner report 26 Dec 2026)
      ));

      const nextEvidence: Record<string, string> = {};

      const [assetRows, documentRows, recordRows, attachmentRows] = await Promise.all([
        assetIds.length
          ? supabase.from("assets").select("id,title,summary,metadata_json").eq("owner_user_id", ownerUserId).in("id", assetIds)
          : Promise.resolve({ data: [], error: null }),
        assetIds.length
          ? supabase.from("documents").select("id,asset_id,file_name,document_kind,mime_type,storage_bucket,storage_path,created_at").eq("owner_user_id", ownerUserId).in("asset_id", assetIds).is("deleted_at", null)
          : Promise.resolve({ data: [], error: null }),
        recordIds.length
          ? supabase.from("records").select("id,title,summary,metadata").eq("owner_user_id", ownerUserId).in("id", recordIds)
          : Promise.resolve({ data: [], error: null }),
        recordIds.length
          ? supabase.from("attachments").select("id,record_id,file_name,mime_type,storage_bucket,storage_path,created_at").eq("owner_user_id", ownerUserId).in("record_id", recordIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (cancelled) return;

      const documentsByAssetId = new Map<string, string[]>();
      const previewSources: LinkedDocumentSourceItem[] = [];
      for (const row of ((documentRows.data ?? []) as Array<Record<string, unknown>>)) {
        const assetId = String(row.asset_id ?? "").trim();
        if (!assetId) continue;
        const items = documentsByAssetId.get(assetId) ?? [];
        items.push([row.file_name, row.document_kind].filter(Boolean).join(" "));
        documentsByAssetId.set(assetId, items);
        if (String(row.storage_bucket ?? "").trim() && String(row.storage_path ?? "").trim()) {
          previewSources.push({
            id: String(row.id ?? ""),
            sourceKind: "asset",
            sourceId: assetId,
            fileName: String(row.file_name ?? "").trim(),
            mimeType: String(row.mime_type ?? "application/octet-stream").trim(),
            storageBucket: String(row.storage_bucket ?? "").trim(),
            storagePath: String(row.storage_path ?? "").trim(),
            createdAt: String(row.created_at ?? ""),
          });
        }
      }

      const attachmentsByRecordId = new Map<string, string[]>();
      for (const row of ((attachmentRows.data ?? []) as Array<Record<string, unknown>>)) {
        const recordId = String(row.record_id ?? "").trim();
        if (!recordId) continue;
        const items = attachmentsByRecordId.get(recordId) ?? [];
        items.push(String(row.file_name ?? "").trim());
        attachmentsByRecordId.set(recordId, items);
        if (String(row.storage_bucket ?? "").trim() && String(row.storage_path ?? "").trim()) {
          previewSources.push({
            id: String(row.id ?? ""),
            sourceKind: "record",
            sourceId: recordId,
            fileName: String(row.file_name ?? "").trim(),
            mimeType: String(row.mime_type ?? "application/octet-stream").trim(),
            storageBucket: String(row.storage_bucket ?? "").trim(),
            storagePath: String(row.storage_path ?? "").trim(),
            createdAt: String(row.created_at ?? ""),
          });
        }
      }

      for (const row of ((assetRows.data ?? []) as Array<Record<string, unknown>>)) {
        const id = String(row.id ?? "").trim();
        if (!id) continue;
        nextEvidence[`asset:${id}`] = [
          row.title,
          row.summary,
          flattenSearchableValue(row.metadata_json),
          ...(documentsByAssetId.get(id) ?? []),
        ]
          .filter(Boolean)
          .join(" ");
      }

      for (const row of ((recordRows.data ?? []) as Array<Record<string, unknown>>)) {
        const id = String(row.id ?? "").trim();
        if (!id) continue;
        nextEvidence[`record:${id}`] = [
          row.title,
          row.summary,
          flattenSearchableValue(row.metadata),
          ...(attachmentsByRecordId.get(id) ?? []),
        ]
          .filter(Boolean)
          .join(" ");
      }

      setValidationSourceText(nextEvidence);
      setPreviewTargetsByContextKey(groupLinkedDocumentSources(previewSources));
    }

    void loadValidationEvidence();
    return () => {
      cancelled = true;
    };
  }, [contacts, viewer.targetOwnerUserId]);

  useEffect(() => {
    let cancelled = false;

    async function loadAssociationAlerts() {
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
      const ownerUserId = viewer.targetOwnerUserId || user?.id;
      if (!ownerUserId) return;

      const wallet = await resolveWalletContextForRead(supabase, ownerUserId);
      const assetsRes = await fetchCanonicalAssets(supabase, {
        userId: ownerUserId,
        walletId: wallet.walletId,
        sectionKeys: ["legal", "personal"],
        select: "id,title,section_key,category_key,metadata_json,created_at",
      });

      if (cancelled) return;
      if (assetsRes.error) {
        setAssociationAlerts([]);
        return;
      }

      const linkedAssetIds = new Set(
        contacts.flatMap((contact) => contact.linked_context ?? [])
          .filter((context) => context.source_kind === "asset")
          .map((context) => String(context.source_id ?? "").trim())
          .filter(Boolean),
      );

      const alerts: string[] = [];
      const assets = (assetsRes.data ?? []) as Array<Record<string, unknown>>;
      const missingRoleLinks = assets.filter((asset) => {
        const resolvedCategory = resolveLegalCategoryForAsset({
          section_key: asset.section_key,
          category_key: asset.category_key,
          title: asset.title,
          metadata_json: (asset.metadata_json as Record<string, unknown> | null) ?? null,
        });
        if (!resolvedCategory) return false;
        if (!getLegalLinkedContactDefinition(resolvedCategory)) return false;
        return !linkedAssetIds.has(String(asset.id ?? ""));
      });

      if (missingRoleLinks.length > 0) {
        alerts.push(
          `${missingRoleLinks.length} legal record${missingRoleLinks.length === 1 ? "" : "s"} require a linked contact role but currently have no contact associated.`,
        );
      }

      const orphanedDocuments = assets.filter((asset) => {
        const sectionKey = String(asset.section_key ?? "").trim().toLowerCase();
        if (sectionKey !== "legal" && sectionKey !== "personal") return false;
        return !linkedAssetIds.has(String(asset.id ?? ""));
      });

      if (orphanedDocuments.length > 0) {
        alerts.push(
          `${orphanedDocuments.length} document-linked record${orphanedDocuments.length === 1 ? "" : "s"} exist in the vault without any associated contact.`,
        );
      }

      setAssociationAlerts(alerts);
    }

    void loadAssociationAlerts();
    return () => {
      cancelled = true;
    };
  }, [contacts, viewer.targetOwnerUserId]);

  const factsFor = useCallback((contact: ContactRow): PeopleGroupFacts => {
    const summary = accessByContact?.[contact.id] ?? (contact.linked_user_id ? accessByContact?.[contact.linked_user_id] : undefined);
    return { sharedRecordCount: summary?.count ?? 0, isAttorney: arrangements.attorneys.has(contact.id), isNominee: arrangements.nominees.has(contact.id) };
  }, [accessByContact, arrangements]);
  // Grouped by how each person helps (owner, 26 Dec 2026): executors & attorneys, loved ones, professionals.
  const groupedContacts = useMemo(() => {
    const map = new Map<RoleGroupKey, ContactRow[]>();
    const query = search.trim().toLowerCase();
    for (const group of ROLE_GROUPS) map.set(group.key, []);
    for (const contact of contacts) {
      if (query && !buildContactSearchText(contact).includes(query)) continue;
      if (roleFilter === "not_invited" && (contact.invite_status !== "not_invited" || !mayReceiveLink(contact, factsFor(contact)))) continue;
      const group = roleGroupOf(contact, factsFor(contact));
      if (roleFilter !== "all" && roleFilter !== "not_invited" && roleFilter !== group) continue;
      map.get(group)?.push(contact);
    }
    return map;
  }, [contacts, factsFor, roleFilter, search]);
  const sharingPeople = useMemo(() => {
    if (!accessByContact || !sharingResources) return [];
    const knownResources = new Set(sharingResources.map((resource) => resource.key));
    return contacts.filter((contact) => {
      const summary = accessByContact[contact.id] ?? (contact.linked_user_id ? accessByContact[contact.linked_user_id] : undefined);
      return summary?.recordKeys.some((key) => knownResources.has(key));
    });
  }, [accessByContact, contacts, sharingResources]);
  const sharingGroups = useMemo(() => {
    const groups = new Map<string, SharingResource[]>();
    const selected = new Set(sharingPeople.flatMap((contact) => {
      const summary = accessByContact?.[contact.id] ?? (contact.linked_user_id ? accessByContact?.[contact.linked_user_id] : undefined);
      return summary?.recordKeys ?? [];
    }));
    for (const resource of sharingResources ?? []) if (selected.has(resource.key)) groups.set(resource.sectionKey, [...(groups.get(resource.sectionKey) ?? []), resource]);
    return [...groups.entries()];
  }, [accessByContact, sharingPeople, sharingResources]);

  const selectedContactId = String(searchParams.get("contact") ?? "").trim();
  const selectedGroup = normalizeContactGroupKey(searchParams.get("group"));
  const isContactAddMode = Boolean(selectedGroup && searchParams.get("add") === "1");
  const isNextOfKinAddMode = selectedGroup === "family" && isContactAddMode;
  const selectedContactRow = useMemo(
    () => dismissedContactId === selectedContactId ? null : contacts.find((item) => item.id === selectedContactId) ?? null,
    [contacts, dismissedContactId, selectedContactId],
  );

  useEffect(() => {
    setDismissedContactId(null);
  }, [selectedContactId]);

  useEffect(() => {
    if (!isContactAddMode || !selectedGroup || viewer.readOnly) return;
    setAddContactGroupKey(selectedGroup);
  }, [isContactAddMode, selectedGroup, viewer.readOnly]);

  useEffect(() => {
    if (!documentPreview) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDocumentPreview(null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [documentPreview]);

  async function confirmLinkedRecord(contact: ContactRow, context: ContactRow["linked_context"][number]) {
    if (viewer.readOnly) return;
    const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
    if (!user) {
      router.replace("/sign-in");
      return;
    }

    const key = buildContactLinkValidationKey({
      source_kind: context.source_kind === "asset" || context.source_kind === "invitation" ? context.source_kind : "record",
      source_id: String(context.source_id ?? ""),
    });
    const ownerUserId = viewer.targetOwnerUserId || user.id;
    const nextOverrides = {
      ...(contact.validation_overrides ?? {}),
      [key]: {
        manually_confirmed: true,
        updated_at: new Date().toISOString(),
      },
    };

    setConfirmingValidationKey(key);
    const updateRes = await supabase
      .from("contacts")
      .update({ validation_overrides: nextOverrides, updated_at: new Date().toISOString() })
      .eq("owner_user_id", ownerUserId)
      .eq("id", contact.id);

    if (updateRes.error) {
      setStatus(`Could not confirm linked record: ${updateRes.error.message}`);
      setConfirmingValidationKey("");
      return;
    }

    const loaded = await loadCanonicalContactsForOwner(supabase, ownerUserId);
    setContacts(loaded as ContactRow[]);
    setConfirmingValidationKey("");
  }

  function openContact(contactId: string, groupKey?: string, trigger?: HTMLElement | null, access = false) {
    lastContactTriggerRef.current = trigger ?? document.activeElement as HTMLElement | null;
    setDismissedContactId(null);
    const params = new URLSearchParams();
    params.set("contact", contactId);
    if (groupKey) params.set("group", groupKey);
    if (embedded) params.set("view", "people");
    if (access) params.set("access", "1");
    router.push(`${basePath}?${params.toString()}`);
  }

  function closeContact() {
    if (selectedContactId) setDismissedContactId(selectedContactId);
    lastContactTriggerRef.current?.focus();
    lastContactTriggerRef.current = null;
    const params = new URLSearchParams();
    if (embedded) params.set("view", "people");
    if (selectedGroup) params.set("group", selectedGroup);
    router.replace(`${basePath}${params.size ? `?${params.toString()}` : ""}`);
  }


  function startAddContact(groupKey = "trusted_contacts") {
    setAddContactGroupKey(groupKey);
    const params = new URLSearchParams();
    if (embedded) params.set("view", "people");
    if (groupKey) params.set("group", groupKey);
    params.set("add", "1");
    router.push(`${basePath}?${params.toString()}`);
  }

  async function saveNextOfKinContact() {
    setSavingNextOfKin(true);
    setStatus("");
    try {
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
      const ownerUserId = viewer.targetOwnerUserId || user?.id;
      if (!ownerUserId) throw new Error("No active owner context was available.");
      await syncCanonicalContact(supabase, {
        ownerUserId,
        fullName: nextOfKinDraft.fullName,
        relationship: nextOfKinDraft.relationship,
        email: nextOfKinDraft.email,
        phone: nextOfKinDraft.phone,
        contactRole: "next_of_kin",
        sourceType: "next_of_kin",
        inviteStatus: "not_invited",
        verificationStatus: "not_verified",
      });
      setNextOfKinDraft({ fullName: "", relationship: "", email: "", phone: "" });
      setAddContactGroupKey(null);
      router.replace("/contacts?group=next-of-kin");
      window.dispatchEvent(new CustomEvent("lf:contacts-updated"));
      await loadContacts();
      setStatus("Next of Kin saved. This designation does not grant vault access; invitations remain a separate action.");
    } catch (error) {
      setStatus(`Could not save Next of Kin: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setSavingNextOfKin(false);
    }
  }

  function getPreviewableTargetsForContext(context: ContactRow["linked_context"][number]) {
    return resolveLinkedPreviewTargets(context, previewTargetsByContextKey);
  }

  async function openLinkedDocument(contact: ContactRow, context: ContactRow["linked_context"][number]) {
    const previewTarget = getPreviewableTargetsForContext(context)[0];
    if (!previewTarget) {
      setStatus(`No previewable document is currently linked for ${context.label || formatContextLabel(context)}.`);
      return;
    }

    const relatedHref = buildLinkedContactRecordHref({
      source_kind: context.source_kind === "asset" || context.source_kind === "invitation" ? context.source_kind : "record",
      source_id: String(context.source_id ?? ""),
      section_key: context.section_key ?? null,
      category_key: context.category_key ?? null,
      label: context.label ?? null,
      role: context.role ?? null,
    });

    setOpeningDocumentKey(previewTarget.id);
    const signedUrl = await getStoredFileSignedUrl(supabase, {
      storageBucket: previewTarget.storageBucket,
      storagePath: previewTarget.storagePath,
      expiresInSeconds: 900,
    });
    setOpeningDocumentKey("");

    if (!signedUrl) {
      setStatus(`Could not open ${previewTarget.fileName || "this linked document"} right now.`);
      return;
    }

    const validationKey = buildContactLinkValidationKey({
      source_kind: context.source_kind === "asset" || context.source_kind === "invitation" ? context.source_kind : "record",
      source_id: String(context.source_id ?? ""),
    });

    setDocumentPreview({
      contactId: contact.id,
      item: {
        fileName: previewTarget.fileName || context.label || formatContextLabel(context),
        mimeType: previewTarget.mimeType,
        previewUrl: signedUrl,
        metaLabel: describeLinkedDocumentContext(context),
        helperText: [
          validationSourceText[validationKey],
          context.label,
          context.role,
        ].filter(Boolean).join(" "),
        relatedHref: relatedHref || undefined,
        relatedLabel: relatedHref ? "Open full record" : undefined,
      },
    });
  }

  return (
    <section className="lf-v3-people-page">
      {!embedded && !addContactGroupKey ? <PageHeader title="People I Trust" description="Keep the people and roles connected to your Fortress clear." /> : null}
      {!addContactGroupKey && !sharingView ? <section className={`lf-v3-people-toolbar${embedded ? " lf-v51-people-toolbar" : ""}`}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <label style={contactSearchFieldStyle}>
            <span style={contactSearchLabelStyle}>
              <Icon name="search" size={16} />
              Search people
            </span>
            <input
              style={contactSearchInputStyle}
              placeholder="Search people"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {embedded ? <details ref={peopleFilterRef} className="lf-v51-people-filter">
            <summary aria-label="Filter people by role"><Icon name="tune" size={20} /><span className="lf-v51-people-tool-label">Filter</span></summary>
            <div role="group" aria-label="Filter people by role">
              {[["all", "All"], ["legal", "Executors & attorneys"], ["loved_ones", "Loved ones"], ["professionals", "Professionals"], ["not_invited", "Not invited yet"]].map(([key, label]) => <button key={key} type="button" aria-pressed={roleFilter === key} onClick={() => { setRoleFilter(key); if (peopleFilterRef.current) peopleFilterRef.current.open = false; }}>{label}</button>)}
            </div>
          </details> : null}
          {embedded && !viewer.readOnly ? <Link className="lf-v51-people-add" href={`${basePath}?view=people&group=trusted_contacts&add=1`}><Icon name="person_add" size={20} /><span className="lf-v51-people-tool-label">Add person</span></Link> : null}
          {!embedded && !viewer.readOnly ? (
            <button
              type="button"
              style={addPersonActionStyle}
              onClick={() => startAddContact(selectedGroup || "trusted_contacts")}
              title="Add a contact and choose their wallet access"
            >
              <Icon name="person_add" size={16} />
              Add person
            </button>
          ) : null}
          {!embedded && !viewer.readOnly ? <Link href="/people-access?view=shared" className="lf-access-sharing-link">Shared now</Link> : null}
        </div>
      </section> : null}
      {embedded && !addContactGroupKey && !sharingView ? <div className="lf-pa-role-filters lf-v51-desktop-role-filters" role="group" aria-label="Filter people by role">
        {[["all", "All"], ["legal", "Executors & attorneys"], ["loved_ones", "Loved ones"], ["professionals", "Professionals"], ["not_invited", "Not invited yet"]].map(([key, label]) => <button key={key} type="button" aria-pressed={roleFilter === key} onClick={() => setRoleFilter(key)}>{label}</button>)}
      </div> : null}

      {!viewer.readOnly && addContactGroupKey ? (
        <section className={embedded ? "lf-pa-add-panel" : undefined} style={embedded ? undefined : addContactGroupKey === "executors" ? { display: "grid", gap: 12 } : addContactPanelStyle} aria-label={addContactGroupKey === "executors" ? "Invite an Executor" : "Add contact and permissions"}>
          {addContactGroupKey === "executors" || embedded ? null : (
          <div style={{ display: "grid", gap: 4 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>{isNextOfKinAddMode ? "Add Next of Kin" : "Add contact"}</h2>
              <button type="button" style={rowTertiaryActionStyle} onClick={() => setAddContactGroupKey(null)}>
                <Icon name="close" size={16} />
                Cancel
              </button>
            </div>
            <p style={{ margin: 0, color: "var(--lf-text-secondary)", fontSize: 13 }}>
              {isNextOfKinAddMode
                ? "Next of Kin is stored as a canonical contact designation. It does not grant vault access; invitations and permissions stay separate."
                : embedded ? "Adding or inviting someone does not share records. Give access separately after they connect." : "The role preset comes from the selected contact group. You can still change the role, tick categories, use My wallet - all, and set view/edit permissions before sending the invite."}
            </p>
          </div>
          )}
          {isNextOfKinAddMode ? (
            <NextOfKinContactForm
              draft={nextOfKinDraft}
              saving={savingNextOfKin}
              onChange={setNextOfKinDraft}
              onSave={() => void saveNextOfKinContact()}
            />
          ) : (
            <ContactInvitationManager
              mode="full"
              guidedExecutor={!embedded && addContactGroupKey === "executors"}
              contactOnly={embedded}
              existingPeople={embedded ? contacts : []}
              onContactSaved={embedded ? (contactId) => { setAddContactGroupKey(null); router.replace(`/people-access?view=people&contact=${encodeURIComponent(contactId)}`); void loadContacts(); } : undefined}
              initialRole={presetRoleFromLink(searchParams.get("role")) ?? getAddContactPreset(addContactGroupKey).role}
              initialAllowedSections={embedded ? [] : getAddContactPreset(addContactGroupKey).sections}
            />
          )}
        </section>
      ) : null}

      {status ? <div style={{ color: "var(--lf-destructive)", fontSize: 13 }}>{status}</div> : null}
      {loading && !addContactGroupKey ? <div style={{ color: "var(--lf-text-secondary)" }} role="status">{slowLoad ? <>This is taking longer than usual. <button type="button" className="lf-link-button" onClick={() => void loadContacts()}>Try again</button></> : "Loading people…"}</div> : null}

      {!loading && !addContactGroupKey && !sharingView ? (
        <div style={{ display: "grid", gap: 18 }}>
          {Array.from(groupedContacts.entries()).filter(([, rows]) => rows.length > 0).map(([groupKey, rows]) => {
            const group = ROLE_GROUPS.find((item) => item.key === groupKey) ?? ROLE_GROUPS[1];
            return (
              <section key={groupKey} aria-labelledby={`people-group-${groupKey}`}>
                <div className="lf-pa-group-heading" style={embedded ? undefined : simpleGroupHeadingStyle}>
                  <h2 id={`people-group-${groupKey}`} style={{ margin: 0, fontSize: 16 }}>{group.label}</h2>
                  <span className="lf-pa-group-count" style={embedded ? undefined : groupCountStyle}>{rows.length}</span>
                </div>
                <p className="lf-pa-group-description">{group.description}</p>
                <div style={{ display: "grid", gap: 8 }}>
                  {rows.map((contact) => {
                    const invitation = getInvitationDisplay(contact);
                    const access = accessByContact === null
                      ? "Checking access"
                      : contact.contact_role === "executor"
                        ? "Nothing shared now"
                        : (() => {
                          const summary = accessByContact[contact.id] ?? (contact.linked_user_id ? accessByContact[contact.linked_user_id] : undefined);
                          if (!summary?.count) return "No records shared";
                          const eligibility = resolveOwnerAccessEligibility({
                            invitationStatus: contact.invite_status,
                            activationStatus: summary.activationStatus,
                            linkedUserId: summary.linkedUserId,
                            assignedRole: contact.contact_role,
                          });
                          return eligibility === "eligible" ? `${summary.readOnly ? "View" : "Can edit"} ${summary.count} ${summary.count === 1 ? "record" : "records"}` : "No active access";
                        })();
                    return (
                      <article key={`${groupKey}:${contact.id}`} className="lf-contact-row lf-contact-summary-row lf-pa-person-row" data-selected={selectedContactId === contact.id}>
                        <button type="button" className="lf-pa-person-open" onClick={(event) => openContact(contact.id, groupKey, event.currentTarget)} aria-label={`Open ${contact.full_name || "person"}`}>
                          <span className="lf-contact-summary-person">
                            <PersonAvatar className="lf-contact-avatar lf-v3-person-avatar" name={contact.full_name || "LF"} photoUrl={peoplePhotos[contact.id]} />
                            <span style={{ display: "grid", gap: 3, minWidth: 0, textAlign: "left" }}>
                              <strong style={contactSummaryNameStyle}>{contact.full_name || "Unnamed person"}</strong>
                              <span style={contactSummaryRelationshipStyle}>{formatContactRoleLine(contact)}</span>
                            </span>
                          </span>
                          {/* One plain status per person (UX review 2); the detail lives in their panel. */}
                          <span className="lf-pa-person-facts">
                            {(() => {
                              const sharing = access.includes("record") && !access.startsWith("No");
                              const status = sharing ? { tone: "success", icon: "visibility", label: access.replace(/^View /, "Can see ") }
                                : factsFor(contact).isNominee ? { tone: "neutral", icon: "schedule", label: "After I die" }
                                : factsFor(contact).isAttorney ? { tone: "neutral", icon: "gavel", label: "If I can\u2019t manage" }
                                : contact.linked_user_id ? { tone: "success", icon: "check_circle", label: "Joined" }
                                : contact.invite_status === "invite_sent" ? { tone: invitation.tone, icon: invitation.icon, label: "Invited, not joined yet" }
                                : contact.invite_status === "not_invited" && !mayReceiveLink(contact, factsFor(contact)) ? { tone: "neutral", icon: "link", label: "Named on records" }
                                : { tone: invitation.tone, icon: invitation.icon, label: invitation.label };
                              return <span className="lf-people-status-chip lf-pa-one-status" data-tone={status.tone}><Icon name={status.icon} size={14} />{status.label}</span>;
                            })()}
                          </span>
                          <Icon name="chevron_right" size={18} className="lf-pa-row-chevron" />
                        </button>
                        <div className="lf-contact-summary-action">
                          {contact.invite_status === "not_invited" && contact.email && !viewer.readOnly && mayReceiveLink(contact, factsFor(contact)) ? (
                            <button
                              type="button"
                              className="lf-contact-invite-button"
                              aria-label={`Invite ${contact.full_name || "this person"}`}
                              disabled={sendingInviteId === contact.id}
                              onClick={() => { void sendExistingContactInvite(contact); }}
                            ><Icon name="send" size={16} />{sendingInviteId === contact.id ? "Sending…" : "Invite"}</button>
                          ) : null}
                          <button
                            type="button"
                            className="lf-contact-share-button"
                            aria-label={`Share records with ${contact.full_name || "this person"}`}
                            onClick={(event) => openContact(contact.id, groupKey, event.currentTarget, true)}
                          ><Icon name="key" size={16} /><span className="lf-contact-share-label">Share</span></button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {!contacts.length ? (
            <section style={emptyPeopleStyle} aria-label="No people recorded">
              <strong>No people recorded yet.</strong>
              <span>Add someone when you are ready to keep their relationship to your Fortress clear.</span>
              {!embedded && !viewer.readOnly ? <button type="button" style={rowPrimaryActionStyle} onClick={() => startAddContact("trusted_contacts")}><Icon name="person_add" size={16} />Add person</button> : null}
            </section>
          ) : null}
          {contacts.length > 0 && !Array.from(groupedContacts.values()).some((rows) => rows.length) ? <EmptyState icon="search_off" title="No people match this filter" description="Try another role or search term." /> : null}
        </div>
      ) : null}
      {!loading && sharingView ? <section className="lf-pa-sharing" aria-label="Record sharing overview">
        <details className="lf-pa-info">
          <summary><Icon name="info" size={18} />What the ticks mean</summary>
          <p>A tick means the person can see that record now. “Not yet accessible” means you’ve chosen the record but they can’t open it yet, usually because they haven’t joined. New records are never shared automatically.</p>
        </details>
        {accessByContact === null || sharingError ? <span role="status">Sharing details are unavailable right now.</span> : sharingResources === null ? <span role="status">Loading record sharing…</span> : !sharingGroups.length ? <EmptyState icon="visibility_off" title="No records selected for sharing" description="Choose a person and grant access to an individual record when you are ready." /> : <div className="lf-pa-sharing-scroll" tabIndex={0} aria-label="Record sharing matrix, scroll horizontally for more people"><div className="lf-pa-sharing-matrix" role="table" aria-label="Who can see each record" style={{ gridTemplateColumns: `minmax(220px, 1fr) repeat(${sharingPeople.length}, minmax(120px, 140px))`, minWidth: 220 + sharingPeople.length * 120 }}>
          <div className="lf-pa-sharing-matrix-row lf-pa-sharing-matrix-head" role="row" style={{ display: "contents" }}><span role="columnheader">Record</span>{sharingPeople.map((contact) => <span role="columnheader" key={contact.id}><strong>{contact.full_name || "Unnamed person"}</strong><Link href={`/people-access?view=people&contact=${encodeURIComponent(contact.id)}&access=1`}>Edit</Link></span>)}</div>
          {sharingGroups.map(([sectionKey, resources]) => <div key={sectionKey} role="rowgroup" style={{ display: "contents" }}><h2 className="lf-pa-sharing-matrix-section" style={{ gridColumn: `1 / span ${sharingPeople.length + 1}` }}>{accessSectionLabel(sectionKey)}</h2>{resources.map((resource) => <div key={resource.key} className="lf-pa-sharing-record" role="row" style={{ display: "contents" }}><strong role="rowheader">{resource.label}</strong>{sharingPeople.map((contact) => {
            const summary = accessByContact[contact.id] ?? (contact.linked_user_id ? accessByContact[contact.linked_user_id] : undefined);
            const selected = Boolean(summary?.recordKeys.includes(resource.key));
            const eligibility = selected && summary ? resolveOwnerAccessEligibility({ invitationStatus: contact.invite_status, activationStatus: summary.activationStatus, linkedUserId: summary.linkedUserId, assignedRole: contact.contact_role }) : null;
            const label = !selected ? "Not selected" : eligibility === "eligible" ? "Can view" : eligibility === "executor_restricted" ? "After death" : "Not yet accessible";
            return <span role="cell" key={contact.id} data-active={selected && eligibility === "eligible"} aria-label={`${contact.full_name || "Unnamed person"}: ${label}`}>{selected && eligibility === "eligible" ? <Icon name="check_circle" size={20} filled /> : selected ? <small>{label}</small> : <span aria-hidden="true">—</span>}</span>;
          })}</div>)}</div>)}
        </div></div>}
      </section> : null}
      {selectedContactRow ? (
        <PersonDetailDrawer
          key={selectedContactRow.id}
          contact={selectedContactRow}
          readOnly={viewer.readOnly}
          ownerUserId={viewer.targetOwnerUserId || null}
          onInvite={() => sendExistingContactInvite(selectedContactRow)}
          inviting={sendingInviteId === selectedContactRow.id}
          namedOnly={!mayReceiveLink(selectedContactRow, factsFor(selectedContactRow))}
          onSaved={() => { window.dispatchEvent(new CustomEvent("lf:contacts-updated")); void loadContacts(); }}
          pendingRequestId={pendingByContact[selectedContactRow.id] ?? null}
          unified={embedded}
          initialAccess={searchParams.get("access") === "1"}
          onClose={closeContact}
        />
      ) : null}
      {documentPreview ? (
        <DocumentPreviewDialog
          item={documentPreview.item}
          onClose={() => setDocumentPreview(null)}
        />
      ) : null}
    </section>
  );
}

function getContactSummaryStatus(contact: ContactRow) {
  if (contact.linked_user_id || contact.verification_status === "active") return "Linked";
  if (["accepted", "pending_verification", "verification_submitted", "verified"].includes(contact.verification_status)) return "Invitation accepted";
  if (contact.invite_status === "invite_sent") return "Invitation awaiting acceptance";
  if (contact.invite_status === "failed") return "Invitation failed";
  if (contact.invite_status === "not_delivered") return "Invitation not delivered";
  if (contact.invite_status === "expired") return "Invitation expired";
  if (contact.invite_status === "rejected") return "Invitation declined";
  if (contact.invite_status === "revoked") return "Invitation revoked";
  if (contact.email) return "Invitation not sent";
  return "Recorded";
}

function getContactCardStatus(contact: ContactRow) {
  const connection = getContactSummaryStatus(contact);
  if (connection === "Linked" && ["verified", "active"].includes(contact.verification_status)) return "Linked · Verified";
  return connection;
}

function getInvitationDisplay(contact: ContactRow) {
  if (contact.invite_status === "failed") return { label: "Failed", icon: "error", tone: "danger" as const };
  if (contact.invite_status === "not_delivered") return { label: "Not delivered", icon: "error", tone: "danger" as const };
  if (contact.invite_status === "expired") return { label: "Expired", icon: "schedule_send", tone: "warning" as const };
  if (contact.invite_status === "revoked") return { label: "Cancelled", icon: "block", tone: "neutral" as const };
  if (contact.invite_status === "rejected") return { label: "Declined", icon: "block", tone: "danger" as const };
  // Same ticks as the Inbox (owner, 16 Nov 2026): orange ✓ Sent while waiting, green ✓ Accepted once joined.
  if (contact.invite_status === "accepted") {
    return { label: "Accepted", icon: "check", tone: "success" as const };
  }
  if (contact.invite_status === "invite_sent") return { label: "Sent", icon: "check", tone: "sent" as const };
  return { label: "Not invited", icon: "schedule_send", tone: "neutral" as const };
}

function getIdentityDisplay(contact: ContactRow) {
  if (["verified", "active"].includes(contact.verification_status)) return "Verified";
  if (contact.verification_status === "rejected") return "Failed";
  if (["pending_verification", "verification_submitted"].includes(contact.verification_status)) return "In progress";
  return "Not verified";
}

function getPrimaryContactAction(contact: ContactRow) {
  if (contact.invite_status === "invite_sent") return "Follow up";
  if (["failed", "not_delivered", "expired"].includes(contact.invite_status)) return "Review invitation";
  if (contact.invite_status === "not_invited" && contact.email) return "Send invitation";
  return "";
}

function canShowAccessManagement(contact: ContactRow) {
  return (contact.verification_status === "verified" || contact.verification_status === "active")
    && contact.contact_role !== "executor";
}

function InvitationProgressTracker({ contact, compact = false }: { contact: ContactRow; compact?: boolean }) {
  const hasInvitation = contact.invite_status !== "not_invited"
    || contact.source_type === "invitation"
    || contact.verification_status !== "not_verified";
  if (!hasInvitation) return null;

  const accepted = ["accepted", "pending_verification", "verification_submitted", "verified", "active"].includes(contact.verification_status);
  const linked = Boolean(contact.linked_user_id) || contact.verification_status === "active";
  const verificationRequired = ["pending_verification", "verification_submitted", "verified", "active"].includes(contact.verification_status);
  const stages = [
    { label: "Prepared", complete: true },
    { label: "Sent", complete: contact.invite_status === "invite_sent" || accepted || linked },
    { label: "Accepted", complete: accepted || linked },
    ...(verificationRequired ? [{ label: "Verified", complete: ["verified", "active"].includes(contact.verification_status) }] : []),
    { label: "Linked", complete: linked },
  ];
  const currentIndex = stages.reduce((index, stage, candidateIndex) => stage.complete ? candidateIndex : index, -1);
  const accessibleState = stages.map((stage, index) => `${stage.label} ${stage.complete && index <= currentIndex ? "complete" : "pending"}`).join(", ");

  return (
    <div className={`lf-invitation-tracker${compact ? " is-compact" : ""}`} aria-label={`Invitation progress: ${accessibleState}`}>
      <div className="lf-invitation-tracker-line" aria-hidden="true">
        {stages.map((stage, index) => (
          <span key={stage.label} className="lf-invitation-tracker-stage-wrap">
            <span className={`lf-invitation-tracker-dot${stage.complete && index <= currentIndex ? " is-complete" : ""}${index === currentIndex ? " is-current" : ""}`} />
            {index < stages.length - 1 ? <span className={`lf-invitation-tracker-segment${index < currentIndex ? " is-complete" : ""}`} /> : null}
          </span>
        ))}
      </div>
      <div className="lf-invitation-tracker-labels">
        {stages.map((stage) => <span key={stage.label}>{stage.label}</span>)}
      </div>
    </div>
  );
}

function PersonLinkedRecords({ contactId, ownerUserId, fallback }: { contactId: string; ownerUserId: string | null; fallback: ContactRow["linked_context"] }) {
  const [items, setItems] = useState<PersonRecordLink[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
      const ownerId = ownerUserId || user?.id;
      if (!ownerId) return;
      const links = await loadPersonRecordLinks(supabase, ownerId, contactId).catch(() => []);
      if (!cancelled) setItems(links);
    })();
    return () => { cancelled = true; };
  }, [contactId, ownerUserId]);
  // Older links (before record links) still show, without duplicates.
  const seen = new Set((items ?? []).map((item) => item.recordId));
  const older = fallback.filter((context) => context.source_id && !seen.has(String(context.source_id)));
  const rows = [
    ...(items ?? []).map((item) => ({ key: item.linkId, title: item.title, role: item.role, href: buildLinkedContactRecordHref({ source_kind: item.recordType, source_id: item.recordId, section_key: item.sectionKey, category_key: item.categoryKey } as CanonicalContactContext), section: item.sectionKey })),
    ...older.map((context, index) => ({ key: `old-${index}`, title: context.label || describeLinkedDocumentContext(context), role: context.role ? humanizeContactTerm(context.role) : "", href: context.source_kind === "asset" || context.source_kind === "record" ? buildLinkedContactRecordHref(context as CanonicalContactContext) : "", section: context.section_key ?? null })),
  ];
  return <section className="lf-pp-group" aria-labelledby={`pp-links-${contactId}`}>
    <h3 id={`pp-links-${contactId}`}>Linked to records</h3>
    {items === null ? <p className="lf-pp-muted">Loading…</p> : rows.length === 0 ? <p className="lf-pp-muted">Not linked to any records yet. Add them from a record’s people section.</p> : <div className="lf-pp-card">{rows.map((row) => {
      const body = <><span className="lf-pp-icon" aria-hidden="true"><Icon name={row.section === "legal" ? "gavel" : row.section === "finances" ? "account_balance" : row.section === "property" ? "home" : "description"} size={20} /></span><span className="lf-pp-text"><strong>{row.title}</strong>{row.role ? <small>{row.role}</small> : null}</span>{row.href ? <Icon name="chevron_right" size={20} /> : null}</>;
      return row.href ? <Link key={row.key} href={row.href} className="lf-pp-item">{body}</Link> : <div key={row.key} className="lf-pp-item">{body}</div>;
    })}</div>}
  </section>;
}

function PersonVaultAccessCard({ contactId, name, ownerUserId, readOnly, onManageNow }: { contactId: string; name: string; ownerUserId: string | null; readOnly: boolean; onManageNow: () => void }) {
  const [snapshot, setSnapshot] = useState<VaultAccessSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
      const ownerId = ownerUserId || user?.id;
      if (!ownerId) return;
      try { const data = await loadVaultAccess(supabase, ownerId); if (!cancelled) setSnapshot(data); } catch { if (!cancelled) setFailed(true); }
    })();
    return () => { cancelled = true; };
  }, [ownerUserId]);
  const first = firstName(name);
  const openGrant = snapshot?.grants.find((grant) => grant.personId === contactId && grantIsOpen(grant));
  const nowCount = openGrant ? openGrant.assetIds.length + openGrant.recordIds.length : 0;
  const nomination = snapshot?.nominations.find((item) => item.personId === contactId && item.status === "active");
  const authority = snapshot?.authorities.find((item) => item.personId === contactId && !["withdrawn", "ended", "rejected"].includes(item.status));
  const authorityInEffect = Boolean(authority?.activatedAt);
  return <section className="lf-pp-group" aria-labelledby={`pp-va-${contactId}`}>
    <h3 id={`pp-va-${contactId}`}>Vault access</h3>
    {failed ? <p className="lf-pp-muted">Vault access couldn’t be loaded. Try again shortly.</p> : <div className="lf-pp-card">
      <div className="lf-pp-item"><span className="lf-pp-icon" aria-hidden="true"><Icon name={nowCount ? "visibility" : "visibility_off"} size={20} /></span><span className="lf-pp-text"><strong>Shared now</strong><small>{snapshot === null ? "Loading…" : nowCount ? `${first} can see ${nowCount} record${nowCount === 1 ? "" : "s"}${openGrant?.endsAt ? ` until ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(openGrant.endsAt))}` : ""}.` : `${first} can’t see any of your records.`}</small></span>{snapshot ? <Chip tone={nowCount ? "success" : "neutral"} icon={nowCount ? "visibility" : "lock"}>{nowCount ? `Can see ${nowCount}` : "No access"}</Chip> : null}</div>
      <div className="lf-pp-item"><span className="lf-pp-icon" aria-hidden="true"><Icon name="event" size={20} /></span><span className="lf-pp-text"><strong>After I die</strong><small>{snapshot === null ? "Loading…" : nomination ? `After your death · ${nomination.scope === "whole_vault" ? `whole Vault${nomination.exceptionCount ? `, except ${nomination.exceptionCount}` : ""}` : `${nomination.includeCount} record${nomination.includeCount === 1 ? "" : "s"}`} · view only` : authority ? `Power of Attorney · ${authorityInEffect ? "in effect" : "not in effect yet"}` : "No access arranged for after your death."}</small></span>{snapshot ? nomination ? <Chip tone="neutral" icon="bookmark">Nominated</Chip> : authority ? <Chip tone={authorityInEffect ? "success" : "neutral"} icon="gavel">{authorityInEffect ? "In effect" : "Not in effect"}</Chip> : <Chip tone="neutral">Not nominated</Chip> : null}</div>
    </div>}
    {!readOnly ? <div className="lf-pp-actions">
      <Link className="lf-pp-primary" href={`/people-access?view=after&setup=${encodeURIComponent(contactId)}`}><Icon name="bookmark" size={18} />{nomination ? "Change what they get after I die" : "Nominate for after I die"}</Link>
      <button type="button" className="lf-pp-secondary" onClick={() => { if (nowCount) onManageNow(); else void requirePremium("sharing").then((ok) => { if (ok) onManageNow(); }); }}>{nowCount ? "Change what they see now" : "Share records now"}</button>
    </div> : null}
  </section>;
}

function PersonVaultAccessSummary({
  contact,
  ownerUserId,
  onManage,
  onRevoke,
  readOnly,
}: {
  contact: ContactRow;
  ownerUserId: string | null;
  onManage: () => void;
  onRevoke: () => void;
  readOnly: boolean;
}) {
  const [state, setState] = useState<"checking" | "pending" | "verification" | "executor" | "none" | "shared" | "error">("checking");
  const [sharedCount, setSharedCount] = useState(0);
  const [sharedRecords, setSharedRecords] = useState<Array<{ name: string; section: string }>>([]);
  const [namesLoaded, setNamesLoaded] = useState(false);
  const [permissionLabel, setPermissionLabel] = useState("View only");

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setState("checking"); });
    queueMicrotask(() => { if (!cancelled) setNamesLoaded(false); });
    async function loadSummary() {
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
      const ownerId = ownerUserId || user?.id;
      if (!ownerId) {
        if (!cancelled) setState("error");
        return;
      }
      const result = await supabase
        .from("account_access_grants")
        .select("linked_user_id,activation_status,permissions_override")
        .eq("owner_user_id", ownerId)
        .eq("contact_id", contact.id)
        .in("activation_status", ["accepted", "pending_verification", "verification_submitted", "verified", "active"])
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      if (result.error) {
        setState("error");
        return;
      }
      const grant = result.data as { linked_user_id?: string | null; activation_status?: string | null; permissions_override?: Record<string, unknown> | null } | null;
      const permissions = normalizeContactPermissionsOverride(grant?.permissions_override);
      const count = permissions.asset_ids.length + permissions.record_ids.length;
      setSharedCount(count);
      setPermissionLabel(permissions.read_only ? "View only" : "Can edit");
      const eligibility = resolveOwnerAccessEligibility({
        invitationStatus: contact.invite_status,
        activationStatus: grant?.activation_status ?? contact.verification_status,
        linkedUserId: grant?.linked_user_id,
        assignedRole: contact.contact_role,
      });
      setState(eligibility === "executor_restricted" ? "executor"
        : eligibility === "invitation_pending" ? "pending"
        : eligibility === "verification_required" || eligibility === "link_required" ? "verification"
        : eligibility === "eligible" && count ? "shared" : "none");
      if (!count) {
        setSharedRecords([]);
        setNamesLoaded(true);
        return;
      }
      try {
        const resources = await loadPeopleScopeResourcesForOwner(supabase, ownerId);
        if (cancelled) return;
        const selected = new Set([
          ...permissions.asset_ids.map((id) => `asset:${id}`),
          ...permissions.record_ids.map((id) => `record:${id}`),
        ]);
        setSharedRecords(resources
          .filter((resource) => selected.has(`${resource.source_kind}:${resource.id}`))
          .map((resource) => ({ name: resource.title || resource.provider_name || resource.summary || "Unnamed record", section: accessSectionLabel(normalizeAccessSectionKey(resource.section_key) || "other") })));
        setNamesLoaded(true);
      } catch {
        if (!cancelled) { setSharedRecords([]); setNamesLoaded(true); }
      }
    }
    void loadSummary();
    return () => { cancelled = true; };
  }, [contact.contact_role, contact.id, contact.invite_status, contact.verification_status, ownerUserId]);

  return (
    <section className="lf-person-detail-section" aria-labelledby="person-access-heading">
      <h3 id="person-access-heading">Access granted</h3>
      {state !== "checking" && state !== "error" ? <Chip tone={state === "shared" ? "success" : "neutral"} icon="key">{state === "shared" ? "Access granted" : "No record access"}</Chip> : null}
      {state === "checking" ? <span style={drawerExplanationStyle}>Checking current access…</span> : null}
      {state === "pending" ? <><strong>No records shared</strong><span style={drawerExplanationStyle}>The invitation has not been accepted. An invitation alone never grants record access.</span></> : null}
      {state === "verification" ? <><strong>No active record access</strong><span style={drawerExplanationStyle}>The invitation and identity check are separate from record sharing. This person must finish linking and meet the required identity level before selected records are available.</span></> : null}
      {state === "executor" ? <><strong>No active access</strong><span style={drawerExplanationStyle}>Being recorded as an executor does not give this person access to your private Vault while you are alive.</span></> : null}
      {state === "error" ? <span style={drawerExplanationStyle}>Access details are not available right now.</span> : null}
      {state === "none" ? <><strong>No records shared</strong><span style={drawerExplanationStyle}>Being invited or identity-verified does not share a record. Choose individual records to grant access.</span></> : null}
      {state === "shared" ? <strong>{sharedCount} {sharedCount === 1 ? "record" : "records"} shared · {permissionLabel}</strong> : null}
      {sharedCount > 0 && state !== "shared" && state !== "checking" && state !== "error" ? <span style={drawerExplanationStyle}>{sharedCount} selected {sharedCount === 1 ? "record is" : "records are"} not currently available to this person.</span> : null}
      {sharedCount > 0 && !namesLoaded ? <span style={drawerExplanationStyle}>Loading selected records…</span> : null}
      {sharedRecords.length > 0 ? <><h4 className="lf-pa-can-see-heading">{state === "shared" ? "Can see" : "Selected records · not currently accessible"}</h4><ul className="lf-person-shared-records">{sharedRecords.map((record, index) => <li key={`${record.name}-${index}`}><Icon name="description" size={20} /><span>{record.name}<small>{record.section}</small></span></li>)}</ul></> : null}
      {sharedCount > 0 && namesLoaded && !sharedRecords.length && state !== "checking" ? <span style={drawerExplanationStyle}>Selected record names are unavailable right now.</span> : null}
      {!readOnly && state !== "checking" && state !== "error" ? <Button variant={sharedCount ? "secondary" : "primary"} icon="key" onClick={() => { if (sharedCount) onManage(); else void requirePremium("sharing").then((ok) => { if (ok) onManage(); }); }}>{sharedCount ? "Edit access" : "Give access"}</Button> : null}
      {!readOnly && state === "shared" ? <Button variant="secondary" icon="block" onClick={onRevoke}>Revoke all</Button> : null}
    </section>
  );
}

function PersonDetailDrawer({
  contact,
  readOnly,
  ownerUserId,
  onInvite,
  inviting,
  onSaved,
  pendingRequestId,
  unified,
  initialAccess,
  onClose,
  namedOnly = false,
}: {
  namedOnly?: boolean;
  contact: ContactRow;
  readOnly: boolean;
  ownerUserId: string | null;
  onInvite: () => Promise<void>;
  inviting: boolean;
  onSaved: () => void;
  pendingRequestId: string | null;
  unified: boolean;
  initialAccess: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [managementView, setManagementView] = useState<"edit" | "relationship" | "invitation" | "access" | "remove" | null>(initialAccess ? "access" : null);
  const [revokeRequested, setRevokeRequested] = useState(false);
  const [accessRevision, setAccessRevision] = useState(0);
  const relatedContexts = (contact.linked_context ?? []).filter((context) => context.source_kind !== "invitation");
  const invitation = getInvitationDisplay(contact);

  function closeAccess() {
    setManagementView(null);
    setRevokeRequested(false);
    if (initialAccess) router.replace(`/people-access?view=people&contact=${encodeURIComponent(contact.id)}`);
  }

  useEffect(() => {
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && managementView !== "access") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [managementView, onClose]);

  const panel = (
    <><div className={`lf-person-drawer-backdrop${unified ? " lf-pa-person-drawer-backdrop" : ""}`} role="presentation" onClick={onClose} style={managementView === "access" ? { visibility: "hidden" } : undefined}>
      <aside className="lf-person-drawer" role="dialog" aria-modal={managementView !== "access"} aria-hidden={managementView === "access"} aria-labelledby="person-drawer-title" onClick={(event) => event.stopPropagation()}>
        <div className="lf-person-drawer-header">
          <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
            <h2 id="person-drawer-title" style={{ margin: 0, fontSize: 22 }}>{contact.full_name || "Unnamed person"}</h2>
            <span style={contactSummaryRelationshipStyle}>{formatContactRoleLine(contact)}</span>
          </div>
          <div className="lf-person-drawer-header-actions">
            {!readOnly ? <IconButton icon="edit" label="Edit" variant="round" className="lf-person-drawer-edit" onClick={() => setManagementView("edit")} /> : null}
            <button ref={closeRef} type="button" className="lf-person-drawer-close" aria-label="Close person details" onClick={onClose}>×</button>
          </div>
        </div>

        <div className="lf-person-drawer-content">
          {managementView === "remove" ? (
            // Removing asks once, over the person's page (owner, 30 Nov 2026).
            <PersonManagementPanel contact={contact} view="remove" ownerUserId={ownerUserId} onInvite={onInvite} inviting={inviting} onBack={() => setManagementView(null)} onNavigate={setManagementView} onSaved={onSaved} readOnly={readOnly} />
          ) : null}
          {managementView && managementView !== "access" && managementView !== "remove" ? (
            <PersonManagementPanel
              contact={contact}
              view={managementView}
              ownerUserId={ownerUserId}
              namedOnly={namedOnly}
              onInvite={onInvite}
              inviting={inviting}
              onBack={() => setManagementView(null)}
              onNavigate={setManagementView}
              onSaved={onSaved}
              readOnly={readOnly}
            />
          ) : <>
            {/* V5.2 Vault access › N (va-n1): facts, linked records, then Vault access now and later. */}
            <section className="lf-pp-card" aria-label="Connection">
              <div className="lf-pp-row"><span>Invitation <HelpTip tip="invitation" name={(contact.full_name || "this person").split(" ")[0]} /></span><Chip tone={invitation.tone === "warning" ? "warning" : invitation.tone === "danger" ? "danger" : invitation.tone === "success" ? "success" : "neutral"} icon={invitation.icon}>{invitation.label}</Chip></div>
              <div className="lf-pp-row"><span>ID check <HelpTip tip="identity" name={(contact.full_name || "this person").split(" ")[0]} /></span><Chip tone={getIdentityDisplay(contact) === "Verified" ? "success" : getIdentityDisplay(contact) === "In progress" ? "warning" : "neutral"} icon="verified_user">{getIdentityDisplay(contact) === "Verified" ? "ID verified" : getIdentityDisplay(contact) === "In progress" ? "Checking ID" : "ID not checked"}</Chip></div>
              {/* Two separate facts, as in Add a person (qi1m): how you know them, and which group they're in. */}
              <div className="lf-pp-row"><span>Relationship</span><span className="lf-pp-value">{humanizeContactTerm(contact.relationship) || "Not added"}{!readOnly ? <> · <button type="button" className="lf-pp-link" onClick={() => setManagementView("relationship")} aria-label="Edit relationship">{contact.relationship ? "Change" : "Add"}</button></> : null}</span></div>
              {contact.contact_role ? <div className="lf-pp-row"><span>Type</span><span className="lf-pp-value">{humanizeContactTerm(contact.contact_role)}</span></div> : null}
              <div className="lf-pp-row"><span>Email</span>{contact.email ? <span className="lf-pp-value">{contact.email}</span> : !readOnly ? <button type="button" className="lf-pp-link" onClick={() => setManagementView("edit")}>Add email</button> : <span className="lf-pp-value">Not recorded</span>}</div>
              {contact.phone ? <div className="lf-pp-row"><span>Phone</span><span className="lf-pp-value">{contact.phone}</span></div> : null}
              {/* Send invitation sends; it doesn't open a page with a second Send button (owner, 30 Nov 2026). */}
              {!readOnly && contact.email && contact.invite_status === "not_invited" && !namedOnly ? <div className="lf-pp-row-action"><button type="button" className="lf-pp-secondary" disabled={inviting} onClick={() => void onInvite()}>{inviting ? "Sending…" : "Send invitation"}</button></div> : null}
              {!readOnly && contact.email && ["invite_sent", "failed", "not_delivered", "expired"].includes(contact.invite_status) ? <div className="lf-pp-row-action"><button type="button" className="lf-pp-secondary" onClick={() => setManagementView("invitation")}>Manage invitation</button></div> : null}
              {/* Accepted but forgotten how to get in: a sign-in reminder, not a second invitation (27 Nov 2026). */}
              {!readOnly && contact.linked_user_id ? <SignInReminderButton contactId={contact.id} /> : null}
            </section>
            <PersonLinkedRecords contactId={contact.id} ownerUserId={ownerUserId} fallback={relatedContexts} />
            <PersonVaultAccessCard key={`${contact.id}:${accessRevision}`} contactId={contact.id} name={contact.full_name || "this person"} ownerUserId={ownerUserId} readOnly={readOnly} onManageNow={() => setManagementView("access")} />
            <p className="lf-pp-note"><Icon name="lock" size={16} />Being linked, invited or ID-checked never opens your Vault. Only what you set up here does. <HelpTip tip="access" name={(contact.full_name || "this person").split(" ")[0]} /></p>
            {pendingRequestId ? <section className="lf-person-detail-section" aria-label="Request awaiting decision"><h3>Request awaiting decision</h3><p style={drawerExplanationStyle}>Review this person&apos;s request and what they can see now.</p><Link href={`/people-access?view=requests&request=${encodeURIComponent(pendingRequestId)}`} className="lf-pa-text-action">Review request</Link></section> : null}
            {!readOnly ? <button type="button" className="lf-person-remove-link" onClick={() => setManagementView("remove")}>Remove person</button> : null}
          </>}
        </div>
      </aside>
    </div>
    <div className="lf-pa-access-modal"><Sheet open={managementView === "access"} title={`Record access for ${contact.full_name || "person"}`} onClose={closeAccess}>
      <PersonManagementPanel contact={contact} view="access" ownerUserId={ownerUserId} onInvite={onInvite} inviting={inviting} onBack={closeAccess} onNavigate={setManagementView} onSaved={() => { setAccessRevision((revision) => revision + 1); onSaved(); }} readOnly={readOnly} revokeRequested={revokeRequested} onRevokeRequestedChange={setRevokeRequested} />
    </Sheet></div></>
  );
  return unified ? createPortal(panel, document.body) : panel;
}

function PersonManagementPanel({
  contact,
  view,
  ownerUserId,
  readOnly,
  onInvite,
  inviting,
  onBack,
  onNavigate,
  onSaved,
  revokeRequested = false,
  onRevokeRequestedChange = () => {},
  namedOnly = false,
}: {
  namedOnly?: boolean;
  contact: ContactRow;
  view: "edit" | "relationship" | "invitation" | "access" | "remove";
  ownerUserId: string | null;
  readOnly: boolean;
  onInvite: () => Promise<void>;
  inviting: boolean;
  onBack: () => void;
  onNavigate: (view: "edit" | "relationship" | "invitation" | "access" | "remove") => void;
  onSaved: () => void;
  revokeRequested?: boolean;
  onRevokeRequestedChange?: (requested: boolean) => void;
}) {
  const [name, setName] = useState(contact.full_name);
  const [email, setEmail] = useState(contact.email ?? "");
  const [phone, setPhone] = useState(contact.phone ?? "");
  const [relationship, setRelationship] = useState(contact.relationship ?? "");
  const [role, setRole] = useState(contact.contact_role ?? "friend_or_family");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedAccessKeys, setSavedAccessKeys] = useState<string[] | null>(null);
  const [accessOptions, setAccessOptions] = useState<Array<{ sourceKind: "asset" | "record"; sourceId: string; label: string; sectionKey: string | null; categoryKey: string | null }>>([]);
  const [accessOptionsLoaded, setAccessOptionsLoaded] = useState(false);
  const [selectedAccessKeys, setSelectedAccessKeys] = useState<string[]>([]);
  const [accessGrantId, setAccessGrantId] = useState<string | null>(null);
  const [accessInvitationId, setAccessInvitationId] = useState<string | null>(null);
  const [accessCanConfigure, setAccessCanConfigure] = useState(false);
  const [accessEligibility, setAccessEligibility] = useState<OwnerAccessEligibility | null>(null);
  const [accessPermissionLabel, setAccessPermissionLabel] = useState("View only");
  const [accessSearch, setAccessSearch] = useState("");
  const accessGroups = useMemo(() => {
    const groups = new Map<string, typeof accessOptions>();
    for (const option of accessOptions) {
      if (accessSearch && !option.label.toLowerCase().includes(accessSearch.trim().toLowerCase())) continue;
      const key = option.sectionKey || "other";
      groups.set(key, [...(groups.get(key) ?? []), option]);
    }
    return Array.from(groups.entries());
  }, [accessOptions, accessSearch]);

  useEffect(() => {
    if (view !== "access") return;
    let cancelled = false;
    async function loadAccess() {
      setSavedAccessKeys(null);
      setAccessOptionsLoaded(false);
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
      const ownerId = ownerUserId || user?.id;
      if (!ownerId) {
        if (!cancelled) setStatus("Your session has expired. Please sign in again.");
        return;
      }
      const result = await supabase
        .from("account_access_grants")
        .select("id,invitation_id,linked_user_id,activation_status,permissions_override")
        .eq("owner_user_id", ownerId)
        .eq("contact_id", contact.id)
        .in("activation_status", ["accepted", "pending_verification", "verification_submitted", "verified", "active"]);
      if (cancelled) return;
      if (result.error) {
        setStatus("Access details are not available right now.");
        return;
      }
      const grants = (result.data ?? []) as Array<{ id: string; invitation_id?: string | null; linked_user_id?: string | null; activation_status?: string | null; permissions_override?: Record<string, unknown> | null }>;
      const grant = grants[0] ?? null;
      const permissions = normalizeContactPermissionsOverride(grant?.permissions_override);
      const eligibility = resolveOwnerAccessEligibility({
        invitationStatus: contact.invite_status,
        activationStatus: grant?.activation_status ?? contact.verification_status,
        linkedUserId: grant?.linked_user_id,
        assignedRole: contact.contact_role,
      });
      setAccessGrantId(grant?.id ?? null);
      setAccessInvitationId(grant?.invitation_id ?? contact.linked_context.find((context) => context.source_kind === "invitation")?.source_id ?? null);
      setAccessEligibility(eligibility);
      setAccessPermissionLabel(permissions.read_only === false ? "Can edit" : "View only");
      const savedKeys = [
        ...permissions.asset_ids.map((id) => `asset:${id}`),
        ...permissions.record_ids.map((id) => `record:${id}`),
      ];
      setSavedAccessKeys(savedKeys);
      setSelectedAccessKeys(savedKeys);
      setAccessCanConfigure(eligibility === "eligible" && Boolean(grant?.id));
      if (grant?.linked_user_id) {
        try {
          const resources = await loadPeopleScopeResourcesForOwner(supabase, ownerId);
          if (cancelled) return;
          const allowedSections = new Set(getAccessSectionsForRole(contact.contact_role));
          setAccessOptions(resources
            .map((resource) => ({ ...resource, normalizedSectionKey: normalizeAccessSectionKey(resource.section_key) }))
            .filter((resource) => !resource.normalizedSectionKey || allowedSections.has(resource.normalizedSectionKey))
            .filter((resource) => String(resource.category_key ?? "").trim().toLowerCase() !== "wills")
            .map((resource) => ({
              sourceKind: resource.source_kind,
              sourceId: resource.id,
              label: resource.title || (resource.source_kind === "asset" ? resource.provider_name : resource.summary) || "Unnamed record",
              sectionKey: resource.normalizedSectionKey,
              categoryKey: resource.category_key,
            })));
        } catch {
          setStatus("Record choices are not available right now.");
        }
      }
      if (!cancelled) setAccessOptionsLoaded(true);
    }
    void loadAccess();
    return () => { cancelled = true; };
  }, [contact.id, ownerUserId, view]);

  async function resolveOwner() {
    const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 120 });
    return { user, ownerId: ownerUserId || user?.id || "" };
  }

  async function saveDetails() {
    if (readOnly) return;
    setSaving(true);
    setStatus("");
    const { ownerId } = await resolveOwner();
    if (!ownerId) {
      setStatus("Your session has expired. Please sign in again.");
      setSaving(false);
      return;
    }
    const result = await supabase
      .from("contacts")
      .update({
        full_name: name.trim(),
        email: email.trim() || null,
        phone: phone.trim() || null,
        relationship: relationship.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("owner_user_id", ownerId)
      .eq("id", contact.id);
    setSaving(false);
    if (result.error) {
      setStatus("Could not save these details.");
      return;
    }
    setStatus("Details saved.");
    onSaved();
  }

  async function saveRelationship() {
    if (readOnly) return;
    setSaving(true);
    setStatus("");
    const { ownerId } = await resolveOwner();
    if (!ownerId) {
      setStatus("Your session has expired. Please sign in again.");
      setSaving(false);
      return;
    }
    // Owner, 19 Nov 2026: changing someone's role in People never changes a Will or Power of Attorney. If they're
    // still named as an executor or attorney there, say so and let the owner decide before saving.
    if (role !== contact.contact_role && !/executor|attorney/i.test(role)) {
      const named = await supabase.from("record_links").select("role,record_type")
        .eq("owner_user_id", ownerId).eq("person_id", contact.id).is("removed_at", null);
      const acting = (named.data ?? []).filter((link) => /executor|attorney/i.test(String((link as { role?: string }).role ?? "")));
      if (acting.length) {
        const what = acting.some((link) => /attorney/i.test(String((link as { role?: string }).role ?? ""))) ? "an attorney on your Power of Attorney" : "an executor in your Will";
        const confirmed = await confirmDialog({ title: `${contact.full_name} is still named as ${what}`, body: "Changing their role here doesn’t change that. If they’re no longer acting for you, update the Will or Power of Attorney first.", confirmLabel: "Change role anyway", cancelLabel: "Keep their role" });
        if (!confirmed) { setSaving(false); return; }
      }
    }
    const nextRelationship = relationship.trim() || ROLE_RULES[role as CollaboratorRole]?.label || role;
    const contactUpdate = {
      contact_role: role,
      relationship: nextRelationship,
      updated_at: new Date().toISOString(),
    };
    const result = await supabase
      .from("contacts")
      .update(contactUpdate)
      .eq("owner_user_id", ownerId)
      .eq("id", contact.id);
    if (!result.error) {
      try {
        await updateCanonicalContactProjectionCaches(supabase, {
          ownerUserId: ownerId,
          contact: {
            id: contact.id,
            full_name: contact.full_name,
            email: contact.email,
            relationship: nextRelationship,
            contact_role: role,
          },
        });
        const invitationId = contact.linked_context.find((context) => context.source_kind === "invitation")?.source_id;
        if (invitationId) {
          const assignmentResult = await supabase
            .from("role_assignments")
            .update({ assigned_role: role, updated_at: new Date().toISOString() })
            .eq("owner_user_id", ownerId)
            .eq("invitation_id", invitationId);
          if (assignmentResult.error) throw new Error(assignmentResult.error.message);
        }
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "Could not update this relationship.");
        setSaving(false);
        return;
      }
    }
    setSaving(false);
    setStatus(result.error ? "Could not update this relationship." : "Relationship updated.");
    if (!result.error) onSaved();
  }

  async function updateInvitation(nextStatus: "revoked") {
    if (readOnly || nextStatus !== "revoked") return;
    const invitationId = contact.linked_context.find((context) => context.source_kind === "invitation")?.source_id;
    const { ownerId } = await resolveOwner();
    if (!ownerId || !invitationId) {
      setStatus("This invitation cannot be changed from here.");
      return;
    }
    setSaving(true);
    let failed = false;
    try {
      await cancelWaitingInvitation(supabase, { ownerUserId: ownerId, contactId: contact.id, invitationId, source: "people_drawer" });
    } catch { failed = true; }
    setSaving(false);
    setStatus(failed ? "Could not cancel this invitation." : "Invitation cancelled. The person remains in People I Trust.");
    if (!failed) onSaved();
  }

  async function resendInvitation() {
    if (readOnly) return;
    const invitationId = contact.linked_context.find((context) => context.source_kind === "invitation")?.source_id;
    const { user, ownerId } = await resolveOwner();
    if (!ownerId || !invitationId || !user) {
      setStatus("This invitation cannot be resent from here.");
      return;
    }
    setSaving(true);
    try {
      const sentTo = await resendWaitingInvitation(supabase, {
        ownerUserId: ownerId,
        ownerEmail: user.email,
        invitation: {
          contactId: contact.id,
          invitationId,
          name: contact.full_name,
          email: contact.email ?? "",
          relationship: contact.relationship,
          role: toCollaboratorRole(contact.contact_role),
          activation: toAccessActivationStatus(contact.verification_status),
          lastSentAt: null,
          expiresAt: null,
        },
        origin: typeof window === "undefined" ? null : window.location.origin,
      });
      setStatus(`Invitation request submitted for ${sentTo}.`);
      onSaved();
    } catch {
      setStatus("Could not resend this invitation.");
    } finally {
      setSaving(false);
    }
  }

  async function saveAccess(nextKeys: string[]) {
    if (readOnly || !accessGrantId || !accessCanConfigure) return;
    const { ownerId } = await resolveOwner();
    if (!ownerId) return;
    setSaving(true);
    const allowedSections = Array.from(new Set(nextKeys
      .map((key) => accessOptions.find((option) => `${option.sourceKind}:${option.sourceId}` === key)?.sectionKey)
      .filter((value): value is SectionKey => Boolean(value))));
    // Keep any whole areas already shared (owner, 26 Dec 2026).
    const currentGrant = await supabase.from("account_access_grants").select("permissions_override").eq("owner_user_id", ownerId).eq("id", accessGrantId).maybeSingle();
    const currentPermissions = normalizeContactPermissionsOverride((currentGrant.data?.permissions_override ?? null) as Record<string, unknown> | null);
    const payload = buildScopedPermissionPayload({
      allowedSections,
      assetIds: nextKeys.filter((key) => key.startsWith("asset:")).map((key) => key.slice(6)),
      recordIds: nextKeys.filter((key) => key.startsWith("record:")).map((key) => key.slice(7)),
      editableAssetIds: [],
      editableRecordIds: [],
      ownerNotes: "",
      sharedAreas: currentPermissions.shared_areas,
      suggestInAreas: currentPermissions.suggest_in_areas,
    });
    const grantUpdate = await supabase.from("account_access_grants").update({ permissions_override: payload, updated_at: new Date().toISOString() }).eq("owner_user_id", ownerId).eq("id", accessGrantId);
    if (!grantUpdate.error) {
      if (accessInvitationId) {
      await supabase.from("role_assignments").update({ permissions_override: payload, updated_at: new Date().toISOString() }).eq("owner_user_id", ownerId).eq("invitation_id", accessInvitationId);
      await supabase.from("contact_invitations").update({ permissions_override: payload, updated_at: new Date().toISOString() }).eq("owner_user_id", ownerId).eq("id", accessInvitationId);
      await supabase.from("invitation_events").insert({ owner_user_id: ownerId, invitation_id: accessInvitationId, event_type: nextKeys.length ? "access_updated" : "access_revoked", payload: { source: "people_drawer", scope_count: nextKeys.length } });
      }
      setSelectedAccessKeys(nextKeys);
      setSavedAccessKeys(nextKeys);
      setAccessPermissionLabel("View only");
      setStatus(nextKeys.length ? "Access updated." : "Access removed. The person remains in People I Trust.");
      onRevokeRequestedChange(false);
      onSaved();
    } else if (planLimitReason(grantUpdate.error)) {
      setSelectedAccessKeys(savedAccessKeys ?? []);
      setStatus("Sharing records now needs Premium. Nothing has changed.");
      showPremiumSheet(planLimitReason(grantUpdate.error)!);
    } else {
      setStatus("Could not update access.");
    }
    setSaving(false);
  }

  async function removePerson() {
    if (readOnly) return;
    const { ownerId } = await resolveOwner();
    // One question, not a page and then a question (owner, 30 Nov 2026). Cancel goes straight back.
    if (!ownerId || !(await confirmDialog({ title: `Remove ${contact.full_name || "this person"}?`, body: "They’re removed from People and lose anything you shared with them. A record of past activity is kept.", confirmLabel: "Remove", tone: "danger" }))) { onBack(); return; }
    setSaving(true);
    try {
      await removePeopleContact(supabase, { ownerUserId: ownerId, contactId: contact.id });
      onSaved();
      onBack();
    } catch {
      setStatus("Could not remove this person.");
    } finally {
      setSaving(false);
    }
  }

  const removeAsked = useRef(false);
  useEffect(() => {
    if (view !== "remove" || removeAsked.current) return;
    removeAsked.current = true;
    void removePerson();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const title = view === "edit" ? `Edit ${contact.full_name || "person"}` : view === "relationship" ? `Edit ${contact.full_name || "person"}'s relationship` : view === "invitation" ? `${contact.full_name || "Person"}'s invitation` : view === "access" ? `${contact.full_name || "Person"}'s Vault access` : `Remove ${contact.full_name || "person"}`;

  return (
    <section className="lf-person-management-panel" aria-label={title}>
      {view !== "access" && view !== "remove" ? <><button type="button" className="lf-person-back-button" onClick={onBack}>← Back to {contact.full_name || "person"}</button><h3 style={{ margin: 0, fontSize: 18 }}>{title}</h3></> : null}
      {view === "edit" ? (
        <div className="lf-person-edit-form">
          <label><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label><span>Email</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label><span>Phone</span><input value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
          <button type="button" style={rowPrimaryActionStyle} disabled={saving || !name.trim()} onClick={() => void saveDetails()}>Save changes</button>
        </div>
      ) : null}
      {view === "relationship" ? (
        <div className="lf-person-edit-form">
          <label><span>Role</span><select value={role} onChange={(event) => setRole(event.target.value)}>{RELATIONSHIP_ROLE_GROUPS.map((group) => <optgroup key={group.label} label={group.label}>{group.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>)}</select></label>
          <label><span>Relationship</span><input value={relationship} onChange={(event) => setRelationship(event.target.value)} placeholder="For example, friend or family" /></label>
          <span style={drawerExplanationStyle}>Changing a relationship does not grant Vault access. Sharing records remains a separate owner decision.</span>
          <button type="button" style={rowPrimaryActionStyle} disabled={saving} onClick={() => void saveRelationship()}>Save relationship</button>
        </div>
      ) : null}
      {view === "invitation" ? (
        <div className="lf-person-focused-panel">
          {namedOnly && contact.invite_status === "not_invited" ? <span style={drawerExplanationStyle}>{NAMED_ONLY_EXPLANATION} To give them access now, use Share; to name them for after your death, use After I die.</span> : null}
          <span style={drawerExplanationStyle}>{contact.invite_status === "invite_sent" ? "Status: Awaiting response" : ["failed", "not_delivered"].includes(contact.invite_status) ? "The invitation was not delivered. You can retry using the existing invitation." : contact.invite_status === "expired" ? "The invitation expired. You can send a new request using the existing invitation." : "This person is recorded but has not been invited."}</span>
          {contact.email ? <span style={drawerContactLineStyle}>{contact.email}</span> : <span style={drawerExplanationStyle}>Add an email address in Edit details before sending an invitation.</span>}
          {contact.invite_status === "not_invited" && contact.email && !namedOnly ? <button type="button" style={rowPrimaryActionStyle} disabled={readOnly || inviting} onClick={() => void onInvite()}>{inviting ? "Sending…" : "Send invitation"}</button> : null}
          {(["invite_sent", "failed", "not_delivered", "expired"].includes(contact.invite_status)) ? <button type="button" style={rowPrimaryActionStyle} disabled={saving || !contact.email} onClick={() => void resendInvitation()}>Resend invitation</button> : null}
          {contact.invite_status === "invite_sent" ? <button type="button" style={rowSecondaryActionStyle} disabled={saving} onClick={() => void updateInvitation("revoked")}>Cancel invitation</button> : null}
        </div>
      ) : null}
      {view === "access" ? (
        <div className="lf-person-focused-panel">
          <h4 className="lf-person-access-title">Record permissions</h4>
          {savedAccessKeys === null ? !status && <span style={drawerExplanationStyle}>Checking current access…</span> : <>
            <strong>{savedAccessKeys.length ? `${savedAccessKeys.length} ${savedAccessKeys.length === 1 ? "record" : "records"} selected for sharing` : "No records shared"}</strong>
            <span style={drawerExplanationStyle}>An invitation connects this person to Legacy Fortress. It does not share any Vault records. Identity verification is separate from your record choices.</span>
            {savedAccessKeys.length ? <span style={drawerExplanationStyle}>Current permission: {accessPermissionLabel}. Select a record below to change or revoke it.</span> : null}
            {accessEligibility === "invitation_pending" || accessEligibility === "not_invited" ? <><span style={drawerExplanationStyle}>Record sharing becomes available after the invitation is accepted and the account is linked.</span><Button variant="secondary" onClick={() => onNavigate("invitation")}>Manage invitation</Button></> : null}
            {accessEligibility === "verification_required" || accessEligibility === "link_required" ? <span style={drawerExplanationStyle}>This person must finish linking and meet the required identity level before records become available.</span> : null}
            {accessEligibility === "executor_restricted" ? <span style={drawerExplanationStyle}>Executor status does not unlock your private Vault while you are alive.</span> : null}
            {accessCanConfigure ? <div className="lf-person-access-chooser">
              <h5>Choose individual records</h5>
              <p>Tick records to share. Untick a shared record to revoke it, then save. New records are never shared automatically.</p>
              <span className="lf-person-access-scope-note">New sharing is view only. <InfoTip label="Explain view-only sharing" message="This person can view selected records but cannot change or delete them." /></span>
              <label className="lf-pa-access-search"><Icon name="search" size={18} /><input type="search" aria-label="Search records" value={accessSearch} onChange={(event) => setAccessSearch(event.target.value)} placeholder="Search records" /></label>
              {!accessOptionsLoaded ? <span role="status">Loading eligible records…</span> : accessGroups.length ? accessGroups.map(([sectionKey, options], index) => {
                const groupKeys = options.map((option) => `${option.sourceKind}:${option.sourceId}`);
                const selectedInGroup = groupKeys.filter((key) => selectedAccessKeys.includes(key)).length;
                const allSelected = selectedInGroup === groupKeys.length;
                return <details key={sectionKey} className="lf-person-access-group" open={accessSearch || selectedInGroup > 0 || index === 0 ? true : undefined}>
                  <summary>{accessSectionLabel(sectionKey)} <span className="lf-person-access-count">{selectedInGroup} of {options.length} selected</span><Icon name="expand_more" size={18} /></summary>
                  {options.length > 1 ? <label className="lf-person-access-select-all"><input type="checkbox" ref={(node) => { if (node) node.indeterminate = selectedInGroup > 0 && !allSelected; }} checked={allSelected} disabled={saving} onChange={() => setSelectedAccessKeys((current) => allSelected ? current.filter((key) => !groupKeys.includes(key)) : Array.from(new Set([...current, ...groupKeys])))} />Select all {options.length} current {accessSectionLabel(sectionKey).toLowerCase()} records</label> : null}
                  {options.map((option) => {
                    const key = `${option.sourceKind}:${option.sourceId}`;
                    const selected = selectedAccessKeys.includes(key);
                    return <label key={key} className="lf-person-access-record" data-shared={selected}><input type="checkbox" checked={selected} disabled={saving} onChange={() => setSelectedAccessKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])} /><span>{option.label}</span><small>{selected ? "Shared" : "Not shared"}</small></label>;
                  })}
                </details>;
              }) : <span style={drawerExplanationStyle}>{accessSearch ? "No records match this search." : "There are no eligible records to share."}</span>}
              {accessOptionsLoaded && savedAccessKeys.some((key) => !accessOptions.some((option) => `${option.sourceKind}:${option.sourceId}` === key)) ? <span style={drawerExplanationStyle}>Some previously selected records are unavailable in this editor. Remove all access to revoke every selection.</span> : null}
              <div className="lf-person-access-actions"><span>{selectedAccessKeys.length} {selectedAccessKeys.length === 1 ? "record" : "records"} selected</span><Button variant="secondary" onClick={onBack}>Cancel</Button><Button variant="primary" disabled={saving || !accessOptionsLoaded || !accessOptions.length || (selectedAccessKeys.length === savedAccessKeys.length && selectedAccessKeys.every((key) => savedAccessKeys.includes(key)))} onClick={() => void saveAccess(selectedAccessKeys)}>Save access</Button>{savedAccessKeys.length ? <Button variant="secondary" disabled={saving} onClick={() => onRevokeRequestedChange(true)}>Revoke all</Button> : null}</div>
            </div> : null}
            {revokeRequested && savedAccessKeys.length > 0 ? <div className="lf-pa-revoke-confirmation" role="alertdialog" aria-label="Revoke all record access" aria-modal="false"><strong>Revoke all record access?</strong><p>{contact.full_name || "This person"} will no longer see any selected records. Their contact and invitation remain.</p><div><Button variant="secondary" onClick={() => onRevokeRequestedChange(false)}>Keep access</Button><Button variant="secondary" disabled={saving || !accessCanConfigure} onClick={() => void saveAccess([])}>Confirm revoke</Button></div></div> : null}
          </>}
        </div>
      ) : null}
      {status ? <span role="status" style={drawerExplanationStyle}>{status}</span> : null}
    </section>
  );
}

function getAccessSectionsForRole(value: string | null): SectionKey[] {
  const role = toCollaboratorRole(value);
  return ["dashboard", ...ROLE_RULES[role].allowedSections] as SectionKey[];
}

function normalizeAccessSectionKey(value: string | null): SectionKey | null {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "finances") return "financial";
  if (["dashboard", "profile", "personal", "financial", "legal", "property", "business", "digital", "settings"].includes(normalized)) return normalized as SectionKey;
  return null;
}

function accessSectionLabel(value: string) {
  const labels: Record<string, string> = {
    financial: "Finances",
    legal: "Legal",
    property: "Property",
    business: "Business",
    digital: "Digital",
    personal: "Personal",
    other: "Other eligible records",
  };
  return labels[value] ?? humanizeContactTerm(value);
}

function formatContextLabel(context: ContactRow["linked_context"][number]) {
  return [context.section_key, context.category_key, context.role].filter(Boolean).join(" · ") || "Linked context";
}

function buildContactSearchText(contact: ContactRow) {
  return [
    contact.full_name,
    contact.email,
    contact.phone,
    contact.contact_role,
    contact.relationship,
    contact.source_type,
    ...(contact.linked_context ?? []).flatMap((context) => [
      context.label,
      context.role,
      context.section_key,
      context.category_key,
    ]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function mergeContactsWithInvitations(
  contacts: ContactRow[],
  invitations: Array<{
    id: string;
    contact_id: string | null;
    contact_name: string;
    contact_email: string;
    assigned_role: string;
    invitation_status: string;
    activation_status: string;
    invited_at: string;
    sent_at: string | null;
    linked_context: CanonicalContactContext[];
  }>,
) {
  const mergedById = new Map(contacts.map((contact) => [contact.id, contact]));

  for (const row of invitations) {
    const contactId = String(row.contact_id ?? "").trim();
    const mergedId = contactId || row.id;
    const invitationContext: CanonicalContactContext = {
      source_kind: "invitation",
      source_id: row.id,
      section_key: "dashboard",
      category_key: "contacts",
      label: "Contact invitation",
      role: row.assigned_role || null,
    };
    const linkedContext = mergeLinkedContexts([...(row.linked_context ?? []), invitationContext]);
    const existing = contactId ? mergedById.get(contactId) : null;

    if (existing) {
      mergedById.set(contactId, {
        ...existing,
        full_name: row.contact_name || existing.full_name || "Unnamed contact",
        email: row.contact_email || existing.email,
        // An invitation never changes someone's role (owner, 19 Nov 2026): their own role wins.
        contact_role: existing.contact_role || row.assigned_role,
        invite_status: resolveInvitationProjectionStatus(row, existing.invite_status),
        verification_status: mapInvitationActivationStatus(row.activation_status),
        source_type: existing.source_type === "manual" ? "invitation" : existing.source_type,
        linked_context: mergeLinkedContexts([...normalizeContactContexts(existing.linked_context ?? []), ...linkedContext]),
        updated_at: row.sent_at || row.invited_at || existing.updated_at,
      });
      continue;
    }

    mergedById.set(mergedId, {
      id: mergedId,
      linked_user_id: null,
      full_name: row.contact_name || "Unnamed contact",
      email: row.contact_email || null,
      phone: null,
      contact_role: row.assigned_role || "trusted_contact",
      relationship: null,
      invite_status: resolveInvitationProjectionStatus(row, "not_invited"),
      verification_status: mapInvitationActivationStatus(row.activation_status),
      source_type: "invitation",
      linked_context: linkedContext,
      validation_overrides: {},
      updated_at: row.sent_at || row.invited_at,
    });
  }

  return Array.from(mergedById.values());
}

function resolveInvitationProjectionStatus(
  row: { invitation_status: string; sent_at: string | null; activation_status: string },
  fallback: ContactRow["invite_status"],
): ContactRow["invite_status"] {
  const invitationStatus = String(row.invitation_status ?? "").trim().toLowerCase();
  const activationStatus = String(row.activation_status ?? "").trim().toLowerCase();
  if (["revoked", "rejected"].includes(invitationStatus) || ["revoked", "rejected"].includes(activationStatus)) return "revoked";
  if (invitationStatus === "accepted" || ["accepted", "pending_verification", "verification_submitted", "verified", "active"].includes(activationStatus)) return "accepted";
  if (["failed", "delivery_failed", "not_delivered"].includes(invitationStatus)) return "not_delivered";
  if (invitationStatus === "expired") return "expired";
  if (row.sent_at || ["pending", "sent"].includes(invitationStatus) || ["invited", "pending_verification"].includes(activationStatus)) return "invite_sent";
  return fallback;
}

function mergeLinkedContexts(contexts: CanonicalContactContext[]) {
  const merged = new Map<string, CanonicalContactContext>();
  for (const context of contexts) {
    const key = [
      context.source_kind,
      context.source_id,
      context.section_key ?? "",
      context.category_key ?? "",
      context.role ?? "",
    ].join(":");
    merged.set(key, context);
  }
  return Array.from(merged.values());
}

function normalizeContactContexts(contexts: ContactRow["linked_context"]): CanonicalContactContext[] {
  return (contexts ?? []).filter((context): context is CanonicalContactContext => {
    return (context.source_kind === "asset" || context.source_kind === "record" || context.source_kind === "invitation")
      && Boolean(String(context.source_id ?? "").trim());
  });
}

function mapInvitationActivationStatus(value: string): CanonicalContactVerificationStatus {
  if (value === "active" || value === "verified" || value === "accepted" || value === "invited") return value;
  if (value === "revoked" || value === "rejected") return value;
  if (value === "pending_verification" || value === "verification_submitted") return value;
  return "invited";
}

function describeLinkedDocumentContext(context: ContactRow["linked_context"][number]) {
  const categoryKey = String(context.category_key ?? "").trim().toLowerCase();
  const sectionKey = String(context.section_key ?? "").trim().toLowerCase();

  if (categoryKey === "identity-documents") return "Identity";
  if (categoryKey === "power-of-attorney") return "Power of attorney";
  if (categoryKey === "trusts") return "Trust";
  if (categoryKey === "wills") return "Will";
  if (sectionKey === "finances") return "Finance";
  if (sectionKey === "property") return "Property";
  if (sectionKey === "business") return "Business";
  if (sectionKey === "cars_transport") return "Vehicle";
  if (sectionKey === "personal") return "Personal";
  if (sectionKey === "legal") return "Legal";
  return "Document";
}

function getLinkedDocumentIcon(context: ContactRow["linked_context"][number]) {
  const categoryKey = String(context.category_key ?? "").trim().toLowerCase();
  const sectionKey = String(context.section_key ?? "").trim().toLowerCase();

  if (categoryKey === "identity-documents") return "badge";
  if (categoryKey === "power-of-attorney") return "gavel";
  if (categoryKey === "trusts") return "description";
  if (categoryKey === "wills") return "article";
  if (sectionKey === "finances") return "account_balance";
  if (sectionKey === "property") return "home";
  if (sectionKey === "business") return "storefront";
  if (sectionKey === "cars_transport") return "directions_car";
  if (sectionKey === "personal") return "folder_shared";
  return "description";
}

function summarizeGroupRows(rows: ContactRow[], validationSourceText: Record<string, string>) {
  const readyCount = rows.filter((contact) => getInviteState(contact).label === "Ready to invite").length;
  const sentCount = rows.filter((contact) => getInviteState(contact).label === "Invite sent").length;
  const pendingCount = rows.filter((contact) => getInviteState(contact).label === "Awaiting acceptance").length;
  const linkedCount = rows.filter((contact) => getAssociationState(contact, validationSourceText).tone === "success").length;
  const warningCount = rows.filter((contact) => getAssociationState(contact, validationSourceText).tone === "warning").length;

  return {
    warningCount,
    statusSummary: [
      readyCount ? `${readyCount} ready to invite` : "",
      sentCount ? `${sentCount} invite sent` : "",
      pendingCount ? `${pendingCount} awaiting acceptance` : "",
      linkedCount ? `${linkedCount} linked` : "",
      warningCount ? `${warningCount} action required` : "",
    ].filter(Boolean).join(" · "),
  };
}

function getInviteState(contact: ContactRow) {
  const base = resolveContactStatusBadge({
    email: contact.email,
    inviteStatus: contact.invite_status,
    verificationStatus: contact.verification_status,
  });

  if (base.label === "Ready to send") return { label: "Ready to invite", tone: "neutral" as const };
  if (base.label === "Sent") return { label: "Invite sent", tone: "neutral" as const };
  if (base.label === "Pending") return { label: "Awaiting acceptance", tone: "warning" as const };
  if (base.label === "Accepted") return { label: "Invite accepted", tone: "success" as const };
  return base;
}

function getAssociationState(contact: ContactRow, validationSourceText: Record<string, string>) {
  const contexts = contact.linked_context ?? [];
  if (contexts.length === 0) {
    return { label: "Missing association", tone: "warning" as const };
  }

  const hasValidationWarning = contexts.some((context) => {
    if (context.source_kind !== "asset" && context.source_kind !== "record") return false;
    const validationKey = buildContactLinkValidationKey({
      source_kind: context.source_kind,
      source_id: String(context.source_id ?? ""),
    });
    const manuallyConfirmed = contact.validation_overrides?.[validationKey]?.manually_confirmed === true;
    return evaluateContactLinkValidation({
      contactName: contact.full_name,
      sourceText: [
        validationSourceText[validationKey],
        context.label,
        context.role,
      ].filter(Boolean).join(" "),
      manuallyConfirmed,
    }).state === "warning";
  });

  if (hasValidationWarning) {
    return { label: "Action required", tone: "warning" as const };
  }

  if (contexts.length === 1) {
    return { label: "Related record", tone: "success" as const };
  }

  return { label: `${contexts.length} related records`, tone: "success" as const };
}

/** One relationship, then a role only when it means something ("Wife · Executor"), not "Spouse Partner · Friend or family". */
const GENERIC_ROLES = new Set(["friend_or_family", "trusted_contact", "contact", "other", ""]);
function formatContactRoleLine(contact: ContactRow) {
  const relationship = humanizeContactTerm(contact.relationship);
  const roleKey = String(contact.contact_role ?? "").trim().toLowerCase();
  const role = GENERIC_ROLES.has(roleKey) ? "" : humanizeContactTerm(contact.contact_role);
  return [relationship || humanizeContactTerm(contact.contact_role), role && role !== relationship ? role : ""].filter(Boolean).join(" · ") || "Relationship not set";
}

function getRelationshipDocumentLabel(contact: ContactRow) {
  const context = (contact.linked_context ?? []).find((item) => {
    const category = String(item.category_key ?? "").trim().toLowerCase();
    return category === "wills" || category === "will";
  });
  if (!context) return "";
  return context.label || describeLinkedDocumentContext(context);
}

function humanizeContactTerm(value: string | null | undefined) {
  const key = String(value ?? "").trim().toLowerCase();
  const labels: Record<string, string> = {
    friend_or_family: "Friend or family",
    trusted_contact: "Trusted contact",
    spouse_partner: "Spouse or partner",
    spouse: "Spouse",
    partner: "Partner",
    next_of_kin: "Next of kin",
    executor: "Executor",
    attorney: "Attorney",
    beneficiary: "Beneficiary",
    financial_adviser: "Financial adviser",
    solicitor: "Solicitor",
    professional_support: "Professional support",
  };
  return labels[key] || (key ? key.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) : "");
}

function formatContactSupportLine(contact: ContactRow) {
  return [contact.email || "No email", contact.phone || "No phone"].join(" · ");
}

function getPrimaryActionLabel(contact: ContactRow) {
  const inviteState = getInviteState(contact).label;
  if (inviteState === "Ready to invite") return "Send invite";
  if (inviteState === "Awaiting acceptance") return "Resend invite";
  if ((contact.linked_context?.length ?? 0) === 0) return "Link records";
  return "Edit access";
}

function getPrimaryActionIcon(contact: ContactRow) {
  const inviteState = getInviteState(contact).label;
  if (inviteState === "Ready to invite") return "send";
  if (inviteState === "Awaiting acceptance") return "forward_to_inbox";
  if ((contact.linked_context?.length ?? 0) === 0) return "link";
  return "edit";
}

/** "Add your solicitor" links from an area's Who to contact card (15 Dec 2026) start the form with that role. */
function presetRoleFromLink(value: string | null): CollaboratorRole | null {
  return value && ["executor", "lawyer", "accountant", "financial_advisor", "professional_advisor"].includes(value) ? value as CollaboratorRole : null;
}

function getAddContactPreset(groupKey: string): { role: CollaboratorRole; sections: SectionKey[] } {
  if (groupKey === "executors") {
    return { role: "executor", sections: [] };
  }
  if (groupKey === "advisors") {
    return { role: "professional_advisor", sections: ["financial", "legal", "property", "business"] };
  }
  if (groupKey === "beneficiaries" || groupKey === "family") {
    return { role: "friend_or_family", sections: ["profile", "personal", "legal"] };
  }
  return { role: "friend_or_family", sections: ["profile", "personal"] };
}

function NextOfKinContactForm({
  draft,
  saving,
  onChange,
  onSave,
}: {
  draft: { fullName: string; relationship: string; email: string; phone: string };
  saving: boolean;
  onChange: (draft: { fullName: string; relationship: string; email: string; phone: string }) => void;
  onSave: () => void;
}) {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="lf-content-grid">
        <label style={contactFormFieldStyle}>
          <span style={contactFormLabelStyle}>Full name *</span>
          <input
            style={contactFormInputStyle}
            value={draft.fullName}
            onChange={(event) => onChange({ ...draft, fullName: event.target.value })}
            placeholder="e.g. Jane Yardley"
          />
        </label>
        <label style={contactFormFieldStyle}>
          <span style={contactFormLabelStyle}>Relationship *</span>
          <select
            style={contactFormInputStyle}
            value={draft.relationship}
            onChange={(event) => onChange({ ...draft, relationship: event.target.value })}
          >
            <option value="">Select relationship</option>
            <option value="spouse">Spouse / partner</option>
            <option value="child">Child</option>
            <option value="parent">Parent</option>
            <option value="sibling">Sibling</option>
            <option value="family">Other family</option>
            <option value="friend">Trusted friend</option>
          </select>
        </label>
        <label style={contactFormFieldStyle}>
          <span style={contactFormLabelStyle}>Email</span>
          <input
            style={contactFormInputStyle}
            value={draft.email}
            onChange={(event) => onChange({ ...draft, email: event.target.value })}
            placeholder="name@example.com"
            type="email"
          />
        </label>
        <label style={contactFormFieldStyle}>
          <span style={contactFormLabelStyle}>Phone</span>
          <input
            style={contactFormInputStyle}
            value={draft.phone}
            onChange={(event) => onChange({ ...draft, phone: event.target.value })}
            placeholder="+44..."
          />
        </label>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button
          type="button"
          style={primaryMenuActionStyle}
          onClick={onSave}
          disabled={saving || !draft.fullName.trim() || !draft.relationship.trim()}
        >
          <Icon name="person_add" size={16} />
          {saving ? "Saving..." : "Save Next of Kin"}
        </button>
        <span style={{ color: "var(--lf-text-secondary)", fontSize: 13 }}>
          Access is granted only through a separate invitation or permission change.
        </span>
      </div>
    </div>
  );
}

function StatusPill({ label, tone }: { label: string; tone: "neutral" | "success" | "warning" | "danger" }) {
  const iconName = tone === "success" ? "verified" : tone === "warning" ? "warning" : tone === "danger" ? "error" : "info";

  return (
    <span style={tone === "success" ? positivePillStyle : tone === "warning" ? warningPillStyle : tone === "danger" ? dangerPillStyle : neutralPillStyle}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
        <Icon name={iconName} size={14} />
        {label}
      </span>
    </span>
  );
}

const panelStyle: CSSProperties = {
  border: "1px solid var(--lf-border)",
  borderRadius: 16,
  background: "var(--lf-surface-card)",
  padding: 14,
  display: "grid",
  gap: 12,
};

const alertPanelStyle: CSSProperties = {
  border: "1px solid #fcd34d",
  borderRadius: 16,
  background: "var(--lf-status-pending-bg)",
  padding: 14,
  display: "grid",
  gap: 10,
};

const addContactPanelStyle: CSSProperties = {
  border: "1px solid var(--lf-border)",
  borderRadius: 16,
  background: "#f8fbff",
  padding: 14,
  display: "grid",
  gap: 12,
};

const primaryMenuActionStyle: CSSProperties = {
  border: "1px solid var(--lf-primary-bg)",
  borderRadius: 999,
  background: "var(--lf-primary-bg)",
  color: "var(--lf-primary-text)",
  padding: "10px 14px",
  minHeight: 44,
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 7,
};

const addPersonActionStyle: CSSProperties = {
  border: 0,
  background: "var(--lf-surface-page)",
  color: "var(--lf-link)",
  borderRadius: 8,
  padding: "8px 11px",
  minHeight: 40,
  fontSize: 13,
};

const emptyGroupStyle: CSSProperties = {
  border: "1px dashed var(--lf-border-input)",
  borderRadius: 12,
  background: "var(--lf-surface-page)",
  padding: 12,
  display: "flex",
  justifyContent: "space-between",
  gap: 10,
  alignItems: "center",
  flexWrap: "wrap",
};

const groupHeaderButtonStyle: CSSProperties = {
  border: "none",
  background: "transparent",
  padding: 0,
  display: "grid",
  gridTemplateColumns: "1fr auto",
  gap: 12,
  alignItems: "center",
  cursor: "pointer",
};

const groupCountStyle: CSSProperties = {
  borderRadius: 999,
  padding: "3px 8px",
  fontSize: 13,
  fontWeight: 700,
  background: "var(--lf-surface-subtle)",
  color: "var(--lf-text)",
};

const groupWarningStyle: CSSProperties = {
  borderRadius: 999,
  padding: "3px 8px",
  fontSize: 13,
  fontWeight: 700,
  background: "#fef3c7",
  color: "var(--lf-status-pending-text)",
};

const contactRowStyle: CSSProperties = {
  border: "1px solid var(--lf-border)",
  borderRadius: 12,
  background: "var(--lf-surface-page)",
  padding: 10,
  display: "grid",
  gridTemplateColumns: "minmax(0, 1.6fr) auto auto",
  gap: 10,
  alignItems: "center",
};

const selectedContactRowStyle: CSSProperties = {
  ...contactRowStyle,
  borderColor: "var(--lf-focus)",
  boxShadow: "0 0 0 2px rgba(37, 99, 235, 0.12)",
};

const selectedContactStackStyle: CSSProperties = {
  display: "grid",
  gap: 0,
};

const neutralPillStyle: CSSProperties = {
  borderRadius: 999,
  padding: "4px 8px",
  fontSize: 13,
  background: "var(--lf-surface-subtle)",
  color: "var(--lf-text)",
};

const positivePillStyle: CSSProperties = {
  ...neutralPillStyle,
  background: "#dcfce7",
  color: "var(--lf-status-approved-text)",
};

const warningPillStyle: CSSProperties = {
  ...neutralPillStyle,
  background: "#fef3c7",
  color: "var(--lf-status-pending-text)",
};

const dangerPillStyle: CSSProperties = {
  ...neutralPillStyle,
  background: "#fee2e2",
  color: "var(--lf-status-rejected-text)",
};

const moreLinksStyle: CSSProperties = {
  fontSize: 13,
  color: "var(--lf-text-secondary)",
  fontWeight: 600,
};

const linkPillStyle: CSSProperties = {
  border: "1px solid var(--lf-border-input)",
  borderRadius: 999,
  padding: "10px 14px",
  minHeight: 44,
  textDecoration: "none",
  color: "var(--lf-text)",
  fontSize: 13,
  display: "inline-flex",
  alignItems: "center",
};

const contactTitleLinkStyle: CSSProperties = {
  fontWeight: 700,
  color: "var(--lf-text)",
  textDecoration: "none",
};

const rowActionsStyle: CSSProperties = {
  display: "flex",
  gap: 6,
  alignItems: "center",
  flexWrap: "wrap",
  justifyContent: "flex-end",
};

const rowPrimaryActionStyle: CSSProperties = {
  border: "1px solid var(--lf-border-input)",
  background: "var(--lf-surface-card)",
  color: "var(--lf-text)",
  borderRadius: 999,
  padding: "7px 10px",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

const rowSecondaryActionStyle: CSSProperties = {
  ...rowPrimaryActionStyle,
  background: "var(--lf-surface-page)",
  fontWeight: 600,
};

const rowTertiaryActionStyle: CSSProperties = {
  ...rowPrimaryActionStyle,
  background: "transparent",
  borderStyle: "dashed",
  fontWeight: 600,
};

const selectedAdminStyle: CSSProperties = {
  border: "1px solid var(--lf-border)",
  borderTop: "none",
  borderRadius: "0 0 14px 14px",
  background: "#f8fbff",
  padding: 12,
  display: "grid",
  gap: 12,
  marginTop: -2,
  marginInline: 10,
};

const selectedActionSummaryStyle: CSSProperties = {
  display: "flex",
  gap: 8,
  flexWrap: "wrap",
  alignItems: "center",
};

const selectedActionChipStyle: CSSProperties = {
  borderRadius: 999,
  border: "1px solid #dbeafe",
  background: "var(--lf-surface-card)",
  color: "var(--lf-text)",
  padding: "5px 9px",
  fontSize: 13,
  fontWeight: 600,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

const personSummaryStyle: CSSProperties = {
  display: "grid",
  gap: 10,
  border: "1px solid var(--lf-border)",
  borderRadius: 10,
  background: "var(--lf-surface-card)",
  padding: 14,
};

const personSummaryLabelStyle: CSSProperties = {
  color: "var(--lf-link)",
  fontSize: 13,
  fontWeight: 800,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
};

const simpleGroupHeadingStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  marginBottom: 8,
};

const contactSummaryRowStyle: CSSProperties = {
  position: "relative",
  display: "grid",
  gridTemplateColumns: "minmax(150px, 0.9fr) minmax(180px, 1fr) minmax(190px, 1.3fr) auto",
  gap: 14,
  alignItems: "center",
  border: "1px solid var(--lf-border)",
  borderRadius: 12,
  background: "var(--lf-surface-card)",
  padding: "12px 14px",
};

const contactSummaryButtonStyle: CSSProperties = {
  minWidth: 0,
  border: 0,
  background: "transparent",
  padding: 0,
  cursor: "pointer",
  display: "grid",
  gap: 3,
  textAlign: "left",
};

const contactSummaryNameStyle: CSSProperties = {
  color: "var(--lf-text)",
  fontSize: 15,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const contactSummaryRelationshipStyle: CSSProperties = {
  color: "var(--lf-text-secondary)",
  fontSize: 13,
};

const contactSummaryStatusStyle: CSSProperties = {
  color: "var(--lf-text-secondary)",
  fontSize: 13,
  fontWeight: 650,
};

const contactNextActionStyle: CSSProperties = {
  color: "var(--lf-link)",
  fontSize: 13,
  fontWeight: 700,
  whiteSpace: "nowrap",
};

const emptyPeopleStyle: CSSProperties = {
  display: "grid",
  gap: 8,
  justifyItems: "start",
  border: "1px dashed #d7cec7",
  borderRadius: 12,
  padding: 20,
  color: "var(--lf-text-secondary)",
};

const drawerContactLineStyle: CSSProperties = {
  color: "var(--lf-text-secondary)",
  fontSize: 14,
};

const drawerExplanationStyle: CSSProperties = {
  margin: 0,
  color: "var(--lf-text-secondary)",
  fontSize: 13,
  lineHeight: 1.55,
};

const drawerRelatedItemStyle: CSSProperties = {
  color: "var(--lf-text)",
  fontSize: 14,
};

const linkedDocumentWrapStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 6,
  alignItems: "center",
};

const linkedDocumentIconButtonStyle: CSSProperties = {
  border: "1px solid var(--lf-border-input)",
  background: "var(--lf-surface-card)",
  color: "var(--lf-text)",
  borderRadius: 999,
  padding: "4px 8px",
  fontSize: 13,
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  cursor: "pointer",
};

const unavailableLinkedDocumentStyle: CSSProperties = {
  ...linkedDocumentIconButtonStyle,
  background: "var(--lf-surface-page)",
  color: "var(--lf-text-secondary)",
  cursor: "not-allowed",
  borderStyle: "dashed",
};

const linkedDocumentIconLabelStyle: CSSProperties = {
  lineHeight: 1,
};

const contactSearchFieldStyle: CSSProperties = {
  display: "grid",
  gap: 5,
  minWidth: 260,
};

const contactSearchLabelStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  color: "var(--lf-text-secondary)",
  fontSize: 13,
  fontWeight: 700,
};

const contactSearchInputStyle: CSSProperties = {
  border: "1px solid var(--lf-border-input)",
  borderRadius: 10,
  padding: "9px 10px",
  fontSize: 14,
  minWidth: 0,
};

const contactFormFieldStyle: CSSProperties = {
  display: "grid",
  gap: 6,
  minWidth: 0,
};

const contactFormLabelStyle: CSSProperties = {
  color: "var(--lf-text-secondary)",
  fontSize: 13,
  fontWeight: 800,
};

const contactFormInputStyle: CSSProperties = {
  border: "1px solid var(--lf-border-input)",
  borderRadius: 10,
  padding: "10px 11px",
  minHeight: 44,
  fontSize: 14,
  minWidth: 0,
};


/**
 * "Send sign-in reminder" (owner, 27 Nov 2026): for someone who accepted and has since forgotten how to get in.
 * The email names no one and goes to the address they sign in with; one a day per person.
 */
function SignInReminderButton({ contactId }: { contactId: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [message, setMessage] = useState("");
  const send = async () => {
    setState("sending");
    setMessage("");
    try {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      const response = await fetch("/api/people/sign-in-reminder", {
        method: "POST",
        headers: { Authorization: `Bearer ${token ?? ""}`, "Content-Type": "application/json" },
        body: JSON.stringify({ contactId }),
      });
      const json = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !json?.ok) throw new Error(json?.error || "We couldn't send the reminder. Please try again later.");
      setState("sent");
      setMessage("Reminder sent. It tells them how to sign in and how to reset their password.");
    } catch (caught) {
      setState("idle");
      setMessage(caught instanceof Error ? caught.message : "We couldn't send the reminder. Please try again later.");
    }
  };
  return (
    <div className="lf-pp-row-action lf-sign-in-reminder">
      <button type="button" className="lf-pp-secondary" disabled={state !== "idle"} onClick={() => void send()}>
        <Icon name="mark_email_unread" size={18} />{state === "sending" ? "Sending…" : state === "sent" ? "Reminder sent" : "Send sign-in reminder"}
      </button>
      {message ? <p role="status">{message}</p> : <p>For someone who has forgotten how to sign in. Not a new invitation.</p>}
    </div>
  );
}
