/*
 * 20261215000000_supabase_backend_cutover.sql
 *
 * Overview
 *   Moves everything the FastAPI + MongoDB backend did onto Supabase, so the
 *   SPA talks to Postgres (RLS), RPCs and Edge Functions only. Fresh start:
 *   no MongoDB data is migrated.
 *
 * Plan model (replaces the startup/starter/growth/enterprise tiers)
 *   profiles.plan is 'free' | 'pro' | 'business'. Only the service role (the
 *   Stripe Edge Functions) and admins (digicon_admin_set_plan) can change it:
 *   profiles_protect_role() pins role and plan for anon/authenticated writers.
 *   Free accounts hold at most 2 cards; there is no per-card edit cap any more.
 *
 * Changed tables
 *   profiles        + title, phone, networking_goal, onboarded, plan
 *   business_cards  + slug, label, template, orientation, services, socials,
 *                     booking_url, views (existing columns are reused:
 *                     full_name=name, job_title=title, accent_color=accent,
 *                     photo_url=avatar_url, address=location, is_active=published)
 *
 * New tables
 *   relationships, interactions, followups      — the Relationship Workspace
 *   billing_plans, payment_transactions         — the Stripe price book + ledger
 *
 * New views (security_invoker, so RLS of the caller applies)
 *   relationships_with_next_action, followups_with_contact
 *
 * New functions
 *   get_public_card, connect_from_public_card   — anon-callable, by slug
 *   digicon_complete_onboarding, digicon_card_export, digicon_entitlements,
 *   digicon_dashboard, digicon_analytics        — authenticated
 *   digicon_admin_stats, digicon_admin_users, digicon_admin_set_plan — admins
 *   digicon_grant_payment                       — service_role only
 *
 * Error codes the SPA maps to HTTP statuses (src/lib/api.ts)
 *   DC402 → 402 upgrade required · DC404 → 404 not found · 42501 → 403
 *
 * Security
 *   Every new table enables RLS in this migration with explicit per-operation
 *   policies. Anonymous visitors never touch a table directly: they read a
 *   card and submit the connect form through two SECURITY DEFINER functions
 *   that return only public fields. Payment rows are readable by their owner
 *   and writable by nobody but the service role.
 *
 * Idempotent: safe to re-run.
 */

SET search_path = public;

/* ================================================================== */
/*  1. profiles                                                        */
/* ================================================================== */

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS title           text    NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone           text    NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS networking_goal text    NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS onboarded       boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS plan            text    NOT NULL DEFAULT 'free';

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_plan_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_plan_check
  CHECK (plan IN ('free', 'pro', 'business'));

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_field_lengths;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_field_lengths CHECK (
  char_length(full_name) <= 80
  AND char_length(coalesce(company_name, '')) <= 120
  AND char_length(title) <= 120
  AND char_length(phone) <= 40
  AND char_length(coalesce(avatar_url, '')) <= 500
  AND char_length(networking_goal) <= 120
) NOT VALID;

-- Users may edit their own profile, never their role or their plan.
CREATE OR REPLACE FUNCTION public.profiles_protect_role()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.role := 'owner';
      NEW.plan := 'free';
    ELSE
      NEW.role := OLD.role;
      NEW.plan := OLD.plan;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

/* ================================================================== */
/*  2. Plan helpers (single source of truth for paid features)         */
/* ================================================================== */

