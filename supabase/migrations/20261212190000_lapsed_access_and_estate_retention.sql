-- Payment stopped, and the period after a death (owner decisions, 12 Dec 2026).
--
-- 1. Payment stopped. billing_profiles.free_access_ends_at holds the end of the 30-day notice that starts when Premium
--    ends (Stripe has already retried the card for about three weeks; or it was cancelled; or a partner arrangement
--    ended). From now on:
--      * Day 0 (Premium ends): the vault is LOCKED. Nobody signed in can add or change records, documents, people,
--        invitations or nominations in it: not the owner, not anyone it was shared with. Viewing still works.
--        (Accounts on the old free plan that were given notice by Admin stay as they were told: locked only from
--        their date.)
--      * Day 30 (the date): the vault is PAUSED. People it was shared with can't open it (enforced here, in the one
--        check every shared read goes through: lf_linked_grant_satisfies_identity); the owner sees only "restart
--        Premium / get a copy / close" (enforced in the app).
--      * Loved ones can still tell us something has happened: reporting a death and showing a power of attorney
--        run on the server and do not depend on payment.
--    Exceptions: attorneys and deputies (grants with source 'legal_authority', given only after a registered LPA or
--    court order is checked) keep view access; after a confirmed death the vault is in ESTATE_LOCKED, where only
--    estate-release grants work, and those don't depend on payment. Paying again clears free_access_ends_at, which
--    unlocks and restores everything. Nothing is deleted here; closing a vault that stays unpaid (15 months after
--    Premium ended, after final notices) is confirmed by a person on the team.
--
-- 2. After a confirmed death. When a vault enters ESTATE_LOCKED a server-only row records:
--      * access_ends_at  = confirmation + 3 years: the people the owner named can use the vault until then;
--      * retain_until    = confirmation + 7 years: after access ends the vault is kept, unseen, until then, then
--                          becomes due for deletion (a person on the team confirms each deletion).
--    Staff can extend either date on an executor's request. If the death report is withdrawn and the owner recovers
--    (back to OWNER_ACTIVE), the row is removed.
--
-- New tables are server-only (row-level security on, no policies, no grants to anon or authenticated). No existing
-- policy is loosened; existing functions gain extra conditions that can only refuse more often.

CREATE TABLE IF NOT EXISTS public.lf_estate_retention (
  owner_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  estate_locked_at timestamptz NOT NULL,
  access_ends_at timestamptz NOT NULL,
  retain_until timestamptz NOT NULL,
  notice_stage smallint NOT NULL DEFAULT 0,        -- 0 none, 1 six-month notice sent, 2 one-month notice sent, 3 ended notice sent
  extended_by_user_id uuid,
  extended_reason text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT lf_estate_retention_dates CHECK (access_ends_at > estate_locked_at AND retain_until >= access_ends_at),
  CONSTRAINT lf_estate_retention_stage CHECK (notice_stage BETWEEN 0 AND 3)
);
ALTER TABLE public.lf_estate_retention ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lf_estate_retention FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.lf_estate_retention IS
  'After a confirmed death: named people can use the vault until access_ends_at (3 years), it is kept unseen until retain_until (7 years). Server only.';

-- Emails sent while payment is stopped, once each per notice period: owner reminders, the gentle check-in to loved
-- ones, "paused", and the final notices before closing. Server only.
CREATE TABLE IF NOT EXISTS public.lf_access_notices (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ends_at timestamptz NOT NULL,                     -- the free_access_ends_at these emails were for
  kind text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  recipients integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, ends_at, kind),
  CONSTRAINT lf_access_notices_kind CHECK (kind IN ('owner_reminder', 'owner_final_reminder', 'loved_ones_check_in', 'paused', 'closing_90', 'closing_30'))
);
ALTER TABLE public.lf_access_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lf_access_notices FROM PUBLIC, anon, authenticated;

-- Start (or clear) the retention dates when the vault's lifecycle changes.
CREATE OR REPLACE FUNCTION lf_vault_access_private.sync_estate_retention()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.vault_lifecycle_state IS NOT DISTINCT FROM OLD.vault_lifecycle_state THEN RETURN NEW; END IF;
  IF NEW.vault_lifecycle_state = 'ESTATE_LOCKED' THEN
    INSERT INTO public.lf_estate_retention (owner_user_id, estate_locked_at, access_ends_at, retain_until)
    VALUES (NEW.owner_user_id, timezone('utc', now()), timezone('utc', now()) + interval '3 years', timezone('utc', now()) + interval '7 years')
    ON CONFLICT (owner_user_id) DO NOTHING;
  ELSIF NEW.vault_lifecycle_state = 'OWNER_ACTIVE' THEN
    DELETE FROM public.lf_estate_retention WHERE owner_user_id = NEW.owner_user_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.sync_estate_retention() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS wallets_sync_estate_retention ON public.wallets;
CREATE TRIGGER wallets_sync_estate_retention AFTER UPDATE OF vault_lifecycle_state ON public.wallets
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.sync_estate_retention();

-- Vaults already confirmed before today start their clock from when they were locked.
INSERT INTO public.lf_estate_retention (owner_user_id, estate_locked_at, access_ends_at, retain_until)
SELECT DISTINCT ON (w.owner_user_id) w.owner_user_id, w.vault_lifecycle_changed_at,
       w.vault_lifecycle_changed_at + interval '3 years', w.vault_lifecycle_changed_at + interval '7 years'
