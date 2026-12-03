-- Joint assets: "Send them a copy" (owner, 2 Dec 2026, added to the to-do list; 3 Dec "Carry on").
--
--   * On a record the owner holds jointly (a joint account, investment or property), the owner can send the joint
--     holder a copy of that one record.
--   * The joint holder signs in to their own Vault, passes the ID check, sees the offer and chooses to add it. The
--     copy is created by them, in their own Vault, and belongs to them (it counts towards their own plan).
--   * It is a one-off copy, not a shared record: nothing of the owner's is visible afterwards, and neither of them
--     can change the other's record. Account numbers and other sensitive details are never in the copy.
--   * The owner can withdraw an offer that hasn't been accepted. After a split or sale each keeps their own record.

CREATE TABLE public.joint_record_copies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (length(role) BETWEEN 1 AND 80),
  owner_name text,
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  status text NOT NULL DEFAULT 'offered' CHECK (status IN ('offered', 'accepted', 'declined', 'withdrawn')),
  recipient_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  copy_asset_id uuid REFERENCES public.assets(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  decided_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX joint_record_copies_owner_idx ON public.joint_record_copies (owner_user_id, created_at DESC);
CREATE INDEX joint_record_copies_person_idx ON public.joint_record_copies (person_id);
CREATE UNIQUE INDEX joint_record_copies_one_open ON public.joint_record_copies (asset_id, person_id) WHERE status = 'offered';

ALTER TABLE public.joint_record_copies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.joint_record_copies FROM anon, authenticated;
GRANT SELECT ON public.joint_record_copies TO authenticated;
CREATE POLICY joint_record_copies_owner_select ON public.joint_record_copies
  FOR SELECT TO authenticated USING (owner_user_id = auth.uid());
-- The joint holder sees an offer only once they've joined as that person and passed the ID check.
CREATE POLICY joint_record_copies_recipient_select ON public.joint_record_copies
  FOR SELECT TO authenticated USING (
    status IN ('offered', 'accepted')
    AND EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = person_id AND c.owner_user_id = joint_record_copies.owner_user_id AND c.linked_user_id = auth.uid())
    AND public.lf_identity_assurance_level(auth.uid()) >= 2);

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
  'authority_use_requested', 'authority_use_answered',
  'joint_copy_offered', 'joint_copy_accepted'));

-- The owner offers a copy of one record to a person named on it as a joint holder.
CREATE FUNCTION public.lf_offer_joint_copy(p_asset_id uuid, p_person_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_me uuid := auth.uid();
  v_asset public.assets%ROWTYPE;
  v_role text;
  v_linked uuid;
  v_id uuid;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_asset FROM public.assets a WHERE a.id = p_asset_id AND a.owner_user_id = v_me AND a.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Record not found' USING ERRCODE = '42501'; END IF;
  SELECT l.role INTO v_role FROM public.record_links l
    WHERE l.owner_user_id = v_me AND l.record_type = 'asset' AND l.record_id = p_asset_id AND l.person_id = p_person_id
      AND l.removed_at IS NULL AND lower(l.role) LIKE 'joint%'
    LIMIT 1;
  IF v_role IS NULL THEN RAISE EXCEPTION 'Add them to this record as a joint holder first' USING ERRCODE = '22023'; END IF;
  SELECT c.linked_user_id INTO v_linked FROM public.contacts c WHERE c.id = p_person_id AND c.owner_user_id = v_me;
  INSERT INTO public.joint_record_copies (owner_user_id, asset_id, person_id, role, owner_name, snapshot)
  VALUES (v_me, p_asset_id, p_person_id, v_role, lf_vault_access_private.display_name(v_me), jsonb_build_object(
    'title', v_asset.title,
    'category_slug', v_asset.metadata_json ->> 'category_slug',
    'section_key', v_asset.section_key,
    'category_key', v_asset.category_key,
    'provider_name', v_asset.provider_name,
    'provider_key', v_asset.provider_key,
    'currency_code', v_asset.currency_code,
    'value_minor', v_asset.value_minor,
    -- metadata_json holds no sensitive details (those are stored separately); drop the owner's own settings.
    'metadata', COALESCE(v_asset.metadata_json, '{}'::jsonb) - ARRAY['visibility', 'asset_category_token', 'asset_category_id', 'category_slug']))
  RETURNING id INTO v_id;
  IF v_linked IS NOT NULL THEN
    PERFORM lf_vault_access_private.notify(v_linked, 'joint_copy_offered', v_me, '/joint-records');
  END IF;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.lf_withdraw_joint_copy(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.joint_record_copies SET status = 'withdrawn', decided_at = timezone('utc', now()), updated_at = timezone('utc', now())
    WHERE id = p_id AND owner_user_id = auth.uid() AND status = 'offered';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only an offer that hasn’t been accepted can be withdrawn'; END IF;
END;
$$;

-- The joint holder answers. Accepting records the copy they created in their own Vault.
CREATE FUNCTION public.lf_answer_joint_copy(p_id uuid, p_accept boolean, p_copy_asset_id uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_me uuid := auth.uid();
  v_offer public.joint_record_copies%ROWTYPE;
BEGIN
  SELECT o.* INTO v_offer FROM public.joint_record_copies o
    JOIN public.contacts c ON c.id = o.person_id AND c.owner_user_id = o.owner_user_id AND c.linked_user_id = v_me
    WHERE o.id = p_id FOR UPDATE OF o;
  IF v_me IS NULL OR v_offer.id IS NULL THEN RAISE EXCEPTION 'Offer not found' USING ERRCODE = '42501'; END IF;
  IF public.lf_identity_assurance_level(v_me) < 2 THEN RAISE EXCEPTION 'Check your ID first' USING ERRCODE = '42501'; END IF;
  IF v_offer.status <> 'offered' THEN RAISE EXCEPTION 'This offer has already been answered'; END IF;
  IF p_accept THEN
    IF p_copy_asset_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.assets a WHERE a.id = p_copy_asset_id AND a.owner_user_id = v_me AND a.deleted_at IS NULL
        AND a.created_at > timezone('utc', now()) - interval '1 hour') THEN
      RAISE EXCEPTION 'Add the record to your Vault first';
    END IF;
    UPDATE public.joint_record_copies SET status = 'accepted', recipient_user_id = v_me, copy_asset_id = p_copy_asset_id,
        decided_at = timezone('utc', now()), updated_at = timezone('utc', now()) WHERE id = v_offer.id;
    PERFORM lf_vault_access_private.notify(v_offer.owner_user_id, 'joint_copy_accepted', v_me, NULL);
  ELSE
    UPDATE public.joint_record_copies SET status = 'declined', recipient_user_id = v_me,
        decided_at = timezone('utc', now()), updated_at = timezone('utc', now()) WHERE id = v_offer.id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.lf_offer_joint_copy(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.lf_withdraw_joint_copy(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.lf_answer_joint_copy(uuid, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lf_offer_joint_copy(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lf_withdraw_joint_copy(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lf_answer_joint_copy(uuid, boolean, uuid) TO authenticated;
