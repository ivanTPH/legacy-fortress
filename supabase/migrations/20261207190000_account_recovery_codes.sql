-- Printable recovery codes for two-step sign-in (owner approved the design, 7 Dec 2026).
-- Ten single-use codes per person, stored only as hashes. Used when someone can't use their face, fingerprint,
-- app or text code: a correct code removes their two-step methods so they can sign in and set them up again.
-- Only the server (service role) reads or writes these tables; signed-in users have no direct access.

CREATE TABLE IF NOT EXISTS public.account_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS account_recovery_codes_user_idx ON public.account_recovery_codes (user_id);

-- Failed attempts, for the limit of 5 wrong codes an hour per person.
CREATE TABLE IF NOT EXISTS public.account_recovery_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS account_recovery_attempts_user_idx ON public.account_recovery_attempts (user_id, attempted_at);

ALTER TABLE public.account_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_recovery_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_recovery_codes, public.account_recovery_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_recovery_codes, public.account_recovery_attempts TO service_role;
