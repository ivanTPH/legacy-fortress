-- Family memories (owner, 17 Dec 2026): letters, photos, short videos and voice recordings, each addressed to named
-- people, delivered only after the owner's death has been verified.
--
-- Rules:
-- * The owner chooses each recipient from their own People. Choosing is the grant: an invitation, a sign-up or an ID
--   check never gives access by itself, and nothing reaches anyone while the owner is alive.
-- * Delivery is "after_death", or "on_date": after the death AND on or after a chosen date (an 18th birthday, a
--   wedding). A date that has passed while the owner is alive delivers nothing.
-- * A memory is delivered when, all at once: the vault is ESTATE_LOCKED; there is a confirmed death report with a
--   death certificate; the estate window is still open (3 years, lf_vault_access_private.estate_access_open); the
--   memory is marked ready and not deleted; the person is signed in as the linked account of a chosen recipient; and
--   that account has passed the ID check (level 2, as for every other release).
-- * Files live in a private bucket under users/<owner>/memories/<memory id>/. A memory can only point at a file in
--   its owner's own folder for that memory, so a recipient can never be led to anyone else's file.
-- * Premium only (owner, 17 Dec 2026): adding, changing, choosing people and uploading need Premium (paid or through a
--   partner). Deleting always works, and memories already made are still delivered if the plan later ends.
-- * 2 GB per owner. While a vault is locked for payment, nothing new can be added (the owner can still delete).
-- * Admin and staff get nothing new here.

CREATE SCHEMA IF NOT EXISTS lf_memories_private;
REVOKE ALL ON SCHEMA lf_memories_private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.family_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'letter',
  title text NOT NULL,
  -- How the owner signs it ("Dad", "Mum and Dad"): recipients can't read the owner's profile, so this says who it's from.
  from_name text,
  body text,
  storage_bucket text,
  storage_path text,
  file_name text,
  mime_type text,
  size_bytes bigint,
  duration_seconds integer,
  delivery text NOT NULL DEFAULT 'after_death',
  deliver_on date,
  status text NOT NULL DEFAULT 'draft',
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT family_memories_kind_check CHECK (kind IN ('letter', 'photo', 'video', 'audio', 'document')),
  CONSTRAINT family_memories_title_check CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  CONSTRAINT family_memories_from_check CHECK (from_name IS NULL OR char_length(btrim(from_name)) BETWEEN 1 AND 120),
  CONSTRAINT family_memories_body_check CHECK (body IS NULL OR char_length(body) <= 20000),
  CONSTRAINT family_memories_delivery_check CHECK (delivery IN ('after_death', 'on_date')),
  CONSTRAINT family_memories_date_check CHECK ((delivery = 'on_date') = (deliver_on IS NOT NULL)),
  CONSTRAINT family_memories_status_check CHECK (status IN ('draft', 'ready')),
  CONSTRAINT family_memories_file_check CHECK (
    (storage_path IS NULL AND storage_bucket IS NULL)
    OR (storage_bucket = 'family-memories' AND storage_path LIKE 'users/' || owner_user_id::text || '/memories/' || id::text || '/%')
  ),
  CONSTRAINT family_memories_size_check CHECK (size_bytes IS NULL OR size_bytes BETWEEN 0 AND 262144000),
  CONSTRAINT family_memories_duration_check CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 0 AND 3600),
  CONSTRAINT family_memories_content_check CHECK (kind <> 'letter' OR body IS NOT NULL OR storage_path IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS family_memories_owner_idx ON public.family_memories (owner_user_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.family_memory_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_id uuid NOT NULL REFERENCES public.family_memories(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT family_memory_recipients_unique UNIQUE (memory_id, contact_id)
);
CREATE INDEX IF NOT EXISTS family_memory_recipients_contact_idx ON public.family_memory_recipients (contact_id);

-- A recipient row must belong to the memory's owner, and name one of the owner's own contacts.
CREATE OR REPLACE FUNCTION lf_memories_private.check_recipient()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.family_memories m WHERE m.id = NEW.memory_id AND m.owner_user_id = NEW.owner_user_id) THEN
    RAISE EXCEPTION 'MEMORY_NOT_YOURS: That memory is not in this Vault' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = NEW.contact_id AND c.owner_user_id = NEW.owner_user_id) THEN
    RAISE EXCEPTION 'MEMORY_RECIPIENT_NOT_YOURS: Choose someone from your own People' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION lf_memories_private.check_recipient() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS family_memory_recipients_check ON public.family_memory_recipients;
CREATE TRIGGER family_memory_recipients_check BEFORE INSERT OR UPDATE ON public.family_memory_recipients
  FOR EACH ROW EXECUTE FUNCTION lf_memories_private.check_recipient();

