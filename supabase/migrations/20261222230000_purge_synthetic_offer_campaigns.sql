-- Owner request (22 Dec 2026): Admin on TEST fills up with throwaway accounts from the release checks, because offer
-- campaigns they create can't be removed (links are locked once a campaign is submitted, and accounts that created
-- campaigns can't be deleted). This adds one narrow way to remove campaigns made ONLY by synthetic test accounts
-- (emails ending @example.test). Real campaigns, and any campaign a real account created, stay locked exactly as before.

-- 1. The link lock steps aside only inside the purge below (a transaction-local flag that only it sets).
CREATE OR REPLACE FUNCTION public.lf_admin_offer_link_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE v_status text;
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('lf.purge_synthetic_offers', true) = 'on' THEN
    RETURN OLD;
  END IF;
  SELECT status INTO v_status FROM public.admin_offer_campaigns WHERE id = COALESCE(NEW.campaign_id, OLD.campaign_id);
  IF TG_OP = 'UPDATE' AND NEW.target_url IS NOT DISTINCT FROM OLD.target_url AND NEW.label IS NOT DISTINCT FROM OLD.label AND NEW.token IS NOT DISTINCT FROM OLD.token THEN
    RETURN NEW; -- click counts only
  END IF;
  IF v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Links cannot be changed once a campaign has been submitted';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- 2. Remove everything in Offers that a synthetic test account made, so the account itself can then be deleted.
--    Refuses any account that isn't @example.test. A campaign is removed only if its creator is synthetic.
CREATE OR REPLACE FUNCTION public.lf_purge_synthetic_offers(p_user uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_email text; v_count integer;
BEGIN
  SELECT lower(email) INTO v_email FROM auth.users WHERE id = p_user;
  IF v_email IS NULL OR v_email !~ '@example\.test$' THEN
    RAISE EXCEPTION 'Only synthetic test accounts can be purged';
  END IF;
  PERFORM set_config('lf.purge_synthetic_offers', 'on', true);
  DELETE FROM public.admin_offer_campaigns c
   WHERE (c.created_by = p_user OR c.approved_by = p_user OR c.sent_by = p_user)
     AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = c.created_by AND lower(u.email) ~ '@example\.test$');
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM set_config('lf.purge_synthetic_offers', 'off', true);
  DELETE FROM public.offer_providers p
   WHERE p.created_by = p_user AND NOT EXISTS (SELECT 1 FROM public.admin_offer_campaigns c WHERE c.provider_id = p.id);
  DELETE FROM public.offer_segments s WHERE s.created_by = p_user;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.lf_purge_synthetic_offers(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lf_purge_synthetic_offers(uuid) TO service_role;
