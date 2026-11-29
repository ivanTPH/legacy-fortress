-- Removing a person from People who was named on records (owner approval required: Ivan, 29 Nov 2026).
--
-- Problem: a person's record roles (record_links) blocked removing the person, even after the roles had ended, so
-- "Remove them from People completely" could never work for anyone ever named on a will, account or policy.
--
-- Change: removing a person also removes their record roles. Their role history stays in the audit log
-- (audit_events), which is unchanged. Links that pointed back to one of those roles ("restored from") just lose
-- that pointer. Powers of attorney and nominations still block removal on purpose (unchanged), and the app asks the
-- owner to end those first.
--
-- No table is created or dropped. No row-level security policy, grant or SECURITY setting changes, and nothing
-- grants access. Removing a person is still only possible for the owner, through the existing People removal.

ALTER TABLE public.record_links DROP CONSTRAINT IF EXISTS record_links_person_id_fkey;
ALTER TABLE public.record_links ADD CONSTRAINT record_links_person_id_fkey
  FOREIGN KEY (person_id) REFERENCES public.contacts(id) ON DELETE CASCADE;
ALTER TABLE public.record_links DROP CONSTRAINT IF EXISTS record_links_restored_from_link_id_fkey;
ALTER TABLE public.record_links ADD CONSTRAINT record_links_restored_from_link_id_fkey
  FOREIGN KEY (restored_from_link_id) REFERENCES public.record_links(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION lf_linked_people_private.validate_record_link()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- The link this one was restored from has gone (its person was removed, 29 Nov 2026): only that pointer clears.
  IF TG_OP = 'UPDATE' AND NEW.restored_from_link_id IS NULL AND OLD.restored_from_link_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.record_links r WHERE r.id = OLD.restored_from_link_id)
     AND (NEW.owner_user_id, NEW.record_id, NEW.record_type, NEW.person_id, NEW.role, NEW.role_other_text,
          NEW.source, NEW.manual_origin, NEW.source_page, NEW.source_document_id, NEW.source_attachment_id,
          NEW.suggestion_id, NEW.created_by, NEW.created_at, NEW.removed_at)
         IS NOT DISTINCT FROM
         (OLD.owner_user_id, OLD.record_id, OLD.record_type, OLD.person_id, OLD.role, OLD.role_other_text,
          OLD.source, OLD.manual_origin, OLD.source_page, OLD.source_document_id, OLD.source_attachment_id,
          OLD.suggestion_id, OLD.created_by, OLD.created_at, OLD.removed_at) THEN
    RETURN NEW;
  END IF;
  -- A link's source file or suggestion was deleted (29 Nov 2026): the database clears that reference and nothing
  -- else. The person and their role stay. Allowed only when every other field is unchanged.
  IF TG_OP = 'UPDATE'
     AND (NEW.source_document_id IS NULL OR NEW.source_document_id IS NOT DISTINCT FROM OLD.source_document_id)
     AND (NEW.source_attachment_id IS NULL OR NEW.source_attachment_id IS NOT DISTINCT FROM OLD.source_attachment_id)
     AND (NEW.suggestion_id IS NULL OR NEW.suggestion_id IS NOT DISTINCT FROM OLD.suggestion_id)
     AND (NEW.source_document_id, NEW.source_attachment_id, NEW.suggestion_id)
         IS DISTINCT FROM (OLD.source_document_id, OLD.source_attachment_id, OLD.suggestion_id)
     AND (NEW.owner_user_id, NEW.record_id, NEW.record_type, NEW.person_id, NEW.role, NEW.role_other_text,
          NEW.source, NEW.manual_origin, NEW.source_page, NEW.created_by, NEW.created_at, NEW.removed_at,
          NEW.restored_from_link_id)
         IS NOT DISTINCT FROM
         (OLD.owner_user_id, OLD.record_id, OLD.record_type, OLD.person_id, OLD.role, OLD.role_other_text,
          OLD.source, OLD.manual_origin, OLD.source_page, OLD.created_by, OLD.created_at, OLD.removed_at,
          OLD.restored_from_link_id)
     -- ...and only because the referenced file or suggestion is really gone (provenance can't be edited by hand).
     AND (NEW.source_document_id IS NOT NULL OR OLD.source_document_id IS NULL
          OR NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.id = OLD.source_document_id))
     AND (NEW.source_attachment_id IS NOT NULL OR OLD.source_attachment_id IS NULL
          OR NOT EXISTS (SELECT 1 FROM public.attachments a WHERE a.id = OLD.source_attachment_id))
     AND (NEW.suggestion_id IS NOT NULL OR OLD.suggestion_id IS NULL
          OR NOT EXISTS (SELECT 1 FROM public.extraction_suggestions s WHERE s.id = OLD.suggestion_id)) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'A new link cannot start removed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.contacts p WHERE p.id = NEW.person_id AND p.owner_user_id = NEW.owner_user_id
  ) OR NEW.created_by <> NEW.owner_user_id THEN
    RAISE EXCEPTION 'Linked person and actor must belong to the owner';
  END IF;
  IF NEW.record_type = 'asset' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.assets a
      WHERE a.id = NEW.record_id AND a.owner_user_id = NEW.owner_user_id AND a.deleted_at IS NULL
    ) THEN RAISE EXCEPTION 'Asset is unavailable to this owner'; END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.records r WHERE r.id = NEW.record_id AND r.owner_user_id = NEW.owner_user_id
  ) THEN
    RAISE EXCEPTION 'Record is unavailable to this owner';
  END IF;
  IF NEW.source = 'extraction' AND NEW.suggestion_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.extraction_suggestions s
    WHERE s.id = NEW.suggestion_id AND s.owner_user_id = NEW.owner_user_id
      AND s.record_type = NEW.record_type AND s.record_id = NEW.record_id
      AND s.document_id IS NOT DISTINCT FROM NEW.source_document_id
      AND s.attachment_id IS NOT DISTINCT FROM NEW.source_attachment_id
      AND s.page = NEW.source_page AND s.status IN ('accepted','edited')
  ) THEN
    RAISE EXCEPTION 'Only an owner-confirmed suggestion can become a link';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.owner_user_id, NEW.record_id, NEW.record_type, NEW.person_id,
        NEW.source, NEW.manual_origin, NEW.source_document_id, NEW.source_attachment_id, NEW.source_page, NEW.suggestion_id,
        NEW.created_by, NEW.created_at)
       IS DISTINCT FROM
       (OLD.owner_user_id, OLD.record_id, OLD.record_type, OLD.person_id,
        OLD.source, OLD.manual_origin, OLD.source_document_id, OLD.source_attachment_id, OLD.source_page, OLD.suggestion_id,
        OLD.created_by, OLD.created_at) THEN
      RAISE EXCEPTION 'Linked person identity and provenance are immutable';
    END IF;
    IF OLD.removed_at IS NOT NULL
       AND (NEW.role, NEW.role_other_text, NEW.removed_at)
           IS DISTINCT FROM (OLD.role, OLD.role_other_text, OLD.removed_at) THEN
      RAISE EXCEPTION 'A removed link cannot be restored or changed';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
