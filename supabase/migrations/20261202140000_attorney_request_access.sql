-- Attorneys ask for access with evidence of need (owner, 30 Nov and 2 Dec 2026: "the attorney can do this and gain
-- access to only records outlined in the attorney document such as finances however they can not edit it";
-- 2 Dec 13:36 approved: Finances by default with categories the owner can leave out, Property only if ticked,
-- the Power of Attorney document itself visible, and every view logged for the owner and the review team).
--
--   * An attorney whose Power of Attorney is "only if I lack capacity" sends a request with evidence (for example
--     a doctor's letter). It goes to the review team. The owner is told at once and can object.
--   * Nothing opens until the review team approves the request; then the attorney sees the areas in the
--     authority, view only. Wills are never included (unchanged).
--   * A lasting or enduring power of attorney recorded as not registered with the Office of the Public Guardian
--     can't be used (it must be registered before use).
--   * What an attorney sees (live, view only, gone the moment the authority ends):
--       - property and financial affairs (and enduring/general/other): every Finances record except categories the
--         owner left out; Property records only if the owner ticked Property; never business, digital, possessions,
--         personal or legal records, and never the Will;
--       - health and welfare: no records at all;
--       - always the Power of Attorney document itself (and only that record from Legal).
--   * Each record an attorney or other linked person opens is logged; the owner can see the log, and so can the
--     review team.
--
-- Requests and evidence are written only by the server (service role). The owner and the attorney can read their
-- own requests; evidence files are seen only by the review team.

-- 1. Requests and their evidence.
CREATE TABLE public.legal_authority_use_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  authority_id uuid NOT NULL REFERENCES public.legal_authorities(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attorney_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  basis text NOT NULL DEFAULT 'lacks_capacity' CHECK (basis IN ('lacks_capacity')),
  statement text NOT NULL CHECK (length(btrim(statement)) BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'declined', 'withdrawn', 'objected')),
  owner_objected_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  review_note text CHECK (review_note IS NULL OR length(review_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT legal_authority_use_requests_objection CHECK ((status = 'objected') = (owner_objected_at IS NOT NULL)),
  CONSTRAINT legal_authority_use_requests_review CHECK ((status IN ('approved', 'declined')) = (reviewed_at IS NOT NULL))
);
CREATE INDEX legal_authority_use_requests_authority_idx ON public.legal_authority_use_requests (authority_id, created_at DESC);
CREATE INDEX legal_authority_use_requests_owner_idx ON public.legal_authority_use_requests (owner_user_id, created_at DESC);
CREATE INDEX legal_authority_use_requests_attorney_idx ON public.legal_authority_use_requests (attorney_user_id, created_at DESC);
-- One open request per authority at a time.
CREATE UNIQUE INDEX legal_authority_use_requests_one_open ON public.legal_authority_use_requests (authority_id) WHERE status = 'submitted';

CREATE TABLE public.legal_authority_use_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.legal_authority_use_requests(id) ON DELETE CASCADE,
  uploaded_by_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_bucket text NOT NULL,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  sha256_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX legal_authority_use_evidence_request_idx ON public.legal_authority_use_evidence (request_id);

ALTER TABLE public.legal_authority_use_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_authority_use_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.legal_authority_use_requests FROM anon, authenticated;
REVOKE ALL ON public.legal_authority_use_evidence FROM anon, authenticated;
GRANT SELECT ON public.legal_authority_use_requests TO authenticated;
CREATE POLICY legal_authority_use_requests_parties_select ON public.legal_authority_use_requests
  FOR SELECT TO authenticated USING (owner_user_id = auth.uid() OR attorney_user_id = auth.uid());
-- No client policies on evidence: only the review team (service role) reads it.

-- 2. Notifications: the owner is told at once; the attorney is told the answer.
ALTER TABLE public.user_notifications DROP CONSTRAINT IF EXISTS user_notifications_kind_check;
ALTER TABLE public.user_notifications ADD CONSTRAINT user_notifications_kind_check CHECK (kind IN (
  'nomination_added', 'nomination_ended', 'release_approved',
  'access_given', 'access_stopped',
  'authority_in_effect', 'authority_ended',
  'authority_confirmed', 'authority_needs_attention', 'authority_rejected',
  'early_access_requested', 'early_access_answered',
  'identity_approved', 'identity_rejected',
  'more_evidence_requested', 'attorney_check_requested',
  'record_link_added',
  'suggestion_pending', 'suggestion_comment', 'suggestion_approved', 'suggestion_rejected',
  'authority_use_requested', 'authority_use_answered'));

CREATE FUNCTION lf_vault_access_private.notify_authority_use_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Shown to the owner with the attorney's name.
    PERFORM lf_vault_access_private.notify(NEW.owner_user_id, 'authority_use_requested', NEW.attorney_user_id, '/authority-requests');
  ELSIF NEW.status IN ('approved', 'declined', 'objected') AND OLD.status IS DISTINCT FROM NEW.status THEN
    PERFORM lf_vault_access_private.notify(NEW.attorney_user_id, 'authority_use_answered', NEW.owner_user_id, '/attorney');
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.notify_authority_use_request() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER legal_authority_use_requests_notify AFTER INSERT OR UPDATE OF status ON public.legal_authority_use_requests
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.notify_authority_use_request();

-- 3. What an authority covers. Finances by default (minus categories the owner left out), Property only if ticked,
--    nothing for health and welfare, plus the record holding the Power of Attorney document.
ALTER TABLE public.legal_authorities ADD COLUMN excluded_categories text[] NOT NULL DEFAULT '{}'::text[]
  CHECK (cardinality(excluded_categories) <= 30);

CREATE FUNCTION lf_vault_access_private.authority_allows(p_type text, p_areas text[], p_excluded text[], p_section text, p_category text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT p_type <> 'lpa_health_welfare' AND (
       (COALESCE(p_section, '') = 'finances' AND 'finances' = ANY(p_areas) AND NOT (COALESCE(p_category, '') = ANY(COALESCE(p_excluded, '{}'::text[]))))
    OR (COALESCE(p_section, '') = 'property' AND 'property' = ANY(p_areas))
  );
$$;

-- The asset or record that holds the Power of Attorney document ('asset'|'record', id).
CREATE FUNCTION lf_vault_access_private.authority_document_parent(p_authority_id uuid)
RETURNS TABLE (kind text, id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT 'asset', d.asset_id FROM public.legal_authorities la JOIN public.documents d ON d.id = la.document_id AND d.owner_user_id = la.owner_user_id
    WHERE la.id = p_authority_id AND la.document_type = 'document' AND d.asset_id IS NOT NULL
  UNION ALL
  SELECT 'record', t.record_id FROM public.legal_authorities la JOIN public.attachments t ON t.id = la.document_id AND t.owner_user_id = la.owner_user_id
    WHERE la.id = p_authority_id AND la.document_type = 'attachment';
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.authority_document_parent(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION lf_vault_access_private.authority_scope(p_authority_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH la AS (SELECT * FROM public.legal_authorities WHERE id = p_authority_id),
  parent AS (SELECT * FROM lf_vault_access_private.authority_document_parent(p_authority_id))
  SELECT jsonb_build_object(
    'asset_ids', COALESCE((SELECT jsonb_agg(DISTINCT x) FROM (
        SELECT a.id::text AS x FROM public.assets a, la WHERE a.owner_user_id = la.owner_user_id AND a.deleted_at IS NULL
          AND lf_vault_access_private.authority_allows(la.authority_type, la.scope_areas, la.excluded_categories, a.section_key, a.category_key)
        UNION SELECT p.id::text FROM parent p WHERE p.kind = 'asset') s), '[]'::jsonb),
    'record_ids', COALESCE((SELECT jsonb_agg(DISTINCT x) FROM (
        SELECT r.id::text AS x FROM public.records r, la WHERE r.owner_user_id = la.owner_user_id AND r.archived_at IS NULL
          AND lf_vault_access_private.authority_allows(la.authority_type, la.scope_areas, la.excluded_categories, r.section_key, r.category_key)
        UNION SELECT p.id::text FROM parent p WHERE p.kind = 'record') s), '[]'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.authority_scope(uuid) FROM PUBLIC, anon, authenticated;

-- Categories left out can only be added to (scope only ever narrows), like the areas.
CREATE FUNCTION lf_vault_access_private.guard_authority_exclusions()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT (NEW.excluded_categories @> OLD.excluded_categories) THEN
    RAISE EXCEPTION 'Categories left out can only be added to' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER legal_authorities_guard_exclusions BEFORE UPDATE OF excluded_categories ON public.legal_authorities
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.guard_authority_exclusions();

-- New or changed records keep active attorney grants in step (replaces the area-based version).
CREATE OR REPLACE FUNCTION lf_vault_access_private.sync_authority_record()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_key text := CASE WHEN TG_TABLE_NAME = 'assets' THEN 'asset_ids' ELSE 'record_ids' END;
  v_kind text := CASE WHEN TG_TABLE_NAME = 'assets' THEN 'asset' ELSE 'record' END;
  v_removed boolean := (to_jsonb(NEW) ->> CASE WHEN TG_TABLE_NAME = 'assets' THEN 'deleted_at' ELSE 'archived_at' END) IS NOT NULL;
  g record;
  v_ids jsonb;
BEGIN
  FOR g IN
    SELECT gr.id, gr.permissions_override, la.id AS authority_id, la.authority_type, la.scope_areas, la.excluded_categories
    FROM public.account_access_grants gr
    JOIN public.legal_authorities la ON la.id = gr.source_id AND la.owner_user_id = gr.owner_user_id
    WHERE gr.source = 'legal_authority' AND gr.owner_user_id = NEW.owner_user_id AND gr.activation_status = 'active'
      AND la.status = 'confirmed' AND la.activated_at IS NOT NULL
  LOOP
    v_ids := COALESCE(g.permissions_override -> v_key, '[]'::jsonb) - NEW.id::text;
    IF NOT v_removed AND (
         lf_vault_access_private.authority_allows(g.authority_type, g.scope_areas, g.excluded_categories, NEW.section_key, NEW.category_key)
      OR EXISTS (SELECT 1 FROM lf_vault_access_private.authority_document_parent(g.authority_id) p WHERE p.kind = v_kind AND p.id = NEW.id)
      OR COALESCE(g.permissions_override -> 'previous_grant' -> 'override' -> v_key, '[]'::jsonb) ? NEW.id::text) THEN
      v_ids := v_ids || to_jsonb(NEW.id::text);
    END IF;
    IF v_ids IS DISTINCT FROM COALESCE(g.permissions_override -> v_key, '[]'::jsonb) THEN
      UPDATE public.account_access_grants SET permissions_override = jsonb_set(permissions_override, ARRAY[v_key], v_ids), updated_at = timezone('utc', now())
        WHERE id = g.id;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

-- Narrowing an active authority (areas or categories) narrows the grant at once.
CREATE FUNCTION lf_vault_access_private.sync_authority_scope_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_scope jsonb;
BEGIN
  IF NEW.status = 'confirmed' AND NEW.activated_at IS NOT NULL
     AND (NEW.scope_areas, NEW.excluded_categories) IS DISTINCT FROM (OLD.scope_areas, OLD.excluded_categories) THEN
    v_scope := lf_vault_access_private.authority_scope(NEW.id);
    UPDATE public.account_access_grants
      SET permissions_override = lf_vault_access_private.merge_previous_ids(permissions_override || jsonb_build_object(
            'asset_ids', v_scope -> 'asset_ids', 'record_ids', v_scope -> 'record_ids')),
          updated_at = timezone('utc', now())
      WHERE source = 'legal_authority' AND source_id = NEW.id AND owner_user_id = NEW.owner_user_id AND activation_status = 'active';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.sync_authority_scope_change() FROM PUBLIC, anon, authenticated;
-- Runs after the existing sync (alphabetical order), so its ids are the final ones.
CREATE TRIGGER legal_authorities_sync_scope_v2 AFTER UPDATE OF scope_areas, excluded_categories ON public.legal_authorities
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.sync_authority_scope_change();

-- 4. Activation follows the authority's own terms.
CREATE OR REPLACE FUNCTION public.lf_activate_legal_authority(p_authority_id uuid, p_reviewer_user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_auth public.legal_authorities%ROWTYPE;
  v_linked uuid;
  v_areas text[];
  v_scope jsonb;
  v_grant uuid;
  v_override jsonb;
  v_existing public.account_access_grants%ROWTYPE;
  v_now timestamptz := timezone('utc', now());
BEGIN
  IF auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Authorities are activated by the review team' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_auth FROM public.legal_authorities WHERE id = p_authority_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authority not found' USING ERRCODE = 'P0002'; END IF;
  IF v_auth.status <> 'confirmed' THEN RAISE EXCEPTION 'Confirm the authority before activating it' USING ERRCODE = '22023'; END IF;
  IF v_auth.activated_at IS NOT NULL THEN RAISE EXCEPTION 'This authority is already active' USING ERRCODE = '22023'; END IF;
  -- A lasting or enduring power of attorney must be registered with the Office of the Public Guardian before use.
  IF v_auth.authority_type IN ('lpa_property_finance', 'lpa_health_welfare', 'enduring_poa') AND v_auth.registered = 'no' THEN
    RAISE EXCEPTION 'This power of attorney must be registered with the Office of the Public Guardian before it can be used' USING ERRCODE = '22023';
  END IF;
  -- "Only if I lack capacity": an approved request with evidence of need, which the owner hasn't objected to.
  IF v_auth.usable_when = 'lacks_capacity_only' AND NOT EXISTS (
    SELECT 1 FROM public.legal_authority_use_requests r
    WHERE r.authority_id = v_auth.id AND r.status = 'approved'
      AND EXISTS (SELECT 1 FROM public.legal_authority_use_evidence e WHERE e.request_id = r.id)
  ) THEN
    RAISE EXCEPTION 'This authority can only be used if the owner lacks capacity: approve the attorney''s request with evidence first' USING ERRCODE = '22023';
  END IF;
  SELECT c.linked_user_id INTO v_linked FROM public.contacts c
    WHERE c.id = v_auth.person_id AND c.owner_user_id = v_auth.owner_user_id;
  IF v_linked IS NULL THEN RAISE EXCEPTION 'The attorney has not joined yet' USING ERRCODE = '22023'; END IF;
  IF v_linked = v_auth.owner_user_id THEN RAISE EXCEPTION 'An owner cannot be their own attorney' USING ERRCODE = '22023'; END IF;
  IF public.lf_identity_assurance_level(v_linked) < 2 THEN
    RAISE EXCEPTION 'The attorney''s ID has not been verified' USING ERRCODE = '22023';
  END IF;
  IF public.lf_vault_lifecycle_state(v_auth.owner_user_id) <> 'OWNER_ACTIVE' THEN
    RAISE EXCEPTION 'A Power of Attorney cannot start after a death has been reported' USING ERRCODE = '22023';
  END IF;
  v_areas := ARRAY(SELECT a FROM unnest(v_auth.scope_areas) a WHERE a IN ('finances', 'property'));
  IF v_auth.authority_type = 'lpa_health_welfare' THEN v_areas := '{}'::text[]; END IF;
  v_scope := lf_vault_access_private.authority_scope(v_auth.id);
  IF jsonb_array_length(v_scope -> 'asset_ids') + jsonb_array_length(v_scope -> 'record_ids') = 0 THEN
    RAISE EXCEPTION 'The authority covers no records and has no document' USING ERRCODE = '22023';
  END IF;

  v_override := jsonb_build_object('scope', 'legal_authority', 'authority_id', v_auth.id, 'areas', to_jsonb(v_areas),
      'allowed_sections', to_jsonb(v_areas || CASE WHEN EXISTS (SELECT 1 FROM lf_vault_access_private.authority_document_parent(v_auth.id)) THEN ARRAY['legal'] ELSE '{}'::text[] END),
      'read_only', true, 'no_billing', true, 'no_owner_settings', true,
      'asset_ids', v_scope -> 'asset_ids', 'record_ids', v_scope -> 'record_ids', 'activated_at', v_now);
  SELECT * INTO v_existing FROM public.account_access_grants
    WHERE owner_user_id = v_auth.owner_user_id AND linked_user_id = v_linked AND assigned_role = 'power_of_attorney'
    FOR UPDATE;
  IF FOUND THEN
    IF v_existing.source = 'legal_authority' AND v_existing.source_id IS DISTINCT FROM v_auth.id
       AND v_existing.activation_status = 'active' THEN
      RAISE EXCEPTION 'This person already has another active authority' USING ERRCODE = '23505';
    END IF;
    IF v_existing.source = 'owner_grant' THEN
      v_override := v_override || jsonb_build_object('previous_grant', jsonb_build_object(
        'override', v_existing.permissions_override, 'status', v_existing.activation_status,
        'required_identity_level', v_existing.required_identity_level));
    ELSIF v_existing.permissions_override ? 'previous_grant' THEN
      v_override := v_override || jsonb_build_object('previous_grant', v_existing.permissions_override -> 'previous_grant');
    END IF;
    UPDATE public.account_access_grants SET activation_status = 'active', required_identity_level = 2,
        permissions_override = lf_vault_access_private.merge_previous_ids(v_override), source = 'legal_authority', source_id = v_auth.id, paused_at = NULL, updated_at = v_now
      WHERE id = v_existing.id RETURNING id INTO v_grant;
  ELSE
    INSERT INTO public.account_access_grants (
      owner_user_id, linked_user_id, contact_id, invitation_id, assigned_role, relationship,
      activation_status, required_identity_level, permissions_override, source, source_id, updated_at)
    VALUES (v_auth.owner_user_id, v_linked, NULL, NULL, 'power_of_attorney', 'Attorney',
      'active', 2, v_override, 'legal_authority', v_auth.id, v_now)
    RETURNING id INTO v_grant;
  END IF;

  UPDATE public.legal_authorities SET activated_at = v_now, activated_by = p_reviewer_user_id WHERE id = v_auth.id;
  INSERT INTO public.legal_authority_reviews (authority_id, owner_user_id, action, message_to_owner, reviewer_user_id)
    VALUES (v_auth.id, v_auth.owner_user_id, 'activated', NULL, p_reviewer_user_id);
  RETURN v_grant;
END;
$$;
REVOKE ALL ON FUNCTION public.lf_activate_legal_authority(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lf_activate_legal_authority(uuid, uuid) TO service_role;

-- 5. Who opened what: every record a linked person (attorney, adviser, nominee after release) opens is logged.
CREATE TABLE public.linked_record_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  viewer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  grant_id uuid REFERENCES public.account_access_grants(id) ON DELETE SET NULL,
  grant_source text,
  record_kind text NOT NULL CHECK (record_kind IN ('asset', 'record')),
  record_id uuid NOT NULL,
  viewed_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX linked_record_views_owner_idx ON public.linked_record_views (owner_user_id, viewed_at DESC);
CREATE INDEX linked_record_views_viewer_idx ON public.linked_record_views (viewer_user_id, viewed_at DESC);
ALTER TABLE public.linked_record_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.linked_record_views FROM anon, authenticated;
GRANT SELECT ON public.linked_record_views TO authenticated;
CREATE POLICY linked_record_views_owner_select ON public.linked_record_views
  FOR SELECT TO authenticated USING (owner_user_id = auth.uid());

-- Called by the viewer's app when they open a record. Logs only a record their active grant actually covers.
CREATE FUNCTION public.lf_log_linked_view(p_owner_user_id uuid, p_kind text, p_record_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_grant public.account_access_grants%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() = p_owner_user_id OR p_kind NOT IN ('asset', 'record') THEN RETURN; END IF;
  SELECT * INTO v_grant FROM public.account_access_grants g
    WHERE g.owner_user_id = p_owner_user_id AND g.linked_user_id = auth.uid() AND g.activation_status = 'active'
      AND COALESCE(g.permissions_override -> (p_kind || '_ids'), '[]'::jsonb) ? p_record_id::text
    ORDER BY g.updated_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  -- One line per record per viewer per 10 minutes, so browsing back and forth doesn't flood the log.
  IF EXISTS (SELECT 1 FROM public.linked_record_views v WHERE v.viewer_user_id = auth.uid() AND v.record_id = p_record_id
             AND v.viewed_at > timezone('utc', now()) - interval '10 minutes') THEN RETURN; END IF;
  INSERT INTO public.linked_record_views (owner_user_id, viewer_user_id, grant_id, grant_source, record_kind, record_id)
    VALUES (p_owner_user_id, auth.uid(), v_grant.id, v_grant.source, p_kind, p_record_id);
END;
$$;
REVOKE ALL ON FUNCTION public.lf_log_linked_view(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lf_log_linked_view(uuid, text, uuid) TO authenticated;
