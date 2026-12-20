-- Free 10 for direct customers; partner-link customers are paid only (owner, 18 Dec 2026).
--
-- "For now partners are paid and direct customers should have 10 free then upgrade to paid."
-- Owner's choices the same morning: 10 in total (records and invitations together); keep "2 of each type";
-- give the 10 to every direct free account, existing ones included.
--
-- 20 Dec 2026 (owner): a card is optional at sign-up. Without one, a direct customer can add up to 10 (records and
-- invitations together, as above), is reminded at each sign-in, and is paused for new records at 10 until a card
-- starts the 14-day trial. Nothing in this file changed for that: it is the same free allowance.
--
-- This replaces the 8 Dec rule that your own vault needs a subscription from the first record.
--
--   * Direct customers (and people invited into a vault): 10 free in total, records plus invitations, then Premium.
--     Invitations to executors and attorneys don't count, and are never blocked (as decided on 30 Nov).
--   * Customers who arrived by a partner's link (partner_referrals.code_id set): no free allowance; Premium only.
--     People tagged to a partner only because a partner customer invited them keep the free 10.
--   * 2 records of each type on Free: unchanged.
--   * Premium, partner seats, trials, and paid vaults whose payment stopped (locked, then paused): unchanged.
--   * Direct free accounts: limits set to 10, and any old "free plan ends" notice date is cleared, because the
--     free plan continues. Nothing saved is hidden, changed or removed.
--   * No table, policy, grant or row-level security changes. Server writes (service role) are unchanged.

