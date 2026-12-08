-- Your own vault needs a subscription (owner decision, 8 Dec 2026).
--
-- New accounts start with no free records or invitations of their own: people invited to help with someone
-- else's vault still use Legacy Fortress free (their access comes from the other person's records, not from their
-- own plan), and anyone who subscribes, starts the 14-day trial or is given a partner seat has no limits.
--
-- Existing accounts are not changed: anyone already on the free plan keeps its limits, and nothing saved is ever
-- hidden or removed. Only the defaults for new profiles, and the fallback when a profile row is missing, change.
-- No table, policy or permission changes. Row-level security is unchanged.

ALTER TABLE public.billing_profiles ALTER COLUMN record_limit SET DEFAULT 0, ALTER COLUMN invitation_limit SET DEFAULT 0;

CREATE OR REPLACE FUNCTION public.lf_guard_billing_plan()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;  -- the server (service role) applies Stripe's decisions
  IF TG_OP = 'INSERT' THEN
    NEW.account_plan := 'starter'; NEW.plan_status := 'active'; NEW.plan_source := 'manual'; NEW.trial_ends_at := NULL;
    NEW.record_limit := 0; NEW.invitation_limit := 0; NEW.monthly_charge := 0;
    NEW.stripe_customer_id := NULL; NEW.stripe_subscription_id := NULL; NEW.billing_interval := NULL;
    NEW.current_period_end := NULL; NEW.cancel_at_period_end := false; NEW.trial_used_at := NULL;
    RETURN NEW;
  END IF;
  IF (NEW.user_id, NEW.account_plan, NEW.plan_status, NEW.plan_source, NEW.trial_ends_at, NEW.record_limit, NEW.invitation_limit, NEW.monthly_charge,
      NEW.stripe_customer_id, NEW.stripe_subscription_id, NEW.billing_interval, NEW.current_period_end, NEW.cancel_at_period_end, NEW.trial_used_at)
     IS DISTINCT FROM
     (OLD.user_id, OLD.account_plan, OLD.plan_status, OLD.plan_source, OLD.trial_ends_at, OLD.record_limit, OLD.invitation_limit, OLD.monthly_charge,
      OLD.stripe_customer_id, OLD.stripe_subscription_id, OLD.billing_interval, OLD.current_period_end, OLD.cancel_at_period_end, OLD.trial_used_at) THEN
    RAISE EXCEPTION 'Plans change only through billing' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.lf_enforce_record_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_plan text; v_limit integer; v_count integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> NEW.owner_user_id OR NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
  SELECT b.account_plan, b.record_limit INTO v_plan, v_limit FROM public.billing_profiles b WHERE b.user_id = NEW.owner_user_id;
  IF COALESCE(v_plan, 'starter') = 'premium' THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM public.assets a WHERE a.owner_user_id = NEW.owner_user_id AND a.deleted_at IS NULL;
  IF v_count >= COALESCE(v_limit, 0) THEN
    RAISE EXCEPTION 'PLAN_LIMIT_RECORDS: Free plan limit reached (% records)', COALESCE(v_limit, 0) USING ERRCODE = 'P0001';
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

-- 3. The free invitation limit, enforced on the server too. Only pending and accepted invitations count.
CREATE OR REPLACE FUNCTION public.lf_enforce_invitation_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_plan text; v_limit integer; v_count integer;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> NEW.owner_user_id THEN RETURN NEW; END IF;
  SELECT b.account_plan, b.invitation_limit INTO v_plan, v_limit FROM public.billing_profiles b WHERE b.user_id = NEW.owner_user_id;
  IF COALESCE(v_plan, 'starter') = 'premium' THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM public.contact_invitations i
    WHERE i.owner_user_id = NEW.owner_user_id AND i.invitation_status IN ('pending', 'accepted');
  IF v_count >= COALESCE(v_limit, 0) THEN
    RAISE EXCEPTION 'PLAN_LIMIT_INVITATIONS: Free plan limit reached (% people)', COALESCE(v_limit, 0) USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
