/*
 * 20261215020000_paid_plan_terms_and_link_safety.sql
 *
 * Overview
 *   1. Paid plans run for the period that was paid for. Until now one Stripe
 *      payment of "DigiCon Pro — Monthly" unlocked Pro forever. Now:
 *        - each paid checkout extends profiles.plan_expires_at by one month or
 *          one year (from the later of now and the current expiry, so paying
 *          early never loses days);
 *        - active_plan_for() reports 'free' once that date has passed, so every
 *          paid check (analytics, export, wallet, card limit, dashboard,
 *          public owner_plan) lapses together;
 *        - admin grants (digicon_admin_set_plan) are open-ended: expiry NULL.
 *   2. Card links can no longer carry javascript:/data: URLs. Card socials were
 *      rendered as <a href> on public cards with no scheme check (stored XSS
 *      on the public page). website, booking_url and socials on
 *      business_cards now require http(s), like the profile links.
 *
 * Changed tables
 *   profiles        + plan_expires_at (server-owned, pinned like plan/role)
 *   business_cards  + CHECK constraints on website, booking_url, socials (NOT
 *                     VALID: existing rows are not rejected retroactively, but
 *                     any write must pass)
 *
 * Security
 *   Users cannot change plan_expires_at (profiles_protect_role). Only the
 *   service role (Stripe) and admins move it.
 *
 * Idempotent: safe to re-run.
 */

SET search_path = public;

/* ================================================================== */
/*  1. Paid plan terms                                                 */
/* ================================================================== */

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS plan_expires_at timestamptz;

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
      NEW.plan_expires_at := NULL;
    ELSE
      NEW.role := OLD.role;
      NEW.plan := OLD.plan;
      NEW.plan_expires_at := OLD.plan_expires_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

/** The plan in force now: a paid plan whose term has ended counts as free. */
CREATE OR REPLACE FUNCTION public.active_plan_for(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    (SELECT CASE
              WHEN plan IN ('pro', 'business')
               AND (plan_expires_at IS NULL OR plan_expires_at > now())
              THEN plan
              ELSE 'free'
            END
       FROM public.profiles WHERE id = p_user_id),
    'free');
$$;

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
  v_term     interval;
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
    RETURN false;  -- already granted: a replayed webhook or a second poll
  END IF;

  SELECT * INTO v_plan FROM public.billing_plans WHERE id = v_plan_id;
  v_term := CASE WHEN v_plan.period = 'year' THEN interval '1 year' ELSE interval '1 month' END;

  UPDATE public.profiles
     SET plan = coalesce(v_plan.plan, 'pro'),
         plan_expires_at = CASE
           -- An open-ended admin grant stays open-ended.
           WHEN plan IN ('pro', 'business') AND plan_expires_at IS NULL THEN NULL
           ELSE greatest(coalesce(plan_expires_at, now()), now()) + v_term
         END,
         updated_at = now()
   WHERE id = v_user_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_grant_payment(text, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.digicon_grant_payment(text, uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digicon_grant_payment(text, uuid, text) TO service_role;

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
    'plan', public.active_plan_for(p.id), 'plan_expires_at', p.plan_expires_at,
    'onboarded', p.onboarded,
    'connections', (SELECT count(*) FROM public.relationships r WHERE r.user_id = p.id));
$$;

REVOKE ALL ON FUNCTION public.digicon_admin_user_json(public.profiles) FROM PUBLIC;

/** Admin grants are open-ended; moving someone to free clears any term. */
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
  UPDATE public.profiles SET plan = p_plan, plan_expires_at = NULL, updated_at = now()
   WHERE id = p_user_id RETURNING * INTO v_profile;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'DC404';
  END IF;
  RETURN public.digicon_admin_user_json(v_profile);
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_admin_set_plan(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_admin_set_plan(uuid, text) TO authenticated;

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
    'paid_users',      (SELECT count(*) FROM public.profiles p WHERE public.active_plan_for(p.id) <> 'free'),
    'cards',           (SELECT count(*) FROM public.business_cards),
    'relationships',   (SELECT count(*) FROM public.relationships),
    'followups',       (SELECT count(*) FROM public.followups),
    'posts',           (SELECT count(*) FROM public.blog_posts),
    'published_posts', (SELECT count(*) FROM public.blog_posts WHERE published));
END;
$$;

REVOKE ALL ON FUNCTION public.digicon_admin_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_admin_stats() TO authenticated;

/* ================================================================== */
/*  2. Safe links on cards                                             */
/* ================================================================== */

ALTER TABLE public.business_cards DROP CONSTRAINT IF EXISTS business_cards_links_check;
ALTER TABLE public.business_cards ADD CONSTRAINT business_cards_links_check CHECK (
  public.digicon_valid_url(coalesce(website, ''), 200)
  AND public.digicon_valid_url(booking_url, 300)
  AND public.digicon_valid_links(socials)
) NOT VALID;
