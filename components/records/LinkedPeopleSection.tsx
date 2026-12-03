"use client";

import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState } from "react";
import Icon from "../ui/Icon";
import { Sheet } from "../ui/V3Primitives";
import { buildContactsWorkspaceHref } from "../../lib/contacts/contactRouting";
import type { PeopleContactEntity } from "../../lib/contacts/contactRepository";
import { linkedPeopleV2Available, saveRecordLinkedPersonAtomic, undoRecordLinkRemoval, reopenLinkedPersonSuggestion, savePersonPrivateDetails, LinkedPersonRecoveryError, changeRecordLinkedPersonRole, linkedPeopleConfig, linkedPersonFormIssues, loadRecordLinkedPeople, loadRecordLinkedPeopleHistory, normalizeLinkedPersonEmail, normalizeLinkedPersonPhone, saveRecordLinkedPerson, searchLinkedPeopleContacts, sendRecordLinkedPersonInvitation, unlinkRecordLinkedPerson, type LinkedPerson, type LinkedPersonHistoryEvent, type LinkedRecordAccessState, type LinkedRecordType } from "../../lib/linkedPeople/recordLinkedPeople";
import { DOCUMENT_EXTRACTION_EVENT, type DocumentExtractionEventDetail } from "../../lib/documents/extraction/client";
import { loadLinkedPersonSuggestions, reviewLinkedPersonSuggestion, type LinkedPersonSuggestion } from "../../lib/linkedPeople/suggestions";
import { supabase } from "../../lib/supabaseClient";
import { matchOwnerContact } from "../../lib/documents/extraction/personMatching";
import { NAMED_ONLY_EXPLANATION, mayReceiveLink } from "../../lib/contacts/peopleGroups";
import { COPYABLE_RECORD_CATEGORIES, isJointRole, loadOffersForAsset, offerJointCopy, withdrawJointCopy, type JointCopyOffer } from "../../lib/jointCopies/client";

