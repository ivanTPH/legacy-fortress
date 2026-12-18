-- Admin account search and counts, done in the database (owner, 17 Dec 2026: "quicker, more efficient and resilient").
-- Before: every Admin page fetched every sign-in account through the Auth API (up to 50 requests of 200) into memory.
-- After: one query, newest first, searchable, paged, with exact counts.
-- Server only: callable by the service role alone (Admin routes, which already check the Admin's role). Returns
-- account identifiers only (id, email, name, dates); never record names, values or documents. Read-only.

CREATE OR REPLACE FUNCTION public.lf_admin_is_test_email(p_email text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  -- Matches isTestAccountEmail in lib/admin/operations.ts: reserved example and .test/.invalid/.localhost addresses.
  SELECT coalesce(
    split_part(lower(btrim(p_email)), '@', 2) ~ '^example\.(test|com|net|org)$'
    OR split_part(lower(btrim(p_email)), '@', 2) ~ '\.(test|invalid|localhost)$',
    false);
$$;

CREATE OR REPLACE FUNCTION public.lf_admin_accounts(
  p_query text DEFAULT NULL,
  p_include_tests boolean DEFAULT false,
  p_only_ids uuid[] DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid, email text, display_name text, created_at timestamptz, last_sign_in_at timestamptz,
  email_confirmed_at timestamptz, is_test boolean, total_count bigint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH q AS (SELECT nullif(lower(btrim(coalesce(p_query, ''))), '') AS term),
  matched AS (
    SELECT u.id, u.email::text AS email,
           coalesce(u.raw_user_meta_data ->> 'display_name', u.raw_user_meta_data ->> 'full_name') AS display_name,
           u.created_at, u.last_sign_in_at, u.email_confirmed_at,
           public.lf_admin_is_test_email(u.email) AS is_test
    FROM auth.users u, q
    WHERE u.deleted_at IS NULL
      AND (p_only_ids IS NULL OR u.id = ANY (p_only_ids))
      -- Test accounts are hidden from the plain list unless asked for; a search finds them (as before).
      AND (p_include_tests OR q.term IS NOT NULL OR NOT public.lf_admin_is_test_email(u.email))
      AND (q.term IS NULL
           OR strpos(lower(coalesce(u.email, '')), q.term) > 0
           OR strpos(lower(coalesce(u.raw_user_meta_data ->> 'display_name', u.raw_user_meta_data ->> 'full_name', '')), q.term) > 0)
  )
  SELECT m.id, m.email, m.display_name, m.created_at, m.last_sign_in_at, m.email_confirmed_at, m.is_test,
         count(*) OVER () AS total_count
  FROM matched m
  ORDER BY m.created_at DESC NULLS LAST, m.id
  LIMIT least(greatest(coalesce(p_limit, 20), 1), 5000)
  OFFSET greatest(coalesce(p_offset, 0), 0);
$$;

CREATE OR REPLACE FUNCTION public.lf_admin_account_counts(p_since timestamptz DEFAULT NULL)
RETURNS TABLE (total bigint, tests bigint, customers bigint, new_customers_since bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT count(*),
         count(*) FILTER (WHERE public.lf_admin_is_test_email(u.email)),
         count(*) FILTER (WHERE NOT public.lf_admin_is_test_email(u.email)),
         count(*) FILTER (WHERE NOT public.lf_admin_is_test_email(u.email) AND p_since IS NOT NULL AND u.created_at >= p_since)
  FROM auth.users u
  WHERE u.deleted_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.lf_admin_test_account_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.id FROM auth.users u WHERE public.lf_admin_is_test_email(u.email);
$$;

REVOKE ALL ON FUNCTION public.lf_admin_is_test_email(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lf_admin_accounts(text, boolean, uuid[], integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lf_admin_account_counts(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lf_admin_test_account_ids() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lf_admin_is_test_email(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.lf_admin_accounts(text, boolean, uuid[], integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.lf_admin_account_counts(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.lf_admin_test_account_ids() TO service_role;