-- 1. Did this person arrive by a partner's link?
CREATE OR REPLACE FUNCTION lf_vault_access_private.came_by_partner_link(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.partner_referrals r WHERE r.user_id = p_user AND r.code_id IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.came_by_partner_link(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION lf_vault_access_private.free_allowance(p_user uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN lf_vault_access_private.came_by_partner_link(p_user) THEN 0 ELSE 10 END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.free_allowance(uuid) FROM PUBLIC, anon, authenticated;

-- 2. New profiles.
ALTER TABLE public.billing_profiles ALTER COLUMN record_limit SET DEFAULT 10, ALTER COLUMN invitation_limit SET DEFAULT 10;

CREATE OR REPLACE FUNCTION public.lf_guard_billing_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;  -- the server (service role) applies Stripe's decisions
  IF TG_OP = 'INSERT' THEN
    NEW.account_plan := 'starter'; NEW.plan_status := 'active'; NEW.plan_source := 'manual'; NEW.trial_ends_at := NULL;
    NEW.record_limit := lf_vault_access_private.free_allowance(NEW.user_id);
    NEW.invitation_limit := NEW.record_limit; NEW.monthly_charge := 0;
    NEW.stripe_customer_id := NULL; NEW.stripe_subscription_id := NULL; NEW.billing_interval := NULL;
    NEW.current_period_end := NULL; NEW.cancel_at_period_end := false; NEW.trial_used_at := NULL;
    NEW.free_access_ends_at := NULL;
    RETURN NEW;
  END IF;
  IF (NEW.user_id, NEW.account_plan, NEW.plan_status, NEW.plan_source, NEW.trial_ends_at, NEW.record_limit, NEW.invitation_limit, NEW.monthly_charge,
      NEW.stripe_customer_id, NEW.stripe_subscription_id, NEW.billing_interval, NEW.current_period_end, NEW.cancel_at_period_end, NEW.trial_used_at,
      NEW.free_access_ends_at)
     IS DISTINCT FROM
     (OLD.user_id, OLD.account_plan, OLD.plan_status, OLD.plan_source, OLD.trial_ends_at, OLD.record_limit, OLD.invitation_limit, OLD.monthly_charge,
      OLD.stripe_customer_id, OLD.stripe_subscription_id, OLD.billing_interval, OLD.current_period_end, OLD.cancel_at_period_end, OLD.trial_used_at,
      OLD.free_access_ends_at) THEN
    RAISE EXCEPTION 'Plans change only through billing' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.lf_guard_billing_plan() FROM PUBLIC, anon, authenticated;

-- 3. One count: records everywhere plus invitations (executors and attorneys not counted).
CREATE OR REPLACE FUNCTION lf_vault_access_private.owner_counted_invitations(p_owner uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT count(*)::integer FROM public.contact_invitations i
  WHERE i.owner_user_id = p_owner AND i.invitation_status IN ('pending', 'accepted')
    AND COALESCE(i.assigned_role, '') NOT IN ('executor', 'power_of_attorney');
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.owner_counted_invitations(uuid) FROM PUBLIC, anon, authenticated;

-- Returns the limit when the free allowance is used up, else NULL. Used by every record table.
CREATE OR REPLACE FUNCTION lf_vault_access_private.owner_record_limit_reached(p_owner uuid)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_plan text; v_limit integer;
BEGIN
  SELECT b.account_plan, b.record_limit INTO v_plan, v_limit FROM public.billing_profiles b WHERE b.user_id = p_owner;
  IF COALESCE(v_plan, 'starter') = 'premium' THEN RETURN NULL; END IF;
  v_limit := COALESCE(v_limit, lf_vault_access_private.free_allowance(p_owner));
  IF lf_vault_access_private.owner_record_count(p_owner) + lf_vault_access_private.owner_counted_invitations(p_owner) >= v_limit THEN
    RETURN v_limit;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.owner_record_limit_reached(uuid) FROM PUBLIC, anon, authenticated;

-- 4. Assets use the shared count again (the 8 Dec version counted assets only); people and to-dos are not limited.
CREATE OR REPLACE FUNCTION public.lf_enforce_record_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_limit integer; v_count integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> NEW.owner_user_id OR NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  IF COALESCE(NEW.category_key, '') IN ('beneficiaries', 'executors', 'tasks') THEN RETURN NEW; END IF;
  IF lf_vault_access_private.owner_is_premium(NEW.owner_user_id) THEN RETURN NEW; END IF;
  v_limit := lf_vault_access_private.owner_record_limit_reached(NEW.owner_user_id);
  IF v_limit IS NOT NULL THEN
    RAISE EXCEPTION 'PLAN_LIMIT_RECORDS: Free plan limit reached (% records and invitations)', v_limit USING ERRCODE = 'P0001';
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
REVOKE ALL ON FUNCTION public.lf_enforce_record_limit() FROM PUBLIC, anon, authenticated;

-- 5. Invitations share the same 10; executors and attorneys never count and are never blocked.
CREATE OR REPLACE FUNCTION public.lf_enforce_invitation_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_limit integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> NEW.owner_user_id THEN RETURN NEW; END IF;
  IF COALESCE(NEW.assigned_role, '') IN ('executor', 'power_of_attorney') THEN RETURN NEW; END IF;
  IF lf_vault_access_private.owner_is_premium(NEW.owner_user_id) THEN RETURN NEW; END IF;
  v_limit := lf_vault_access_private.owner_record_limit_reached(NEW.owner_user_id);
  IF v_limit IS NOT NULL THEN
    RAISE EXCEPTION 'PLAN_LIMIT_INVITATIONS: Free plan limit reached (% records and invitations)', v_limit USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.lf_enforce_invitation_limit() FROM PUBLIC, anon, authenticated;

-- 6. Existing accounts on the free plan (not Premium, not a partner seat, not a stopped payment).
UPDATE public.billing_profiles b
SET record_limit = lf_vault_access_private.free_allowance(b.user_id),
    invitation_limit = lf_vault_access_private.free_allowance(b.user_id),
    free_access_ends_at = CASE WHEN lf_vault_access_private.came_by_partner_link(b.user_id) THEN b.free_access_ends_at ELSE NULL END,
    updated_at = timezone('utc', now())
WHERE b.account_plan IS DISTINCT FROM 'premium'
  AND COALESCE(b.plan_source, 'manual') = 'manual';
