/*
  # Notifications

  1. Overview
     An in-app notification centre for every relevant DigiCon feature: new connections
     from a public card, follow-up digests, nudges, plan activation / expiry / changes,
     welcome, Super Admin announcements, new blog articles, and admin alerts.
     Rows store a `kind` plus `data`; the app renders the text in the reader's language.
     Spec: docs/superpowers/specs/2026-12-18-notifications-languages-theme-design.md

  2. New tables / columns
     - `notifications`  one row per user per event. `dedupe_key` makes scheduled jobs idempotent.
     - `announcements`  the Super Admin's announcement history.
     - `profiles.notification_prefs` jsonb of category → boolean (absent = on).
     - `profiles.theme` light | dark | system (language already lives in `profiles.language`).

  3. New functions
     - `digicon_notify(...)`                        internal: create one notification (prefs + dedupe).
     - `digicon_run_daily_notifications()`          digests, nudges, plan expiry, retention.
     - `digicon_admin_run_daily_notifications()`    the same, for a super admin to trigger.
     - `digicon_admin_announce(title, body, link, audience)`.
     - `digicon_mark_all_notifications_read()`.

  4. Triggers
     relationships (public card capture), profiles (sign-up, onboarding, plan changes),
     blog_posts (first publish). `digicon_admin_set_plan` is redefined to mark admin changes.

  5. Security
     - RLS: users read and delete their own rows and may update only `read_at`.
       Clients can never insert; rows come from SECURITY DEFINER functions and triggers.
     - `first_party_only` restrictive policy, as on every other table.
     - `digicon_notify` and the daily job are not executable by anon/authenticated.
     - Links are limited to site paths or https URLs.
     - Billing and account notifications ignore opt-outs; `admin` reaches super admins only.

  6. Scheduling and delivery
     - pg_cron runs the daily job at 07:00 Asia/Manila (23:00 UTC) when the extension exists.
     - `notifications` joins the `supabase_realtime` publication when it exists.

  Idempotent: safe to re-run.
*/

/* ------------------------------------------------------------------ */
/*  Tables                                                             */
/* ------------------------------------------------------------------ */

CREATE TABLE IF NOT EXISTS public.notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  category    text NOT NULL,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  title       text,
  body        text,
  link        text NOT NULL DEFAULT '',
  dedupe_key  text,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_category_check
    CHECK (category IN ('connections', 'followups', 'billing', 'account', 'announcements', 'admin')),
  CONSTRAINT notifications_kind_length CHECK (char_length(kind) BETWEEN 1 AND 60),
  CONSTRAINT notifications_text_length CHECK (
    char_length(coalesce(title, '')) <= 120 AND char_length(coalesce(body, '')) <= 1000),
  CONSTRAINT notifications_link_safe CHECK (
    link = '' OR link ~ '^/(?!/)' OR link ~ '^https://[^\s]+$')
);

CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_idx
  ON public.notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_unread_idx
  ON public.notifications (user_id) WHERE read_at IS NULL;

/*
 * Which scheduled notifications were already sent, kept apart from the rows
 * people can delete: deleting a notification must not make the daily job send
 * it again. Only definer functions touch it (RLS on, no policies, no grants).
 */
CREATE TABLE IF NOT EXISTS public.notification_dedupe (
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dedupe_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dedupe_key)
);
ALTER TABLE public.notification_dedupe ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_dedupe FROM anon, authenticated;
GRANT ALL ON public.notification_dedupe TO service_role;

