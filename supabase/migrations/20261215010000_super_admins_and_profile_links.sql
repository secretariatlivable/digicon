/*
 * 20261215010000_super_admins_and_profile_links.sql
 *
 * Overview
 *   1. Super admins by verified email. Alvin Silva signs in with any of three
 *      addresses; each account becomes a super admin (profiles.role = 'admin',
 *      shown as super_admin in the app) with the title "Systems Architect,
 *      Developer, Programmer". The grant happens only once the address is
 *      confirmed (email_confirmed_at is set), so registering one of these
 *      addresses without access to its inbox grants nothing. Google sign-ins
 *      arrive already confirmed.
 *   2. Profile links: profiles.website and profiles.socials (up to 10
 *      {label, url} pairs, http/https only), editable in Settings.
 *
 * New tables
 *   digicon_super_admins — the allowlist. RLS on, no policies: no client can
 *   read or change it; edit it by migration only.
 *
 * Security
 *   Users still cannot change their own role or plan (profiles_protect_role).
 *   URL checks are CHECK constraints, so javascript:/data: links are rejected
 *   by the database whatever the client sends.
 *
 * Idempotent: safe to re-run.
 */

SET search_path = public;

/* ================================================================== */
/*  1. Super admins                                                    */
/* ================================================================== */

CREATE TABLE IF NOT EXISTS public.digicon_super_admins (
  email     text PRIMARY KEY CHECK (email = lower(btrim(email))),
  full_name text NOT NULL DEFAULT '',
  title     text NOT NULL DEFAULT ''
);

ALTER TABLE public.digicon_super_admins ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: invisible to anon and authenticated.
REVOKE ALL ON public.digicon_super_admins FROM anon, authenticated;

INSERT INTO public.digicon_super_admins (email, full_name, title) VALUES
  ('alvin.silva@asilvainnovations.com', 'Alvin Silva', 'Systems Architect, Developer, Programmer'),
  ('alvin.silva@cognitioplus.com',      'Alvin Silva', 'Systems Architect, Developer, Programmer'),
  ('alvinsilva77777@gmail.com',         'Alvin Silva', 'Systems Architect, Developer, Programmer')
ON CONFLICT (email) DO UPDATE
  SET full_name = EXCLUDED.full_name, title = EXCLUDED.title;

/**
 * Promotes one account if its confirmed email is on the allowlist. Sets the
 * name and title only where the profile has none, so later edits in Settings
 * are kept. Returns true when the account is (now) a super admin.
 */
CREATE OR REPLACE FUNCTION public.digicon_apply_super_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin public.digicon_super_admins;
BEGIN
  SELECT a.* INTO v_admin
    FROM auth.users u
    JOIN public.digicon_super_admins a ON a.email = lower(btrim(u.email))
   WHERE u.id = p_user_id AND u.email_confirmed_at IS NOT NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.profiles
     SET role = 'admin',
         full_name = coalesce(nullif(btrim(full_name), ''), v_admin.full_name),
         title = coalesce(nullif(btrim(title), ''), v_admin.title),
         updated_at = now()
   WHERE id = p_user_id;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_apply_super_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.digicon_apply_super_admin(uuid) FROM anon, authenticated;

/* Provisioning: create the profile, then apply the allowlist. */
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_meta jsonb := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
BEGIN
  INSERT INTO profiles (id, email, full_name, company_name, avatar_url)
  VALUES (
    NEW.id,
    coalesce(NEW.email, ''),
    left(coalesce(nullif(v_meta ->> 'full_name', ''), nullif(v_meta ->> 'name', ''), ''), 80),
    left(coalesce(v_meta ->> 'company_name', ''), 120),
    left(coalesce(nullif(v_meta ->> 'avatar_url', ''), nullif(v_meta ->> 'picture', ''), ''), 500)
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO eco_stats (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  PERFORM public.digicon_apply_super_admin(NEW.id);
  RETURN NEW;
END;
$$;

/* An email sign-up is promoted when its address is confirmed (or changed). */
CREATE OR REPLACE FUNCTION public.handle_user_email_confirmed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL
     AND (OLD.email_confirmed_at IS NULL OR NEW.email IS DISTINCT FROM OLD.email) THEN
    PERFORM public.digicon_apply_super_admin(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed
  AFTER UPDATE OF email_confirmed_at, email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_user_email_confirmed();

-- Existing accounts: promote now and give them the designated title.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT u.id, a.title
      FROM auth.users u
      JOIN public.digicon_super_admins a ON a.email = lower(btrim(u.email))
     WHERE u.email_confirmed_at IS NOT NULL
  LOOP
    PERFORM public.digicon_apply_super_admin(r.id);
    UPDATE public.profiles SET title = r.title WHERE id = r.id;
  END LOOP;
END $$;

/* ================================================================== */
/*  2. Website and social links on the profile                         */
/* ================================================================== */

/** True for '' or an http(s) URL without spaces, at most p_max characters. */
CREATE OR REPLACE FUNCTION public.digicon_valid_url(p_url text, p_max integer DEFAULT 300)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_url IS NOT NULL
     AND char_length(p_url) <= p_max
     AND (p_url = '' OR p_url ~* '^https?://[^\s/$.?#][^\s]*$');
$$;

/** A JSON array of at most 10 {label, url} objects with non-empty http(s) URLs. */
CREATE OR REPLACE FUNCTION public.digicon_valid_links(p_links jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_typeof(p_links) = 'array'
     AND jsonb_array_length(p_links) <= 10
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(p_links) AS link
        WHERE jsonb_typeof(link) <> 'object'
           OR jsonb_typeof(link -> 'label') <> 'string'
           OR jsonb_typeof(link -> 'url') <> 'string'
           OR char_length(link ->> 'label') NOT BETWEEN 1 AND 40
           OR link ->> 'url' = ''
           OR NOT public.digicon_valid_url(link ->> 'url', 300));
$$;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS website text  NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS socials jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_website_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_website_check
  CHECK (public.digicon_valid_url(website, 200));

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_socials_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_socials_check
  CHECK (public.digicon_valid_links(socials));
