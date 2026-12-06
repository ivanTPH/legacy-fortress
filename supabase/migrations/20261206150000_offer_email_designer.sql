-- Offer email designer (owner, 6 Dec 2026: "more like Mailchimp", blocks with drag and drop, templates,
-- first-name personalisation, test emails). Campaigns keep their plain-text body (made from the blocks) for the
-- text version of the email and the offer page.
--
-- Boundaries: the only personal detail an email can carry is the recipient's first name from their account
-- (never anything from their Vault); blocks are validated by the server (no raw HTML is stored); templates and
-- campaigns stay service-role only.

ALTER TABLE public.admin_offer_campaigns
  ADD COLUMN content_blocks jsonb CHECK (content_blocks IS NULL OR (jsonb_typeof(content_blocks) = 'array' AND jsonb_array_length(content_blocks) BETWEEN 1 AND 40)),
  ADD COLUMN preheader text CHECK (preheader IS NULL OR char_length(preheader) <= 150),
  ADD COLUMN first_name_fallback text CHECK (first_name_fallback IS NULL OR char_length(first_name_fallback) BETWEEN 1 AND 40);

CREATE TABLE public.offer_email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  blocks jsonb NOT NULL CHECK (jsonb_typeof(blocks) = 'array' AND jsonb_array_length(blocks) BETWEEN 1 AND 40),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  archived_at timestamptz
);

ALTER TABLE public.offer_email_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.offer_email_templates FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.offer_email_templates TO service_role;

-- The design is locked with the rest of the campaign once it has been submitted.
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
    OR NEW.content_blocks IS DISTINCT FROM OLD.content_blocks OR NEW.preheader IS DISTINCT FROM OLD.preheader
    OR NEW.first_name_fallback IS DISTINCT FROM OLD.first_name_fallback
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

REVOKE ALL ON FUNCTION public.lf_admin_offer_campaign_guard() FROM PUBLIC, anon, authenticated;
