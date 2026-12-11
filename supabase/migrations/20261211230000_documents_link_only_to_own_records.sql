-- Cross-account security test finding (11 Dec 2026). An owner could create a document row in their own name that
-- pointed at another owner's possession, wallet or record. Nothing of the other owner's could be read, changed or
-- opened (every such check passed), but the link itself should be refused. This tightens the owner policies so a
-- document or attachment can only point at the owner's own possession, wallet and record.
--
-- Only owner policies change, and only by adding a condition: nothing anyone can do today becomes newly allowed.
-- The server (service role) is unaffected.

CREATE OR REPLACE FUNCTION public.lf_owner_links_own(p_owner uuid, p_asset uuid, p_wallet uuid, p_record uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- A possession must be the owner's, and the wallet the possession's own; without a possession, the wallet must
  -- be the owner's. A record must be the owner's.
  SELECT CASE
           WHEN p_asset IS NOT NULL THEN EXISTS (
             SELECT 1 FROM public.assets a
             WHERE a.id = p_asset AND a.owner_user_id = p_owner AND (p_wallet IS NULL OR a.wallet_id = p_wallet))
           ELSE (p_wallet IS NULL OR EXISTS (SELECT 1 FROM public.wallets w WHERE w.id = p_wallet AND w.owner_user_id = p_owner))
         END
     AND (p_record IS NULL OR EXISTS (SELECT 1 FROM public.records r WHERE r.id = p_record AND r.owner_user_id = p_owner));
$$;
REVOKE ALL ON FUNCTION public.lf_owner_links_own(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lf_owner_links_own(uuid, uuid, uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS documents_owner_insert ON public.documents;
CREATE POLICY documents_owner_insert ON public.documents
  FOR INSERT WITH CHECK (
    auth.uid() = owner_user_id AND public.lf_vault_allows_owner_mutation(owner_user_id)
    AND public.lf_owner_links_own(owner_user_id, asset_id, wallet_id, NULL)
  );
DROP POLICY IF EXISTS documents_owner_update ON public.documents;
CREATE POLICY documents_owner_update ON public.documents
  FOR UPDATE USING (auth.uid() = owner_user_id AND public.lf_vault_allows_owner_mutation(owner_user_id))
  WITH CHECK (
    auth.uid() = owner_user_id AND public.lf_vault_allows_owner_mutation(owner_user_id)
    AND public.lf_owner_links_own(owner_user_id, asset_id, wallet_id, NULL)
  );

DROP POLICY IF EXISTS attachments_owner_insert ON public.attachments;
CREATE POLICY attachments_owner_insert ON public.attachments
  FOR INSERT WITH CHECK (
    auth.uid() = owner_user_id AND public.lf_vault_allows_owner_mutation(owner_user_id)
    AND public.lf_owner_links_own(owner_user_id, NULL, NULL, record_id)
  );
DROP POLICY IF EXISTS attachments_owner_update ON public.attachments;
CREATE POLICY attachments_owner_update ON public.attachments
  FOR UPDATE USING (auth.uid() = owner_user_id AND public.lf_vault_allows_owner_mutation(owner_user_id))
  WITH CHECK (
    auth.uid() = owner_user_id AND public.lf_vault_allows_owner_mutation(owner_user_id)
    AND public.lf_owner_links_own(owner_user_id, NULL, NULL, record_id)
  );
