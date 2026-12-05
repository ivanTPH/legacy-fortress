-- Offer campaigns from Platform Admin (owner, 5 Dec 2026: "segment parts of the DB and personalise marketing
-- emails ... rather than emailing everyone with the same offers").
--
-- Boundaries:
-- * Admin chooses an audience from fixed filters and only ever sees counts. Who is in it never leaves the server.
-- * Only people who said "Send me offers" receive anything; filters that use Vault details (Wills, executors,
--   record types, value bands) also need "Use my Vault details to personalise offers".
-- * Test accounts are never emailed. Every email carries a one-click unsubscribe.
-- * Both tables are service-role only: no access for signed-in people or anon, so no list can be read or exported.

CREATE TABLE public.admin_offer_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 150),
  body_text text NOT NULL CHECK (char_length(body_text) BETWEEN 1 AND 5000),
  audience jsonb NOT NULL DEFAULT '{}'::jsonb,
  uses_vault_details boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sending', 'sent', 'cancelled')),
  audience_count integer NOT NULL DEFAULT 0 CHECK (audience_count >= 0),
  eligible_count integer NOT NULL DEFAULT 0 CHECK (eligible_count >= 0),
  sent_count integer NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  suppressed_count integer NOT NULL DEFAULT 0 CHECK (suppressed_count >= 0),
  sent_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT admin_offer_campaigns_sent CHECK ((status IN ('sent', 'sending')) = (sent_at IS NOT NULL AND sent_by IS NOT NULL))
);

CREATE TABLE public.admin_offer_campaign_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.admin_offer_campaigns(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('sent', 'failed', 'suppressed_test', 'unsubscribed')),
  unsubscribe_token text NOT NULL UNIQUE CHECK (char_length(unsubscribe_token) >= 32),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  unsubscribed_at timestamptz,
  UNIQUE (campaign_id, user_id)
);

CREATE INDEX admin_offer_campaigns_created_idx ON public.admin_offer_campaigns (created_at DESC);
CREATE INDEX admin_offer_campaign_sends_user_idx ON public.admin_offer_campaign_sends (user_id);

ALTER TABLE public.admin_offer_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_offer_campaign_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_offer_campaigns FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.admin_offer_campaign_sends FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_offer_campaigns TO service_role;
GRANT ALL ON public.admin_offer_campaign_sends TO service_role;

-- A campaign's words and audience can't change once it starts sending.
CREATE OR REPLACE FUNCTION public.lf_admin_offer_campaign_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.status <> 'draft' AND (NEW.subject IS DISTINCT FROM OLD.subject OR NEW.body_text IS DISTINCT FROM OLD.body_text OR NEW.audience IS DISTINCT FROM OLD.audience) THEN
    RAISE EXCEPTION 'A campaign cannot be changed once sending has started';
  END IF;
  IF OLD.status IN ('sent', 'cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'A finished campaign cannot be reopened';
  END IF;
  NEW.updated_at := timezone('utc', now());
  RETURN NEW;
END;
$$;

CREATE TRIGGER admin_offer_campaign_guard
  BEFORE UPDATE ON public.admin_offer_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.lf_admin_offer_campaign_guard();

REVOKE ALL ON FUNCTION public.lf_admin_offer_campaign_guard() FROM PUBLIC, anon, authenticated;
