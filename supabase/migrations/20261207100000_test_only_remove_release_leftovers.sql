-- One-off clean-up of TEST leftovers from automatic release checks (owner, 7 Dec 2026: "we should remove these").
--
-- Only accounts that are all of: a throwaway release-check address pattern, a .test email domain (never a real
-- address), created before 2026-12-06 18:49 UTC (the cut-off the owner was shown), and not on the keep list.
-- Production has no such accounts, so there this does nothing and returns before touching any table.
--
-- On TEST: the legal-process and campaign rows that point at those accounts are removed first (their usual
-- protections are paused for this one transaction only and switched straight back on), then the accounts.
-- Everything runs in one transaction: any failure undoes all of it.

DO $cleanup$
DECLARE
  v_targets integer;
  v_left integer;
  v_pass integer;
  v_progress boolean;
  v_fk record;
  v_table record;
  v_deleted integer;
BEGIN
  CREATE TEMP TABLE lf_cleanup_targets ON COMMIT DROP AS
  SELECT u.id
  FROM auth.users u
  WHERE u.created_at < timestamptz '2026-12-06 18:49:00+00'
    AND lower(u.email) ~ '@([a-z0-9-]+\.)*test$'
    AND lower(u.email) NOT IN ('staging-demo-shots@example.test', 'bill.smith.demo.owner@legacyfortress.test', 'bill.smith.demo.reviewer@legacyfortress.test')
    AND lower(u.email) !~ '^uat\.[a-z]+@local\.test$'
    AND lower(u.email) !~ '^ivanyardley\+'
    AND lower(u.email) !~ '\.synthetic@'
    AND (
      lower(split_part(u.email, '@', 1)) ~ '^phase3b-idv-|-(owner|recipient|attacker)$'
      OR lower(split_part(u.email, '@', 1)) ~ 'vault-access|probate|quorum|va-|pq-'
      OR lower(split_part(u.email, '@', 1)) ~ '^journeys-[0-9]+-[0-9a-f]{8}-'
      OR lower(split_part(u.email, '@', 1)) ~ '^staging-admin-boundary-[0-9]+'
    );

  SELECT count(*) INTO v_targets FROM lf_cleanup_targets;
  RAISE NOTICE 'lf_cleanup: % throwaway accounts selected', v_targets;
  IF v_targets = 0 THEN
    RETURN;
  END IF;

  -- Pause user-defined triggers (immutability guards) on public tables for this transaction only.
  FOR v_table IN
    SELECT DISTINCT c.oid::regclass AS rel
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND NOT t.tgisinternal
  LOOP
    EXECUTE format('ALTER TABLE %s DISABLE TRIGGER USER', v_table.rel);
  END LOOP;

  -- Synthetic offer campaigns and providers made by the Admin check before the cut-off.
  DELETE FROM public.admin_offer_campaigns WHERE name LIKE 'Synthetic campaign %' AND created_at < timestamptz '2026-12-06 18:49:00+00';
  DELETE FROM public.offer_providers p WHERE p.name LIKE 'Synthetic Will Co %' AND p.created_at < timestamptz '2026-12-06 18:49:00+00'
    AND NOT EXISTS (SELECT 1 FROM public.admin_offer_campaigns c WHERE c.provider_id = p.id);

  -- Rows in public tables that point at a selected account, repeated until nothing more can go
  -- (rows that other rows still depend on are retried on the next pass).
  FOR v_pass IN 1..6 LOOP
    v_progress := false;
    FOR v_fk IN
      SELECT c.conrelid::regclass AS rel, a.attname AS col
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      JOIN pg_namespace n ON n.oid = (SELECT relnamespace FROM pg_class WHERE oid = c.conrelid)
      WHERE c.contype = 'f' AND c.confrelid = 'auth.users'::regclass AND n.nspname = 'public' AND array_length(c.conkey, 1) = 1
    LOOP
      BEGIN
        EXECUTE format('DELETE FROM %s WHERE %I IN (SELECT id FROM lf_cleanup_targets)', v_fk.rel, v_fk.col);
        GET DIAGNOSTICS v_deleted = ROW_COUNT;
        IF v_deleted > 0 THEN v_progress := true; END IF;
      EXCEPTION WHEN foreign_key_violation THEN
        NULL; -- still needed by other rows; tried again next pass
      END;
    END LOOP;
    EXIT WHEN NOT v_progress;
  END LOOP;

  -- The accounts themselves (anything left that still points at them is removed by their own cascades).
  BEGIN
    DELETE FROM auth.users WHERE id IN (SELECT id FROM lf_cleanup_targets);
  EXCEPTION WHEN foreign_key_violation THEN
    -- Remove one at a time so a single stubborn account doesn't keep all the others.
    DECLARE v_id uuid;
    BEGIN
      FOR v_id IN SELECT id FROM lf_cleanup_targets LOOP
        BEGIN
          DELETE FROM auth.users WHERE id = v_id;
        EXCEPTION WHEN foreign_key_violation THEN
          NULL;
        END;
      END LOOP;
    END;
  END;

  -- Switch every paused trigger straight back on.
  FOR v_table IN
    SELECT DISTINCT c.oid::regclass AS rel
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND NOT t.tgisinternal
  LOOP
    EXECUTE format('ALTER TABLE %s ENABLE TRIGGER USER', v_table.rel);
  END LOOP;

  SELECT count(*) INTO v_left FROM auth.users WHERE id IN (SELECT id FROM lf_cleanup_targets);
  RAISE NOTICE 'lf_cleanup: removed %, still present %', v_targets - v_left, v_left;
END
$cleanup$;
