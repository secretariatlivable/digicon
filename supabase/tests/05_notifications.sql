/*
 * 05_notifications.sql — assertions for 20261218030000_notifications.sql:
 * the notification centre tables, the triggers that create notifications,
 * the daily job, announcements and preferences.
 *
 * Runs after 04. User 1 (owner) is on Pro with card 'aaaaaaaa…'; user 2 is free.
 * Earlier files made user 1 an admin; this file returns them to a regular owner
 * (admins never get expiry warnings) and adds user 6, a super admin.
 */

\set ON_ERROR_STOP on
SET client_min_messages = warning;

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT slug AS card_slug FROM business_cards WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' \gset

-- A clean slate: earlier files may have produced notifications.
UPDATE profiles SET role = 'owner' WHERE id = '11111111-1111-4111-8111-111111111111';
DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too

-- User 6 becomes a super admin through the normal sign-up path.
INSERT INTO digicon_super_admins (email) VALUES ('boss@example.com') ON CONFLICT DO NOTHING;
INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at) VALUES
  ('66666666-6666-4666-8666-666666666666', 'boss@example.com', '{"full_name":"Boss Three"}'::jsonb, now())
ON CONFLICT (id) DO NOTHING;

SELECT test.ok(
  'admin.signup: a new sign-up notifies super admins',
  EXISTS (SELECT 1 FROM notifications n JOIN profiles p ON p.id = n.user_id
           WHERE n.kind = 'admin.signup' AND p.role = 'admin')
);