-- Rows created before the ledger existed count as sent.
INSERT INTO public.notification_dedupe (user_id, dedupe_key, created_at)
SELECT user_id, dedupe_key, created_at FROM public.notifications WHERE dedupe_key IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.announcements (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL,
  body        text NOT NULL DEFAULT '',
  link        text NOT NULL DEFAULT '',
  audience    text NOT NULL DEFAULT 'all',
  recipients  integer NOT NULL DEFAULT 0,
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT announcements_audience_check CHECK (audience IN ('all', 'paid', 'free')),
  CONSTRAINT announcements_lengths CHECK (
    char_length(title) BETWEEN 1 AND 120 AND char_length(body) <= 1000),
  CONSTRAINT announcements_link_safe CHECK (
    link = '' OR link ~ '^/(?!/)' OR link ~ '^https://[^\s]+$')
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS notification_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Theme choice follows the user across devices (language already lives in profiles.language).
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS theme text NOT NULL DEFAULT 'system';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_theme_check') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_theme_check CHECK (theme IN ('light', 'dark', 'system'));
  END IF;
END $$;

/* ------------------------------------------------------------------ */
/*  Security                                                           */
/* ------------------------------------------------------------------ */

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.notifications FROM anon, authenticated;
GRANT SELECT, DELETE ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;

REVOKE ALL ON public.announcements FROM anon, authenticated;
GRANT SELECT ON public.announcements TO authenticated;
GRANT ALL ON public.announcements TO service_role;

DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications FOR SELECT
  TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_update_own ON public.notifications FOR UPDATE
  TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_delete_own ON public.notifications;
CREATE POLICY notifications_delete_own ON public.notifications FOR DELETE
  TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS announcements_admin_read ON public.announcements;
CREATE POLICY announcements_admin_read ON public.announcements FOR SELECT
  TO authenticated USING (public.digicon_is_admin());

-- Same restrictive policy every other table carries ("Sign in with DigiCon" tokens
-- from other apps are identity-only).
DROP POLICY IF EXISTS first_party_only ON public.notifications;
CREATE POLICY first_party_only ON public.notifications AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.digicon_first_party()) WITH CHECK (public.digicon_first_party());
DROP POLICY IF EXISTS first_party_only ON public.announcements;
CREATE POLICY first_party_only ON public.announcements AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.digicon_first_party()) WITH CHECK (public.digicon_first_party());

/* ------------------------------------------------------------------ */
/*  Core: create one notification                                      */
/* ------------------------------------------------------------------ */

