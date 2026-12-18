/*
 * 04_scan_capture.sql — assertions for 20261218020000_scan_capture_relationship_value.sql:
 * scan sources, "Their role" and currency, interaction counts for Strength,
 * and the card_scans quota ledger.
 *
 * Runs after 01–03 (fixtures and the test.* harness).
 */

\set ON_ERROR_STOP on
SET client_min_messages = warning;

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;

INSERT INTO relationships (id, name, met_at, source, decision_role, currency)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01', 'Scanned QR', 'Startup Expo', 'qr_scan', 'Decision-maker', 'USD');
INSERT INTO relationships (id, name, source)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02', 'Scanned Card', 'card_scan');
INSERT INTO relationships (id, name)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03', 'Typed In');

SELECT test.ok(
  'scan: a user may label their own capture qr_scan / card_scan',
  (SELECT array_agg(source ORDER BY name) = ARRAY['card_scan', 'qr_scan'] FROM relationships
    WHERE id IN ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02'))
);

SELECT test.ok(
  'scan: new columns default to no role and PHP',
  (SELECT decision_role = '' AND currency = 'PHP' FROM relationships WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03')
);

SELECT test.ok(
  'scan: a scanned capture opens the timeline with a two-way "Met in person"',
  (SELECT summary = 'Scanned their QR code at Startup Expo.' FROM interactions
    WHERE relationship_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01' AND kind = 'Met in person')
);

SELECT test.ok(
  'scan: the view counts interactions and two-way interactions in 90 days',
  (SELECT interactions_90d = 1 AND two_way_90d = 1 FROM relationships_with_next_action
    WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01')
  AND (SELECT interactions_90d = 1 AND two_way_90d = 0 FROM relationships_with_next_action
    WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03')
);

INSERT INTO interactions (relationship_id, kind, summary)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03', 'Call', 'Talked pricing'),
       ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03', 'Message sent', 'Sent the deck');

SELECT test.ok(
  'scan: Call counts as two-way, Message sent does not',
  (SELECT interactions_90d = 3 AND two_way_90d = 1 FROM relationships_with_next_action
    WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03')
);

SELECT test.must_fail(
  'scan: decision_role is enforced',
  $sql$INSERT INTO relationships (name, decision_role) VALUES ('Bad Role', 'Boss')$sql$,
  '23514'
);

SELECT test.must_fail(
  'scan: currency must be an upper-case ISO code',
  $sql$INSERT INTO relationships (name, currency) VALUES ('Bad Currency', 'php')$sql$,
  '23514'
);

SELECT test.must_fail(
  'scan: a user cannot write their own scan quota',
  $sql$INSERT INTO card_scans (user_id) VALUES ('22222222-2222-4222-8222-222222222222')$sql$,
  '42501'
);

UPDATE relationships SET source = 'card_scan' WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03';
SELECT test.ok(
  'scan: source cannot be changed after capture',
  (SELECT source = 'manual' FROM relationships WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03')
);

RESET ROLE;
INSERT INTO card_scans (user_id) VALUES
  ('22222222-2222-4222-8222-222222222222'),
  ('11111111-1111-4111-8111-111111111111');

SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;
SELECT test.ok(
  'scan: a user sees only their own scan quota rows',
  (SELECT count(*) = 1 FROM card_scans)
);

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
SET ROLE authenticated;
SELECT test.ok(
  'scan: scanned connections stay private to their owner',
  NOT EXISTS (SELECT 1 FROM relationships_with_next_action WHERE id::text LIKE 'eeeeeeee-%')
);

RESET ROLE;
