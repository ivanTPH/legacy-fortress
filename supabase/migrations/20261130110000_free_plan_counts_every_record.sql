-- Free plan: 6 records means every record, and executor/attorney links are free (owner, 30 Nov 2026:
-- "The 6 must include all records including social media? Credit cards etc - if so go ahead approved";
-- people are not counted, and links to executors and attorneys do not use the free invitation).
--
-- Until now only public.assets was counted, so cards, debts, pensions, insurance, subscriptions, social media,
-- wills (public.records) and employment, cars and wishes (public.section_entries) were unlimited on Free.
--
--   * One count across all three tables. People and to-dos are not records and are never counted
--     (assets in beneficiaries/executors/tasks; help messages in section_entries 'support').
--   * 2 of each type still applies, per table and type.
--   * Only new records added by the owner are checked. Nothing existing is hidden, changed or removed;
--     restoring a record from Recently deleted is never refused by this limit.
--   * Premium is unchanged (no limit). Server writes (service role) are unchanged.
--   * Invitations to executors and attorneys no longer count towards, or are blocked by, the free invitation.

-- 1. The owner's record count, everywhere.
CREATE OR REPLACE FUNCTION lf_vault_access_private.owner_record_count(p_owner uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (
    (SELECT count(*) FROM public.assets a
       WHERE a.owner_user_id = p_owner AND a.deleted_at IS NULL
         AND COALESCE(a.category_key, '') NOT IN ('beneficiaries', 'executors', 'tasks'))
  + (SELECT count(*) FROM public.records r
       WHERE r.owner_user_id = p_owner AND r.archived_at IS NULL)
  + (SELECT count(*) FROM public.section_entries s
       WHERE s.user_id = p_owner AND s.section_key <> 'support')
  )::integer;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.owner_record_count(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION lf_vault_access_private.owner_record_limit_reached(p_owner uuid)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_plan text; v_limit integer;
BEGIN
  SELECT b.account_plan, b.record_limit INTO v_plan, v_limit FROM public.billing_profiles b WHERE b.user_id = p_owner;
  IF COALESCE(v_plan, 'starter') = 'premium' THEN RETURN NULL; END IF;
  IF lf_vault_access_private.owner_record_count(p_owner) >= COALESCE(v_limit, 6) THEN RETURN COALESCE(v_limit, 6); END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.owner_record_limit_reached(uuid) FROM PUBLIC, anon, authenticated;

-- 2. Assets: same rule as before, now with the shared count; people and to-dos are not limited.
CREATE OR REPLACE FUNCTION public.lf_enforce_record_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_limit integer; v_count integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> NEW.owner_user_id OR NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  IF COALESCE(NEW.category_key, '') IN ('beneficiaries', 'executors', 'tasks') THEN RETURN NEW; END IF;
  IF lf_vault_access_private.owner_is_premium(NEW.owner_user_id) THEN RETURN NEW; END IF;
  v_limit := lf_vault_access_private.owner_record_limit_reached(NEW.owner_user_id);
  IF v_limit IS NOT NULL THEN
    RAISE EXCEPTION 'PLAN_LIMIT_RECORDS: Free plan limit reached (% records)', v_limit USING ERRCODE = 'P0001';
  END IF;
  -- 2 of each type on Free. Fixed here, not a profile column, so nobody can raise it from the browser.
  SELECT count(*) INTO v_count FROM public.assets a
    WHERE a.owner_user_id = NEW.owner_user_id AND a.deleted_at IS NULL AND a.category_key IS NOT DISTINCT FROM NEW.category_key;
  IF v_count >= 2 THEN
    RAISE EXCEPTION 'PLAN_LIMIT_RECORDS_TYPE: Free plan holds 2 records of each type' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Records (cards, debts, pensions, insurance, subscriptions, social media, wills and other records).
CREATE OR REPLACE FUNCTION lf_vault_access_private.enforce_records_table_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_limit integer; v_count integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> NEW.owner_user_id OR NEW.archived_at IS NOT NULL THEN RETURN NEW; END IF;
  -- Putting back a record from Recently deleted is never refused by this limit.
  IF EXISTS (SELECT 1 FROM public.deleted_items d WHERE d.owner_user_id = NEW.owner_user_id AND d.item_id = NEW.id) THEN RETURN NEW; END IF;
  IF lf_vault_access_private.owner_is_premium(NEW.owner_user_id) THEN RETURN NEW; END IF;
  v_limit := lf_vault_access_private.owner_record_limit_reached(NEW.owner_user_id);
  IF v_limit IS NOT NULL THEN
    RAISE EXCEPTION 'PLAN_LIMIT_RECORDS: Free plan limit reached (% records)', v_limit USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_count FROM public.records r
    WHERE r.owner_user_id = NEW.owner_user_id AND r.archived_at IS NULL
      AND r.section_key = NEW.section_key AND r.category_key = NEW.category_key;
  IF v_count >= 2 THEN
    RAISE EXCEPTION 'PLAN_LIMIT_RECORDS_TYPE: Free plan holds 2 records of each type' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.enforce_records_table_limit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS records_enforce_record_limit ON public.records;
CREATE TRIGGER records_enforce_record_limit BEFORE INSERT ON public.records
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_records_table_limit();

-- 4. Section entries (employment, cars and transport, wishes). Help messages are not records.
CREATE OR REPLACE FUNCTION lf_vault_access_private.enforce_section_entries_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_limit integer; v_count integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> NEW.user_id OR NEW.section_key = 'support' THEN RETURN NEW; END IF;
  IF lf_vault_access_private.owner_is_premium(NEW.user_id) THEN RETURN NEW; END IF;
  v_limit := lf_vault_access_private.owner_record_limit_reached(NEW.user_id);
  IF v_limit IS NOT NULL THEN
    RAISE EXCEPTION 'PLAN_LIMIT_RECORDS: Free plan limit reached (% records)', v_limit USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_count FROM public.section_entries s
    WHERE s.user_id = NEW.user_id AND s.section_key = NEW.section_key AND s.category_key = NEW.category_key;
  IF v_count >= 2 THEN
    RAISE EXCEPTION 'PLAN_LIMIT_RECORDS_TYPE: Free plan holds 2 records of each type' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.enforce_section_entries_limit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS section_entries_enforce_record_limit ON public.section_entries;
CREATE TRIGGER section_entries_enforce_record_limit BEFORE INSERT ON public.section_entries
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_section_entries_limit();

-- 5. The free invitation: executors and attorneys don't use it and are never blocked by it.
CREATE OR REPLACE FUNCTION public.lf_enforce_invitation_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_plan text; v_limit integer; v_count integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> NEW.owner_user_id THEN RETURN NEW; END IF;
  IF COALESCE(NEW.assigned_role, '') IN ('executor', 'power_of_attorney') THEN RETURN NEW; END IF;
  SELECT b.account_plan, b.invitation_limit INTO v_plan, v_limit FROM public.billing_profiles b WHERE b.user_id = NEW.owner_user_id;
  IF COALESCE(v_plan, 'starter') = 'premium' THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM public.contact_invitations i
    WHERE i.owner_user_id = NEW.owner_user_id AND i.invitation_status IN ('pending', 'accepted')
      AND COALESCE(i.assigned_role, '') NOT IN ('executor', 'power_of_attorney');
  IF v_count >= COALESCE(v_limit, 1) THEN
    RAISE EXCEPTION 'PLAN_LIMIT_INVITATIONS: Free plan limit reached (% people)', COALESCE(v_limit, 1) USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
