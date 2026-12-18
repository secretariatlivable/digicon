/*
  # Live relationship Strength, and currency-safe dashboard totals

  1. Overview
     Strength (src/lib/relationshipValue.ts) decays with time, so the stored
     relationships.health snapshot drifted between saves and the dashboard's
     "relationship health" average went stale. This migration computes Strength
     in the database, with the same formula and constants, and uses it wherever
     the server reports it.

     Since 20261218020000 each relationship has its own currency, so one summed
     opportunity_value mixes pesos and dollars. The dashboard now also returns
     the totals per currency.

  2. Changes
     - digicon_strength(...)           — the Strength formula, IMMUTABLE, 0–1.
     - relationships_with_next_action  — recreated with `strength` (0–100, live).
     - digicon_dashboard()             — relationship_health = average live Strength;
                                         adds opportunity_value_by_currency.
                                         opportunity_value is kept for older clients.

  3. Security
     No new tables. The view keeps security_invoker = true (relationships RLS applies);
     digicon_dashboard() stays SECURITY INVOKER and scoped to auth.uid().

  Parity: supabase/tests/05_relationship_strength.sql asserts the worked examples
  that src/lib/relationshipValue.test.ts asserts (78 scanned, 59 typed, recency halving).
  Change the formula in both places or neither.

  Idempotent: safe to re-run.
*/

SET search_path = public;

/* ---------- the formula --------------------------------------------
   S = 0.35·R + 0.25·F + 0.25·Q + 0.15·D
   R = 2^(−days since last contact / 30)       (0 if never)
   F = 1 − e^(−n / 3)                           n = interactions in 90 days
   Q = 0.5·I + 0.5·W                            I = 1 if they shared their details, else 0.5
                                                W = two-way share of those n
   D = filled details / 7
*/
CREATE OR REPLACE FUNCTION public.digicon_strength(
  p_last_interaction timestamptz,
  p_now              timestamptz,
  p_source           text,
  p_interactions_90d integer,
  p_two_way_90d      integer,
  p_filled_details   integer
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  WITH t AS (
    SELECT
      CASE WHEN p_last_interaction IS NULL THEN 0::numeric
           ELSE power(2::numeric,
                      -greatest(0, extract(epoch FROM (p_now - p_last_interaction)) / 86400.0)::numeric / 30)
      END                                                              AS recency,
      greatest(coalesce(p_interactions_90d, 0), 0)::numeric           AS n,
      greatest(coalesce(p_two_way_90d, 0), 0)::numeric                AS two_way,
      CASE WHEN p_source IN ('public_card', 'qr_scan', 'card_scan') THEN 1 ELSE 0.5 END::numeric AS shared,
      least(greatest(coalesce(p_filled_details, 0), 0), 7)::numeric / 7 AS depth
  )
  SELECT least(1, greatest(0,
           0.35 * recency
         + 0.25 * (1 - exp(-n / 3))
         + 0.25 * (0.5 * shared + 0.5 * CASE WHEN n > 0 THEN least(1, two_way / n) ELSE 0 END)
         + 0.15 * depth))
    FROM t;
$$;

REVOKE ALL ON FUNCTION public.digicon_strength(timestamptz, timestamptz, text, integer, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_strength(timestamptz, timestamptz, text, integer, integer, integer)
  TO authenticated, service_role;

/* ---------- view: live strength ----------------------------------- */

DROP VIEW IF EXISTS public.relationships_with_next_action;
CREATE VIEW public.relationships_with_next_action
WITH (security_invoker = true) AS
SELECT r.*,
       nf.title                       AS next_action,
       nf.due_date::text              AS next_action_due,
       coalesce(ic.total, 0)::int     AS interactions_90d,
       coalesce(ic.two_way, 0)::int   AS two_way_90d,
       round(100 * public.digicon_strength(
         r.last_interaction, now(), r.source,
         coalesce(ic.total, 0)::int, coalesce(ic.two_way, 0)::int,
         (btrim(r.email) <> '')::int + (btrim(r.phone) <> '')::int + (btrim(r.company) <> '')::int
         + (btrim(r.position) <> '')::int
         + (coalesce(nullif(btrim(r.met_at), ''), nullif(btrim(r.event), '')) IS NOT NULL)::int
         + (btrim(r.interest) <> '')::int + (btrim(r.notes) <> '')::int
       ))::int                        AS strength
  FROM public.relationships r
  LEFT JOIN LATERAL (
    SELECT f.title, f.due_date
      FROM public.followups f
     WHERE f.relationship_id = r.id AND f.status <> 'Completed'
     ORDER BY f.due_date, f.created_at
     LIMIT 1
  ) nf ON true
  LEFT JOIN LATERAL (
    SELECT count(*) AS total,
           count(*) FILTER (WHERE i.kind IN ('Call', 'Meeting', 'Reply received', 'Met in person')) AS two_way
      FROM public.interactions i
     WHERE i.relationship_id = r.id AND i.created_at >= now() - interval '90 days'
  ) ic ON true;

REVOKE ALL ON public.relationships_with_next_action FROM anon;
GRANT SELECT ON public.relationships_with_next_action TO authenticated;

/* ---------- dashboard: live health, totals per currency ----------- */

CREATE OR REPLACE FUNCTION public.digicon_dashboard()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH rels AS (
    SELECT * FROM public.relationships_with_next_action WHERE user_id = auth.uid()
  ), fus AS (
    SELECT * FROM public.followups WHERE user_id = auth.uid()
  ), open_value AS (
    SELECT currency, sum(opportunity_value)::float8 AS total
      FROM rels
     WHERE status IN ('Opportunity', 'Partner', 'Customer') AND opportunity_value > 0
     GROUP BY currency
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
    -- Mixed-currency sum, kept only for older clients. Use opportunity_value_by_currency.
    'opportunity_value',     (SELECT coalesce(sum(total), 0)::float8 FROM open_value),
    'opportunity_value_by_currency',
                             (SELECT coalesce(jsonb_object_agg(currency, total), '{}'::jsonb) FROM open_value),
    'card_views',            (SELECT coalesce(sum(views), 0) FROM public.business_cards WHERE user_id = auth.uid()),
    'relationship_health',   (SELECT coalesce(floor(avg(strength)), 0)::int FROM rels),
    'plan',                  public.active_plan_for(auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION public.digicon_dashboard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digicon_dashboard() TO authenticated;
