-- 30-day notice before a vault becomes read-only (owner decisions, 8 and 9 Dec 2026). Used when:
--   * an account still on the old free plan is given notice by Admin, or
--   * a Premium subscription ends because payment stopped (card or Direct Debit failed or expired) or it was cancelled.
--
-- Own vaults need a subscription from 8 Dec 2026. Accounts already on the free plan keep their free limits until
-- Admin starts the notice: that sets free_access_ends_at to 30 days ahead and emails them (content-free). After that
-- date, unless they have subscribed or started the trial, their own vault is read-only: they can still open, read,
-- download and delete everything, but cannot add or change records, documents, invitations or nominations.
--
-- Nothing is ever hidden or removed. People helping with someone else's vault are not affected (only the owner's
-- own writes are checked), and neither is the server. Help requests (section_key 'support') stay open.
-- No table permissions or row-level security policies change. The date can only be set by the server.

ALTER TABLE public.billing_profiles ADD COLUMN IF NOT EXISTS free_access_ends_at timestamptz;
COMMENT ON COLUMN public.billing_profiles.free_access_ends_at IS
  'Access notice: after this time a non-Premium owner''s own vault is read-only (free plan ended, or payment stopped). Set only by the server.';

-- The browser can never set or move the date (same guard as every other plan column).
CREATE OR REPLACE FUNCTION public.lf_guard_billing_plan()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;  -- the server (service role) applies Stripe's decisions
  IF TG_OP = 'INSERT' THEN
    NEW.account_plan := 'starter'; NEW.plan_status := 'active'; NEW.plan_source := 'manual'; NEW.trial_ends_at := NULL;
    NEW.record_limit := 0; NEW.invitation_limit := 0; NEW.monthly_charge := 0;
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

-- True when this owner's free notice period is over and they are not on Premium (subscribed, trial or partner seat).
CREATE OR REPLACE FUNCTION lf_vault_access_private.owner_free_access_ended(p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.billing_profiles b
    WHERE b.user_id = p_owner
      AND b.account_plan IS DISTINCT FROM 'premium'
      AND b.free_access_ends_at IS NOT NULL
      AND b.free_access_ends_at <= now()
  );
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.owner_free_access_ended(uuid) FROM PUBLIC, anon, authenticated;

-- Read-only after the notice: the owner's own inserts and changes stop; deleting (or soft-deleting) still works.
CREATE OR REPLACE FUNCTION lf_vault_access_private.enforce_free_access_ended()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_owner uuid := COALESCE(v_new->>'owner_user_id', v_new->>'user_id')::uuid;
BEGIN
  IF auth.uid() IS NULL OR v_owner IS NULL OR auth.uid() <> v_owner THEN RETURN NEW; END IF;
  IF v_new->>'section_key' = 'support' THEN RETURN NEW; END IF;  -- help requests stay open
  IF TG_OP = 'UPDATE' AND (v_new->>'deleted_at') IS NOT NULL AND (to_jsonb(OLD)->>'deleted_at') IS NULL THEN RETURN NEW; END IF;
  IF lf_vault_access_private.owner_free_access_ended(v_owner) THEN
    RAISE EXCEPTION 'PLAN_LIMIT_FREE_ENDED: Your own vault needs Premium to add or change things' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.enforce_free_access_ended() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS assets_free_access_ended ON public.assets;
CREATE TRIGGER assets_free_access_ended BEFORE INSERT OR UPDATE ON public.assets
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();
DROP TRIGGER IF EXISTS records_free_access_ended ON public.records;
CREATE TRIGGER records_free_access_ended BEFORE INSERT OR UPDATE ON public.records
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();
DROP TRIGGER IF EXISTS section_entries_free_access_ended ON public.section_entries;
CREATE TRIGGER section_entries_free_access_ended BEFORE INSERT OR UPDATE ON public.section_entries
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();
DROP TRIGGER IF EXISTS documents_free_access_ended ON public.documents;
CREATE TRIGGER documents_free_access_ended BEFORE INSERT OR UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();
DROP TRIGGER IF EXISTS attachments_free_access_ended ON public.attachments;
CREATE TRIGGER attachments_free_access_ended BEFORE INSERT OR UPDATE ON public.attachments
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();
DROP TRIGGER IF EXISTS contact_invitations_free_access_ended ON public.contact_invitations;
CREATE TRIGGER contact_invitations_free_access_ended BEFORE INSERT ON public.contact_invitations
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();
DROP TRIGGER IF EXISTS vault_nominations_free_access_ended ON public.vault_nominations;
CREATE TRIGGER vault_nominations_free_access_ended BEFORE INSERT ON public.vault_nominations
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();
DROP TRIGGER IF EXISTS record_suggestion_permissions_free_access_ended ON public.record_suggestion_permissions;
CREATE TRIGGER record_suggestion_permissions_free_access_ended BEFORE INSERT ON public.record_suggestion_permissions
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();