SELECT test.ok(
  'admin.signup: regular users are not told about sign-ups',
  NOT EXISTS (SELECT 1 FROM notifications WHERE kind = 'admin.signup'
               AND user_id IN ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'))
);

DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too

/* ------------------------------------------------------------------ */
/*  1. Public card capture → connection.new                            */
/* ------------------------------------------------------------------ */

SET ROLE anon;
SELECT connect_from_public_card(:'card_slug', 'Maria Santos', 'maria@example.com', '', 'Acme Foods',
                                'Buyer', 'PCCI Mixer', 'Great meeting you!');
RESET ROLE;

SELECT test.ok(
  'connection.new: public card capture notifies the card owner',
  (SELECT count(*) = 1 AND bool_and(data ->> 'name' = 'Maria Santos' AND data ->> 'company' = 'Acme Foods'
          AND category = 'connections' AND link LIKE '/contacts/%')
     FROM notifications WHERE user_id = '11111111-1111-4111-8111-111111111111' AND kind = 'connection.new')
);

/* ------------------------------------------------------------------ */
/*  2. RLS: read own, mark read, never insert                          */
/* ------------------------------------------------------------------ */

SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;

SELECT test.ok(
  'RLS: users cannot see other users'' notifications',
  (SELECT count(*) = 0 FROM notifications)
);

SELECT test.must_fail(
  'RLS: clients cannot insert notifications',
  $sql$INSERT INTO notifications (user_id, kind, category) VALUES
       ('22222222-2222-4222-8222-222222222222', 'announcement', 'announcements')$sql$
);

SELECT test.must_fail(
  'digicon_notify is not callable by clients',
  $sql$SELECT digicon_notify('22222222-2222-4222-8222-222222222222', 'announcement', 'announcements')$sql$
);

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
SET ROLE authenticated;

SELECT test.ok(
  'RLS: owner sees their own notification',
  (SELECT count(*) = 1 FROM notifications)
);

UPDATE notifications SET read_at = now();
SELECT test.ok(
  'owner can mark their notification read',
  (SELECT bool_and(read_at IS NOT NULL) FROM notifications)
);

SELECT test.must_fail(
  'owner cannot rewrite a notification''s kind',
  $sql$UPDATE notifications SET kind = 'announcement'$sql$
);

UPDATE notifications SET read_at = NULL;
SELECT digicon_mark_all_notifications_read() AS marked \gset
-- A separate statement: one that also called the function would read its own old snapshot.
SELECT test.ok(
  'digicon_mark_all_notifications_read marks every unread row',
  :marked = 1 AND (SELECT bool_and(read_at IS NOT NULL) FROM notifications)
);

/* ------------------------------------------------------------------ */
/*  3. Preferences                                                     */
/* ------------------------------------------------------------------ */

UPDATE profiles SET notification_prefs = '{"connections": false}'::jsonb
 WHERE id = '11111111-1111-4111-8111-111111111111';
RESET ROLE;

SET ROLE anon;
SELECT connect_from_public_card(:'card_slug', 'Pedro Cruz', '', '', '', '', '', '');
RESET ROLE;

SELECT test.ok(
  'preferences: turning off connections suppresses connection.new',
  NOT EXISTS (SELECT 1 FROM notifications WHERE kind = 'connection.new' AND data ->> 'name' = 'Pedro Cruz')
);

UPDATE profiles SET notification_prefs = '{"billing": false, "account": false}'::jsonb
 WHERE id = '22222222-2222-4222-8222-222222222222';
SELECT digicon_notify('22222222-2222-4222-8222-222222222222', 'billing.expiring', 'billing', '{"days": 7}');
SELECT test.ok(
  'preferences: billing notifications ignore an opt-out',
  EXISTS (SELECT 1 FROM notifications WHERE user_id = '22222222-2222-4222-8222-222222222222'
           AND kind = 'billing.expiring')
);

UPDATE profiles SET notification_prefs = '{}'::jsonb;
DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too

/* ------------------------------------------------------------------ */
/*  4. Daily job: follow-up digests, nudges, plan expiry, retention     */
/* ------------------------------------------------------------------ */

-- User 2: two follow-ups due today, one overdue, one completed overdue (ignored).
INSERT INTO relationships (id, user_id, name, source)
VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '22222222-2222-4222-8222-222222222222', 'Due Person', 'manual')
ON CONFLICT (id) DO NOTHING;
DELETE FROM followups WHERE user_id = '22222222-2222-4222-8222-222222222222';
INSERT INTO followups (relationship_id, user_id, title, due_date, status) VALUES
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '22222222-2222-4222-8222-222222222222', 'Call', digicon_today(), 'Pending'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '22222222-2222-4222-8222-222222222222', 'Email', digicon_today(), 'In Progress'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '22222222-2222-4222-8222-222222222222', 'Late', digicon_today() - 2, 'Pending'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '22222222-2222-4222-8222-222222222222', 'Done', digicon_today() - 2, 'Completed');

-- User 1: a card connection captured 4 days ago with no follow-up, and one from today.
-- The relationships guard protects created_at, so bypass triggers for this fixture only.
SET session_replication_role = replica;
UPDATE relationships SET created_at = now() - interval '4 days'
 WHERE user_id = '11111111-1111-4111-8111-111111111111' AND name = 'Maria Santos';
SET session_replication_role = origin;
DELETE FROM followups WHERE relationship_id IN
  (SELECT id FROM relationships WHERE user_id = '11111111-1111-4111-8111-111111111111' AND name = 'Maria Santos');

-- User 1's Pro plan ends in 5 days.
UPDATE profiles SET plan = 'pro', plan_expires_at = now() + interval '5 days'
 WHERE id = '11111111-1111-4111-8111-111111111111';
DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too

-- An old read notification and an old unread one (only the read one is cleaned up).
INSERT INTO notifications (user_id, kind, category, read_at, created_at) VALUES
  ('22222222-2222-4222-8222-222222222222', 'announcement', 'announcements', now() - interval '91 days', now() - interval '91 days'),
  ('22222222-2222-4222-8222-222222222222', 'announcement', 'announcements', NULL, now() - interval '91 days');

SELECT digicon_run_daily_notifications();

