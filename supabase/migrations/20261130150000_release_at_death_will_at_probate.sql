-- After-death access follows the legal process (owner, 30 Nov 2026, "Yes do this now"; replaces the
-- 30 Oct 2026 decision "always wait for probate").
--
--   Stage 1, death confirmed (no grant of probate needed):
--     * The review team has confirmed the death (estate locked) on a death report that has a death
--       certificate, whoever reported it.
--     * Nominees whose ID is verified can view the records the owner chose, view only, EXCEPT the Will.
--     * Executors named on the Will whose ID is verified can view the Will, view only. In England and Wales
--       the executor is entitled to see the Will on death; nobody else is until the grant of probate.
--   Stage 2, grant of probate accepted (as before: an approved probate case with the grant):
--     * The Will is a public document by then, so nominees whose scope includes it can view it too.
--     * Anyone not released at stage 1 (ID not yet verified, or nominated) is released as before.
--
-- Unchanged: only the review team (server) can release; released access is view only; a person must have
-- joined and passed the ID check; nothing opens while the owner is active; reporting a death never opens
-- anything on its own; the owner's exclusions still apply.

CREATE OR REPLACE FUNCTION public.lf_release_vault_nominations(p_owner_user_id uuid, p_reviewer_user_id uuid, p_probate_case_id uuid)
RETURNS TABLE (released integer, waiting_for_id integer, not_joined integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_state text;
  v_probate boolean := p_probate_case_id IS NOT NULL;
  v_wills jsonb;
  v_person record;
  v_nom public.vault_nominations%ROWTYPE;
  v_has_nom boolean;
  v_linked uuid;
  v_assets jsonb;
  v_records jsonb;
  v_grant public.account_access_grants%ROWTYPE;
  v_override jsonb;
  v_previous jsonb;
  v_released integer := 0;
  v_waiting integer := 0;
  v_not_joined integer := 0;
  v_now timestamptz := timezone('utc', now());
BEGIN
  IF auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Releases are approved by the review team' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE((SELECT w.vault_lifecycle_state FROM public.wallets w
                   WHERE w.owner_user_id = p_owner_user_id AND w.status = 'active'
                   ORDER BY w.updated_at DESC LIMIT 1), 'OWNER_ACTIVE') INTO v_state;
  IF v_state <> 'ESTATE_LOCKED' THEN
    RAISE EXCEPTION 'The death must be verified and the estate locked before release' USING ERRCODE = '22023';
  END IF;
  IF v_probate THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.probate_cases pc
      WHERE pc.id = p_probate_case_id AND pc.owner_user_id = p_owner_user_id AND pc.status = 'approved'
        AND EXISTS (SELECT 1 FROM public.probate_case_evidence e
                    WHERE e.case_id = pc.id AND e.deleted_at IS NULL AND e.evidence_type = 'probate_grant')
    ) THEN
      RAISE EXCEPTION 'Release waits for an approved case with the grant of probate' USING ERRCODE = '22023';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.death_reports d
    WHERE d.owner_user_id = p_owner_user_id AND d.status = 'confirmed'
      AND EXISTS (SELECT 1 FROM public.death_report_evidence e
                  WHERE e.death_report_id = d.id AND e.deleted_at IS NULL AND e.evidence_type = 'death_certificate')
  ) THEN
    RAISE EXCEPTION 'Release on death needs a confirmed death report with a death certificate' USING ERRCODE = '22023';
  END IF;

  -- The owner's Wills (records in Legal > Wills).
  SELECT COALESCE(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb) INTO v_wills FROM public.records r
    WHERE r.owner_user_id = p_owner_user_id AND r.archived_at IS NULL AND r.section_key = 'legal' AND r.category_key = 'wills';

  -- Everyone to consider: nominees (active; at probate also those already released) and executors named on a Will.
  FOR v_person IN
    SELECT p.person_id,
           bool_or(p.is_executor) AS is_executor
    FROM (
      SELECT n.person_id, false AS is_executor FROM public.vault_nominations n
        WHERE n.owner_user_id = p_owner_user_id
          AND (n.status = 'active' OR (v_probate AND n.status = 'released'))
      UNION ALL
      SELECT l.person_id, true FROM public.record_links l
        WHERE l.owner_user_id = p_owner_user_id AND l.removed_at IS NULL AND l.record_type = 'record'
          AND lower(l.role) LIKE '%executor%'
          AND v_wills ? l.record_id::text
    ) p
    GROUP BY p.person_id
    ORDER BY p.person_id
  LOOP
    SELECT c.linked_user_id INTO v_linked FROM public.contacts c WHERE c.id = v_person.person_id AND c.owner_user_id = p_owner_user_id;
    IF v_linked IS NULL OR v_linked = p_owner_user_id THEN v_not_joined := v_not_joined + 1; CONTINUE; END IF;
    IF public.lf_identity_assurance_level(v_linked) < 2 THEN v_waiting := v_waiting + 1; CONTINUE; END IF;

    SELECT * INTO v_nom FROM public.vault_nominations n
      WHERE n.owner_user_id = p_owner_user_id AND n.person_id = v_person.person_id
        AND (n.status = 'active' OR (v_probate AND n.status = 'released'))
      ORDER BY (n.status = 'active') DESC, n.created_at DESC LIMIT 1 FOR UPDATE;
    v_has_nom := FOUND;
    v_assets := '[]'::jsonb; v_records := '[]'::jsonb;

    IF v_has_nom AND v_nom.scope = 'whole_vault' THEN
      SELECT COALESCE(jsonb_agg(a.id::text ORDER BY a.id), '[]'::jsonb) INTO v_assets FROM public.assets a
        WHERE a.owner_user_id = p_owner_user_id AND a.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.vault_nomination_records x
                          WHERE x.nomination_id = v_nom.id AND x.mode = 'exclude' AND x.record_type = 'asset' AND x.record_id = a.id);
      SELECT COALESCE(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb) INTO v_records FROM public.records r
        WHERE r.owner_user_id = p_owner_user_id AND r.archived_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.vault_nomination_records x
                          WHERE x.nomination_id = v_nom.id AND x.mode = 'exclude' AND x.record_type = 'record' AND x.record_id = r.id);
    ELSIF v_has_nom THEN
      SELECT COALESCE(jsonb_agg(a.id::text ORDER BY a.id), '[]'::jsonb) INTO v_assets FROM public.assets a
        JOIN public.vault_nomination_records x ON x.record_id = a.id AND x.record_type = 'asset' AND x.mode = 'include' AND x.nomination_id = v_nom.id
        WHERE a.owner_user_id = p_owner_user_id AND a.deleted_at IS NULL;
      SELECT COALESCE(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb) INTO v_records FROM public.records r
        JOIN public.vault_nomination_records x ON x.record_id = r.id AND x.record_type = 'record' AND x.mode = 'include' AND x.nomination_id = v_nom.id
        WHERE r.owner_user_id = p_owner_user_id AND r.archived_at IS NULL;
    END IF;

    -- Before probate a nominee never sees the Will; an executor named on it does.
    IF NOT v_probate THEN
      SELECT COALESCE(jsonb_agg(value ORDER BY value), '[]'::jsonb) INTO v_records
        FROM jsonb_array_elements_text(v_records) value WHERE NOT (v_wills ? value);
    END IF;
    IF v_person.is_executor THEN
      SELECT COALESCE(jsonb_agg(DISTINCT value), '[]'::jsonb) INTO v_records
        FROM (SELECT jsonb_array_elements_text(v_records) AS value
              UNION SELECT l.record_id::text FROM public.record_links l
                WHERE l.owner_user_id = p_owner_user_id AND l.person_id = v_person.person_id AND l.removed_at IS NULL
                  AND l.record_type = 'record' AND lower(l.role) LIKE '%executor%' AND v_wills ? l.record_id::text) s;
    END IF;

    v_override := jsonb_build_object('scope', 'estate_release', 'nomination_id', CASE WHEN v_has_nom THEN v_nom.id END,
      'stage', CASE WHEN v_probate THEN 'probate' ELSE 'death_confirmed' END,
      'probate_case_id', p_probate_case_id, 'will_held_until_probate', NOT v_probate,
      'executor_of_will', v_person.is_executor,
      'read_only', true, 'no_billing', true, 'no_owner_settings', true, 'released_at', v_now,
      'asset_ids', v_assets, 'record_ids', v_records);

    -- One grant per person: reuse their existing grant for this contact if there is one.
    SELECT * INTO v_grant FROM public.account_access_grants g
      WHERE g.owner_user_id = p_owner_user_id AND g.linked_user_id = v_linked
        AND (g.contact_id = v_person.person_id OR g.assigned_role = 'friend_or_family')
      ORDER BY (g.contact_id = v_person.person_id) DESC NULLS LAST LIMIT 1 FOR UPDATE;
    IF FOUND THEN
      -- Keep what they had before the first release (never wrap an earlier release inside itself).
      v_previous := CASE WHEN v_grant.source = 'estate_release' THEN v_grant.permissions_override -> 'previous_grant'
                         ELSE jsonb_build_object('override', v_grant.permissions_override, 'status', v_grant.activation_status) END;
      UPDATE public.account_access_grants SET
        source = 'estate_release', source_id = CASE WHEN v_has_nom THEN v_nom.id ELSE v_grant.source_id END,
        activation_status = 'active', required_identity_level = 2,
        vault_lifecycle_state = v_state, paused_at = NULL, ends_at = NULL, updated_at = v_now,
        permissions_override = v_override || CASE WHEN v_previous IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('previous_grant', v_previous) END
      WHERE id = v_grant.id;
    ELSE
      INSERT INTO public.account_access_grants (owner_user_id, linked_user_id, contact_id, assigned_role, relationship,
        activation_status, required_identity_level, permissions_override, source, source_id, vault_lifecycle_state, updated_at)
      VALUES (p_owner_user_id, v_linked, v_person.person_id, 'friend_or_family', NULL, 'active', 2, v_override, 'estate_release',
        CASE WHEN v_has_nom THEN v_nom.id END, v_state, v_now);
    END IF;

    IF v_has_nom AND v_nom.status = 'active' THEN
      UPDATE public.vault_nominations SET status = 'released' WHERE id = v_nom.id;
    END IF;
    v_released := v_released + 1;
  END LOOP;

  RETURN QUERY SELECT v_released, v_waiting, v_not_joined;
END;
$$;
REVOKE ALL ON FUNCTION public.lf_release_vault_nominations(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lf_release_vault_nominations(uuid, uuid, uuid) TO service_role;
