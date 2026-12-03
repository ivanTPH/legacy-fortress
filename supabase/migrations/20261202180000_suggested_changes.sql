-- Suggested changes (owner, 30 Nov 2026: an adviser's edits wait for the owner's approval, with a record of everything;
-- approved 2 Dec 2026 "Carry on"). Extends suggested documents (3 Nov 2026) with a second kind: changes to a record's
-- values. Same permission (the owner chooses who may suggest for which record), same approval path, same history.
--
--   * Only a few value fields can be suggested: value, balance, outstanding balance, valuation date, interest rate,
--     renewal date and notes. Never names, account numbers or other sensitive details.
--   * Suggesting never changes anything. Only the owner approves; then the server applies exactly those fields.
--   * Every step is written to the record's history and the proposer is told the outcome.

-- 1. A change suggestion has no file; it carries the proposed values. file_name holds a fixed label so history and
--    notifications read the same as for documents.
ALTER TABLE public.record_suggestions
  ALTER COLUMN mime_type DROP NOT NULL,
  ALTER COLUMN size_bytes DROP NOT NULL,
  ALTER COLUMN storage_path DROP NOT NULL,
  ADD COLUMN proposed_changes jsonb;
ALTER TABLE public.record_suggestions DROP CONSTRAINT IF EXISTS record_suggestions_kind_check;
ALTER TABLE public.record_suggestions ADD CONSTRAINT record_suggestions_kind_check CHECK (kind IN ('document', 'change'));
ALTER TABLE public.record_suggestions ADD CONSTRAINT record_suggestions_shape CHECK (
  (kind = 'document' AND mime_type IS NOT NULL AND size_bytes IS NOT NULL AND storage_path IS NOT NULL AND proposed_changes IS NULL)
  OR (kind = 'change' AND file_name = 'Suggested changes' AND mime_type IS NULL AND size_bytes IS NULL AND storage_path IS NULL
      AND jsonb_typeof(proposed_changes) = 'object' AND proposed_changes <> '{}'::jsonb));

CREATE FUNCTION lf_vault_access_private.suggestable_field(p_key text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT p_key IN ('estimated_value', 'current_balance', 'outstanding_balance', 'valuation_date', 'interest_rate', 'renewal_date', 'notes');
$$;

-- 2. The proposer suggests changes for a record they're allowed to suggest for.
CREATE FUNCTION public.lf_create_change_suggestion(p_asset_id uuid, p_changes jsonb, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_me uuid := auth.uid();
  v_owner uuid := lf_vault_access_private.suggestion_owner(p_asset_id);
  v_id uuid;
  v_title text;
  v_key text;
  v_value jsonb;
BEGIN
  IF v_me IS NULL OR v_owner IS NULL THEN RAISE EXCEPTION 'You can’t suggest changes for this record' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_changes) <> 'object' OR p_changes = '{}'::jsonb THEN RAISE EXCEPTION 'Suggest at least one change'; END IF;
  FOR v_key, v_value IN SELECT key, value FROM jsonb_each(p_changes) LOOP
    IF NOT lf_vault_access_private.suggestable_field(v_key) THEN RAISE EXCEPTION 'That detail can’t be suggested'; END IF;
    IF jsonb_typeof(v_value) <> 'string' OR length(v_value #>> '{}') > 1000 THEN RAISE EXCEPTION 'Each change must be text of up to 1,000 characters'; END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.record_suggestions s WHERE s.proposer_user_id = v_me AND s.owner_user_id = v_owner AND s.status = 'pending') >= 20 THEN
    RAISE EXCEPTION 'Too many suggestions are waiting for a decision';
  END IF;
  SELECT left(COALESCE(NULLIF(btrim(a.title), ''), 'Record'), 160) INTO v_title FROM public.assets a WHERE a.id = p_asset_id;
  INSERT INTO public.record_suggestions (owner_user_id, asset_id, proposer_user_id, proposer_name, record_title, kind, note, file_name, proposed_changes)
  VALUES (v_owner, p_asset_id, v_me, lf_vault_access_private.display_name(v_me), v_title, 'change', NULLIF(left(btrim(p_note), 1000), ''), 'Suggested changes', p_changes)
  RETURNING id INTO v_id;
  PERFORM lf_vault_access_private.write_history(v_owner, p_asset_id, 'asset', 'suggestion_proposed', ARRAY(SELECT jsonb_object_keys(p_changes)), 'Suggested changes');
  PERFORM lf_vault_access_private.notify(v_owner, 'suggestion_pending', v_me, '/actions?review=' || v_id::text);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.lf_create_change_suggestion(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lf_create_change_suggestion(uuid, jsonb, text) TO authenticated;

-- 3. Server only, after the owner approved: apply exactly the suggested fields, then tell the proposer.
CREATE FUNCTION public.lf_apply_change_suggestion(p_suggestion_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_s public.record_suggestions;
  v_changes jsonb;
  v_value numeric;
BEGIN
  SELECT * INTO v_s FROM public.record_suggestions s WHERE s.id = p_suggestion_id FOR UPDATE;
  IF v_s.id IS NULL OR v_s.kind <> 'change' OR v_s.status <> 'approved' THEN RAISE EXCEPTION 'Suggestion is not waiting to be applied'; END IF;
  SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) INTO v_changes
    FROM jsonb_each(v_s.proposed_changes) WHERE lf_vault_access_private.suggestable_field(key);
  v_value := NULLIF(regexp_replace(COALESCE(v_changes ->> 'estimated_value', v_changes ->> 'current_balance', ''), '[^0-9.\-]', '', 'g'), '')::numeric;
  UPDATE public.assets a SET
      metadata_json = COALESCE(a.metadata_json, '{}'::jsonb) || v_changes,
      value_minor = CASE WHEN v_value IS NULL THEN a.value_minor ELSE round(v_value * 100)::bigint END,
      summary = CASE WHEN v_changes ? 'notes' THEN NULLIF(btrim(v_changes ->> 'notes'), '') ELSE a.summary END,
      updated_at = timezone('utc', now())
    WHERE a.id = v_s.asset_id AND a.owner_user_id = v_s.owner_user_id AND a.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'The record is no longer available'; END IF;
  UPDATE public.record_suggestions SET status = 'applied', updated_at = timezone('utc', now()) WHERE id = v_s.id;
  PERFORM lf_vault_access_private.notify(v_s.proposer_user_id, 'suggestion_approved', v_s.owner_user_id, '/suggestions?open=' || v_s.id::text);
END;
$$;
REVOKE ALL ON FUNCTION public.lf_apply_change_suggestion(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lf_apply_change_suggestion(uuid) TO service_role;