CREATE OR REPLACE FUNCTION public.active_plan_for(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce((SELECT plan FROM public.profiles WHERE id = p_user_id), 'free');
$$;

CREATE OR REPLACE FUNCTION public.digicon_is_paid(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.active_plan_for(p_user_id) IN ('pro', 'business');
$$;

REVOKE ALL ON FUNCTION public.digicon_is_paid(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_is_paid(uuid) TO authenticated, service_role;

/** Raises DC402 unless the signed-in user is on a paid plan. */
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
  IF NOT public.digicon_is_paid(auth.uid()) THEN
    RAISE EXCEPTION 'Upgrade required to use: %', p_feature USING ERRCODE = 'DC402';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_require_feature(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_require_feature(text) TO authenticated;

-- Capability checks used by the wallet Edge Functions, mapped to the new plans.
CREATE OR REPLACE FUNCTION public.digicon_has_capability(
  p_user_id uuid, p_capability text, p_resource_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_paid  boolean;
  v_count integer;
  v_owner uuid;
BEGIN
  IF p_user_id IS NULL OR p_capability IS NULL THEN
    RETURN false;
  END IF;

  v_paid := public.digicon_is_paid(p_user_id);

  CASE lower(btrim(p_capability))
    WHEN 'card.create' THEN
      IF v_paid THEN RETURN true; END IF;
      SELECT count(*) INTO v_count FROM public.business_cards WHERE user_id = p_user_id;
      RETURN v_count < 2;
    WHEN 'card.edit' THEN
      IF p_resource_id IS NULL THEN RETURN false; END IF;
      SELECT user_id INTO v_owner FROM public.business_cards WHERE id = p_resource_id;
      RETURN v_owner IS NOT DISTINCT FROM p_user_id;
    WHEN 'wallet.export', 'export', 'analytics', 'landing_pwa', 'crm_pipeline', 'multi_card' THEN
      RETURN v_paid;
    ELSE
      RETURN false;
  END CASE;
END;
$$;

/* ================================================================== */
/*  3. business_cards                                                  */
/* ================================================================== */

ALTER TABLE public.business_cards ADD COLUMN IF NOT EXISTS slug        text;
ALTER TABLE public.business_cards ADD COLUMN IF NOT EXISTS label       text    NOT NULL DEFAULT 'Primary';
ALTER TABLE public.business_cards ADD COLUMN IF NOT EXISTS template    text    NOT NULL DEFAULT 'founder';
ALTER TABLE public.business_cards ADD COLUMN IF NOT EXISTS orientation text    NOT NULL DEFAULT 'portrait';
ALTER TABLE public.business_cards ADD COLUMN IF NOT EXISTS services    text[]  NOT NULL DEFAULT '{}';
ALTER TABLE public.business_cards ADD COLUMN IF NOT EXISTS socials     jsonb   NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.business_cards ADD COLUMN IF NOT EXISTS booking_url text    NOT NULL DEFAULT '';
ALTER TABLE public.business_cards ADD COLUMN IF NOT EXISTS views       integer NOT NULL DEFAULT 0;

ALTER TABLE public.business_cards DROP CONSTRAINT IF EXISTS business_cards_orientation_check;
ALTER TABLE public.business_cards ADD CONSTRAINT business_cards_orientation_check
  CHECK (orientation IN ('portrait', 'landscape'));

ALTER TABLE public.business_cards DROP CONSTRAINT IF EXISTS business_cards_socials_is_array;
ALTER TABLE public.business_cards ADD CONSTRAINT business_cards_socials_is_array
  CHECK (jsonb_typeof(socials) = 'array');

ALTER TABLE public.business_cards DROP CONSTRAINT IF EXISTS business_cards_field_lengths;
ALTER TABLE public.business_cards ADD CONSTRAINT business_cards_field_lengths CHECK (
  char_length(full_name) BETWEEN 1 AND 80
  AND char_length(label) <= 40
  AND char_length(template) <= 40
  AND char_length(job_title) <= 120
  AND char_length(company) <= 120
  AND char_length(coalesce(bio, '')) <= 400
  AND char_length(phone) <= 40
  AND char_length(email) <= 120
  AND char_length(coalesce(website, '')) <= 200
  AND char_length(coalesce(address, '')) <= 120
  AND char_length(photo_url) <= 500
  AND char_length(coalesce(logo_url, '')) <= 500
  AND char_length(booking_url) <= 300
) NOT VALID;

CREATE UNIQUE INDEX IF NOT EXISTS business_cards_slug_key
  ON public.business_cards (slug) WHERE slug IS NOT NULL;

/** URL-safe slug: lowercase ASCII words joined by '-', max 40 chars. */
CREATE OR REPLACE FUNCTION public.digicon_slugify(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    nullif(left(btrim(regexp_replace(lower(coalesce(p_value, '')), '[^a-z0-9]+', '-', 'g'), '-'), 40), ''),
    'digicon'
  );
$$;

/** First free slug of the form base, base-2, base-3, … */
CREATE OR REPLACE FUNCTION public.digicon_unique_slug(p_value text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_base text := btrim(public.digicon_slugify(p_value), '-');
  v_slug text := v_base;
  v_n    integer := 1;
BEGIN
  WHILE EXISTS (SELECT 1 FROM public.business_cards WHERE slug = v_slug) LOOP
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  END LOOP;
  RETURN v_slug;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_unique_slug(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.business_cards_assign_slug()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER  -- slug uniqueness must see every card, not just the caller's
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.slug IS NULL OR btrim(NEW.slug) = '' THEN
      NEW.slug := public.digicon_unique_slug(NEW.full_name || '-' || NEW.label);
    END IF;
  ELSE
    -- A printed QR code points at the slug: it never changes after creation.
    NEW.slug := coalesce(OLD.slug, NEW.slug);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS business_cards_assign_slug_trg ON public.business_cards;
CREATE TRIGGER business_cards_assign_slug_trg
  BEFORE INSERT OR UPDATE ON public.business_cards
  FOR EACH ROW EXECUTE FUNCTION public.business_cards_assign_slug();

-- Backfill any card created before slugs existed.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, full_name, label FROM public.business_cards WHERE slug IS NULL ORDER BY created_at LOOP
    UPDATE public.business_cards
       SET slug = public.digicon_unique_slug(r.full_name || '-' || r.label)
     WHERE id = r.id;
  END LOOP;
END $$;

/*
 * Plan limits and counters. Free: 2 cards. No edit cap (the FastAPI backend
 * never had one). share_count and views are owned by their functions: other
 * writers have the change silently discarded so a stale client never fails
 * a legitimate edit.
 */
CREATE OR REPLACE FUNCTION public.enforce_card_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT public.digicon_is_paid(NEW.user_id) THEN
      SELECT count(*) INTO v_count FROM public.business_cards WHERE user_id = NEW.user_id;
      IF v_count >= 2 THEN
        RAISE EXCEPTION 'Free plan includes 2 cards. Upgrade to add more.'
          USING ERRCODE = 'DC402';
      END IF;
    END IF;
    NEW.share_count := 0;
    NEW.views := 0;
    NEW.edit_count := 0;
    RETURN NEW;
  END IF;

  IF NEW.full_name    IS DISTINCT FROM OLD.full_name
  OR NEW.job_title    IS DISTINCT FROM OLD.job_title
  OR NEW.company      IS DISTINCT FROM OLD.company
  OR NEW.email        IS DISTINCT FROM OLD.email
  OR NEW.phone        IS DISTINCT FROM OLD.phone
  OR NEW.website      IS DISTINCT FROM OLD.website
  OR NEW.address      IS DISTINCT FROM OLD.address
  OR NEW.photo_url    IS DISTINCT FROM OLD.photo_url
  OR NEW.card_color   IS DISTINCT FROM OLD.card_color
  OR NEW.accent_color IS DISTINCT FROM OLD.accent_color THEN
    NEW.edit_count := OLD.edit_count + 1;
  ELSE
    NEW.edit_count := OLD.edit_count;
  END IF;

  IF coalesce(current_setting('digicon.internal_counter_write', true), 'off') <> 'on' THEN
    NEW.share_count := OLD.share_count;
    NEW.views := OLD.views;
  END IF;

  NEW.user_id := OLD.user_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_card_limits_trigger ON public.business_cards;
CREATE TRIGGER enforce_card_limits_trigger
  BEFORE INSERT OR UPDATE ON public.business_cards
  FOR EACH ROW EXECUTE FUNCTION public.enforce_card_limits();

/** The public fields of a card, in the shape the SPA renders. */
CREATE OR REPLACE FUNCTION public.digicon_card_json(c public.business_cards)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', c.id, 'slug', c.slug, 'views', c.views,
    'label', c.label, 'template', c.template, 'orientation', c.orientation,
    'accent', coalesce(nullif(c.accent_color, ''), '#22d3ee'),
    'name', c.full_name, 'title', c.job_title, 'company', c.company,
    'bio', coalesce(c.bio, ''), 'phone', c.phone, 'email', c.email,
    'website', coalesce(c.website, ''), 'location', coalesce(c.address, ''),
    'avatar_url', c.photo_url, 'logo_url', coalesce(c.logo_url, ''),
    'services', to_jsonb(c.services), 'socials', c.socials,
    'booking_url', c.booking_url, 'published', c.is_active
  );
$$;

REVOKE ALL ON FUNCTION public.digicon_card_json(public.business_cards) FROM PUBLIC;

/** Public card by slug for anyone; counts the view. Unpublished → DC404. */
CREATE OR REPLACE FUNCTION public.get_public_card(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_card public.business_cards;
BEGIN
  SELECT * INTO v_card FROM public.business_cards
   WHERE slug = p_slug AND is_active
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Card not found' USING ERRCODE = 'DC404';
  END IF;

  PERFORM set_config('digicon.internal_counter_write', 'on', true);
  UPDATE public.business_cards SET views = views + 1 WHERE id = v_card.id
    RETURNING * INTO v_card;
  PERFORM set_config('digicon.internal_counter_write', 'off', true);

  RETURN public.digicon_card_json(v_card)
    || jsonb_build_object('owner_plan', public.active_plan_for(v_card.user_id));
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_card(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_card(text) TO anon, authenticated;

/* ================================================================== */
/*  4. Relationship Workspace: relationships, interactions, followups  */
/* ================================================================== */

CREATE TABLE IF NOT EXISTS public.relationships (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name              text NOT NULL,
  company           text NOT NULL DEFAULT '',
  position          text NOT NULL DEFAULT '',
  email             text NOT NULL DEFAULT '',
  phone             text NOT NULL DEFAULT '',
  website           text NOT NULL DEFAULT '',
  avatar_url        text NOT NULL DEFAULT '',
  met_at            text NOT NULL DEFAULT '',
  event             text NOT NULL DEFAULT '',
  date_met          text NOT NULL DEFAULT '',
  category          text NOT NULL DEFAULT 'Contact',
  tags              text[] NOT NULL DEFAULT '{}',
  interest          text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'New',
  notes             text NOT NULL DEFAULT '',
  opportunity_value numeric(14, 2) NOT NULL DEFAULT 0,
  health            integer NOT NULL DEFAULT 70,
  source            text NOT NULL DEFAULT 'manual',
  last_interaction  timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT relationships_status_check CHECK (status IN (
    'New', 'Connected', 'Qualified', 'Follow Up', 'In Progress', 'Active',
    'Partner', 'Customer', 'Prospect', 'Opportunity', 'Dormant')),
  CONSTRAINT relationships_source_check CHECK (source IN ('manual', 'public_card')),
  CONSTRAINT relationships_health_check CHECK (health BETWEEN 0 AND 100),
  CONSTRAINT relationships_value_check CHECK (opportunity_value >= 0),
  CONSTRAINT relationships_date_met_check CHECK (date_met = '' OR date_met ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT relationships_field_lengths CHECK (
    char_length(name) BETWEEN 1 AND 80
    AND char_length(company) <= 120 AND char_length(position) <= 120
    AND char_length(email) <= 120 AND char_length(phone) <= 40
    AND char_length(website) <= 200 AND char_length(avatar_url) <= 500
    AND char_length(met_at) <= 160 AND char_length(event) <= 160
    AND char_length(category) <= 60 AND char_length(interest) <= 160
    AND char_length(notes) <= 4000 AND cardinality(tags) <= 30)
);

CREATE INDEX IF NOT EXISTS idx_relationships_user_created ON public.relationships (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_relationships_user_status  ON public.relationships (user_id, status);
CREATE INDEX IF NOT EXISTS idx_relationships_tags         ON public.relationships USING gin (tags);

ALTER TABLE public.relationships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_relationships" ON public.relationships;
CREATE POLICY "select_own_relationships" ON public.relationships FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_relationships" ON public.relationships;
CREATE POLICY "insert_own_relationships" ON public.relationships FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_relationships" ON public.relationships;
CREATE POLICY "update_own_relationships" ON public.relationships FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_relationships" ON public.relationships;
CREATE POLICY "delete_own_relationships" ON public.relationships FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.interactions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  relationship_id uuid NOT NULL REFERENCES public.relationships(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind            text NOT NULL,
  summary         text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT interactions_field_lengths CHECK (
    char_length(kind) BETWEEN 1 AND 60 AND char_length(summary) BETWEEN 1 AND 1000)
);

CREATE INDEX IF NOT EXISTS idx_interactions_relationship ON public.interactions (relationship_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_interactions_user         ON public.interactions (user_id);

ALTER TABLE public.interactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_interactions" ON public.interactions;
CREATE POLICY "select_own_interactions" ON public.interactions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_interactions" ON public.interactions;
CREATE POLICY "insert_own_interactions" ON public.interactions FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.relationships r
                 WHERE r.id = relationship_id AND r.user_id = auth.uid()));
-- The timeline is append-only: no UPDATE policy. Rows go with their relationship.
DROP POLICY IF EXISTS "delete_own_interactions" ON public.interactions;
CREATE POLICY "delete_own_interactions" ON public.interactions FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.followups (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  relationship_id uuid NOT NULL REFERENCES public.relationships(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title           text NOT NULL,
  kind            text NOT NULL DEFAULT 'Task',
  due_date        date NOT NULL,
  notes           text NOT NULL DEFAULT '',
  status          text NOT NULL DEFAULT 'Pending',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT followups_status_check CHECK (status IN ('Pending', 'In Progress', 'Completed')),
  CONSTRAINT followups_field_lengths CHECK (
    char_length(title) BETWEEN 1 AND 160 AND char_length(kind) <= 40 AND char_length(notes) <= 1000)
);

CREATE INDEX IF NOT EXISTS idx_followups_user_due     ON public.followups (user_id, due_date);
CREATE INDEX IF NOT EXISTS idx_followups_relationship ON public.followups (relationship_id);

ALTER TABLE public.followups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_followups" ON public.followups;
CREATE POLICY "select_own_followups" ON public.followups FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_followups" ON public.followups;
CREATE POLICY "insert_own_followups" ON public.followups FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.relationships r
                 WHERE r.id = relationship_id AND r.user_id = auth.uid()));
DROP POLICY IF EXISTS "update_own_followups" ON public.followups;
CREATE POLICY "update_own_followups" ON public.followups FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.relationships r
                 WHERE r.id = relationship_id AND r.user_id = auth.uid()));
DROP POLICY IF EXISTS "delete_own_followups" ON public.followups;
CREATE POLICY "delete_own_followups" ON public.followups FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.relationships, public.followups TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.interactions TO authenticated;
REVOKE ALL ON public.relationships, public.interactions, public.followups FROM anon;

/* ---------- Workspace triggers ------------------------------------ */

CREATE OR REPLACE FUNCTION public.relationships_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Only connect_from_public_card() (definer) may record an inbound capture.
    IF current_user IN ('authenticated', 'anon') THEN
      NEW.source := 'manual';
    END IF;
    NEW.created_at := now();
    NEW.last_interaction := now();
  ELSE
    NEW.user_id := OLD.user_id;
    NEW.source := OLD.source;
    NEW.created_at := OLD.created_at;
    IF current_user IN ('authenticated', 'anon') THEN
      NEW.last_interaction := OLD.last_interaction;
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS relationships_guard_trg ON public.relationships;
CREATE TRIGGER relationships_guard_trg
  BEFORE INSERT OR UPDATE ON public.relationships
  FOR EACH ROW EXECUTE FUNCTION public.relationships_guard();

-- A manually added connection opens its timeline with "Added to network".
CREATE OR REPLACE FUNCTION public.relationships_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.source = 'manual' THEN
    INSERT INTO public.interactions (relationship_id, user_id, kind, summary)
    VALUES (NEW.id, NEW.user_id, 'Added to network',
            'Met at ' || coalesce(nullif(NEW.met_at, ''), 'an event') || '.');
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS relationships_after_insert_trg ON public.relationships;
CREATE TRIGGER relationships_after_insert_trg
  AFTER INSERT ON public.relationships
  FOR EACH ROW EXECUTE FUNCTION public.relationships_after_insert();

CREATE OR REPLACE FUNCTION public.interactions_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS interactions_before_insert_trg ON public.interactions;
CREATE TRIGGER interactions_before_insert_trg
  BEFORE INSERT ON public.interactions
  FOR EACH ROW EXECUTE FUNCTION public.interactions_before_insert();

-- Every interaction touches its relationship.
CREATE OR REPLACE FUNCTION public.interactions_touch_relationship()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.relationships SET last_interaction = NEW.created_at
   WHERE id = NEW.relationship_id;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS interactions_touch_relationship_trg ON public.interactions;
CREATE TRIGGER interactions_touch_relationship_trg
  AFTER INSERT ON public.interactions
  FOR EACH ROW EXECUTE FUNCTION public.interactions_touch_relationship();

CREATE OR REPLACE FUNCTION public.followups_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  ELSE
    NEW.user_id := OLD.user_id;
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS followups_guard_trg ON public.followups;
CREATE TRIGGER followups_guard_trg
  BEFORE INSERT OR UPDATE ON public.followups
  FOR EACH ROW EXECUTE FUNCTION public.followups_guard();

-- Completing a follow-up is logged on the timeline (which touches the relationship).
CREATE OR REPLACE FUNCTION public.followups_after_complete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'Completed' AND OLD.status IS DISTINCT FROM 'Completed' THEN
    INSERT INTO public.interactions (relationship_id, user_id, kind, summary)
    VALUES (NEW.relationship_id, NEW.user_id, 'Follow-up completed', NEW.title);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS followups_after_complete_trg ON public.followups;
CREATE TRIGGER followups_after_complete_trg
  AFTER UPDATE OF status ON public.followups
  FOR EACH ROW EXECUTE FUNCTION public.followups_after_complete();

/* ---------- Read models ------------------------------------------- */

/** "Today" for overdue logic, anchored to the product's market. */
CREATE OR REPLACE FUNCTION public.digicon_today()
RETURNS date
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT (now() AT TIME ZONE 'Asia/Manila')::date;
$$;

-- Dropped first: r.* grows when later migrations add columns (20261218020000),
-- and CREATE OR REPLACE cannot reshape a view, so a re-run would fail.
DROP VIEW IF EXISTS public.relationships_with_next_action;
CREATE VIEW public.relationships_with_next_action
WITH (security_invoker = true) AS
SELECT r.*,
       nf.title            AS next_action,
       nf.due_date::text   AS next_action_due
  FROM public.relationships r
  LEFT JOIN LATERAL (
    SELECT f.title, f.due_date
      FROM public.followups f
     WHERE f.relationship_id = r.id AND f.status <> 'Completed'
     ORDER BY f.due_date, f.created_at
     LIMIT 1
  ) nf ON true;

CREATE OR REPLACE VIEW public.followups_with_contact
WITH (security_invoker = true) AS
SELECT f.*,
       coalesce(r.name, 'Unknown contact')                       AS contact_name,
       coalesce(r.company, '')                                   AS contact_company,
       (f.status <> 'Completed' AND f.due_date < public.digicon_today()) AS overdue
  FROM public.followups f
  LEFT JOIN public.relationships r ON r.id = f.relationship_id;

REVOKE ALL ON public.relationships_with_next_action, public.followups_with_contact FROM anon;
GRANT SELECT ON public.relationships_with_next_action, public.followups_with_contact TO authenticated;

/* ---------- Public capture ---------------------------------------- */

/*
 * Contact exchange from a public card. No account needed for the visitor; the
 * relationship lands in the card owner's workspace as an inbound connection.
 */
CREATE OR REPLACE FUNCTION public.connect_from_public_card(
  p_slug     text,
  p_name     text,
  p_email    text DEFAULT '',
  p_phone    text DEFAULT '',
  p_company  text DEFAULT '',
  p_position text DEFAULT '',
  p_met_at   text DEFAULT '',
  p_message  text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_card   public.business_cards;
  v_rel_id uuid;
  v_name   text := btrim(coalesce(p_name, ''));
  v_msg    text := btrim(coalesce(p_message, ''));
BEGIN
  IF char_length(v_name) NOT BETWEEN 2 AND 80
  OR char_length(coalesce(p_email, '')) > 120
  OR char_length(coalesce(p_phone, '')) > 40
  OR char_length(coalesce(p_company, '')) > 120
  OR char_length(coalesce(p_position, '')) > 120
  OR char_length(coalesce(p_met_at, '')) > 120
  OR char_length(v_msg) > 400 THEN
    RAISE EXCEPTION 'Please check the details you entered.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_card FROM public.business_cards WHERE slug = p_slug AND is_active LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Card not found' USING ERRCODE = 'DC404';
  END IF;

  INSERT INTO public.relationships (
    user_id, name, company, position, email, phone, met_at, event, date_met,
    category, tags, status, notes, source)
  VALUES (
    v_card.user_id, v_name, btrim(coalesce(p_company, '')), btrim(coalesce(p_position, '')),
    btrim(coalesce(p_email, '')), btrim(coalesce(p_phone, '')),
    coalesce(nullif(btrim(coalesce(p_met_at, '')), ''), 'DigiCon card share'),
    btrim(coalesce(p_met_at, '')), public.digicon_today()::text,
    'Inbound', ARRAY['inbound', 'card-scan'], 'New', v_msg, 'public_card')
  RETURNING id INTO v_rel_id;

  INSERT INTO public.interactions (relationship_id, user_id, kind, summary)
  VALUES (v_rel_id, v_card.user_id, 'Connected via card',
          coalesce(nullif(v_msg, ''), v_name || ' shared their contact details from your DigiCon card.'));

  RETURN jsonb_build_object('ok', true, 'owner_name', v_card.full_name);
END;
$$;

REVOKE ALL ON FUNCTION public.connect_from_public_card(text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.connect_from_public_card(text, text, text, text, text, text, text, text)
  TO anon, authenticated;

/* ================================================================== */
/*  5. Account RPCs                                                    */
/* ================================================================== */

/** Finishes onboarding: saves the profile and creates the first card if none exists. */
CREATE OR REPLACE FUNCTION public.digicon_complete_onboarding(
  p_name            text,
  p_title           text DEFAULT '',
  p_company         text DEFAULT '',
  p_phone           text DEFAULT '',
  p_avatar_url      text DEFAULT '',
  p_networking_goal text DEFAULT '',
  p_template        text DEFAULT 'founder'
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_name  text := btrim(coalesce(p_name, ''));
  v_email text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;
  IF char_length(v_name) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION 'Name must be between 2 and 80 characters.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles
     SET full_name = v_name,
         title = btrim(coalesce(p_title, '')),
         company_name = btrim(coalesce(p_company, '')),
         phone = btrim(coalesce(p_phone, '')),
         avatar_url = btrim(coalesce(p_avatar_url, '')),
         networking_goal = coalesce(p_networking_goal, ''),
         onboarded = true,
         updated_at = now()
   WHERE id = v_uid
  RETURNING email INTO v_email;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'DC404';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.business_cards WHERE user_id = v_uid) THEN
    INSERT INTO public.business_cards (
      user_id, full_name, job_title, company, phone, email, photo_url,
      label, template, accent_color, is_active)
    VALUES (
      v_uid, v_name, btrim(coalesce(p_title, '')), btrim(coalesce(p_company, '')),
      btrim(coalesce(p_phone, '')), coalesce(v_email, ''), btrim(coalesce(p_avatar_url, '')),
      'Primary', left(coalesce(nullif(p_template, ''), 'founder'), 40), '#22d3ee', true);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_complete_onboarding(text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_complete_onboarding(text, text, text, text, text, text, text)
  TO authenticated;

/** Paid export payload for one of the caller's cards. */
CREATE OR REPLACE FUNCTION public.digicon_card_export(p_card_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_slug text;
BEGIN
  PERFORM public.digicon_require_feature('export');
  SELECT slug INTO v_slug FROM public.business_cards WHERE id = p_card_id AND user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Card not found' USING ERRCODE = 'DC404';
  END IF;
  RETURN jsonb_build_object(
    'slug', v_slug,
    'note', 'Apple/Google Wallet pass signing requires provider certificates (see docs/wallet).');
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_card_export(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_card_export(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.digicon_entitlements()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'feature', f,
           'allowed', paid,
           'reason', CASE WHEN paid THEN NULL ELSE 'Upgrade to DigiCon Pro' END)
         ORDER BY ord), '[]'::jsonb)
    FROM (SELECT public.digicon_is_paid(auth.uid()) AS paid) p,
         unnest(ARRAY['analytics', 'export', 'wallet', 'landing_pwa', 'crm_pipeline', 'multi_card'])
           WITH ORDINALITY AS t(f, ord);
$$;

REVOKE ALL ON FUNCTION public.digicon_entitlements() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_entitlements() TO authenticated;

/* ================================================================== */
/*  6. Dashboard and analytics                                         */
/* ================================================================== */

/*
 * Ported from backend/lib/insights_rules.py. Runs as the caller: RLS scopes
 * every row to the signed-in user.
 */
CREATE OR REPLACE FUNCTION public.digicon_dashboard()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH rels AS (
    SELECT * FROM public.relationships WHERE user_id = auth.uid()
  ), fus AS (
    SELECT * FROM public.followups WHERE user_id = auth.uid()
  )
  SELECT jsonb_build_object(
    'connections',           (SELECT count(*) FROM rels),
    'new_connections_30d',   (SELECT count(*) FROM rels WHERE created_at >= now() - interval '30 days'),
    'active_relationships',  (SELECT count(*) FROM rels
                               WHERE status IN ('Active', 'Partner', 'Customer', 'In Progress', 'Opportunity')),
    'dormant_relationships', (SELECT count(*) FROM rels
                               WHERE status = 'Dormant'
                                  OR coalesce(last_interaction, created_at) < now() - interval '45 days'),
    'followups_due',         (SELECT count(*) FROM fus WHERE status <> 'Completed'),
    'followups_overdue',     (SELECT count(*) FROM fus
                               WHERE status <> 'Completed' AND due_date < public.digicon_today()),
    'followups_completed',   (SELECT count(*) FROM fus WHERE status = 'Completed'),
    'opportunities',         (SELECT count(*) FROM rels WHERE status IN ('Opportunity', 'Partner', 'Customer')),
    'opportunity_value',     (SELECT coalesce(sum(opportunity_value), 0)::float8 FROM rels
                               WHERE status IN ('Opportunity', 'Partner', 'Customer')),
    'card_views',            (SELECT coalesce(sum(views), 0) FROM public.business_cards WHERE user_id = auth.uid()),
    'relationship_health',   (SELECT coalesce(floor(avg(health)), 0)::int FROM rels),
    'plan',                  public.active_plan_for(auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION public.digicon_dashboard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_dashboard() TO authenticated;

CREATE OR REPLACE FUNCTION public.digicon_analytics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_summary     jsonb;
  v_trend       jsonb;
  v_by_status   jsonb;
  v_by_event    jsonb;
  v_top_source  text;
  v_top_count   integer;
  v_total_fu    integer;
  v_completion  integer;
  v_conversion  integer;
  v_insights    jsonb := '[]'::jsonb;
  v_connections integer;
  v_now         timestamptz := now();
BEGIN
  PERFORM public.digicon_require_feature('analytics');

  v_summary := public.digicon_dashboard();
  v_connections := (v_summary ->> 'connections')::int;
  SELECT count(*) INTO v_total_fu FROM public.followups WHERE user_id = auth.uid();

  v_completion := CASE WHEN v_total_fu > 0
    THEN floor((v_summary ->> 'followups_completed')::numeric / v_total_fu * 100)::int ELSE 0 END;
  v_conversion := CASE WHEN v_connections > 0
    THEN floor((v_summary ->> 'opportunities')::numeric / v_connections * 100)::int ELSE 0 END;

  -- Six ~30-day buckets, oldest first.
  SELECT jsonb_agg(jsonb_build_object(
           'label', to_char(w.end_at, 'Mon'),
           'connections', (SELECT count(*) FROM public.relationships r
                            WHERE r.user_id = auth.uid()
                              AND r.created_at >= w.start_at AND r.created_at < w.end_at),
           'followups', (SELECT count(*) FROM public.followups f
                          WHERE f.user_id = auth.uid()
                            AND f.created_at >= w.start_at AND f.created_at < w.end_at))
         ORDER BY w.offs DESC)
    INTO v_trend
    FROM (SELECT o AS offs,
                 v_now - make_interval(days => 30 * (o + 1)) AS start_at,
                 v_now - make_interval(days => 30 * o)       AS end_at
            FROM generate_series(0, 5) AS o) w;

  SELECT coalesce(jsonb_agg(jsonb_build_object('status', status, 'count', n) ORDER BY status), '[]'::jsonb)
    INTO v_by_status
    FROM (SELECT coalesce(nullif(status, ''), 'New') AS status, count(*) AS n
            FROM public.relationships WHERE user_id = auth.uid()
           GROUP BY 1) s;

  WITH sources AS (
    SELECT coalesce(nullif(event, ''), nullif(met_at, ''), 'Direct') AS source, count(*)::int AS n
      FROM public.relationships WHERE user_id = auth.uid()
     GROUP BY 1
     ORDER BY 2 DESC, 1
  )
  SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('event', source, 'count', n))
                     FROM (SELECT * FROM sources LIMIT 6) top), '[]'::jsonb),
         (SELECT source FROM sources LIMIT 1),
         (SELECT n FROM sources LIMIT 1)
    INTO v_by_event, v_top_source, v_top_count;

  IF (v_summary ->> 'followups_overdue')::int > 0 THEN
    v_insights := v_insights || to_jsonb(format(
      '%s follow-up(s) are overdue — clear these first.', v_summary ->> 'followups_overdue'));
  END IF;
  IF (v_summary ->> 'dormant_relationships')::int > 0 THEN
    v_insights := v_insights || to_jsonb(format(
      '%s relationship(s) have gone quiet for 45+ days.', v_summary ->> 'dormant_relationships'));
  END IF;
  IF v_top_source IS NOT NULL THEN
    v_insights := v_insights || to_jsonb(format(
      '%s is your strongest connection source (%s people).', v_top_source, v_top_count));
  END IF;
  IF (v_summary ->> 'opportunities')::int > 0 THEN
    v_insights := v_insights || to_jsonb(format(
      '%s connection(s) look like real opportunities (~$%s).',
      v_summary ->> 'opportunities',
      btrim(to_char(round((v_summary ->> 'opportunity_value')::numeric), 'FM999,999,999,990'))));
  END IF;
  IF jsonb_array_length(v_insights) = 0 THEN
    v_insights := '["Capture your first connections to unlock networking insights."]'::jsonb;
  END IF;

  RETURN jsonb_build_object(
    'summary', v_summary,
    'trend', v_trend,
    'by_status', v_by_status,
    'by_event', v_by_event,
    'badges', jsonb_build_array(
      jsonb_build_object('name', 'Growing Network', 'description', '10+ connections captured',
                         'earned', v_connections >= 10),
      jsonb_build_object('name', 'Follow-up Champion', 'description', '70%+ follow-up completion',
                         'earned', v_completion >= 70),
      jsonb_build_object('name', 'Highly Connected', 'description', '25+ connections',
                         'earned', v_connections >= 25),
      jsonb_build_object('name', 'Relationship Builder', 'description', '5+ active relationships',
                         'earned', (v_summary ->> 'active_relationships')::int >= 5),
      jsonb_build_object('name', 'Opportunity Creator', 'description', '3+ opportunities created',
                         'earned', (v_summary ->> 'opportunities')::int >= 3),
      jsonb_build_object('name', 'Consistent Networker', 'description', 'New connections in the last 30 days',
                         'earned', (v_summary ->> 'new_connections_30d')::int >= 3)),
    'completion_rate', v_completion,
    'conversion_rate', v_conversion,
    'insights', v_insights
  );
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_analytics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_analytics() TO authenticated;

/* ================================================================== */
/*  7. Admin                                                           */
/* ================================================================== */

CREATE OR REPLACE FUNCTION public.digicon_require_admin()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.digicon_is_admin() THEN
    RAISE EXCEPTION 'Super admin access required' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_require_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_require_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.digicon_admin_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.digicon_require_admin();
  RETURN jsonb_build_object(
    'users',           (SELECT count(*) FROM public.profiles),
    'paid_users',      (SELECT count(*) FROM public.profiles WHERE plan IN ('pro', 'business')),
    'cards',           (SELECT count(*) FROM public.business_cards),
    'relationships',   (SELECT count(*) FROM public.relationships),
    'followups',       (SELECT count(*) FROM public.followups),
    'posts',           (SELECT count(*) FROM public.blog_posts),
    'published_posts', (SELECT count(*) FROM public.blog_posts WHERE published));
END;
$$;

CREATE OR REPLACE FUNCTION public.digicon_admin_user_json(p public.profiles)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', p.id, 'email', p.email, 'name', p.full_name,
    'role', CASE WHEN p.role = 'admin' THEN 'super_admin' ELSE 'user' END,
    'plan', p.plan, 'onboarded', p.onboarded,
    'connections', (SELECT count(*) FROM public.relationships r WHERE r.user_id = p.id));
$$;

REVOKE ALL ON FUNCTION public.digicon_admin_user_json(public.profiles) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.digicon_admin_users()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.digicon_require_admin();
  RETURN coalesce(
    (SELECT jsonb_agg(public.digicon_admin_user_json(p) ORDER BY p.created_at DESC)
       FROM (SELECT * FROM public.profiles ORDER BY created_at DESC LIMIT 500) p),
    '[]'::jsonb);
END;
$$;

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
  UPDATE public.profiles SET plan = p_plan, updated_at = now()
   WHERE id = p_user_id RETURNING * INTO v_profile;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'DC404';
  END IF;
  RETURN public.digicon_admin_user_json(v_profile);
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_admin_stats() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.digicon_admin_users() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.digicon_admin_set_plan(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_admin_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.digicon_admin_users() TO authenticated;
GRANT EXECUTE ON FUNCTION public.digicon_admin_set_plan(uuid, text) TO authenticated;

/* ================================================================== */
/*  8. Billing: Stripe price book and payment ledger                   */
/* ================================================================== */

CREATE TABLE IF NOT EXISTS public.billing_plans (
  id         text PRIMARY KEY,
  label      text NOT NULL,
  amount     numeric(10, 2) NOT NULL CHECK (amount > 0),
  currency   text NOT NULL DEFAULT 'usd',
  period     text NOT NULL CHECK (period IN ('month', 'year')),
  plan       text NOT NULL CHECK (plan IN ('pro', 'business')),
  active     boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0
);

ALTER TABLE public.billing_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read_active_billing_plans" ON public.billing_plans;
CREATE POLICY "read_active_billing_plans" ON public.billing_plans FOR SELECT
  TO anon, authenticated USING (active);
-- No INSERT/UPDATE/DELETE policies: prices change by migration only.

REVOKE ALL ON public.billing_plans FROM anon, authenticated;
GRANT SELECT ON public.billing_plans TO anon, authenticated;

-- Amounts match the public pricing page (and the former FastAPI price book).
INSERT INTO public.billing_plans (id, label, amount, period, plan, sort_order) VALUES
  ('pro_monthly', 'DigiCon Pro — Monthly', 11.00, 'month', 'pro', 1),
  ('pro_yearly',  'DigiCon Pro — Yearly',  111.00, 'year', 'pro', 2)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  session_id     text PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id        text NOT NULL REFERENCES public.billing_plans(id),
  amount         numeric(10, 2) NOT NULL,
  currency       text NOT NULL DEFAULT 'usd',
  status         text NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'completed', 'expired')),
  payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'unpaid')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_user ON public.payment_transactions (user_id, created_at DESC);

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_payment_transactions" ON public.payment_transactions;
CREATE POLICY "select_own_payment_transactions" ON public.payment_transactions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
-- No write policies: only the Stripe Edge Functions (service role) write here.

REVOKE ALL ON public.payment_transactions FROM anon, authenticated;
GRANT SELECT ON public.payment_transactions TO authenticated;

/*
 * Idempotent grant, called by the Stripe Edge Functions once Stripe reports a
 * session as paid. Restores a missing ledger row from the session metadata,
 * flips it to paid once, and upgrades the profile. Returns true only on the
 * call that performed the upgrade.
 */
CREATE OR REPLACE FUNCTION public.digicon_grant_payment(
  p_session_id text, p_user_id uuid, p_plan_id text
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_plan     public.billing_plans;
  v_user_id  uuid;
  v_plan_id  text;
BEGIN
  SELECT user_id, plan_id INTO v_user_id, v_plan_id
    FROM public.payment_transactions WHERE session_id = p_session_id;

  IF NOT FOUND THEN
    SELECT * INTO v_plan FROM public.billing_plans WHERE id = p_plan_id;
    IF p_user_id IS NULL OR NOT FOUND THEN
      RAISE EXCEPTION 'Paid session % has no usable metadata', p_session_id USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.payment_transactions (session_id, user_id, plan_id, amount, currency)
    VALUES (p_session_id, p_user_id, v_plan.id, v_plan.amount, v_plan.currency)
    ON CONFLICT (session_id) DO NOTHING;
    v_user_id := p_user_id;
    v_plan_id := v_plan.id;
  END IF;

  UPDATE public.payment_transactions
     SET status = 'completed', payment_status = 'paid', updated_at = now()
   WHERE session_id = p_session_id AND payment_status <> 'paid';

  IF NOT FOUND THEN
    RETURN false;  -- already granted
  END IF;

  UPDATE public.profiles
     SET plan = coalesce((SELECT plan FROM public.billing_plans WHERE id = v_plan_id), 'pro'),
         updated_at = now()
   WHERE id = v_user_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_grant_payment(text, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.digicon_grant_payment(text, uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digicon_grant_payment(text, uuid, text) TO service_role;

/* PayPal is retired: Stripe is the only provider from here on. */
ALTER TABLE public.subscriptions ALTER COLUMN provider SET DEFAULT 'stripe';

/* ================================================================== */
/*  9. Provisioning for Google sign-in                                 */
/* ================================================================== */

/*
 * Email sign-up sends full_name/company_name; Google sends full_name or name,
 * and avatar_url or picture. Accept both so a "Continue with Google" account
 * starts with a name and photo instead of blanks.
 */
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

  RETURN NEW;
END;
$$;