SELECT test.ok(
  'daily job: one due-today digest counting both open follow-ups',
  (SELECT count(*) = 1 AND min((data ->> 'count')::int) = 2 FROM notifications
    WHERE user_id = '22222222-2222-4222-8222-222222222222' AND kind = 'followups.due')
);

SELECT test.ok(
  'daily job: overdue digest ignores completed follow-ups',
  (SELECT count(*) = 1 AND min((data ->> 'count')::int) = 1 FROM notifications
    WHERE user_id = '22222222-2222-4222-8222-222222222222' AND kind = 'followups.overdue')
);

SELECT test.ok(
  'daily job: nudges a 3+ day old card connection with no follow-up',
  EXISTS (SELECT 1 FROM notifications WHERE user_id = '11111111-1111-4111-8111-111111111111'
           AND kind = 'connection.nudge' AND data ->> 'name' = 'Maria Santos')
);

SELECT test.ok(
  'daily job: does not nudge a card connection captured today',
  NOT EXISTS (SELECT 1 FROM notifications WHERE kind = 'connection.nudge' AND data ->> 'name' = 'Pedro Cruz')
);

SELECT test.ok(
  'daily job: warns about a plan ending within 7 days',
  EXISTS (SELECT 1 FROM notifications WHERE user_id = '11111111-1111-4111-8111-111111111111'
           AND kind = 'billing.expiring')
);

SELECT test.ok(
  'daily job: deletes read notifications older than 90 days, keeps unread ones',
  (SELECT count(*) = 1 FROM notifications WHERE created_at < now() - interval '90 days')
);

CREATE TEMP TABLE notif_count AS SELECT count(*) AS n FROM notifications;
SELECT digicon_run_daily_notifications();
SELECT test.ok(
  'daily job is idempotent: a second run the same day adds nothing',
  (SELECT count(*) FROM notifications) = (SELECT n FROM notif_count)
);

-- One day left: a second, final warning; a further run adds nothing.
UPDATE profiles SET plan_expires_at = now() + interval '20 hours'
 WHERE id = '11111111-1111-4111-8111-111111111111';
SELECT digicon_run_daily_notifications();
SELECT digicon_run_daily_notifications();
SELECT test.ok(
  'daily job: the 7-day and 1-day warnings each arrive once',
  (SELECT count(*) = 2 FROM notifications WHERE user_id = '11111111-1111-4111-8111-111111111111'
    AND kind = 'billing.expiring')
);

-- Plan ended yesterday.
UPDATE profiles SET plan_expires_at = now() - interval '1 day'
 WHERE id = '11111111-1111-4111-8111-111111111111';
SELECT digicon_run_daily_notifications();
SELECT digicon_run_daily_notifications();
SELECT test.ok(
  'daily job: an ended plan is reported once',
  (SELECT count(*) = 1 FROM notifications WHERE user_id = '11111111-1111-4111-8111-111111111111'
    AND kind = 'billing.expired')
);

/* ------------------------------------------------------------------ */
/*  5. Billing triggers                                                */
/* ------------------------------------------------------------------ */

DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too
UPDATE profiles SET plan = 'free', plan_expires_at = NULL WHERE id = '22222222-2222-4222-8222-222222222222';
DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too

-- A paid checkout (the webhook path) starts a plan.
INSERT INTO payment_transactions (session_id, user_id, plan_id, amount, currency)
SELECT 'cs_test_notify', '22222222-2222-4222-8222-222222222222', id, amount, currency
  FROM billing_plans WHERE plan = 'pro' ORDER BY amount LIMIT 1;
SELECT digicon_grant_payment('cs_test_notify', NULL, NULL);

SELECT test.ok(
  'billing.activated: a paid checkout tells the user their plan is active',
  EXISTS (SELECT 1 FROM notifications WHERE user_id = '22222222-2222-4222-8222-222222222222'
           AND kind = 'billing.activated' AND data ? 'expires_at')
);

