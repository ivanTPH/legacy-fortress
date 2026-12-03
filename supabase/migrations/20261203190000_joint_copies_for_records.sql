-- Joint copies for investments, cards and loans (owner, 3 Dec 2026 "Do all please"). Extends "Send them a copy"
-- (20261203100000) from bank accounts, property and business (assets) to records kept in the records table.
-- Same rules: a person named on the record as a joint holder; they see it once joined and ID-checked; the copy is
-- created by them in their own Vault; no live link; account, card, policy and similar numbers are never copied.

ALTER TABLE public.joint_record_copies
  ALTER COLUMN asset_id DROP NOT NULL,
  ADD COLUMN record_id uuid REFERENCES public.records(id) ON DELETE CASCADE,
  ADD COLUMN copy_record_id uuid REFERENCES public.records(id) ON DELETE SET NULL,
  ADD CONSTRAINT joint_record_copies_one_source CHECK ((asset_id IS NULL) <> (record_id IS NULL));
CREATE UNIQUE INDEX joint_record_copies_one_open_record ON public.joint_record_copies (record_id, person_id) WHERE status = 'offered' AND record_id IS NOT NULL;

-- Keys that could hold an identifying number are never copied.
CREATE FUNCTION lf_vault_access_private.joint_copy_metadata(p_metadata jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(COALESCE(p_metadata, '{}'::jsonb))
  WHERE key !~* '(account|card|policy|member|customer|reference|roll|plan|agreement|loan|mortgage)_?(number|no|num|ref)|sort_?code|iban|swift|bic|\mpin\M|password|cvv|cvc|security|last_?four'
    AND key NOT IN ('visibility', 'asset_category_token', 'asset_category_id', 'category_slug');
$$;

CREATE FUNCTION public.lf_offer_joint_record_copy(p_record_id uuid, p_person_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_me uuid := auth.uid();
  v_record public.records%ROWTYPE;
  v_role text;
  v_linked uuid;
  v_id uuid;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_record FROM public.records r WHERE r.id = p_record_id AND r.owner_user_id = v_me AND r.archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Record not found' USING ERRCODE = '42501'; END IF;
  IF NOT (v_record.section_key = 'finances' AND v_record.category_key IN ('investments', 'cards', 'debts')) THEN
    RAISE EXCEPTION 'This kind of record can’t be copied' USING ERRCODE = '22023';
  END IF;
  SELECT l.role INTO v_role FROM public.record_links l
    WHERE l.owner_user_id = v_me AND l.record_type = 'record' AND l.record_id = p_record_id AND l.person_id = p_person_id
      AND l.removed_at IS NULL AND lower(l.role) LIKE 'joint%'
    LIMIT 1;
  IF v_role IS NULL THEN RAISE EXCEPTION 'Add them to this record as a joint holder first' USING ERRCODE = '22023'; END IF;
  SELECT c.linked_user_id INTO v_linked FROM public.contacts c WHERE c.id = p_person_id AND c.owner_user_id = v_me;
  INSERT INTO public.joint_record_copies (owner_user_id, record_id, person_id, role, owner_name, snapshot)
  VALUES (v_me, p_record_id, p_person_id, v_role, lf_vault_access_private.display_name(v_me), jsonb_build_object(
    'title', v_record.title,
    'section_key', v_record.section_key,
    'category_key', v_record.category_key,
    'provider_name', v_record.provider_name,
    'provider_key', v_record.provider_key,
    'currency_code', v_record.currency_code,
    'value_minor', v_record.value_minor,
    'summary', v_record.summary,
    'metadata', lf_vault_access_private.joint_copy_metadata(v_record.metadata)))
  RETURNING id INTO v_id;
  IF v_linked IS NOT NULL THEN
    PERFORM lf_vault_access_private.notify(v_linked, 'joint_copy_offered', v_me, '/joint-records');
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.lf_offer_joint_record_copy(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lf_offer_joint_record_copy(uuid, uuid) TO authenticated;

-- Answering now accepts a copy made in either table: the new record must be the joint holder's own, in the same
-- table as the original, and created in the last hour.
CREATE OR REPLACE FUNCTION public.lf_answer_joint_copy(p_id uuid, p_accept boolean, p_copy_asset_id uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_me uuid := auth.uid();
  v_offer public.joint_record_copies%ROWTYPE;
  v_ok boolean;
BEGIN
  SELECT o.* INTO v_offer FROM public.joint_record_copies o
    JOIN public.contacts c ON c.id = o.person_id AND c.owner_user_id = o.owner_user_id AND c.linked_user_id = v_me
    WHERE o.id = p_id FOR UPDATE OF o;
  IF v_me IS NULL OR v_offer.id IS NULL THEN RAISE EXCEPTION 'Offer not found' USING ERRCODE = '42501'; END IF;
  IF public.lf_identity_assurance_level(v_me) < 2 THEN RAISE EXCEPTION 'Check your ID first' USING ERRCODE = '42501'; END IF;
  IF v_offer.status <> 'offered' THEN RAISE EXCEPTION 'This offer has already been answered'; END IF;
  IF p_accept THEN
    IF v_offer.asset_id IS NOT NULL THEN
      v_ok := EXISTS (SELECT 1 FROM public.assets a WHERE a.id = p_copy_asset_id AND a.owner_user_id = v_me AND a.deleted_at IS NULL
                        AND a.created_at > timezone('utc', now()) - interval '1 hour');
    ELSE
      v_ok := EXISTS (SELECT 1 FROM public.records r WHERE r.id = p_copy_asset_id AND r.owner_user_id = v_me AND r.archived_at IS NULL
                        AND r.created_at > timezone('utc', now()) - interval '1 hour');
    END IF;
    IF p_copy_asset_id IS NULL OR NOT v_ok THEN RAISE EXCEPTION 'Add the record to your Vault first'; END IF;
    UPDATE public.joint_record_copies SET status = 'accepted', recipient_user_id = v_me,
        copy_asset_id = CASE WHEN v_offer.asset_id IS NOT NULL THEN p_copy_asset_id END,
        copy_record_id = CASE WHEN v_offer.record_id IS NOT NULL THEN p_copy_asset_id END,
        decided_at = timezone('utc', now()), updated_at = timezone('utc', now()) WHERE id = v_offer.id;
    -- Fixes the live version, which passed no link (the column is required), so accepting failed.
    PERFORM lf_vault_access_private.notify(v_offer.owner_user_id, 'joint_copy_accepted', v_me, '/people-access?view=people');
  ELSE
    UPDATE public.joint_record_copies SET status = 'declined', recipient_user_id = v_me,
        decided_at = timezone('utc', now()), updated_at = timezone('utc', now()) WHERE id = v_offer.id;
  END IF;
END;
$$;