export default function LinkedPeopleSection({ ownerUserId, recordId, recordType, recordTitle, sectionKey, categoryKey, canManage, autoOpen = false, onAutoOpened, onPeopleChanged, client = supabase }: {
  ownerUserId: string;
  recordId: string;
  recordType: LinkedRecordType;
  recordTitle?: string;
  sectionKey: string;
  categoryKey: string;
  canManage: boolean;
  autoOpen?: boolean;
  onAutoOpened?: () => void;
  /** Who is named here now, so the record's summary line can match (owner, 29 Nov 2026). */
  onPeopleChanged?: (people: Array<{ name: string; role: string }>) => void;
  client?: SupabaseClient;
}) {
  const config = linkedPeopleConfig(sectionKey, categoryKey);
  const formId = useId();
  const [links, setLinks] = useState<LinkedPerson[]>([]);
  const [contacts, setContacts] = useState<PeopleContactEntity[]>([]);
  const [accessByPerson, setAccessByPerson] = useState<Record<string, LinkedRecordAccessState>>({});
  const [documentTitles, setDocumentTitles] = useState<Record<string, string>>({});
  const [otherRecordCounts, setOtherRecordCounts] = useState<Record<string, number>>({});
  const [toldMessage, setToldMessage] = useState("");
  const [inviteSentTo, setInviteSentTo] = useState<{ name: string; email: string; accepted: boolean } | null>(null);
  const [mode, setMode] = useState<"closed" | "choose" | "existing" | "new" | "saved" | "inviteSent" | "viewContact" | "reviewSuggestion" | "editRole" | "confirmUnlink" | "discard">("closed");
  const [discardReturnMode, setDiscardReturnMode] = useState<"existing" | "new">("new");
  const [online, setOnline] = useState(true);
  const dialogRef = useRef<HTMLDivElement>(null);
  const validationRef = useRef<HTMLDivElement>(null);
  const autoOpenHandledRef = useRef(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<() => void>(() => {});
  const [managedLinkId, setManagedLinkId] = useState("");
  const [rowActionLinkId, setRowActionLinkId] = useState("");
  const rowActionTriggerRef = useRef<HTMLElement | null>(null);
  const [history, setHistory] = useState<LinkedPersonHistoryEvent[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [suggestions, setSuggestions] = useState<LinkedPersonSuggestion[]>([]);
  const [suggestionId, setSuggestionId] = useState("");
  const [suggestionChoice, setSuggestionChoice] = useState<"" | "existing" | "new">("");
  const [suggestionError, setSuggestionError] = useState("");
  const [personId, setPersonId] = useState("");
  const [savedPersonId, setSavedPersonId] = useState("");
  const [recoveryPersonId, setRecoveryPersonId] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [relationship, setRelationship] = useState("");
  const [role, setRole] = useState(config?.defaultRole ?? "");
  // Each step starts at its top, so a confirmation is never left below the fold on a phone.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.scrollTop = 0;
    dialog.querySelectorAll<HTMLElement>("*").forEach((node) => { if (node.scrollTop) node.scrollTop = 0; });
  }, [mode]);
  const [otherRole, setOtherRole] = useState("");
  const [address, setAddress] = useState("");
  const [personNotes, setPersonNotes] = useState("");
  const [v2, setV2] = useState(false);
  const requestIdRef = useRef("");
  const [undo, setUndo] = useState<{ linkId: string; name: string; fromDocument: boolean } | null>(null);
  const [undoExpired, setUndoExpired] = useState(false);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const recordLabel = recordTitle?.trim() || "this record";

  useEffect(() => {
    let current = true;
    loadRecordLinkedPeople(client, ownerUserId, recordType, recordId)
      .then((data) => { if (current) { setLinks(data.links); setContacts(data.contacts); setAccessByPerson(data.accessByPerson); setDocumentTitles(data.documentTitles); setOtherRecordCounts(data.otherRecordCounts); setError(""); } })
      .catch(() => { if (current) setError("Linked people are unavailable. Please try again."); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [client, ownerUserId, recordType, recordId]);
  useEffect(() => {
    if (!onPeopleChanged) return;
    onPeopleChanged(links.map((link) => ({
      name: String(contacts.find((contact) => contact.id === link.person_id)?.full_name ?? "").trim(),
      role: link.role === "Other" ? String(link.role_other_text ?? "Other") : link.role,
    })).filter((person) => person.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- report only when the people change
  }, [links, contacts]);

  useEffect(() => {
    if (!autoOpen || !canManage || loading || autoOpenHandledRef.current) return;
    autoOpenHandledRef.current = true;
    setMode("choose");
    onAutoOpened?.();
  }, [autoOpen, canManage, loading, onAutoOpened]);

  useEffect(() => {
    let current = true;
    void linkedPeopleV2Available(client).then((available) => { if (current) setV2(available); }).catch(() => undefined);
    return () => { current = false; };
  }, [client]);
  useEffect(() => () => { if (undoTimerRef.current) clearTimeout(undoTimerRef.current); }, []);
  const [suggestionsVersion, setSuggestionsVersion] = useState(0);
  useEffect(() => {
    if (!canManage) return;
    let current = true;
    loadLinkedPersonSuggestions(client, ownerUserId, recordId, recordType)
      .then((rows) => { if (current) setSuggestions(rows); })
      .catch(() => { if (current) setSuggestionError("Document suggestions are unavailable."); });
    return () => { current = false; };
  }, [client, ownerUserId, recordId, recordType, canManage, suggestionsVersion]);

  // Reload when a document on this record has just been read.
  useEffect(() => {
    const onExtraction = (event: Event) => {
      const detail = (event as CustomEvent<DocumentExtractionEventDetail>).detail;
      if (detail?.recordId === recordId && detail.status === "done" && (detail.result?.peopleSuggested ?? 0) > 0) setSuggestionsVersion((value) => value + 1);
    };
    window.addEventListener(DOCUMENT_EXTRACTION_EVENT, onExtraction);
    return () => window.removeEventListener(DOCUMENT_EXTRACTION_EVENT, onExtraction);
  }, [recordId]);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => { window.removeEventListener("online", updateOnline); window.removeEventListener("offline", updateOnline); };
  }, []);

  const saved = contacts.find((contact) => contact.id === savedPersonId);
  // Only executors, advisers, attorneys and people with access get a link; anyone only named here doesn't
  // (owner, 30 Nov 2026: their executor tells them).
  const savedLinkRole = links.find((item) => item.person_id === savedPersonId);
  const savedMayGetLink = saved ? mayReceiveLink({
    contact_role: (saved as { contact_role?: string | null }).contact_role ?? null,
    relationship: saved.relationship ?? null,
    linked_context: savedLinkRole ? [{ role: savedLinkRole.role === "Other" ? savedLinkRole.role_other_text : savedLinkRole.role }] : [],
  }, { sharedRecordCount: 0, isAttorney: false, isNominee: false }) : false;
  const activeIds = new Set(links.map((link) => link.person_id));
  const availableContacts = contacts.filter((contact) => !activeIds.has(contact.id));
  const addAction = links.length ? (config?.action ?? "Add person").replace(/^Add person$/, "Add another person") : (config?.action ?? "Add person").replace("another ", "");
  const matchingContacts = searchLinkedPeopleContacts(contacts, activeIds, contactSearch);
  const duplicateEmailContact = mode === "new" && email.trim()
    ? contacts.find((contact) => contact.email?.toLowerCase() === email.trim().toLowerCase())
    : null;
  const enteredName = name.trim().toLocaleLowerCase();
  const possibleNameMatch = mode === "new" && enteredName.length >= 3
    ? contacts.find((contact) => contact.full_name.trim().toLocaleLowerCase() === enteredName && contact.id !== duplicateEmailContact?.id)
    : null;
  // A suggestion saved before the person existed (or reopened later) is matched again against today's People.
  const reviewSuggestions = suggestions.map((item) => {
    if (item.match_kind !== "none" || !contacts.length) return item;
    const match = matchOwnerContact(item.extracted_name, contacts);
    return match.personId ? { ...item, match_person_id: match.personId, match_kind: match.kind } : item;
  });
  const selectedSuggestion = reviewSuggestions.find((item) => item.id === suggestionId);
  const managedLink = links.find((link) => link.id === managedLinkId);
  const managedContact = contacts.find((contact) => contact.id === managedLink?.person_id);
  const rowActionLink = links.find((link) => link.id === rowActionLinkId);
  const rowActionContact = contacts.find((contact) => contact.id === rowActionLink?.person_id);
  const validationIssues = mode === "existing" || mode === "new" || mode === "editRole" ? linkedPersonFormIssues({
    mode, personId, recoveryPersonId, name, email, phone, role, roleOtherText: otherRole,
    duplicateEmail: Boolean(duplicateEmailContact), online, recordLabel,
  }) : [];
  const saveBlocker = validationIssues[0]?.message ?? "";
  const showValidationIssues = Boolean(error && error === saveBlocker && validationIssues.length);
  const issueFor = (field: typeof validationIssues[number]["field"]) => showValidationIssues ? validationIssues.find((issue) => issue.field === field)?.message : undefined;

  const requestClose = () => {
    if (busy) return;
    if (mode === "discard") { setMode(discardReturnMode); return; }
    if (mode === "viewContact") { setMode("saved"); return; }
    if (mode === "saved") { resetForm(); return; }
    if ((mode === "new" || mode === "existing") && (name.trim() || email.trim() || phone.trim() || relationship.trim() || otherRole.trim())) {
      setDiscardReturnMode(mode); setMode("discard"); return;
    }
    resetForm();
  };

  const resetForm = () => {
    setMode("closed"); setPersonId(""); setName(""); setEmail(""); setPhone("");
    setRelationship(""); setRole(config?.defaultRole ?? ""); setOtherRole(""); setError(""); setAddress(""); setPersonNotes(""); requestIdRef.current = "";
    setContactSearch(""); setRecoveryPersonId(""); setSavedPersonId("");
    setSuggestionId(""); setSuggestionChoice("");
    setManagedLinkId("");
    setToldMessage("");
  };
  const beginAnotherPerson = () => {
    resetForm();
    setNotice("");
    setMode("choose");
  };
  useEffect(() => { closeRef.current = requestClose; });
  useEffect(() => {
    if (mode === "closed") { returnFocusRef.current?.focus(); return; }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLElement>("button, input, a, select")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])'));
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener("keydown", onKeyDown); };
  }, [mode]);

  // Joint assets: send the joint holder a copy of this one record (2 Dec 2026). Bank accounts, property, business.
  const copyable = (recordType === "asset" && ((sectionKey === "finances" && categoryKey === "bank") || sectionKey === "property" || sectionKey === "business"))
    || (recordType === "record" && sectionKey === "finances" && COPYABLE_RECORD_CATEGORIES.includes(String(categoryKey ?? "")));
  const [jointOffers, setJointOffers] = useState<JointCopyOffer[]>([]);
  useEffect(() => {
    if (!copyable || !canManage) return;
    let active = true;
    void loadOffersForAsset(client, ownerUserId, recordId, recordType).then((rows) => { if (active) setJointOffers(rows); });
    return () => { active = false; };
  }, [client, ownerUserId, recordId, copyable, canManage]);
  if (!config) return null;
  const refreshLinks = async () => {
    const data = await loadRecordLinkedPeople(client, ownerUserId, recordType, recordId);
    setLinks(data.links); setContacts(data.contacts); setAccessByPerson(data.accessByPerson); setDocumentTitles(data.documentTitles); setOtherRecordCounts(data.otherRecordCounts);
  };
  const openHistory = async () => {
    if (historyOpen) { setHistoryOpen(false); return; }
    setHistoryOpen(true); setHistoryLoading(true); setHistoryError("");
    try { setHistory(await loadRecordLinkedPeopleHistory(client, { ownerUserId, recordType, recordId })); }
    catch { setHistoryError("Record-link history is unavailable. No history has been inferred."); }
    finally { setHistoryLoading(false); }
  };
  const saveRole = async () => {
    if (!canManage || busy || !managedLinkId || saveBlocker) return;
    setBusy(true); setError("");
    try {
      await changeRecordLinkedPersonRole(client, { ownerUserId, recordType, recordId, linkId: managedLinkId, role, roleOtherText: otherRole });
      await refreshLinks(); setHistoryOpen(false); resetForm();
      setNotice(`Role on this record updated for ${managedContact?.full_name ?? "this person"}. Their People relationship and access were not changed.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update this record role."); }
    finally { setBusy(false); }
  };
  const removeLink = async () => {
    if (!canManage || busy || !managedLinkId) return;
    setBusy(true); setError("");
    try {
      const removed = links.find((link) => link.id === managedLinkId);
      const removedName = managedContact?.full_name ?? "Person";
      await unlinkRecordLinkedPerson(client, { ownerUserId, recordType, recordId, linkId: managedLinkId });
      await refreshLinks(); setHistoryOpen(false); resetForm();
      setNotice(`${removedName} was unlinked from this record. Their contact and any separate access grant were not changed.`);
      if (v2 && removed) {
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        const fromDocument = removed.source === "extraction";
        setUndo({ linkId: removed.id, name: removedName, fromDocument });
        setUndoExpired(false);
        // Undo is offered for 10 seconds (V5.2 asset sequence); review-again stays until the next action.
        undoTimerRef.current = setTimeout(() => { setUndoExpired(true); if (!fromDocument) setUndo(null); }, 10_000);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not unlink this person."); }
    finally { setBusy(false); }
  };
  const undoRemoval = async () => {
    if (!undo || busy) return;
    setBusy(true); setError("");
    try {
      await undoRecordLinkRemoval(client, undo.linkId);
      await refreshLinks();
      setNotice(`${undo.name} is linked to this record again.`);
      setUndo(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Undo is no longer available."); setUndo(null); }
    finally { setBusy(false); }
  };
  const reviewAgain = async () => {
    if (!undo || busy) return;
    setBusy(true); setError("");
    try {
      await reopenLinkedPersonSuggestion(client, undo.linkId);
      setSuggestionsVersion((value) => value + 1);
      setNotice(`${undo.name} is back under “We found in this document” for you to review.`);
      setUndo(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not put this suggestion back for review."); }
    finally { setBusy(false); }
  };
  const openSuggestion = (suggestion: LinkedPersonSuggestion) => {
    const suggestedRole = config.roles.find((item) => item.toLowerCase() === suggestion.extracted_role?.toLowerCase());
    // An exact name match is pre-selected; the owner still confirms before anything is linked.
    const exact = suggestion.match_kind === "exact" && suggestion.match_person_id ? suggestion.match_person_id : "";
    setSuggestionId(suggestion.id); setSuggestionChoice(exact ? "existing" : ""); setPersonId(exact);
    setName(suggestion.extracted_name); setRole(suggestedRole || (suggestion.extracted_role ? "Other" : config.roles[0]));
    setOtherRole(suggestedRole ? "" : suggestion.extracted_role || "");
    setEmail(""); setPhone(""); setError(""); setNotice(""); setMode("reviewSuggestion");
  };
  const decideSuggestion = async (decision: "confirm" | "dismiss", targetSuggestion = selectedSuggestion) => {
    if (!canManage || busy || !targetSuggestion) return;
    setBusy(true); setError("");
    try {
      const result = await reviewLinkedPersonSuggestion(client, {
        ownerUserId, suggestionId: targetSuggestion.id, decision,
        choice: suggestionChoice || undefined, personId, name, role,
        roleOtherText: otherRole, email, phone,
      });
      setSuggestions((current) => current.filter((item) => item.id !== targetSuggestion.id));
      if (decision === "dismiss") {
        resetForm(); setNotice("Suggestion dismissed. No person or relationship was added.");
      } else {
        setSavedPersonId(result.person_id || ""); setMode("saved");
        try {
          const data = await loadRecordLinkedPeople(client, ownerUserId, recordType, recordId);
          setLinks(data.links); setContacts(data.contacts); setAccessByPerson(data.accessByPerson); setDocumentTitles(data.documentTitles); setOtherRecordCounts(data.otherRecordCounts);
        } catch {
          setError("The relationship was saved, but the display could not refresh. Reopen this record before inviting.");
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not review this suggestion.");
    } finally { setBusy(false); }
  };
  const save = async () => {
    if (!canManage || busy) return;
    if (saveBlocker) {
      setError(saveBlocker);
      requestAnimationFrame(() => validationRef.current?.focus());
      return;
    }
    setBusy(true); setError("");
    try {
      if (duplicateEmailContact && !recoveryPersonId) throw new Error(`This email belongs to ${duplicateEmailContact.full_name}. Choose that person from People.`);
      if (mode === "new" && !recoveryPersonId) { normalizeLinkedPersonEmail(email); normalizeLinkedPersonPhone(phone); }
      let result: { personId: string; linkId: string };
      if (v2 && !recoveryPersonId) {
        // One transaction: the person is never left saved without the link. Retries reuse the request id.
        if (!requestIdRef.current) requestIdRef.current = crypto.randomUUID();
        result = await saveRecordLinkedPersonAtomic(client, {
          requestId: requestIdRef.current, recordType, recordId,
          existingPersonId: mode === "existing" ? personId : undefined,
          name, email, phone, relationship, role, roleOtherText: otherRole,
        });
        requestIdRef.current = "";
        if (mode === "new" && (address.trim() || personNotes.trim())) {
          try { await savePersonPrivateDetails(client, { ownerUserId, personId: result.personId, address, notes: personNotes }); }
          catch (detailsError) { setError(detailsError instanceof Error ? detailsError.message : "Address and notes were not saved."); }
        }
      } else {
        result = await saveRecordLinkedPerson(client, {
          ownerUserId, recordId, recordType,
          existingPersonId: mode === "existing" ? personId : undefined,
          recoveryPersonId: recoveryPersonId || undefined,
          name, email, phone, relationship, role, roleOtherText: otherRole,
        });
      }
      setSavedPersonId(result.personId);
      setRecoveryPersonId(""); setNotice("");
      setMode("saved");
      try {
        const data = await loadRecordLinkedPeople(client, ownerUserId, recordType, recordId);
        setLinks(data.links); setContacts(data.contacts); setAccessByPerson(data.accessByPerson); setDocumentTitles(data.documentTitles); setOtherRecordCounts(data.otherRecordCounts);
      } catch {
        setError("The relationship was saved, but its display could not be refreshed. Reopen this record to check it.");
      }
    } catch (cause) {
      if (cause instanceof LinkedPersonRecoveryError) setRecoveryPersonId(cause.personId);
      setError(cause instanceof Error ? cause.message : "Could not save this person.");
    } finally { setBusy(false); }
  };
  const sendInvitation = async () => {
    if (!canManage || busy || !savedPersonId) return;
    setBusy(true); setError("");
    try {
      const result = await sendRecordLinkedPersonInvitation(client, {
        ownerUserId, recordId, recordType, personId: savedPersonId,
        origin: window.location.origin,
        resend: Boolean(saved && saved.invite_status !== "not_invited"),
      });
      try {
        const data = await loadRecordLinkedPeople(client, ownerUserId, recordType, recordId);
        setLinks(data.links); setContacts(data.contacts); setAccessByPerson(data.accessByPerson); setDocumentTitles(data.documentTitles); setOtherRecordCounts(data.otherRecordCounts);
      } catch { /* The accepted request remains authoritative; avoid a second dispatch. */ }
      // Show what happened in the dialog (owner report 2 Nov 2026: a line at the top of the section was missed).
      setInviteSentTo({ name: saved?.full_name ?? "this person", email: saved?.email ?? "", accepted: result.deliveryState === "auth_request_accepted" });
      setMode("inviteSent");
    } catch (cause) {
      setError(`${cause instanceof Error ? cause.message : "Could not confirm the invitation request."} Check People before trying again; the request may already have been accepted.`);
    } finally { setBusy(false); }
  };

  // Owner decision 2 Nov 2026: ask each time; the message carries no record details.
  const tellPerson = async () => {
    const link = links.find((item) => item.person_id === savedPersonId);
    if (!link) return;
    setBusy(true); setError("");
    try {
      const { data } = await client.auth.getSession();
      const response = await fetch("/api/record-links/tell", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: JSON.stringify({ linkId: link.id }) });
      const result = (await response.json().catch(() => ({}))) as { ok?: boolean; told?: boolean; emailed?: boolean };
      if (!response.ok || !result.ok) { setError("We couldn’t send that just now. Try again in a moment."); return; }
      const first = firstNameOf(saved?.full_name ?? "They");
      setToldMessage(result.told ? `${first} has been told${result.emailed ? " by email and in the app" : " in the app"}. No details were shared.` : `${first} hasn’t joined yet, so there’s no one to tell.`);
    } finally { setBusy(false); }
  };

  const closeRowActions = () => setRowActionLinkId("");
  const offerFor = (personId: string) => jointOffers.find((offer) => offer.person_id === personId && (offer.status === "offered" || offer.status === "accepted")) ?? null;
  async function sendCopy(link: LinkedPerson, contact: PeopleContactEntity) {
    setBusy(true); setError(""); setNotice("");
    const result = await offerJointCopy(client, recordId, link.person_id, recordType);
    setBusy(false);
    if (!result.ok) { setError(result.message); return; }
    setNotice(result.joined ? `Copy offered. ${firstNameOf(contact.full_name)} has been told and can add it to their own Vault.` : `Copy offered. Invite ${firstNameOf(contact.full_name)} so they can sign in and add it to their own Vault.`);
    setJointOffers(await loadOffersForAsset(client, ownerUserId, recordId, recordType));
  }
  async function withdrawCopy(offer: JointCopyOffer) {
    setBusy(true); setError("");
    const problem = await withdrawJointCopy(client, offer.id);
    setBusy(false);
    if (problem) { setError(problem); return; }
    setNotice("Offer withdrawn.");
    setJointOffers(await loadOffersForAsset(client, ownerUserId, recordId, recordType));
  }

  const renderRowActions = (link: LinkedPerson, contact: PeopleContactEntity, mobile: boolean) => <>
    <Link href={buildContactsWorkspaceHref(contact.id)} onClick={mobile ? closeRowActions : undefined}>View / Edit contact</Link>
    {canManage ? <>
      <button type="button" disabled={busy || mode !== "closed"} onClick={(event) => { returnFocusRef.current = mobile ? rowActionTriggerRef.current : event.currentTarget; if (mobile) closeRowActions(); setManagedLinkId(link.id); setRole(link.role); setOtherRole(link.role_other_text ?? ""); setNotice(""); setError(""); setMode("editRole"); }}>Change role on this record</button>
      <Link href={buildContactsWorkspaceHref(contact.id, true)} onClick={mobile ? closeRowActions : undefined}>Manage access</Link>
      {copyable && isJointRole(link.role) ? (() => {
        const offer = offerFor(link.person_id);
        if (offer?.status === "accepted") return <span className="lf-linked-people-note">They added a copy to their own Vault</span>;
        if (offer?.status === "offered") return <button type="button" disabled={busy} onClick={() => { if (mobile) closeRowActions(); void withdrawCopy(offer); }}>Withdraw copy offer</button>;
        return <button type="button" disabled={busy || mode !== "closed"} onClick={() => { if (mobile) closeRowActions(); void sendCopy(link, contact); }}>Send them a copy</button>;
      })() : null}
      {contact.email && contact.invite_status !== "accepted" ? <button type="button" disabled={busy || mode !== "closed"} onClick={(event) => { returnFocusRef.current = mobile ? rowActionTriggerRef.current : event.currentTarget; if (mobile) closeRowActions(); setSavedPersonId(contact.id); setError(""); setMode("saved"); }}>{contact.invite_status === "not_invited" ? "Invite to connect" : "Resend invitation"}</button> : null}
      {!contact.email ? <Link href={buildContactsWorkspaceHref(contact.id)} onClick={mobile ? closeRowActions : undefined}>Add email to invite</Link> : null}
      <button type="button" disabled={busy || mode !== "closed"} onClick={(event) => { returnFocusRef.current = mobile ? rowActionTriggerRef.current : event.currentTarget; if (mobile) closeRowActions(); setManagedLinkId(link.id); setNotice(""); setError(""); setMode("confirmUnlink"); }}>Remove from this record</button>
    </> : null}
  </>;

  return <section className="lf-v52-record-people lf-linked-people" aria-label={config.heading}>
    <h2>{config.heading}</h2>
    {notice ? <p className="lf-linked-people-notice" role="status">{notice}</p> : null}
    {undo ? <div className="lf-linked-people-undo" role="group" aria-label="After removing a person">
      {!undoExpired ? <button type="button" disabled={busy} onClick={() => void undoRemoval()}>Undo</button> : null}
      {undo.fromDocument ? <button type="button" disabled={busy} onClick={() => void reviewAgain()}>Review the document suggestion again</button> : null}
    </div> : null}
    {suggestionError ? <p role="status">{suggestionError}</p> : null}
    {loading ? <p role="status">Loading linked people…</p> : links.length === 0 ? <p>{config.heading === "Executors" ? "No executors linked yet. Add them one at a time." : "No people linked yet. Add them one at a time."}</p> :
      <ul className="lf-v52-record-person-list">{links.map((link) => {
        const contact = contacts.find((item) => item.id === link.person_id);
        const displayName = contact?.full_name || "Person unavailable";
        const verified = contact?.verification_status === "verified" || contact?.verification_status === "active";
        const invitationLabel = contact?.invite_status === "accepted" ? "Joined"
          : contact?.invite_status === "invite_sent" ? "Invite sent"
          : contact?.invite_status === "failed" ? "Delivery failed"
          : contact?.invite_status === "not_delivered" ? "Not delivered"
          : contact?.invite_status === "expired" ? "Expired"
          : contact?.invite_status === "revoked" ? "Revoked"
          : contact?.invite_status === "rejected" ? "Declined"
          : "Not invited";
        return <li key={link.id}>
          <span className="lf-v52-record-person-avatar" aria-hidden="true">{displayName.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>
          <div className="lf-v52-record-person-copy">
            {contact ? <Link href={buildContactsWorkspaceHref(contact.id)}>{displayName}</Link> : <strong>{displayName}</strong>}
            {/* V5.2 Vault access › P (va-p1): "Role · Relationship", then status chips, then where it came from. */}
            <small className="lf-linked-people-role">{[link.role === "Other" ? link.role_other_text : link.role, contact?.relationship ? humanRelationship(contact.relationship) : ""].filter(Boolean).join(" · ")}</small>
            <span className="lf-linked-people-states"><span className={`lf-linked-people-chip ${contact?.invite_status === "accepted" ? "is-good" : contact?.invite_status === "failed" || contact?.invite_status === "not_delivered" ? "is-error" : contact?.invite_status === "invite_sent" ? "is-pending" : ""}`}>{contact?.invite_status === "accepted" ? <Icon name="check" size={14} /> : contact?.invite_status === "invite_sent" ? <Icon name="schedule" size={14} /> : null}{invitationLabel}</span>{!contact?.email ? <span className="lf-linked-people-chip">No email</span> : null}{verified ? <span className="lf-linked-people-chip is-good"><Icon name="verified_user" size={14} />ID verified</span> : contact?.verification_status === "pending_verification" || contact?.verification_status === "verification_submitted" ? <span className="lf-linked-people-chip is-pending">Checking ID</span> : null}{accessByPerson[link.person_id] === "explicit" ? <span className="lf-linked-people-chip is-good"><Icon name="visibility" size={14} />Can see this record</span> : null}</span>
            {accessByPerson[link.person_id] === "unavailable" ? <small>Record access status unavailable</small> : null}
            <small className="lf-linked-people-origin"><Icon name={link.source === "extraction" ? "description" : "edit_note"} size={15} />{link.source === "extraction" ? `From ${documentTitles[link.source_document_id || ""] || "document"} · page ${link.source_page} · confirmed by you` : `${link.manual_origin === "people" ? "Added by you from People" : "Added by you"}${link.created_at ? ` · ${shortDate(link.created_at)}` : ""}`}</small>
            {contact ? <details className="lf-linked-people-row-menu"><summary aria-label={`Actions for ${displayName}`}>More actions</summary><span className="lf-linked-people-row-actions">{renderRowActions(link, contact, false)}</span></details> : null}
          </div>
          {contact ? <button type="button" className="lf-linked-people-mobile-actions" aria-label={`Actions for ${displayName}`} aria-haspopup="dialog" onClick={(event) => { rowActionTriggerRef.current = event.currentTarget; setRowActionLinkId(link.id); }}><Icon name="more_vert" size={20} /></button> : null}
        </li>;
      })}</ul>}
    <Sheet open={Boolean(rowActionLink && rowActionContact)} title={`Actions for ${rowActionContact?.full_name ?? "person"}`} onClose={closeRowActions} returnFocusTo={rowActionTriggerRef}>
      {rowActionLink && rowActionContact ? <div className="lf-linked-people-row-actions lf-linked-people-mobile-sheet-actions">{renderRowActions(rowActionLink, rowActionContact, true)}</div> : null}
    </Sheet>
    {canManage ? <div className="lf-linked-people-history">
      <button type="button" className="lf-linked-people-history-toggle" aria-expanded={historyOpen} onClick={() => void openHistory()}>{historyOpen ? "Hide record-link history" : "Show record-link history"}</button>
      {historyOpen ? historyLoading ? <p role="status">Loading history…</p> : historyError ? <p role="status">{historyError}</p> : history.length ? <ol>{history.map((event) => {
        const contact = contacts.find((item) => item.id === event.person_id);
        const action = event.action === "link.created" ? "Linked to record" : event.action === "link.role_changed" ? "Record role changed" : "Unlinked from record";
        return <li key={event.id}><span>{action}{contact ? ` · ${contact.full_name}` : ""}</span><time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time></li>;
      })}</ol> : <p>No recorded link changes yet.</p> : null}
    </div> : null}
    {canManage && suggestions.length ? <div className="lf-linked-people-suggestions">
      <h3>We found in this document</h3>
      <p>Review each saved suggestion against its source. Nothing changes until you confirm.</p>
      <ul>{reviewSuggestions.map((suggestion) => {
        const match = contacts.find((contact) => contact.id === suggestion.match_person_id);
        return <li key={suggestion.id}>
          <strong>{suggestion.extracted_name}</strong>
          <span>{suggestion.extracted_role || "Role needs review"} · {suggestion.document_title} · page {suggestion.page}</span>
          {match ? <span>{suggestion.match_kind === "possible" ? "Possible match" : "Matched in People"}: {match.full_name}. Confirm who this is before linking.</span> : null}
          <div className="lf-linked-people-actions"><button type="button" disabled={busy} onClick={() => openSuggestion(suggestion)}>Review person</button><button type="button" disabled={busy} onClick={() => void decideSuggestion("dismiss", suggestion)}>Not now</button></div>
        </li>;
      })}</ul>
    </div> : null}
    {canManage && mode === "closed" ? <button type="button" className="lf-linked-people-action lf-linked-people-add-row" disabled={loading} onClick={(event) => { returnFocusRef.current = event.currentTarget; setError(""); setNotice(""); setMode("choose"); }}><span className="lf-linked-people-add-icon" aria-hidden="true"><Icon name="add" size={20} /></span>{links.length ? (config.heading === "Executors" ? "Add another executor" : "Add another person") : addAction}</button> : null}
    {canManage && mode !== "closed" ? createPortal(<div className="lf-linked-people-overlay" onClick={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
      <div ref={dialogRef} className={`lf-linked-people-dialog ${["saved", "inviteSent", "viewContact", "confirmUnlink", "discard"].includes(mode) ? "is-offer" : "is-entry"} ${["existing", "new", "reviewSuggestion"].includes(mode) ? "is-full-mobile" : ""}`} role="dialog" aria-modal="true" aria-labelledby={`${formId}-title`}>
        <div className="lf-linked-people-dialog-header"><div className="lf-linked-people-drag-handle" aria-hidden="true" /><h3 id={`${formId}-title`}>{mode === "choose" ? (config.heading === "Executors" ? "Add an executor" : "Add a person") : mode === "existing" ? "Choose a person" : mode === "new" ? (config.heading === "Executors" ? "New executor" : "New person") : mode === "inviteSent" ? "Invitation sent" : mode === "saved" ? `${saved?.full_name ?? "Person"} added` : mode === "viewContact" ? `${saved?.full_name ?? "Person"} in People` : mode === "editRole" ? "Change role on this record" : mode === "confirmUnlink" ? "Remove from this record?" : mode === "discard" ? "Discard these details?" : "Review suggested person"}</h3><button type="button" className="lf-linked-people-dialog-close" onClick={requestClose} aria-label="Close linked people dialog">×</button></div>
        <div className="lf-linked-people-dialog-body">
    {mode === "choose" ? <div className="lf-linked-people-choose"><p>{links.length ? "People already linked remain saved while you add another." : "Choose someone already in your People, or add a new person."}</p><button type="button" disabled={!availableContacts.length} onClick={() => setMode("existing")}><strong>Choose from People</strong><small>{availableContacts.length} available in your Vault</small></button><button type="button" onClick={() => setMode("new")}><strong>Add someone new</strong><small>Name and contact details, if you have them</small></button></div> : null}
    {(mode === "existing" || mode === "new") ? <div className="lf-linked-people-form" id={formId}>
      <h3>{config.heading === "Executors" ? "Add an executor" : "Add a person to this record"}</h3>
      {error ? <div ref={validationRef} tabIndex={-1} className="lf-linked-people-error" role="alert">{showValidationIssues ? <><strong>There {validationIssues.length === 1 ? "is 1 thing" : `are ${validationIssues.length} things`} to fix</strong><ul>{validationIssues.map((issue, index) => <li key={`${issue.field}-${index}`}>{issue.field === "connection" ? issue.message : <button type="button" onClick={() => document.getElementById(`${formId}-${issue.field}`)?.focus()}>{issue.message}</button>}</li>)}</ul></> : error}</div> : null}
      {links.length ? <p>Already saved: {links.map((link) => contacts.find((contact) => contact.id === link.person_id)?.full_name).filter(Boolean).join(", ")}</p> : null}
      <div className="lf-linked-people-choice" role="group" aria-label="Person source">
        <button type="button" aria-pressed={mode === "existing"} onClick={() => { setError(""); setMode("existing"); }} disabled={!availableContacts.length}>Choose from People</button>
        <button type="button" aria-pressed={mode === "new"} onClick={() => { if (mode === "existing" && contactSearch.trim() && !name.trim()) setName(contactSearch.trim()); setError(""); setMode("new"); }}>Add new person</button>
      </div>
      {mode === "existing" ? <>
        <label>Search your People<input id={`${formId}-person`} type="search" value={contactSearch} onChange={(event) => { setContactSearch(event.target.value); setPersonId(""); setError(""); }} aria-invalid={Boolean(issueFor("person"))} aria-describedby={issueFor("person") ? `${formId}-person-error` : undefined} placeholder="Name, email or telephone" />{issueFor("person") ? <small id={`${formId}-person-error`} className="lf-linked-people-field-error">{issueFor("person")}</small> : null}</label>
        <div className="lf-linked-people-picker" role="group" aria-label="Matching people">
          {matchingContacts.map((contact) => <button key={contact.id} type="button" aria-pressed={personId === contact.id} onClick={() => { setPersonId(contact.id); setError(""); if (!role) window.setTimeout(() => document.getElementById(`${formId}-roles`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }}>
            <strong>{contact.full_name}</strong><span>{[contact.relationship, contact.email, contact.phone].filter(Boolean).join(" · ") || "No contact details recorded"}</span><small>{otherRecordCounts[contact.id] ? `Also on ${otherRecordCounts[contact.id]} other ${otherRecordCounts[contact.id] === 1 ? "record" : "records"} · ` : ""}{personId === contact.id ? "Selected" : "Select person"}</small>
          </button>)}
        </div>
        {matchingContacts.length === 0 ? <p>No matching people in your Vault.</p> : null}
      </> : <div className="lf-linked-people-person-fields">
        <h4>About this person</h4>
        <label>Full name<input id={`${formId}-name`} name="lp_full_name" value={name} onChange={(event) => { setName(event.target.value); setError(""); }} autoComplete="off" aria-invalid={showValidationIssues && validationIssues.some((issue) => issue.field === "name")} aria-describedby={showValidationIssues && !name.trim() ? `${formId}-name-error` : undefined} required maxLength={120} />{showValidationIssues && !name.trim() ? <small id={`${formId}-name-error`} className="lf-linked-people-field-error">Enter their full name.</small> : null}</label>
        {possibleNameMatch ? <div className="lf-linked-people-duplicate"><p>Possible match in your People: {possibleNameMatch.full_name}. Check their details before creating someone new.</p><button type="button" onClick={() => { setMode("existing"); setContactSearch(possibleNameMatch.full_name); setPersonId(possibleNameMatch.id); setError(""); }}>Use existing person</button></div> : null}
        <label>Relationship to you (optional)<input value={relationship} onChange={(event) => setRelationship(event.target.value)} maxLength={80} /></label>
        <label>Email (optional to save)<input id={`${formId}-email`} name="lp_email" type="email" inputMode="email" value={email} onChange={(event) => { setEmail(event.target.value); setError(""); }} autoComplete="off" aria-invalid={Boolean(issueFor("email"))} aria-describedby={issueFor("email") ? `${formId}-email-error` : undefined} />{issueFor("email") ? <small id={`${formId}-email-error`} className="lf-linked-people-field-error">{issueFor("email")}</small> : null}</label>
        {duplicateEmailContact ? <div role="alert" className="lf-linked-people-duplicate"><p>This email belongs to {duplicateEmailContact.full_name}.</p>{activeIds.has(duplicateEmailContact.id) ? <Link href={buildContactsWorkspaceHref(duplicateEmailContact.id)}>View linked person</Link> : <button type="button" onClick={() => { setMode("existing"); setContactSearch(duplicateEmailContact.full_name); setPersonId(duplicateEmailContact.id); }}>Use existing person</button>}</div> : null}
        <label>Telephone (optional)<input id={`${formId}-phone`} name="lp_phone" type="tel" inputMode="tel" value={phone} onChange={(event) => { setPhone(event.target.value); setError(""); }} autoComplete="off" aria-invalid={Boolean(issueFor("phone"))} aria-describedby={issueFor("phone") ? `${formId}-phone-error` : undefined} placeholder="07700 900123" />{issueFor("phone") ? <small id={`${formId}-phone-error`} className="lf-linked-people-field-error">{issueFor("phone")}</small> : null}</label>
        {v2 ? <details className="lf-linked-people-more"><summary>Address and notes (optional)</summary>
          <label>Address<textarea name="lp_address" value={address} onChange={(event) => setAddress(event.target.value)} maxLength={300} rows={2} autoComplete="off" /></label>
          <label>Notes for you<textarea name="lp_notes" value={personNotes} onChange={(event) => setPersonNotes(event.target.value)} maxLength={1000} rows={3} /><small>Only you can see these. They are never shown to this person.</small></label>
        </details> : null}
      </div>}
      <fieldset id={`${formId}-roles`} className="lf-linked-people-role-choices"><legend>Their role on {recordLabel}</legend>{showValidationIssues && validationIssues.some((issue) => issue.field === "role") ? <small className="lf-linked-people-field-error">Choose their role on {recordLabel}.</small> : null}{config.roles.map((option, index) => <button key={option} id={index === 0 ? `${formId}-role` : undefined} type="button" aria-pressed={role === option} onClick={() => { setRole(option); setError(""); }}>{option}</button>)}</fieldset>
      {role === "Other" ? <label>Describe role<input id={`${formId}-other`} value={otherRole} onChange={(event) => { setOtherRole(event.target.value); setError(""); }} aria-invalid={Boolean(issueFor("other"))} aria-describedby={issueFor("other") ? `${formId}-other-error` : undefined} required maxLength={60} />{issueFor("other") ? <small id={`${formId}-other-error`} className="lf-linked-people-field-error">{issueFor("other")}</small> : null}</label> : null}
      <p>The People relationship describes how you know them. Their role applies only to this record. Linking does not grant access.</p>
      {recoveryPersonId ? <p role="status">The person is saved in People. Retry the link without creating them again.</p> : null}
      {!online ? <p className="lf-linked-people-offline" role="status">You are offline. Your details remain here; save when your connection returns.</p> : null}
      <div className="lf-linked-people-actions lf-linked-people-sticky-actions"><button type="button" onClick={requestClose}>Cancel</button><button type="button" className="is-primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : recoveryPersonId ? "Retry" : mode === "existing" ? (!personId ? "Choose a person first" : !role ? "Choose their role above" : `Add as ${role === "Other" ? (otherRole || "Other") : role}`) : "Save person"}</button></div>
    </div> : null}
    {canManage && mode === "editRole" && managedLink ? <div className="lf-linked-people-form" role="group" aria-label="Edit record role">
      <h3>Edit {managedContact?.full_name ?? "person"}&apos;s role</h3>
      <p>This changes only the role on this record. Their People relationship, invitation and access remain separate.</p>
      <fieldset className="lf-linked-people-role-choices"><legend>Role on this record</legend>{[...new Set([managedLink.role, ...config.roles])].map((option) => <button key={option} type="button" aria-pressed={role === option} onClick={() => setRole(option)}>{option}</button>)}</fieldset>
      {role === "Other" ? <label>Describe role<input value={otherRole} onChange={(event) => setOtherRole(event.target.value)} maxLength={60} /></label> : null}
      {saveBlocker ? <p role="status">To save: {saveBlocker}</p> : null}
      <div className="lf-linked-people-actions"><button type="button" onClick={resetForm} disabled={busy}>Cancel</button><button type="button" disabled={busy || Boolean(saveBlocker)} onClick={() => void saveRole()}>{busy ? "Saving…" : "Save record role"}</button></div>
    </div> : null}
    {canManage && mode === "confirmUnlink" && managedLink ? <div className="lf-linked-people-form" role="group" aria-label="Confirm unlink">
      <h3>Unlink {managedContact?.full_name ?? "this person"}?</h3>
      <p>Their contact and links to other records remain. Any explicit access grant must be reviewed separately in Manage access.</p>
      {accessByPerson[managedLink.person_id] === "explicit" && managedContact ? <p role="alert">This person still has explicit access to this record. <Link href={buildContactsWorkspaceHref(managedContact.id, true)}>Manage access</Link> separately if you want to stop it.</p> : null}
      <div className="lf-linked-people-actions"><button type="button" onClick={resetForm} disabled={busy}>Cancel</button><button type="button" disabled={busy} onClick={() => void removeLink()}>{busy ? "Unlinking…" : "Unlink from this record"}</button></div>
    </div> : null}
    {canManage && mode === "saved" ? <div className="lf-linked-people-form lf-linked-people-confirm" role="status">
      <span className="lf-linked-people-confirm-icon" aria-hidden="true"><Icon name="check_circle" size={28} /></span>
      <h3>{saved?.full_name ?? "Person"} added as {(() => { const link = links.find((item) => item.person_id === savedPersonId); return link?.role === "Other" ? link.role_other_text || "a linked person" : link?.role || "a linked person"; })()}</h3>
      <p>They’re now listed on {recordLabel}. This doesn’t let them see it.</p>
      {saved?.invite_status === "accepted" ? (toldMessage ? <p role="status"><strong>{toldMessage}</strong></p> : <p><strong>Tell {firstNameOf(saved.full_name)}?</strong> {firstNameOf(saved.full_name)} has joined Legacy Fortress. We can let them know you’ve added them to a record, by email and in the app. The message doesn’t say which record or share anything.</p>)
        : saved?.invite_status === "invite_sent" ? <p><strong>{firstNameOf(saved.full_name)} was invited before</strong> and hasn’t joined yet. You can send the invitation again.</p>
        : !savedMayGetLink ? <p>{NAMED_ONLY_EXPLANATION}</p>
        : saved?.email ? <p><strong>Invite {firstNameOf(saved.full_name)} to join?</strong> The invitation doesn’t mention this document or share anything.</p>
        : <p>Add {firstNameOf(saved?.full_name ?? "their")}’s email if you’d like to invite them later.</p>}
      {/* Joint holder on a bank account, property or business: offer the copy right here (owner, 3 Dec 2026). */}
      {copyable && saved && savedLinkRole && isJointRole(savedLinkRole.role) ? (offerFor(saved.id)
        ? <p role="status"><strong>{offerFor(saved.id)?.status === "accepted" ? `${firstNameOf(saved.full_name)} has added a copy to their own Vault.` : `Copy sent to ${firstNameOf(saved.full_name)}.`}</strong> {saved.invite_status === "accepted" ? "They’ve been told in the app and by email." : "They’ll see it once they’ve joined and checked their ID."}</p>
        : <div className="lf-linked-people-joint-offer"><p><strong>Send {firstNameOf(saved.full_name)} a copy?</strong> They can add {recordLabel} to their own Vault as their own record. Account numbers aren’t copied and nothing else is shared.</p>
          <button type="button" className="is-primary" disabled={busy} onClick={() => { const link = links.find((item) => item.person_id === saved.id); if (link) void sendCopy(link, saved); }}>{busy ? "Sending…" : `Send ${firstNameOf(saved.full_name)} a copy`}</button></div>) : null}
      <div className="lf-linked-people-actions lf-linked-people-confirm-actions">
        {saved && saved.invite_status === "not_invited" && !savedMayGetLink ? <button type="button" className="is-primary" onClick={() => resetForm()}>Done</button>
          // Sends straight away: the text above already says what the invitation does (one ask, 30 Nov 2026).
          : saved?.email && saved.invite_status !== "accepted" ? <button type="button" className="is-primary" disabled={busy} onClick={() => { setError(""); void sendInvitation(); }}>{busy ? "Sending…" : saved.invite_status === "not_invited" ? "Send invitation" : "Resend invitation"}</button>
          : !saved?.email ? <Link className="is-primary" href={buildContactsWorkspaceHref(savedPersonId)}>Add their email</Link>
          : toldMessage ? <button type="button" className="is-primary" onClick={() => { setToldMessage(""); resetForm(); }}>Done</button>
          : <button type="button" className="is-primary" disabled={busy} onClick={() => void tellPerson()}>{busy ? "Telling…" : `Tell ${firstNameOf(saved?.full_name ?? "them")}`}</button>}
        {saved && saved.invite_status === "not_invited" && !savedMayGetLink ? null : saved?.invite_status === "accepted" ? (toldMessage ? null : <button type="button" onClick={() => { resetForm(); setNotice(`${saved?.full_name ?? "Person"} added. They weren’t told.`); }}>Not now</button>) : <button type="button" onClick={() => { resetForm(); setNotice(`${saved?.full_name ?? "Person"} added. Not invited yet. You can invite them from the ⋮ menu.`); }}>Not now</button>}
      </div>
    </div> : null}
    {canManage && mode === "viewContact" && saved ? <div className="lf-linked-people-form" role="group" aria-label="Contact details">
      <h3>{saved.full_name}</h3>
      <p>Relationship to you: {saved.relationship || "Not recorded"}</p>
      <p>Email: {saved.email || "Not recorded"}</p>
      <p>Telephone: {saved.phone || "Not recorded"}</p>
      <p>Their role on {recordLabel} is stored on this record separately from their People details.</p>
      <div className="lf-linked-people-actions"><button type="button" onClick={() => setMode("saved")}>Back to saved options</button><button type="button" onClick={resetForm}>Return to {recordLabel}</button><Link href={buildContactsWorkspaceHref(saved.id)}>Edit contact in People</Link></div>
    </div> : null}
    {canManage && mode === "inviteSent" && inviteSentTo ? <div className="lf-linked-people-form lf-linked-people-confirm" role="status">
      <span className="lf-linked-people-confirm-icon" aria-hidden="true"><Icon name="mark_email_read" size={28} /></span>
      <h3>Invitation sent to {firstNameOf(inviteSentTo.name)}</h3>
      <p>{inviteSentTo.email ? <>We’ve emailed <strong>{inviteSentTo.email}</strong>. </> : null}It asks them to join Legacy Fortress. It doesn’t mention this document or share anything.</p>
      <p>You’ll see “Invite sent” on their row, and a notification under the bell when they join.</p>
      <div className="lf-linked-people-actions lf-linked-people-confirm-actions"><button type="button" className="is-primary" onClick={() => { setInviteSentTo(null); resetForm(); }}>Done</button></div>
    </div> : null}
    {canManage && mode === "reviewSuggestion" && selectedSuggestion ? <div className="lf-linked-people-form" role="group" aria-label="Review suggested person">
      <h3>Review {selectedSuggestion.extracted_name}</h3>
      <p>Suggested by {selectedSuggestion.document_title} · page {selectedSuggestion.page}. Check the document before confirming; this suggestion has not created a contact or link.</p>
      {selectedSuggestion.match_kind === "possible" && selectedSuggestion.match_person_id ? <div className="lf-linked-people-comparison"><div><small>In the document</small><strong>{selectedSuggestion.extracted_name}</strong><span>{selectedSuggestion.extracted_role || "Role needs review"} · page {selectedSuggestion.page}</span></div><div><small>In your People</small><strong>{contacts.find((contact) => contact.id === selectedSuggestion.match_person_id)?.full_name || "Person unavailable"}</strong><span>{contacts.find((contact) => contact.id === selectedSuggestion.match_person_id)?.relationship || "Relationship not recorded"}</span></div><p>Names are similar but may refer to different people. Choose the correct person before saving.</p></div> : null}
      <div className="lf-linked-people-choice" role="group" aria-label="Match this person">
        <button type="button" aria-pressed={suggestionChoice === "existing"} onClick={() => setSuggestionChoice("existing")}>Choose from People</button>
        <button type="button" aria-pressed={suggestionChoice === "new"} onClick={() => setSuggestionChoice("new")}>Add new person</button>
      </div>
      {suggestionChoice === "existing" ? <><label>Search your People<input type="search" value={contactSearch} onChange={(event) => { setContactSearch(event.target.value); setPersonId(""); }} placeholder="Name, email or telephone" /></label><div className="lf-linked-people-picker" role="group" aria-label="Possible matching people">{matchingContacts.map((contact) => <button key={contact.id} type="button" aria-pressed={personId === contact.id} onClick={() => setPersonId(contact.id)}><strong>{contact.full_name}{contact.id === selectedSuggestion.match_person_id ? " · suggested match" : ""}</strong><span>{[contact.relationship, contact.email, contact.phone].filter(Boolean).join(" · ") || "No contact details recorded"}</span><small>{personId === contact.id ? "Selected" : "Select this person"}</small></button>)}</div></> : null}
      {suggestionChoice === "new" ? <>
        <label>Full name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} /></label>
        <label>Email (optional)<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Telephone (optional)<input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
      </> : null}
      <fieldset className="lf-linked-people-role-choices"><legend>Role on this record</legend>{config.roles.map((option) => <button key={option} type="button" aria-pressed={role === option} onClick={() => setRole(option)}>{option}</button>)}</fieldset>
      {role === "Other" ? <label>Describe role<input value={otherRole} onChange={(event) => setOtherRole(event.target.value)} maxLength={60} /></label> : null}
      <p>Confirming saves the person and relationship together. It does not send an invitation or grant access.</p>
      <div className="lf-linked-people-actions"><button type="button" disabled={busy} onClick={resetForm}>Back</button><button type="button" disabled={busy} onClick={() => void decideSuggestion("dismiss")}>Dismiss suggestion</button><button type="button" disabled={busy || !suggestionChoice || (suggestionChoice === "existing" ? !personId : !name.trim()) || (role === "Other" && !otherRole.trim())} onClick={() => void decideSuggestion("confirm")}>Save person and relationship</button></div>
    </div> : null}
    {mode === "discard" ? <div className="lf-linked-people-form"><p>The people already saved to this record will stay linked.</p><div className="lf-linked-people-actions"><button type="button" onClick={() => setMode(discardReturnMode)}>Keep editing</button><button type="button" onClick={resetForm}>Discard details</button></div></div> : null}
    {error && mode !== "new" && mode !== "existing" ? <p className="lf-linked-people-error" role="alert">{error}</p> : null}
        </div>
      </div>
    </div>, document.body) : null}
  </section>;
}

function shortDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(date);
}

function firstNameOf(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

function humanRelationship(value: string) {
  const text = value.replace(/_/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}