SELECT test.ok(
  'admin.paid: super admins hear about a new paid plan',
  EXISTS (SELECT 1 FROM notifications n JOIN profiles p ON p.id = n.user_id
           WHERE n.kind = 'admin.paid' AND p.role = 'admin' AND n.data ->> 'name' = 'Other Two')
);

-- The super admin moves user 2 back to free.
SELECT set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
SET ROLE authenticated;
SELECT digicon_admin_set_plan('22222222-2222-4222-8222-222222222222', 'free');
RESET ROLE;

SELECT test.ok(
  'billing.changed: an admin plan change is reported as a change, not an activation',
  EXISTS (SELECT 1 FROM notifications WHERE user_id = '22222222-2222-4222-8222-222222222222'
           AND kind = 'billing.changed' AND data ->> 'plan' = 'free')
);

/* ------------------------------------------------------------------ */
/*  6. Account welcome                                                 */
/* ------------------------------------------------------------------ */

UPDATE profiles SET onboarded = false WHERE id = '22222222-2222-4222-8222-222222222222';
DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too
UPDATE profiles SET onboarded = true WHERE id = '22222222-2222-4222-8222-222222222222';
SELECT test.ok(
  'account.welcome: finishing onboarding sends a welcome',
  EXISTS (SELECT 1 FROM notifications WHERE user_id = '22222222-2222-4222-8222-222222222222'
           AND kind = 'account.welcome')
);

/* ------------------------------------------------------------------ */
/*  7. Announcements                                                   */
/* ------------------------------------------------------------------ */

DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;
SELECT test.must_fail(
  'announce: non-admins are rejected',
  $sql$SELECT digicon_admin_announce('Hi', 'Body', '', 'all')$sql$
);
RESET ROLE;

-- User 1 on Pro, user 2 free.
UPDATE profiles SET plan = 'pro', plan_expires_at = NULL WHERE id = '11111111-1111-4111-8111-111111111111';
DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too

SELECT set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
SET ROLE authenticated;
SELECT digicon_admin_announce('Pro feature', 'Wallet passes are here.', '/wallet', 'paid');
RESET ROLE;

SELECT test.ok(
  'announce: audience "paid" reaches paid users only',
  EXISTS (SELECT 1 FROM notifications WHERE kind = 'announcement' AND title = 'Pro feature'
           AND user_id = '11111111-1111-4111-8111-111111111111')
  AND NOT EXISTS (SELECT 1 FROM notifications WHERE kind = 'announcement' AND title = 'Pro feature'
           AND user_id = '22222222-2222-4222-8222-222222222222')
);

SELECT test.ok(
  'announce: the announcement is kept for the admin history',
  EXISTS (SELECT 1 FROM announcements WHERE title = 'Pro feature' AND audience = 'paid')
);

SELECT set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
SET ROLE authenticated;
SELECT test.must_fail(
  'announce: links must be a site path or https',
  $sql$SELECT digicon_admin_announce('Bad', 'x', 'javascript:alert(1)', 'all')$sql$
);
RESET ROLE;

/* ------------------------------------------------------------------ */
/*  8. Blog                                                            */
/* ------------------------------------------------------------------ */

DELETE FROM notifications;
DELETE FROM notification_dedupe;  -- test reset: forget what was sent too
INSERT INTO blog_posts (id, slug, title, excerpt, body, published)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'notify-test-post', 'Notify test post', '', 'Body', true)
ON CONFLICT (id) DO NOTHING;

SELECT test.ok(
  'blog.published: the first publish notifies users',
  (SELECT count(*) >= 2 FROM notifications WHERE kind = 'blog.published' AND data ->> 'slug' = 'notify-test-post')
);

CREATE TEMP TABLE blog_count AS SELECT count(*) AS n FROM notifications WHERE kind = 'blog.published';
UPDATE blog_posts SET published = false WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
UPDATE blog_posts SET published = true WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
SELECT test.ok(
  'blog.published: unpublishing and republishing does not notify again',
  (SELECT count(*) FROM notifications WHERE kind = 'blog.published') = (SELECT n FROM blog_count)
);

