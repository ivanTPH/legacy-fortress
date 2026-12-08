-- Partner links and branding (owner approved the design, 8 Dec 2026).
--
-- A partner (an enterprise organisation) gets one or more referral codes, e.g. /p/coop. Someone who signs up through
-- a partner's link is recorded as that partner's customer; the link in place when they first pay wins, and after that
-- the customer stays with that partner. Only an admin can move a customer, with a reason, and that is audited.
-- A partner's published branding (logo, colours, icon style) changes how the app looks for its customers only.
-- Data, functions, permissions and security are the same for everyone.
--
-- Only the server (service role) reads or writes these tables; signed-in users and visitors have no direct access.

CREATE TABLE IF NOT EXISTS public.partner_brands (
  organisation_id uuid PRIMARY KEY REFERENCES public.enterprise_organisations(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
  logo_path text CHECK (logo_path IS NULL OR logo_path ~ '^partners/[0-9a-f-]{36}\.(png|jpg)$'),
  primary_color text NOT NULL DEFAULT '#8C4A32' CHECK (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  accent_color text NOT NULL DEFAULT '#8C4A32' CHECK (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  icon_style text NOT NULL DEFAULT 'rounded' CHECK (icon_style IN ('rounded', 'outlined')),
  support_email text CHECK (support_email IS NULL OR (char_length(support_email) <= 200 AND position('@' IN support_email) > 1)),
  support_phone text CHECK (support_phone IS NULL OR char_length(support_phone) <= 40),
  welcome_text text CHECK (welcome_text IS NULL OR char_length(welcome_text) <= 400),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.partner_referral_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.enterprise_organisations(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  label text CHECK (label IS NULL OR char_length(label) <= 80),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
CREATE INDEX IF NOT EXISTS partner_referral_codes_org_idx ON public.partner_referral_codes (organisation_id);

-- One row per customer who came through a partner link. Pending until their first payment; then locked.
CREATE TABLE IF NOT EXISTS public.partner_referrals (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organisation_id uuid NOT NULL REFERENCES public.enterprise_organisations(id) ON DELETE RESTRICT,
  code_id uuid REFERENCES public.partner_referral_codes(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'attributed')),
  referred_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  attributed_at timestamptz,
  reassigned_at timestamptz,
  reassigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reassigned_reason text CHECK (reassigned_reason IS NULL OR char_length(reassigned_reason) BETWEEN 5 AND 500),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CHECK ((status = 'attributed') = (attributed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS partner_referrals_org_status_idx ON public.partner_referrals (organisation_id, status);

-- Once attributed, a customer can only move with an admin reason recorded alongside.
CREATE OR REPLACE FUNCTION public.lf_guard_partner_referral()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status = 'attributed' THEN
    IF NEW.status <> 'attributed' THEN
      RAISE EXCEPTION 'An attributed customer stays attributed' USING ERRCODE = '42501';
    END IF;
    IF NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
       AND (NEW.reassigned_reason IS NULL OR NEW.reassigned_by IS NULL OR NEW.reassigned_at IS NULL
            OR NEW.reassigned_at IS NOT DISTINCT FROM OLD.reassigned_at) THEN
      RAISE EXCEPTION 'Moving a customer between partners needs an admin and a reason' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.updated_at := timezone('utc', now());
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS partner_referrals_guard ON public.partner_referrals;
CREATE TRIGGER partner_referrals_guard BEFORE UPDATE ON public.partner_referrals
  FOR EACH ROW EXECUTE FUNCTION public.lf_guard_partner_referral();

ALTER TABLE public.partner_brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partner_referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partner_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.partner_brands, public.partner_referral_codes, public.partner_referrals FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.partner_brands, public.partner_referral_codes, public.partner_referrals TO service_role;