FROM public.wallets w
WHERE w.vault_lifecycle_state = 'ESTATE_LOCKED' AND w.status = 'active' AND w.owner_user_id IS NOT NULL
ORDER BY w.owner_user_id, w.updated_at DESC
ON CONFLICT (owner_user_id) DO NOTHING;

-- LOCKED: Premium has ended and the notice is running (or over). For old free-plan accounts given notice by Admin, only
-- once their date has passed, as their email said. Never while a death is being handled (the vault isn't OWNER_ACTIVE).
CREATE OR REPLACE FUNCTION lf_vault_access_private.owner_vault_locked(p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.billing_profiles b
    WHERE b.user_id = p_owner
      AND b.account_plan IS DISTINCT FROM 'premium'
      AND b.free_access_ends_at IS NOT NULL
      AND (b.free_access_ends_at <= now() OR b.plan_source IN ('stripe', 'partner_ended'))
  ) AND COALESCE((
    SELECT w.vault_lifecycle_state FROM public.wallets w
    WHERE w.owner_user_id = p_owner AND w.status = 'active'
    ORDER BY w.updated_at DESC LIMIT 1
  ), 'OWNER_ACTIVE') = 'OWNER_ACTIVE';
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.owner_vault_locked(uuid) FROM PUBLIC, anon, authenticated;

-- The existing write check (same triggers on records, assets, entries, documents, attachments, invitations,
-- nominations and suggestion permissions) now refuses everyone signed in while the vault is locked, not only the
-- owner. The server is unaffected, help requests stay open, and the owner can still delete.
CREATE OR REPLACE FUNCTION lf_vault_access_private.enforce_free_access_ended()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_owner uuid := COALESCE(v_new->>'owner_user_id', v_new->>'user_id')::uuid;
BEGIN
  IF auth.uid() IS NULL OR v_owner IS NULL THEN RETURN NEW; END IF;
  IF v_new->>'section_key' = 'support' THEN RETURN NEW; END IF;  -- help requests stay open
  IF auth.uid() = v_owner AND TG_OP = 'UPDATE' AND (v_new->>'deleted_at') IS NOT NULL AND (to_jsonb(OLD)->>'deleted_at') IS NULL THEN RETURN NEW; END IF;
  IF lf_vault_access_private.owner_vault_locked(v_owner) THEN
    RAISE EXCEPTION 'PLAN_LIMIT_FREE_ENDED: This vault is locked until Premium restarts' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.enforce_free_access_ended() FROM PUBLIC, anon, authenticated;

-- True while the people named for after a death may still use the vault (no row = no limit yet).
CREATE OR REPLACE FUNCTION lf_vault_access_private.estate_access_open(p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.lf_estate_retention r
    WHERE r.owner_user_id = p_owner AND r.access_ends_at <= now()
  );
$$;
REVOKE ALL ON FUNCTION lf_vault_access_private.estate_access_open(uuid) FROM PUBLIC, anon, authenticated;

-- The single check behind every linked read (records, assets, entries, documents, attachments, files).
-- Same as before, plus: shared access pauses when the owner's payment has stopped for 30 days (attorneys and deputies
-- excepted), and estate-release access ends 3 years after the death was confirmed.
CREATE OR REPLACE FUNCTION public.lf_linked_grant_satisfies_identity(p_grant public.account_access_grants)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT
    p_grant.linked_user_id = auth.uid()
    AND p_grant.activation_status = ANY(ARRAY['verified','active'])
    AND public.lf_identity_assurance_level(p_grant.linked_user_id) >= COALESCE(p_grant.required_identity_level, 2)
    AND CASE WHEN p_grant.source = 'estate_release'
             THEN public.lf_vault_lifecycle_state(p_grant.owner_user_id) = 'ESTATE_LOCKED'
             ELSE public.lf_vault_lifecycle_state(p_grant.owner_user_id) = 'OWNER_ACTIVE' END
    AND p_grant.paused_at IS NULL
    AND (p_grant.ends_at IS NULL OR p_grant.ends_at > timezone('utc', now()))
    AND CASE WHEN p_grant.source = 'estate_release' THEN lf_vault_access_private.estate_access_open(p_grant.owner_user_id)
             WHEN p_grant.source = 'legal_authority' THEN true
             ELSE NOT lf_vault_access_private.owner_free_access_ended(p_grant.owner_user_id) END;
$$;

-- Lets a person who was given access see that the vault is unavailable for now (and nothing else: not why, not
-- whose payment). Returns false for anyone without a grant on that vault.
CREATE OR REPLACE FUNCTION public.lf_linked_vault_paused(p_owner_user_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.account_access_grants g
    WHERE g.owner_user_id = p_owner_user_id
      AND g.linked_user_id = auth.uid()
      AND g.activation_status IN ('verified', 'active')
      AND CASE WHEN g.source = 'estate_release' THEN NOT lf_vault_access_private.estate_access_open(g.owner_user_id)
               WHEN g.source = 'legal_authority' THEN false
               ELSE lf_vault_access_private.owner_free_access_ended(g.owner_user_id) END
  );
$$;
REVOKE ALL ON FUNCTION public.lf_linked_vault_paused(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lf_linked_vault_paused(uuid) TO authenticated;
