/*
 * 20261216000000_oauth_clients_identity_only.sql
 *
 * Overview
 *   DigiCon can act as an OAuth 2.1 / OpenID Connect provider ("Sign in with
 *   DigiCon", consent screen at /oauth/consent). Supabase issues those apps
 *   ordinary user access tokens plus a `client_id` claim, and every existing
 *   RLS policy would accept them: an app the person approved for "sign in"
 *   could otherwise read their whole Relationship Workspace, and an admin's
 *   token could call admin functions.
 *
 *   Rule: a token that carries client_id is identity-only. It proves who the
 *   person is (the ID token and /auth/v1/userinfo are served by Supabase Auth,
 *   not by these tables). It cannot read or write any DigiCon table and cannot
 *   use paid or admin functions. The person's own DigiCon session (no
 *   client_id) is unaffected.
 *
 *   To grant a specific partner app data access later, add a permissive
 *   policy naming its client_id AND relax digicon_first_party() for that
 *   client; never loosen this for every client.
 *
 * New functions
 *   digicon_first_party() — true when the request is not from an OAuth client
 *
 * Security
 *   A RESTRICTIVE policy "first_party_only" on every RLS-enabled table in
 *   public, for the authenticated role. Restrictive policies are ANDed with
 *   the existing permissive ones, so nothing a first-party user could do
 *   before changes. digicon_is_admin() and digicon_require_feature() also
 *   refuse OAuth-client tokens.
 *
 * Idempotent: safe to re-run. Re-run after adding a table to cover it too.
 */

SET search_path = public;

CREATE OR REPLACE FUNCTION public.digicon_first_party()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(auth.jwt() ->> 'client_id', '') = '';
$$;

GRANT EXECUTE ON FUNCTION public.digicon_first_party() TO anon, authenticated, service_role;

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS first_party_only ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY first_party_only ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING (public.digicon_first_party()) WITH CHECK (public.digicon_first_party())',
      t.relname);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.digicon_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.digicon_first_party()
     AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin');
$$;

REVOKE ALL ON FUNCTION public.digicon_is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_is_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.digicon_require_feature(p_feature text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;
  IF NOT public.digicon_first_party() THEN
    RAISE EXCEPTION 'Not available to connected apps' USING ERRCODE = '42501';
  END IF;
  IF NOT public.digicon_is_paid(auth.uid()) THEN
    RAISE EXCEPTION 'Upgrade required to use: %', p_feature USING ERRCODE = 'DC402';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_require_feature(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_require_feature(text) TO authenticated;
