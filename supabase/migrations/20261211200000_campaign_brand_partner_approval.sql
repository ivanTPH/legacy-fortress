-- Campaigns: the brand follows who the customers belong to, and a partner approves mail sent in its name
-- (owner, 11 Dec 2026: "Partner approves").
--
-- * A campaign to a partner's customers is sent in that partner's brand, and only to that partner's customers.
--   A campaign to direct customers is sent as Legacy Fortress. The brand is fixed with the rest of the campaign
--   once it leaves draft.
-- * A partner-branded campaign needs the partner's approval (someone at that partner, not the admin who wrote
--   it) as well as a second Legacy Fortress admin's. The database refuses approval or sending without it.
-- * If the partner declines, the campaign goes back to draft with their note.
-- * Service role only, as before: signed-in users and visitors have no direct access.

ALTER TABLE public.admin_offer_campaigns
  ADD COLUMN IF NOT EXISTS brand_organisation_id uuid REFERENCES public.enterprise_organisations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS partner_approval text NOT NULL DEFAULT 'not_needed'
    CHECK (partner_approval IN ('not_needed', 'waiting', 'approved', 'declined')),
  ADD COLUMN IF NOT EXISTS partner_decided_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS partner_decided_at timestamptz,
  ADD COLUMN IF NOT EXISTS partner_note text CHECK (partner_note IS NULL OR char_length(partner_note) <= 500);

ALTER TABLE public.admin_offer_campaigns
  -- The brand is the partner whose customers it goes to.
  ADD CONSTRAINT admin_offer_campaigns_brand_is_audience
    CHECK (brand_organisation_id IS NULL OR audience->>'organisationId' = brand_organisation_id::text),
  -- Only a partner-branded campaign has a partner approval to wait for.
  ADD CONSTRAINT admin_offer_campaigns_partner_approval_needed
    CHECK ((brand_organisation_id IS NULL) = (partner_approval = 'not_needed')),
  -- No approval or sending in a partner's name without the partner's yes.
  ADD CONSTRAINT admin_offer_campaigns_partner_approved_first
    CHECK (status NOT IN ('approved', 'sending', 'sent') OR brand_organisation_id IS NULL OR partner_approval = 'approved'),
  ADD CONSTRAINT admin_offer_campaigns_partner_decision
    CHECK ((partner_approval IN ('approved', 'declined')) = (partner_decided_by IS NOT NULL AND partner_decided_at IS NOT NULL)),
  -- The partner's decision is never the writer's own.
  ADD CONSTRAINT admin_offer_campaigns_partner_not_writer
    CHECK (partner_decided_by IS NULL OR partner_decided_by <> created_by);

CREATE INDEX IF NOT EXISTS admin_offer_campaigns_partner_waiting_idx
  ON public.admin_offer_campaigns (brand_organisation_id, partner_approval);

-- The brand is locked with the words and audience; a partner decides only while the campaign waits for approval.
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
    OR NEW.brand_organisation_id IS DISTINCT FROM OLD.brand_organisation_id
  ) THEN
    RAISE EXCEPTION 'A campaign cannot be changed once it has been submitted';
  END IF;
  IF OLD.status IN ('sent', 'cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'A finished campaign cannot be reopened';
  END IF;
  IF NEW.partner_approval IN ('approved', 'declined') AND NEW.partner_approval IS DISTINCT FROM OLD.partner_approval
     AND OLD.status <> 'awaiting_approval' THEN
    RAISE EXCEPTION 'A partner can only decide on a campaign that is waiting for approval';
  END IF;
  IF OLD.partner_approval = 'approved' AND NEW.partner_approval IS DISTINCT FROM OLD.partner_approval AND OLD.status <> 'draft'
     AND NEW.status NOT IN ('draft', 'cancelled') THEN
    RAISE EXCEPTION 'A partner approval cannot be changed while the campaign is going ahead';
  END IF;
  NEW.updated_at := timezone('utc', now());
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.lf_admin_offer_campaign_guard() FROM PUBLIC, anon, authenticated;
