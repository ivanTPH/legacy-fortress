-- Partner imagery and preview code (owner, 22 Dec 2026).
-- A partner can choose a warm illustration for its welcome page and Home (older people with loved ones, a walk
-- with the dog) and a small companion (robin, hedgehog), to soften the tone the way funeral-plan brands do.
-- The illustrations are Legacy Fortress's own artwork, shipped with the app; only the choice is stored here.
-- A partner's welcome page can also be kept behind a preview code until it goes live. Only a SHA-256 hash of the
-- code is stored. The code hides the welcome page; it is not an access control on anyone's data.
ALTER TABLE public.partner_brands
  ADD COLUMN IF NOT EXISTS scene text CHECK (scene IS NULL OR scene IN ('family', 'walk')),
  ADD COLUMN IF NOT EXISTS companion text CHECK (companion IS NULL OR companion IN ('robin', 'hedgehog')),
  ADD COLUMN IF NOT EXISTS preview_code_hash text CHECK (preview_code_hash IS NULL OR preview_code_hash ~ '^[0-9a-f]{64}$');
