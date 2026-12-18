/*
 * 05_relationship_strength.sql — assertions for 20261218030000_relationship_strength_live.sql.
 *
 * The first block pins digicon_strength() to the worked examples that
 * src/lib/relationshipValue.test.ts pins the TypeScript formula to.
 * If one of them changes, change the other.
 *
 * Runs after 01–04 (fixtures, the test.* harness, and the 04 scan rows).
 */

\set ON_ERROR_STOP on
SET client_min_messages = warning;

RESET ROLE;

/* ---------- parity with src/lib/relationshipValue.ts --------------- */

SELECT test.ok(
  'strength: scanned today, 5 of 7 details → 0.778 (78), as in the TS tests',
  abs(public.digicon_strength(now(), now(), 'card_scan', 1, 1, 5) - 0.778) < 0.001
  AND round(100 * public.digicon_strength(now(), now(), 'card_scan', 1, 1, 5)) = 78
);

SELECT test.ok(
  'strength: typed in today, 5 of 7 details → 0.591 (59), as in the TS tests',
  abs(public.digicon_strength(now(), now(), 'manual', 1, 0, 5) - 0.591) < 0.001
  AND round(100 * public.digicon_strength(now(), now(), 'manual', 1, 0, 5)) = 59
);

SELECT test.ok(
  'strength: recency halves every 30 days',
  abs(public.digicon_strength(now() - interval '30 days', now(), 'manual', 0, 0, 0) - (0.35 * 0.5 + 0.25 * 0.25)) < 0.0001
  AND abs(public.digicon_strength(now() - interval '60 days', now(), 'manual', 0, 0, 0) - (0.35 * 0.25 + 0.25 * 0.25)) < 0.0001
);

SELECT test.ok(
  'strength: three interactions give frequency 1 − 1/e',
  abs(public.digicon_strength(NULL, now(), 'manual', 3, 0, 0) - (0.25 * (1 - exp(-1::numeric)) + 0.25 * 0.25)) < 0.0001
);

SELECT test.ok(
  'strength: stays within 0–1 for missing or odd data',
  public.digicon_strength(NULL, now(), NULL, -4, 9, 99) BETWEEN 0 AND 1
  AND public.digicon_strength(now() + interval '5 days', now(), 'qr_scan', 50, 50, 7) BETWEEN 0 AND 1
);

/* ---------- the view and the dashboard ------------------------------ */

SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;

SELECT test.ok(
  'strength: the view reports live strength for a scanned connection',
  (SELECT strength = round(100 * public.digicon_strength(last_interaction, now(), source, interactions_90d, two_way_90d, 0))
     FROM relationships_with_next_action WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02')
);

INSERT INTO relationships (id, name, status, opportunity_value, currency) VALUES
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee11', 'Peso Deal',   'Opportunity', 150000, 'PHP'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee12', 'Dollar Deal', 'Customer',      2000, 'USD');

SELECT test.ok(
  'dashboard: totals are kept per currency',
  (SELECT (public.digicon_dashboard() -> 'opportunity_value_by_currency' ->> 'PHP')::numeric
          = (SELECT sum(opportunity_value) FROM relationships
              WHERE currency = 'PHP' AND status IN ('Opportunity', 'Partner', 'Customer')))
  AND (SELECT (public.digicon_dashboard() -> 'opportunity_value_by_currency' ->> 'USD')::numeric
          = (SELECT sum(opportunity_value) FROM relationships
              WHERE currency = 'USD' AND status IN ('Opportunity', 'Partner', 'Customer')))
);

-- Make the stored snapshot disagree with the live value: the dashboard must use live strength.
UPDATE relationships SET health = 0 WHERE id::text LIKE 'eeeeeeee-%';
SELECT test.ok(
  'dashboard: relationship health is the live average strength, not the stored snapshot',
  ((public.digicon_dashboard() ->> 'relationship_health')::int
     = (SELECT floor(avg(strength))::int FROM relationships_with_next_action))
);

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
SET ROLE authenticated;
SELECT test.ok(
  'dashboard: another user''s deals never reach my totals',
  NOT ((public.digicon_dashboard() -> 'opportunity_value_by_currency') ? 'USD'
       AND (public.digicon_dashboard() -> 'opportunity_value_by_currency' ->> 'USD')::numeric >= 2000)
);

RESET ROLE;