-- Owner and recipients can't be moved to another vault or memory after the fact.
CREATE OR REPLACE FUNCTION lf_memories_private.freeze_owner()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
    RAISE EXCEPTION 'A memory stays in the Vault it was made in' USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := timezone('utc', now());
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION lf_memories_private.freeze_owner() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS family_memories_freeze_owner ON public.family_memories;
CREATE TRIGGER family_memories_freeze_owner BEFORE UPDATE ON public.family_memories
  FOR EACH ROW EXECUTE FUNCTION lf_memories_private.freeze_owner();

-- Locked for payment: the same check as every other part of the vault (adds and edits refused, deleting allowed).
DROP TRIGGER IF EXISTS family_memories_free_access_ended ON public.family_memories;
CREATE TRIGGER family_memories_free_access_ended BEFORE INSERT OR UPDATE ON public.family_memories
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();
DROP TRIGGER IF EXISTS family_memory_recipients_free_access_ended ON public.family_memory_recipients;
CREATE TRIGGER family_memory_recipients_free_access_ended BEFORE INSERT OR UPDATE ON public.family_memory_recipients
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.enforce_free_access_ended();

-- Premium (paid or through a partner).
CREATE OR REPLACE FUNCTION lf_memories_private.owner_is_premium(p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.billing_profiles b WHERE b.user_id = p_owner AND b.account_plan = 'premium');
$$;
REVOKE ALL ON FUNCTION lf_memories_private.owner_is_premium(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION lf_memories_private.owner_is_premium(uuid) TO authenticated;

-- True when the owner's death has been verified and the estate window is still open.
CREATE OR REPLACE FUNCTION lf_memories_private.owner_released(p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((
      SELECT w.vault_lifecycle_state FROM public.wallets w
      WHERE w.owner_user_id = p_owner AND w.status = 'active'
      ORDER BY w.updated_at DESC LIMIT 1
    ), 'OWNER_ACTIVE') = 'ESTATE_LOCKED'
    AND EXISTS (
      SELECT 1 FROM public.death_reports d
      WHERE d.owner_user_id = p_owner AND d.status = 'confirmed'
        AND EXISTS (SELECT 1 FROM public.death_report_evidence e
                    WHERE e.death_report_id = d.id AND e.deleted_at IS NULL AND e.evidence_type = 'death_certificate')
    )
    AND lf_vault_access_private.estate_access_open(p_owner);
$$;
REVOKE ALL ON FUNCTION lf_memories_private.owner_released(uuid) FROM PUBLIC, anon, authenticated;

-- The single check for a recipient: is this memory delivered to the person signed in?
CREATE OR REPLACE FUNCTION public.lf_memory_delivered_to_me(p_memory_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.family_memories m
      JOIN public.family_memory_recipients r ON r.memory_id = m.id AND r.owner_user_id = m.owner_user_id
      JOIN public.contacts c ON c.id = r.contact_id AND c.owner_user_id = m.owner_user_id
      WHERE m.id = p_memory_id
        AND m.deleted_at IS NULL
        AND m.status = 'ready'
        AND m.owner_user_id <> auth.uid()
        AND c.linked_user_id = auth.uid()
        AND (m.delivery = 'after_death' OR (m.delivery = 'on_date' AND m.deliver_on <= (timezone('utc', now()))::date))
        AND public.lf_identity_assurance_level(auth.uid()) >= 2
        AND lf_memories_private.owner_released(m.owner_user_id)
    );
$$;
REVOKE ALL ON FUNCTION public.lf_memory_delivered_to_me(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lf_memory_delivered_to_me(uuid) TO authenticated;

ALTER TABLE public.family_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_memory_recipients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.family_memories FROM anon;
REVOKE ALL ON public.family_memory_recipients FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.family_memories TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.family_memory_recipients TO authenticated;

DROP POLICY IF EXISTS family_memories_owner_select ON public.family_memories;
CREATE POLICY family_memories_owner_select ON public.family_memories
  FOR SELECT TO authenticated USING (owner_user_id = auth.uid());
DROP POLICY IF EXISTS family_memories_recipient_select ON public.family_memories;
CREATE POLICY family_memories_recipient_select ON public.family_memories
  FOR SELECT TO authenticated USING (public.lf_memory_delivered_to_me(id));
DROP POLICY IF EXISTS family_memories_owner_insert ON public.family_memories;
CREATE POLICY family_memories_owner_insert ON public.family_memories
  FOR INSERT TO authenticated WITH CHECK (owner_user_id = auth.uid() AND public.lf_vault_allows_owner_mutation(auth.uid())
    AND lf_memories_private.owner_is_premium(auth.uid()));
DROP POLICY IF EXISTS family_memories_owner_update ON public.family_memories;
CREATE POLICY family_memories_owner_update ON public.family_memories
  FOR UPDATE TO authenticated USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid() AND public.lf_vault_allows_owner_mutation(auth.uid())
    AND lf_memories_private.owner_is_premium(auth.uid()));
DROP POLICY IF EXISTS family_memories_owner_delete ON public.family_memories;
CREATE POLICY family_memories_owner_delete ON public.family_memories
  FOR DELETE TO authenticated USING (owner_user_id = auth.uid());

DROP POLICY IF EXISTS family_memory_recipients_owner_select ON public.family_memory_recipients;
CREATE POLICY family_memory_recipients_owner_select ON public.family_memory_recipients
  FOR SELECT TO authenticated USING (owner_user_id = auth.uid());
DROP POLICY IF EXISTS family_memory_recipients_owner_insert ON public.family_memory_recipients;
CREATE POLICY family_memory_recipients_owner_insert ON public.family_memory_recipients
  FOR INSERT TO authenticated WITH CHECK (owner_user_id = auth.uid() AND public.lf_vault_allows_owner_mutation(auth.uid())
    AND lf_memories_private.owner_is_premium(auth.uid()));
DROP POLICY IF EXISTS family_memory_recipients_owner_delete ON public.family_memory_recipients;
CREATE POLICY family_memory_recipients_owner_delete ON public.family_memory_recipients
  FOR DELETE TO authenticated USING (owner_user_id = auth.uid());

-- Storage: a private bucket, 250 MB a file.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'family-memories', 'family-memories', false, 262144000,
  ARRAY['image/jpeg','image/png','image/heic','image/heif','image/webp',
        'video/mp4','video/quicktime','video/webm',
        'audio/mpeg','audio/mp4','audio/x-m4a','audio/aac','audio/webm','audio/wav',
        'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name, public = false, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types, updated_at = now();

-- Space used in the owner's memories folder.
CREATE OR REPLACE FUNCTION lf_memories_private.storage_used(p_owner uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(sum(COALESCE((o.metadata ->> 'size')::bigint, 0)), 0)::bigint
  FROM storage.objects o
  WHERE o.bucket_id = 'family-memories' AND o.name LIKE 'users/' || p_owner::text || '/%';
$$;
REVOKE ALL ON FUNCTION lf_memories_private.storage_used(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lf_my_memory_storage()
RETURNS TABLE (used_bytes bigint, limit_bytes bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT lf_memories_private.storage_used(auth.uid()), 2147483648::bigint WHERE auth.uid() IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.lf_my_memory_storage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lf_my_memory_storage() TO authenticated;

-- A recipient may read a file only when it belongs to a memory delivered to them.
CREATE OR REPLACE FUNCTION public.lf_memory_allows_storage_object(p_bucket_id text, p_object_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_bucket_id = 'family-memories'
    AND EXISTS (
      SELECT 1 FROM public.family_memories m
      WHERE m.storage_bucket = p_bucket_id
        AND m.storage_path = p_object_name
        AND split_part(p_object_name, '/', 2) = m.owner_user_id::text
        AND public.lf_memory_delivered_to_me(m.id)
    );
$$;
REVOKE ALL ON FUNCTION public.lf_memory_allows_storage_object(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lf_memory_allows_storage_object(text, text) TO authenticated;

-- Room to upload: Premium, under 2 GB, the vault open for changes and not locked for payment.
CREATE OR REPLACE FUNCTION lf_memories_private.owner_can_upload()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.lf_vault_allows_owner_mutation(auth.uid())
    AND NOT lf_vault_access_private.owner_vault_locked(auth.uid())
    AND lf_memories_private.owner_is_premium(auth.uid())
    AND lf_memories_private.storage_used(auth.uid()) < 2147483648;
$$;
REVOKE ALL ON FUNCTION lf_memories_private.owner_can_upload() FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA lf_memories_private TO authenticated;
GRANT EXECUTE ON FUNCTION lf_memories_private.owner_can_upload() TO authenticated;

DROP POLICY IF EXISTS family_memories_files_owner_select ON storage.objects;
CREATE POLICY family_memories_files_owner_select ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'family-memories'
    AND split_part(name, '/', 1) = 'users' AND split_part(name, '/', 2) = auth.uid()::text
  );
DROP POLICY IF EXISTS family_memories_files_recipient_select ON storage.objects;
CREATE POLICY family_memories_files_recipient_select ON storage.objects
  FOR SELECT TO authenticated USING (public.lf_memory_allows_storage_object(bucket_id, name));
DROP POLICY IF EXISTS family_memories_files_owner_insert ON storage.objects;
CREATE POLICY family_memories_files_owner_insert ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'family-memories'
    AND split_part(name, '/', 1) = 'users' AND split_part(name, '/', 2) = auth.uid()::text
    AND split_part(name, '/', 3) = 'memories'
    AND lf_memories_private.owner_can_upload()
  );
DROP POLICY IF EXISTS family_memories_files_owner_delete ON storage.objects;
CREATE POLICY family_memories_files_owner_delete ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'family-memories'
    AND split_part(name, '/', 1) = 'users' AND split_part(name, '/', 2) = auth.uid()::text
  );