DELETE FROM blog_posts WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);

/* ------------------------------------------------------------------ */
/*  9. Deleting a notification is final                                */
/* ------------------------------------------------------------------ */

DELETE FROM notifications WHERE user_id = '22222222-2222-4222-8222-222222222222';
UPDATE profiles SET plan = 'pro', plan_expires_at = now() - interval '2 hours'
 WHERE id = '22222222-2222-4222-8222-222222222222';
SELECT public.digicon_run_daily_notifications();

SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;
DELETE FROM notifications WHERE kind = 'billing.expired';
RESET ROLE;

SELECT public.digicon_run_daily_notifications();
SELECT test.ok(
  'delete: a deleted scheduled notification is not re-created by the next daily run',
  (SELECT count(*) = 0 FROM notifications
    WHERE user_id = '22222222-2222-4222-8222-222222222222' AND kind = 'billing.expired')
);

UPDATE profiles SET plan = 'free', plan_expires_at = NULL WHERE id = '22222222-2222-4222-8222-222222222222';
SELECT set_config('request.jwt.claim.sub', '', false);

/* ------------------------------------------------------------------ */
/*  10. Function hygiene and time zones                                 */
/* ------------------------------------------------------------------ */

SELECT test.ok(
  'hygiene: digicon_is_paid_state is STABLE (it reads now()) and pins search_path',
  (SELECT provolatile = 's' AND proconfig::text LIKE '%search_path%'
     FROM pg_proc WHERE proname = 'digicon_is_paid_state')
);

DELETE FROM notifications WHERE user_id = '22222222-2222-4222-8222-222222222222';
DELETE FROM notification_dedupe WHERE user_id = '22222222-2222-4222-8222-222222222222';
-- Ends at 23:30 UTC = 07:30 the next day in Manila: the calendar date differs by zone.
UPDATE profiles SET plan = 'pro',
       plan_expires_at = date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' + interval '3 days 23 hours 30 minutes'
 WHERE id = '22222222-2222-4222-8222-222222222222';
SET TIME ZONE 'UTC';
SELECT public.digicon_run_daily_notifications();
SET TIME ZONE 'Asia/Manila';
SELECT public.digicon_run_daily_notifications();
RESET TIME ZONE;
SELECT test.ok(
  'time zones: runs under different session time zones do not duplicate a warning',
  (SELECT count(*) = 1 FROM notifications
    WHERE user_id = '22222222-2222-4222-8222-222222222222' AND kind = 'billing.expiring')
);
UPDATE profiles SET plan = 'free', plan_expires_at = NULL WHERE id = '22222222-2222-4222-8222-222222222222';

/* ------------------------------------------------------------------ */
/*  11. Deleting a contact deletes the notifications about them         */
/* ------------------------------------------------------------------ */

SET ROLE anon;
SELECT public.connect_from_public_card(:'card_slug', 'Delete Me Visitor', 'gone@example.com', '', 'Gone Co', '', '', 'Please forget me');
RESET ROLE;
SELECT id AS gone_rel FROM relationships WHERE name = 'Delete Me Visitor' \gset
SELECT test.ok(
  'privacy: the capture created a connection notification',
  (SELECT count(*) = 1 FROM notifications WHERE link = '/contacts/' || :'gone_rel')
);
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
SET ROLE authenticated;
DELETE FROM relationships WHERE id = :'gone_rel';
RESET ROLE;
SELECT test.ok(
  'privacy: deleting the contact deletes notifications that carry their details',
  (SELECT count(*) = 0 FROM notifications WHERE link = '/contacts/' || :'gone_rel' OR data ->> 'name' = 'Delete Me Visitor')
);
SELECT set_config('request.jwt.claim.sub', '', false);
