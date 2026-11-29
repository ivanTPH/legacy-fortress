-- Deleting a record or a file that people were linked from (owner approval required: Ivan, 29 Nov 2026).
--
-- Problem: people added from a document keep a reference to that file, and the database refused to delete the file
-- while that reference existed. Deleting a will (which deletes its files) therefore failed outright.
--
-- 1. When a source file or its suggestion is deleted, the link keeps the person and their role and only loses the
--    pointer to the file ("added from a document that has since been deleted"). Referential action SET NULL,
--    and the link checks accept exactly that change and nothing else.
-- 2. Moving a record to Recently deleted first ends any roles still linked to it, as an ordinary audited owner
--    update. The app asks the owner, person by person, to give each one a new role or remove it, before this runs.
--
-- No table is created or dropped. No row-level security policy, grant or SECURITY setting changes: both functions
-- stay SECURITY INVOKER and nothing grants access.

-- 1a. Source references clear instead of blocking.
ALTER TABLE public.record_links DROP CONSTRAINT IF EXISTS record_links_source_attachment_id_fkey;
ALTER TABLE public.record_links ADD CONSTRAINT record_links_source_attachment_id_fkey
  FOREIGN KEY (source_attachment_id) REFERENCES public.attachments(id) ON DELETE SET NULL;
ALTER TABLE public.record_links DROP CONSTRAINT IF EXISTS record_links_source_document_id_fkey;
ALTER TABLE public.record_links ADD CONSTRAINT record_links_source_document_id_fkey
  FOREIGN KEY (source_document_id) REFERENCES public.documents(id) ON DELETE SET NULL;
ALTER TABLE public.record_links DROP CONSTRAINT IF EXISTS record_links_suggestion_id_fkey;
ALTER TABLE public.record_links ADD CONSTRAINT record_links_suggestion_id_fkey
  FOREIGN KEY (suggestion_id) REFERENCES public.extraction_suggestions(id) ON DELETE SET NULL;

-- 1b. An extraction link may have lost its source file (both sources and the suggestion cleared).
ALTER TABLE public.record_links DROP CONSTRAINT IF EXISTS record_links_provenance_check;
ALTER TABLE public.record_links ADD CONSTRAINT record_links_provenance_check CHECK (
  (source = 'manual' AND manual_origin IS NOT NULL AND source_document_id IS NULL AND source_attachment_id IS NULL
    AND source_page IS NULL AND suggestion_id IS NULL)
  OR (source = 'extraction' AND manual_origin IS NULL AND source_page IS NOT NULL AND suggestion_id IS NOT NULL
    AND ((source_document_id IS NOT NULL AND source_attachment_id IS NULL) OR (source_document_id IS NULL AND source_attachment_id IS NOT NULL)))
  OR (source = 'extraction' AND manual_origin IS NULL AND source_page IS NOT NULL
    AND NOT (source_document_id IS NOT NULL AND source_attachment_id IS NOT NULL)
    AND (suggestion_id IS NULL OR (source_document_id IS NULL AND source_attachment_id IS NULL)))
);

-- 1c. Link checks: same rules as before, plus the source-cleared update above.
CREATE OR REPLACE FUNCTION lf_linked_people_private.validate_record_link()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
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

-- 2. Recently deleted: end roles still linked to the record, then bin it as before.
CREATE OR REPLACE FUNCTION public.lf_bin_record(p_record_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_record public.records; v_bin_id uuid;
BEGIN
  SELECT * INTO v_record FROM public.records r WHERE r.id = p_record_id AND r.owner_user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'RECORD_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  -- People still linked to this record lose that role (the owner chose to move or remove each one before deleting).
  -- This is the same owner update as removing a link by hand: audited, and the person stays in People with any
  -- access they have.
  UPDATE public.record_links l SET removed_at = timezone('utc', now())
   WHERE l.owner_user_id = auth.uid() AND l.record_type = 'record' AND l.record_id = v_record.id AND l.removed_at IS NULL;
  INSERT INTO public.deleted_items (owner_user_id, item_id, title, section_key, category_key, record_row, attachment_rows, contact_rows)
  VALUES (
    v_record.owner_user_id, v_record.id, left(COALESCE(NULLIF(v_record.title, ''), v_record.provider_name), 200),
    v_record.section_key, v_record.category_key, to_jsonb(v_record),
    COALESCE((SELECT jsonb_agg(to_jsonb(a)) FROM public.attachments a WHERE a.record_id = v_record.id AND a.owner_user_id = v_record.owner_user_id), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(c)) FROM public.record_contacts c WHERE c.record_id = v_record.id AND c.owner_user_id = v_record.owner_user_id), '[]'::jsonb))
  RETURNING id INTO v_bin_id;
  DELETE FROM public.records r WHERE r.id = v_record.id AND r.owner_user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'RECORD_NOT_DELETED' USING ERRCODE = '42501'; END IF;
  RETURN v_bin_id;
END;
$$;
