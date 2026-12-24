-- Owner decision (24 Dec 2026): documents on a Will or a power of attorney say what they are (the original, a codicil,
-- a revocation, a registration notice, a disclaimer, or other) and the date on the document, so a record can show them
-- in date order. Optional labels only: no access rule, owner or file identity changes. Existing owner-only RLS applies.
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS attachment_role text
    CHECK (attachment_role IS NULL OR attachment_role IN ('original', 'codicil', 'revocation', 'registration_notice', 'disclaimer', 'other')),
  ADD COLUMN IF NOT EXISTS dated_on date
    CHECK (dated_on IS NULL OR (dated_on >= DATE '1900-01-01' AND dated_on <= DATE '2200-12-31'));

ALTER TABLE public.attachments
  ADD COLUMN IF NOT EXISTS attachment_role text
    CHECK (attachment_role IS NULL OR attachment_role IN ('original', 'codicil', 'revocation', 'registration_notice', 'disclaimer', 'other')),
  ADD COLUMN IF NOT EXISTS dated_on date
    CHECK (dated_on IS NULL OR (dated_on >= DATE '1900-01-01' AND dated_on <= DATE '2200-12-31'));

COMMENT ON COLUMN public.documents.attachment_role IS 'What the document is, for Wills and powers of attorney (owner, 24 Dec 2026).';
COMMENT ON COLUMN public.documents.dated_on IS 'The date on the document, as the owner gives it.';
COMMENT ON COLUMN public.attachments.attachment_role IS 'What the document is, for Wills and powers of attorney (owner, 24 Dec 2026).';
COMMENT ON COLUMN public.attachments.dated_on IS 'The date on the document, as the owner gives it.';
