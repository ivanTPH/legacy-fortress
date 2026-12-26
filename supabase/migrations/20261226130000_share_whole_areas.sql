-- Sharing whole areas (owner decision, 26 Dec 2026). The owner can give someone (typically a professional) whole
-- areas: Finances, Legal, Property, Business or Digital. Records already in those areas are chosen by the app in the
-- usual way (explicit asset_ids / record_ids, as today). This adds only the "and future ones" part: when the owner
-- adds a record to an area they've shared, it is added to that person's explicit list too.
--
-- Boundaries:
--  * Access checks are unchanged: they still read only the explicit asset_ids / record_ids.
--  * Only the owner's own grants ('owner_grant'), never authority or estate grants, and never an ended grant.
--  * The owner's choice is stored on the grant as permissions_override.shared_areas (and suggest_in_areas, for
--    letting them suggest documents on new records in those areas); only the owner can write grants.
--  * Every existing rule still applies to the added record (the Free plan limit, notifications, record history).
--    If any of them refuses, the record still saves and simply isn't added: saving a record never fails because
--    of this.
--  * Funeral wishes sit under Wishes & care, not Legal, so they're never added through Legal.

CREATE OR REPLACE FUNCTION lf_vault_access_private.share_new_item_by_area()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kind text := TG_ARGV[0];
  v_key text := TG_ARGV[0] || '_ids';
  v_area text;
  v_grant record;
BEGIN
  IF v_kind NOT IN ('asset', 'record') THEN RETURN NEW; END IF;
  v_area := CASE
    WHEN NEW.section_key = 'finances' THEN 'finances'
    WHEN NEW.section_key = 'legal' AND COALESCE(NEW.category_key, '') <> 'funeral-wishes' THEN 'legal'
    WHEN NEW.section_key = 'property' THEN 'property'
    WHEN NEW.section_key IN ('business', 'employment') THEN 'business'
    WHEN NEW.section_key = 'digital' THEN 'digital'
    ELSE NULL
  END;
  IF v_area IS NULL THEN RETURN NEW; END IF;

  FOR v_grant IN
    SELECT g.id, g.permissions_override
    FROM public.account_access_grants g
    WHERE g.owner_user_id = NEW.owner_user_id
      AND COALESCE(g.source, 'owner_grant') = 'owner_grant'
      AND jsonb_typeof(g.permissions_override -> 'shared_areas') = 'array'
      AND (g.permissions_override -> 'shared_areas') ? v_area
      AND (g.ends_at IS NULL OR g.ends_at > timezone('utc', now()))
  LOOP
    BEGIN
      UPDATE public.account_access_grants
        SET permissions_override = jsonb_set(
              permissions_override,
              ARRAY[v_key],
              COALESCE(permissions_override -> v_key, '[]'::jsonb) || to_jsonb(NEW.id::text)),
            updated_at = timezone('utc', now())
        WHERE id = v_grant.id
          AND NOT (COALESCE(permissions_override -> v_key, '[]'::jsonb) ? NEW.id::text);
      IF v_kind = 'asset' AND COALESCE((v_grant.permissions_override ->> 'suggest_in_areas')::boolean, false) THEN
        INSERT INTO public.record_suggestion_permissions (owner_user_id, grant_id, asset_id)
          VALUES (NEW.owner_user_id, v_grant.id, NEW.id)
          ON CONFLICT (grant_id, asset_id) DO NOTHING;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL; -- a refusal (for example the Free plan limit) leaves this record out; the record itself still saves
    END;
  END LOOP;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION lf_vault_access_private.share_new_item_by_area() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS assets_share_by_area ON public.assets;
CREATE TRIGGER assets_share_by_area AFTER INSERT ON public.assets
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.share_new_item_by_area('asset');

DROP TRIGGER IF EXISTS records_share_by_area ON public.records;
CREATE TRIGGER records_share_by_area AFTER INSERT ON public.records
  FOR EACH ROW EXECUTE FUNCTION lf_vault_access_private.share_new_item_by_area('record');