CREATE OR REPLACE FUNCTION public.digicon_notify(
  p_user     uuid,
  p_kind     text,
  p_category text,
  p_data     jsonb DEFAULT '{}'::jsonb,
  p_link     text  DEFAULT '',
  p_dedupe   text  DEFAULT NULL,
  p_title    text  DEFAULT NULL,
  p_body     text  DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prefs jsonb;
  v_id    uuid;
BEGIN
  IF p_user IS NULL THEN
    RETURN NULL;
  END IF;

  -- Billing and account notifications are about the user's money and access: always sent.
  IF p_category NOT IN ('billing', 'account') THEN
    SELECT notification_prefs INTO v_prefs FROM public.profiles WHERE id = p_user;
    IF coalesce(v_prefs ->> p_category, 'true') = 'false' THEN
      RETURN NULL;
    END IF;
  END IF;

  -- A scheduled notification is sent at most once, even if the user deleted it since.
  IF p_dedupe IS NOT NULL THEN
    INSERT INTO public.notification_dedupe (user_id, dedupe_key)
    VALUES (p_user, p_dedupe)
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO public.notifications (user_id, kind, category, data, link, dedupe_key, title, body)
  VALUES (p_user, p_kind, p_category, coalesce(p_data, '{}'::jsonb), coalesce(p_link, ''),
          p_dedupe, left(p_title, 120), left(p_body, 1000))
  ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_notify(uuid, text, text, jsonb, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.digicon_notify(uuid, text, text, jsonb, text, text, text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digicon_notify(uuid, text, text, jsonb, text, text, text, text) TO service_role;

/* Super admins (role = 'admin') get the `admin` category. */
CREATE OR REPLACE FUNCTION public.digicon_notify_admins(
  p_kind text, p_data jsonb, p_link text, p_dedupe text, p_except uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.profiles WHERE role = 'admin' AND id IS DISTINCT FROM p_except LOOP
    PERFORM public.digicon_notify(r.id, p_kind, 'admin', p_data, p_link, p_dedupe);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_notify_admins(text, jsonb, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.digicon_notify_admins(text, jsonb, text, text, uuid) FROM anon, authenticated;

/* A profile's effective plan at a given (plan, expiry) — mirrors active_plan_for. */
CREATE OR REPLACE FUNCTION public.digicon_is_paid_state(p_plan text, p_expires timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE  -- reads now(): never IMMUTABLE, or the planner may fold a stale answer
SET search_path = public, pg_temp
AS $$
  SELECT p_plan IN ('pro', 'business') AND (p_expires IS NULL OR p_expires > now());
$$;

/* ------------------------------------------------------------------ */
/*  Triggers                                                           */
/* ------------------------------------------------------------------ */

-- A visitor shared their details from the owner's public card.
CREATE OR REPLACE FUNCTION public.notify_relationship_from_card()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.digicon_notify(
    NEW.user_id, 'connection.new', 'connections',
    jsonb_build_object('name', NEW.name, 'company', coalesce(NEW.company, ''),
                       'message', left(coalesce(NEW.notes, ''), 140), 'relationship_id', NEW.id),
    '/contacts/' || NEW.id, 'conn:' || NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS relationships_notify_card_trg ON public.relationships;
CREATE TRIGGER relationships_notify_card_trg
  AFTER INSERT ON public.relationships
  FOR EACH ROW WHEN (NEW.source = 'public_card')
  EXECUTE FUNCTION public.notify_relationship_from_card();

-- New account → tell super admins.
/*
 * Deleting a contact (for example at the visitor's request, under the Data
 * Privacy Act) also deletes the notifications that carry their details.
 */
CREATE OR REPLACE FUNCTION public.forget_relationship_notifications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.notifications
   WHERE user_id = OLD.user_id
     AND kind IN ('connection.new', 'connection.nudge')
     AND link = '/contacts/' || OLD.id;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.forget_relationship_notifications() FROM PUBLIC;

DROP TRIGGER IF EXISTS forget_relationship_notifications_trg ON public.relationships;
CREATE TRIGGER forget_relationship_notifications_trg
  AFTER DELETE ON public.relationships
  FOR EACH ROW EXECUTE FUNCTION public.forget_relationship_notifications();

CREATE OR REPLACE FUNCTION public.notify_profile_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.digicon_notify_admins(
    'admin.signup',
    jsonb_build_object('name', coalesce(nullif(NEW.full_name, ''), NEW.email), 'user_id', NEW.id),
    '/admin', 'signup:' || NEW.id, NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS profiles_notify_created_trg ON public.profiles;
CREATE TRIGGER profiles_notify_created_trg
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.notify_profile_created();

-- Onboarding finished → welcome.
CREATE OR REPLACE FUNCTION public.notify_profile_onboarded()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.digicon_notify(NEW.id, 'account.welcome', 'account',
    jsonb_build_object('name', NEW.full_name), '/share', 'welcome');
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS profiles_notify_onboarded_trg ON public.profiles;
CREATE TRIGGER profiles_notify_onboarded_trg
  AFTER UPDATE OF onboarded ON public.profiles
  FOR EACH ROW WHEN (NEW.onboarded AND NOT OLD.onboarded)
  EXECUTE FUNCTION public.notify_profile_onboarded();

-- Plan changes: payment (activation / renewal) or a Super Admin change.
CREATE OR REPLACE FUNCTION public.notify_profile_plan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_was_paid boolean := public.digicon_is_paid_state(OLD.plan, OLD.plan_expires_at);
  v_is_paid  boolean := public.digicon_is_paid_state(NEW.plan, NEW.plan_expires_at);
  v_name     text    := coalesce(nullif(NEW.full_name, ''), NEW.email);
BEGIN
  IF coalesce(current_setting('digicon.admin_action', true), '') = 'on' THEN
    PERFORM public.digicon_notify(NEW.id, 'billing.changed', 'billing',
      jsonb_build_object('plan', CASE WHEN v_is_paid THEN NEW.plan ELSE 'free' END),
      '/billing', 'changed:' || NEW.plan || ':' || extract(epoch FROM now())::bigint);
    RETURN NULL;
  END IF;

  -- A paid term started or was extended (the payment path always sets an expiry).
  IF v_is_paid AND NEW.plan_expires_at IS NOT NULL
     AND NEW.plan_expires_at IS DISTINCT FROM OLD.plan_expires_at THEN
    PERFORM public.digicon_notify(NEW.id, 'billing.activated', 'billing',
      jsonb_build_object('plan', NEW.plan, 'expires_at', NEW.plan_expires_at),
      '/billing', 'activated:' || to_char(NEW.plan_expires_at AT TIME ZONE 'Asia/Manila', 'YYYYMMDDHH24MISS'));
    IF NOT v_was_paid THEN
      PERFORM public.digicon_notify_admins('admin.paid',
        jsonb_build_object('name', v_name, 'plan', NEW.plan, 'user_id', NEW.id),
        '/admin', 'paid:' || NEW.id || ':' || to_char(NEW.plan_expires_at AT TIME ZONE 'Asia/Manila', 'YYYYMMDD'), NEW.id);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS profiles_notify_plan_trg ON public.profiles;
CREATE TRIGGER profiles_notify_plan_trg
  AFTER UPDATE OF plan, plan_expires_at ON public.profiles
  FOR EACH ROW
  WHEN (NEW.plan IS DISTINCT FROM OLD.plan OR NEW.plan_expires_at IS DISTINCT FROM OLD.plan_expires_at)
  EXECUTE FUNCTION public.notify_profile_plan();

-- Redefined (from 20261215020000) only to mark the change as an admin action.
CREATE OR REPLACE FUNCTION public.digicon_admin_set_plan(p_user_id uuid, p_plan text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile public.profiles;
BEGIN
  PERFORM public.digicon_require_admin();
  IF p_plan NOT IN ('free', 'pro') THEN
    RAISE EXCEPTION 'Plan must be free or pro' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('digicon.admin_action', 'on', true);
  UPDATE public.profiles SET plan = p_plan, plan_expires_at = NULL, updated_at = now()
   WHERE id = p_user_id RETURNING * INTO v_profile;
  -- PERFORM below resets FOUND, so test the row itself.
  PERFORM set_config('digicon.admin_action', '', true);
  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'DC404';
  END IF;
  RETURN public.digicon_admin_user_json(v_profile);
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_admin_set_plan(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_admin_set_plan(uuid, text) TO authenticated;

-- First publish of a blog article → everyone (announcements category).
CREATE OR REPLACE FUNCTION public.notify_blog_published()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE r record;
BEGIN
  IF NOT NEW.published THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.published_at IS NOT NULL THEN
    RETURN NULL;  -- published before: re-publishing is not news
  END IF;
  FOR r IN SELECT id FROM public.profiles LOOP
    PERFORM public.digicon_notify(r.id, 'blog.published', 'announcements',
      jsonb_build_object('title', NEW.title, 'slug', NEW.slug),
      '/blog/' || NEW.slug, 'blog:' || NEW.id);
  END LOOP;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS blog_posts_notify_trg ON public.blog_posts;
CREATE TRIGGER blog_posts_notify_trg
  AFTER INSERT OR UPDATE OF published ON public.blog_posts
  FOR EACH ROW EXECUTE FUNCTION public.notify_blog_published();

/* ------------------------------------------------------------------ */
/*  Daily job                                                          */
/* ------------------------------------------------------------------ */

CREATE OR REPLACE FUNCTION public.digicon_run_daily_notifications()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today   date := public.digicon_today();
  v_day     text := to_char(public.digicon_today(), 'YYYY-MM-DD');
  v_due     int := 0;
  v_overdue int := 0;
  v_nudge   int := 0;
  v_expire  int := 0;
  v_ended   int := 0;
  v_purged  int := 0;
  r         record;
BEGIN
  -- Follow-ups due today: one digest per user.
  FOR r IN
    SELECT user_id, count(*) AS n FROM public.followups
     WHERE status <> 'Completed' AND due_date = v_today GROUP BY user_id
  LOOP
    IF public.digicon_notify(r.user_id, 'followups.due', 'followups',
         jsonb_build_object('count', r.n), '/followups', 'due:' || v_day) IS NOT NULL THEN
      v_due := v_due + 1;
    END IF;
  END LOOP;

  -- Overdue follow-ups: one digest per user.
  FOR r IN
    SELECT user_id, count(*) AS n FROM public.followups
     WHERE status <> 'Completed' AND due_date < v_today GROUP BY user_id
  LOOP
    IF public.digicon_notify(r.user_id, 'followups.overdue', 'followups',
         jsonb_build_object('count', r.n), '/followups', 'overdue:' || v_day) IS NOT NULL THEN
      v_overdue := v_overdue + 1;
    END IF;
  END LOOP;

  -- Card connections 3–14 days old with no follow-up planned: one nudge each, ever.
  FOR r IN
    SELECT rel.id, rel.user_id, rel.name FROM public.relationships rel
     WHERE rel.source = 'public_card'
       AND rel.created_at <= now() - interval '3 days'
       AND rel.created_at >  now() - interval '14 days'
       AND NOT EXISTS (SELECT 1 FROM public.followups f WHERE f.relationship_id = rel.id)
  LOOP
    IF public.digicon_notify(r.user_id, 'connection.nudge', 'connections',
         jsonb_build_object('name', r.name, 'relationship_id', r.id),
         '/contacts/' || r.id, 'nudge:' || r.id) IS NOT NULL THEN
      v_nudge := v_nudge + 1;
    END IF;
  END LOOP;

  -- Paid plans ending: a 7-day warning, then a final 1-day warning.
  FOR r IN
    SELECT id, plan, plan_expires_at FROM public.profiles
     WHERE plan IN ('pro', 'business') AND role <> 'admin'
       AND plan_expires_at > now() AND plan_expires_at <= now() + interval '7 days'
  LOOP
    IF public.digicon_notify(r.id, 'billing.expiring', 'billing',
         jsonb_build_object('plan', r.plan, 'expires_at', r.plan_expires_at,
           'days', greatest(1, ceil(extract(epoch FROM r.plan_expires_at - now()) / 86400)::int)),
         '/billing',
         CASE WHEN r.plan_expires_at <= now() + interval '1 day' THEN 'expiring1:' ELSE 'expiring7:' END
           || to_char(r.plan_expires_at AT TIME ZONE 'Asia/Manila', 'YYYYMMDD')) IS NOT NULL THEN
      v_expire := v_expire + 1;
    END IF;
  END LOOP;

  -- Paid plans that ended in the last 30 days: once.
  FOR r IN
    SELECT id, plan, plan_expires_at FROM public.profiles
     WHERE plan IN ('pro', 'business') AND role <> 'admin'
       AND plan_expires_at <= now() AND plan_expires_at > now() - interval '30 days'
  LOOP
    IF public.digicon_notify(r.id, 'billing.expired', 'billing',
         jsonb_build_object('plan', r.plan, 'expires_at', r.plan_expires_at),
         '/billing', 'expired:' || to_char(r.plan_expires_at AT TIME ZONE 'Asia/Manila', 'YYYYMMDD')) IS NOT NULL THEN
      v_ended := v_ended + 1;
    END IF;
  END LOOP;

  -- Retention: read notifications older than 90 days.
  DELETE FROM public.notifications
   WHERE read_at IS NOT NULL AND created_at < now() - interval '90 days';
  GET DIAGNOSTICS v_purged = ROW_COUNT;
  -- Every scheduled window is 30 days or shorter, so older ledger entries can go.
  DELETE FROM public.notification_dedupe WHERE created_at < now() - interval '120 days';

  RETURN jsonb_build_object('followups_due', v_due, 'followups_overdue', v_overdue,
    'nudges', v_nudge, 'expiring', v_expire, 'expired', v_ended, 'purged', v_purged);
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_run_daily_notifications() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.digicon_run_daily_notifications() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digicon_run_daily_notifications() TO service_role;

CREATE OR REPLACE FUNCTION public.digicon_admin_run_daily_notifications()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.digicon_require_admin();
  RETURN public.digicon_run_daily_notifications();
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_admin_run_daily_notifications() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_admin_run_daily_notifications() TO authenticated;

/* ------------------------------------------------------------------ */
/*  Announcements and read state                                       */
/* ------------------------------------------------------------------ */

CREATE OR REPLACE FUNCTION public.digicon_admin_announce(
  p_title text, p_body text DEFAULT '', p_link text DEFAULT '', p_audience text DEFAULT 'all')
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_title text := btrim(coalesce(p_title, ''));
  v_body  text := btrim(coalesce(p_body, ''));
  v_link  text := btrim(coalesce(p_link, ''));
  v_id    uuid;
  v_sent  int := 0;
  r       record;
BEGIN
  PERFORM public.digicon_require_admin();
  IF char_length(v_title) NOT BETWEEN 1 AND 120 OR char_length(v_body) > 1000 THEN
    RAISE EXCEPTION 'An announcement needs a title (up to 120 characters) and a body up to 1000.'
      USING ERRCODE = '22023';
  END IF;
  IF p_audience NOT IN ('all', 'paid', 'free') THEN
    RAISE EXCEPTION 'Audience must be all, paid or free' USING ERRCODE = '22023';
  END IF;
  IF NOT (v_link = '' OR v_link ~ '^/(?!/)' OR v_link ~ '^https://[^\s]+$') THEN
    RAISE EXCEPTION 'Links must be a site path (like /pricing) or an https address.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.announcements (title, body, link, audience, created_by)
  VALUES (v_title, v_body, v_link, p_audience, auth.uid())
  RETURNING id INTO v_id;

  FOR r IN SELECT id FROM public.profiles LOOP
    IF p_audience = 'all'
       OR (p_audience = 'paid' AND public.active_plan_for(r.id) <> 'free')
       OR (p_audience = 'free' AND public.active_plan_for(r.id) = 'free') THEN
      IF public.digicon_notify(r.id, 'announcement', 'announcements',
           jsonb_build_object('announcement_id', v_id), v_link, 'ann:' || v_id, v_title, v_body) IS NOT NULL THEN
        v_sent := v_sent + 1;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.announcements SET recipients = v_sent WHERE id = v_id;
  RETURN v_sent;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_admin_announce(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_admin_announce(text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.digicon_mark_all_notifications_read()
RETURNS integer
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH updated AS (
    UPDATE public.notifications SET read_at = now()
     WHERE user_id = auth.uid() AND read_at IS NULL
    RETURNING 1)
  SELECT count(*)::int FROM updated;
$$;

REVOKE ALL ON FUNCTION public.digicon_mark_all_notifications_read() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_mark_all_notifications_read() TO authenticated;

/* ------------------------------------------------------------------ */
/*  Realtime and scheduling (only where the platform provides them)    */
/* ------------------------------------------------------------------ */

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                      WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                        AND tablename = 'notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    -- 07:00 Asia/Manila = 23:00 UTC. Re-scheduling under the same name replaces the job.
    PERFORM cron.schedule('digicon-daily-notifications', '0 23 * * *',
                          'SELECT public.digicon_run_daily_notifications()');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron scheduling skipped: %', SQLERRM;
END $$;
