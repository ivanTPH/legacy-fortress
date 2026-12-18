-- Payments ledger and the monthly plans, revenue and partner rebate report (owner, 18 Dec 2026).
--
-- "Admin [should] record the number of free / paid plans, who they belong to, what the revenue is and what the
-- rebate will be for each month so partners can be paid the correct amounts." Rebates are on what was actually
-- collected: refused payments and refunds reduce them, with the explanation shown (e.g. 10,000 accounts:
-- 8,000 payments collected, 1,000 refused, 1,000 paused).
--
--   * public.billing_payments: one row per Stripe invoice paid, per invoice refused, and per refund. Written only by
--     the server from Stripe's signed events. Each row keeps the partner the customer belonged to at that moment,
--     so a later reassignment never rewrites a past month.
--   * Report functions return counts and money only, plus account email for the per-account download. Never record
--     names, values or documents. Service role only (Admin routes check the Admin's role first).
--   * No existing table, policy or grant changes. Row-level security on the new table, with no policies.

CREATE TABLE IF NOT EXISTS public.billing_payments (
  id text PRIMARY KEY,                         -- Stripe invoice id (paid), 'failed:' || invoice id, or refund id
  kind text NOT NULL CHECK (kind IN ('paid', 'failed', 'refund')),
  invoice_id text,                             -- links a refused payment to a later successful one
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  stripe_customer_id text,
  organisation_id uuid REFERENCES public.enterprise_organisations(id) ON DELETE SET NULL,  -- partner at the time; NULL = direct
  gross_pence integer NOT NULL DEFAULT 0 CHECK (gross_pence >= 0),     -- including VAT; refunds are positive here
  net_pence integer NOT NULL DEFAULT 0 CHECK (net_pence >= 0),         -- after VAT: the base for rebates
  currency text NOT NULL DEFAULT 'gbp',
  billing_interval text CHECK (billing_interval IS NULL OR billing_interval IN ('month', 'year')),
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS billing_payments_occurred_at ON public.billing_payments (occurred_at);
CREATE INDEX IF NOT EXISTS billing_payments_invoice ON public.billing_payments (invoice_id);
CREATE INDEX IF NOT EXISTS billing_payments_user ON public.billing_payments (user_id);
ALTER TABLE public.billing_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.billing_payments FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.billing_payments TO service_role;

-- Which partner an account belongs to now: its partner tag, else an active partner seat; NULL = Legacy Fortress.
CREATE OR REPLACE FUNCTION public.lf_admin_account_partner(p_user uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(
    (SELECT r.organisation_id FROM public.partner_referrals r WHERE r.user_id = p_user),
    (SELECT s.organisation_id FROM public.enterprise_seats s WHERE s.user_id = p_user AND s.seat_status = 'active'
      ORDER BY s.organisation_id LIMIT 1));
$$;

-- Plans now, by who the account belongs to. Test accounts left out unless asked for.
CREATE OR REPLACE FUNCTION public.lf_admin_plan_snapshot(p_include_tests boolean DEFAULT false)
RETURNS TABLE (organisation_id uuid, plan_state text, accounts bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.lf_admin_account_partner(u.id),
         CASE
           WHEN b.account_plan = 'premium' AND b.plan_status = 'trialing' THEN 'trial'
           WHEN b.account_plan = 'premium' AND b.plan_source = 'stripe' THEN 'paying'
           WHEN b.account_plan = 'premium' AND b.plan_source = 'partner' THEN 'partner_seat'
           WHEN b.account_plan = 'premium' THEN 'complimentary'
           WHEN b.free_access_ends_at IS NOT NULL AND b.free_access_ends_at > now() THEN 'locked'
           WHEN b.free_access_ends_at IS NOT NULL THEN 'paused'
           ELSE 'free'
         END,
         count(*)
  FROM auth.users u
  LEFT JOIN public.billing_profiles b ON b.user_id = u.id
  WHERE u.deleted_at IS NULL AND (p_include_tests OR NOT public.lf_admin_is_test_email(u.email))
  GROUP BY 1, 2;
$$;

-- One month's money, by who the customer belonged to when each payment happened.
CREATE OR REPLACE FUNCTION public.lf_admin_revenue_month(p_month date, p_include_tests boolean DEFAULT false)
RETURNS TABLE (
  organisation_id uuid, payments bigint, paying_customers bigint, gross_pence bigint, net_pence bigint,
  refused bigint, refunds bigint, refunded_gross_pence bigint, refunded_net_pence bigint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH m AS (SELECT date_trunc('month', p_month::timestamp) AT TIME ZONE 'UTC' AS start_at,
                    (date_trunc('month', p_month::timestamp) + interval '1 month') AT TIME ZONE 'UTC' AS end_at),
  ledger AS (
    SELECT p.*
    FROM public.billing_payments p
    CROSS JOIN m
    LEFT JOIN auth.users u ON u.id = p.user_id
    WHERE p.occurred_at >= m.start_at AND p.occurred_at < m.end_at
      AND (p_include_tests OR u.id IS NULL OR NOT public.lf_admin_is_test_email(u.email))
  )
  SELECT l.organisation_id,
         count(*) FILTER (WHERE l.kind = 'paid' AND l.gross_pence > 0),
         count(DISTINCT l.user_id) FILTER (WHERE l.kind = 'paid' AND l.gross_pence > 0),
         COALESCE(sum(l.gross_pence) FILTER (WHERE l.kind = 'paid'), 0),
         COALESCE(sum(l.net_pence) FILTER (WHERE l.kind = 'paid'), 0),
         -- Refused: a payment that failed this month and hasn't been collected since.
         count(*) FILTER (WHERE l.kind = 'failed' AND NOT EXISTS (
           SELECT 1 FROM public.billing_payments x WHERE x.kind = 'paid' AND x.invoice_id = l.invoice_id)),
         count(*) FILTER (WHERE l.kind = 'refund'),
         COALESCE(sum(l.gross_pence) FILTER (WHERE l.kind = 'refund'), 0),
         COALESCE(sum(l.net_pence) FILTER (WHERE l.kind = 'refund'), 0)
  FROM ledger l
  GROUP BY l.organisation_id;
$$;

-- One month, account by account, for the download. Account email only; no records.
CREATE OR REPLACE FUNCTION public.lf_admin_revenue_accounts(p_month date, p_include_tests boolean DEFAULT false)
RETURNS TABLE (
  user_id uuid, email text, organisation_id uuid, paid_pence bigint, net_pence bigint, refunded_pence bigint,
  refused bigint, plan_state text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH m AS (SELECT date_trunc('month', p_month::timestamp) AT TIME ZONE 'UTC' AS start_at,
                    (date_trunc('month', p_month::timestamp) + interval '1 month') AT TIME ZONE 'UTC' AS end_at),
  ledger AS (
    SELECT p.* FROM public.billing_payments p CROSS JOIN m
    WHERE p.occurred_at >= m.start_at AND p.occurred_at < m.end_at AND p.user_id IS NOT NULL
  )
  SELECT l.user_id, u.email::text, (array_agg(l.organisation_id ORDER BY l.occurred_at DESC))[1],
         COALESCE(sum(l.gross_pence) FILTER (WHERE l.kind = 'paid'), 0),
         COALESCE(sum(l.net_pence) FILTER (WHERE l.kind = 'paid'), 0) - COALESCE(sum(l.net_pence) FILTER (WHERE l.kind = 'refund'), 0),
         COALESCE(sum(l.gross_pence) FILTER (WHERE l.kind = 'refund'), 0),
         count(*) FILTER (WHERE l.kind = 'failed' AND NOT EXISTS (
           SELECT 1 FROM public.billing_payments x WHERE x.kind = 'paid' AND x.invoice_id = l.invoice_id)),
         CASE
           WHEN b.account_plan = 'premium' AND b.plan_status = 'trialing' THEN 'trial'
           WHEN b.account_plan = 'premium' THEN 'paying'
           WHEN b.free_access_ends_at IS NOT NULL AND b.free_access_ends_at > now() THEN 'locked'
           WHEN b.free_access_ends_at IS NOT NULL THEN 'paused'
           ELSE 'free'
         END
  FROM ledger l
  JOIN auth.users u ON u.id = l.user_id
  LEFT JOIN public.billing_profiles b ON b.user_id = l.user_id
  WHERE p_include_tests OR NOT public.lf_admin_is_test_email(u.email)
  GROUP BY l.user_id, u.email, b.account_plan, b.plan_status, b.free_access_ends_at
  ORDER BY u.email
  LIMIT 100000;
$$;

REVOKE ALL ON FUNCTION public.lf_admin_account_partner(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lf_admin_plan_snapshot(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lf_admin_revenue_month(date, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lf_admin_revenue_accounts(date, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lf_admin_account_partner(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.lf_admin_plan_snapshot(boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.lf_admin_revenue_month(date, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.lf_admin_revenue_accounts(date, boolean) TO service_role;
