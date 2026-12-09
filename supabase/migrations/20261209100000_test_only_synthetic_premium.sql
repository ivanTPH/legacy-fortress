-- TEST only: every account gets a synthetic Premium plan (owner, 9 Dec 2026: "there are no real plans operating
-- currently so you could switch them all to a synthetic paid plan").
--
-- Synthetic means: plan_source 'manual', no Stripe customer or subscription, no charge. Nothing is billed.
-- Guard: does nothing unless the TEST demo account exists (production has no such account), so on production this
-- returns before touching any row. Accounts already on Premium (Stripe, partner or manual) are left as they are.

DO $synthetic$
DECLARE
  v_changed integer;
  v_added integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = 'bill.smith.demo.owner@legacyfortress.test') THEN
    RAISE NOTICE 'Not the TEST database: nothing changed.';
    RETURN;
  END IF;

  UPDATE public.billing_profiles
     SET account_plan = 'premium', plan_status = 'active', plan_source = 'manual', monthly_charge = 0,
         free_access_ends_at = NULL, updated_at = now()
   WHERE account_plan IS DISTINCT FROM 'premium';
  GET DIAGNOSTICS v_changed = ROW_COUNT;

  INSERT INTO public.billing_profiles (user_id, account_plan, plan_status, plan_source, monthly_charge)
  SELECT u.id, 'premium', 'active', 'manual', 0
    FROM auth.users u
   WHERE NOT EXISTS (SELECT 1 FROM public.billing_profiles b WHERE b.user_id = u.id);
  GET DIAGNOSTICS v_added = ROW_COUNT;

  RAISE NOTICE 'Synthetic Premium: % accounts moved, % plan rows added.', v_changed, v_added;
END
$synthetic$;
