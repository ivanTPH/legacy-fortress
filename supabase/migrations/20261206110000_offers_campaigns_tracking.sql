-- Offers from Platform Admin (owner, 5–6 Dec 2026). Replaces the unapplied 20261205200000 draft.
--
-- Boundaries:
-- * Admin builds an audience from fixed choices and only ever sees counts; who is in it never leaves the server.
-- * Only people who chose "Send me offers" receive anything; choices that use Vault details also need
--   "Use my Vault details to personalise offers". Test accounts are never emailed. One offer per person per 30 days.
-- * Links may only go to an approved provider's website, through a Legacy Fortress link that counts clicks.
--   Claims are counted on the Legacy Fortress offer page. Counts only: no record of who clicked or claimed.
-- * The person who writes a campaign cannot approve it; nothing is sent until a second admin approves.
-- * All tables are service-role only (no access for signed-in people or anon). Offer images are public files
--   in their own bucket because email apps must load them; they hold no customer data.

CREATE TABLE public.offer_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  website_url text NOT NULL CHECK (website_url ~ '^https://[A-Za-z0-9.-]+(/[^\s]*)?$'),
  website_host text NOT NULL CHECK (website_host ~ '^[a-z0-9.-]+$'),
  logo_path text CHECK (logo_path IS NULL OR logo_path ~ '^providers/[A-Za-z0-9/_.-]+$'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE public.offer_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  definition jsonb NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  archived_at timestamptz
);

CREATE TABLE public.admin_offer_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 150),
  heading text CHECK (heading IS NULL OR char_length(heading) <= 150),
  body_text text NOT NULL CHECK (char_length(body_text) BETWEEN 1 AND 5000),
  image_path text CHECK (image_path IS NULL OR image_path ~ '^campaigns/[A-Za-z0-9/_.-]+$'),
  provider_id uuid NOT NULL REFERENCES public.offer_providers(id) ON DELETE RESTRICT,
  offer_code text CHECK (offer_code IS NULL OR offer_code ~ '^[A-Z0-9-]{3,30}$'),
  offer_details text CHECK (offer_details IS NULL OR char_length(offer_details) <= 1000),
  page_token text NOT NULL UNIQUE CHECK (char_length(page_token) >= 16),
  audience jsonb NOT NULL,
  uses_vault_details boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'awaiting_approval', 'approved', 'sending', 'sent', 'cancelled')),
  approved_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  audience_count integer NOT NULL DEFAULT 0 CHECK (audience_count >= 0),
  eligible_count integer NOT NULL DEFAULT 0 CHECK (eligible_count >= 0),
  sent_count integer NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  not_sent_count integer NOT NULL DEFAULT 0 CHECK (not_sent_count >= 0),
  page_views integer NOT NULL DEFAULT 0 CHECK (page_views >= 0),
  claims integer NOT NULL DEFAULT 0 CHECK (claims >= 0),
  unsubscribes integer NOT NULL DEFAULT 0 CHECK (unsubscribes >= 0),
  sent_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT admin_offer_campaigns_second_person CHECK (approved_by IS NULL OR approved_by <> created_by),
  CONSTRAINT admin_offer_campaigns_approved CHECK ((status IN ('approved', 'sending', 'sent')) = (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  CONSTRAINT admin_offer_campaigns_sent CHECK ((status IN ('sending', 'sent')) = (sent_at IS NOT NULL AND sent_by IS NOT NULL))
);

CREATE TABLE public.admin_offer_campaign_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.admin_offer_campaigns(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60),
  target_url text NOT NULL CHECK (target_url ~ '^https://[A-Za-z0-9.-]+(/[^\s]*)?$'),
  token text NOT NULL UNIQUE CHECK (char_length(token) >= 16),
  position smallint NOT NULL DEFAULT 0,
  clicks integer NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- Who an offer went to: needed for the 30-day limit and unsubscribe links. Never shown in Admin.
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
CREATE INDEX admin_offer_campaign_links_campaign_idx ON public.admin_offer_campaign_links (campaign_id, position);
CREATE INDEX admin_offer_campaign_sends_user_idx ON public.admin_offer_campaign_sends (user_id, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['offer_providers', 'offer_segments', 'admin_offer_campaigns', 'admin_offer_campaign_links', 'admin_offer_campaign_sends'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Words, audience and links can't change after a campaign leaves draft; a finished campaign can't reopen.
CREATE OR REPLACE FUNCTION public.lf_admin_offer_campaign_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.status <> 'draft' AND (
    NEW.subject IS DISTINCT FROM OLD.subject OR NEW.heading IS DISTINCT FROM OLD.heading OR NEW.body_text IS DISTINCT FROM OLD.body_text
    OR NEW.image_path IS DISTINCT FROM OLD.image_path OR NEW.provider_id IS DISTINCT FROM OLD.provider_id OR NEW.offer_code IS DISTINCT FROM OLD.offer_code
    OR NEW.offer_details IS DISTINCT FROM OLD.offer_details OR NEW.audience IS DISTINCT FROM OLD.audience
  ) THEN
    RAISE EXCEPTION 'A campaign cannot be changed once it has been submitted';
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

CREATE OR REPLACE FUNCTION public.lf_admin_offer_link_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE v_status text;
BEGIN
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

CREATE TRIGGER admin_offer_link_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_offer_campaign_links
  FOR EACH ROW EXECUTE FUNCTION public.lf_admin_offer_link_guard();

-- Counting, one step at a time so two clicks at once are both counted. Returns where to go (links) or nothing.
CREATE OR REPLACE FUNCTION public.lf_offer_count_click(p_token text)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.admin_offer_campaign_links l SET clicks = l.clicks + 1
  FROM public.admin_offer_campaigns c
  WHERE l.token = p_token AND c.id = l.campaign_id AND c.status = 'sent'
  RETURNING l.target_url;
$$;

CREATE OR REPLACE FUNCTION public.lf_offer_count_page(p_token text, p_kind text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_kind = 'view' THEN
    UPDATE public.admin_offer_campaigns SET page_views = page_views + 1 WHERE page_token = p_token AND status = 'sent';
  ELSIF p_kind = 'claim' THEN
    UPDATE public.admin_offer_campaigns SET claims = claims + 1 WHERE page_token = p_token AND status = 'sent';
  ELSIF p_kind = 'unsubscribe' THEN
    UPDATE public.admin_offer_campaigns SET unsubscribes = unsubscribes + 1 WHERE id::text = p_token;
  ELSE
    RETURN false;
  END IF;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.lf_admin_offer_campaign_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lf_admin_offer_link_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lf_offer_count_click(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lf_offer_count_page(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lf_offer_count_click(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.lf_offer_count_page(text, text) TO service_role;

-- Offer pictures and provider logos (official files only). Public because email apps load them; images only.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('offer-images', 'offer-images', true, 2097152, ARRAY['image/png', 'image/jpeg'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
