/*
 * 03_relationship_workspace.sql — assertions for the FastAPI → Supabase cutover
 * (20261215000000_supabase_backend_cutover.sql): the Relationship Workspace
 * tables, public card capture, dashboard/analytics, onboarding, admin and
 * billing functions.
 *
 * Runs after 01 (fixtures and the test.* harness). At this point user 1 is on
 * Pro with three cards and user 2 is on the free plan with none.
 */

\set ON_ERROR_STOP on
SET client_min_messages = warning;

RESET ROLE;
SELECT slug AS card_slug FROM business_cards WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' \gset
SELECT slug AS hidden_slug FROM business_cards WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' \gset

/* ------------------------------------------------------------------ */
/*  1. Relationships, timeline, follow-ups (user 2)                    */
/* ------------------------------------------------------------------ */

SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;

INSERT INTO relationships (id, name, company, met_at, status, source, tags)
VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Ana Reyes', 'Reyes Foods', 'PCCI Mixer',
        'Qualified', 'public_card', ARRAY['food', 'cebu']);

SELECT test.ok(
  'relationships: owner can create, user_id defaults to auth.uid()',
  (SELECT user_id = '22222222-2222-4222-8222-222222222222' FROM relationships
    WHERE id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
);

SELECT test.ok(
  'relationships: a client CANNOT claim source=public_card',
  (SELECT source = 'manual' FROM relationships WHERE id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
);

SELECT test.ok(
  'relationships: manual create opens the timeline with "Added to network"',
  (SELECT summary = 'Met at PCCI Mixer.' FROM interactions
    WHERE relationship_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' AND kind = 'Added to network')
);

SELECT test.must_fail(
  'relationships: status is enforced at the field level',
  $sql$INSERT INTO relationships (name, status) VALUES ('Bad Status', 'Bestie')$sql$,
  '23514'
);

SELECT test.must_fail(
  'relationships: health stays within 0–100',
  $sql$INSERT INTO relationships (name, health) VALUES ('Too Healthy', 101)$sql$,
  '23514'
);

INSERT INTO followups (id, relationship_id, title, due_date)
VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        'Send the proposal', DATE '2020-01-01');

SELECT test.ok(
  'followups_with_contact: decorates with contact and marks overdue',
  (SELECT contact_name = 'Ana Reyes' AND contact_company = 'Reyes Foods' AND overdue
     FROM followups_with_contact WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd')
);

SELECT test.ok(
  'relationships_with_next_action: surfaces the earliest open follow-up',
  (SELECT next_action = 'Send the proposal' AND next_action_due = '2020-01-01'
     FROM relationships_with_next_action WHERE id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
);

SELECT test.ok(
  'relationships_with_next_action: tag filter works via array containment',
  (SELECT count(*) = 1 FROM relationships_with_next_action WHERE tags @> ARRAY['cebu'])
);

UPDATE relationships SET last_interaction = '2001-01-01'
 WHERE id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

SELECT test.ok(
  'relationships: a client CANNOT rewrite last_interaction',
  (SELECT last_interaction > now() - interval '1 hour' FROM relationships
    WHERE id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
);

UPDATE followups SET status = 'Completed' WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

SELECT test.ok(
  'followups: completing one logs "Follow-up completed" on the timeline',
  (SELECT count(*) = 1 FROM interactions
    WHERE relationship_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
      AND kind = 'Follow-up completed' AND summary = 'Send the proposal')
);

SELECT test.ok(
  'followups: a completed follow-up is no longer overdue',
  (SELECT NOT overdue FROM followups_with_contact WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd')
);

INSERT INTO interactions (relationship_id, kind, summary)
VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Note', 'Prefers Viber.');

SELECT test.ok(
  'interactions: owner can add a note',
  (SELECT count(*) = 3 FROM interactions WHERE relationship_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
);

SELECT test.ok(
  'dashboard: counts the caller''s workspace',
  (SELECT (d ->> 'connections')::int = 1 AND (d ->> 'followups_completed')::int = 1
          AND d ->> 'plan' = 'free'
     FROM digicon_dashboard() d)
);

SELECT test.must_fail(
  'analytics: free plan gets DC402',
  $sql$SELECT digicon_analytics()$sql$,
  'DC402'
);

SELECT test.must_fail(
  'card export: free plan gets DC402',
  $sql$SELECT digicon_card_export('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$sql$,
  'DC402'
);

SELECT test.ok(
  'entitlements: six features, all locked on free',
  (SELECT jsonb_array_length(e) = 6
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e) x WHERE (x ->> 'allowed')::boolean)
     FROM digicon_entitlements() e)
);

SELECT digicon_complete_onboarding('Other Two', 'Partner', 'Other Co', '+639170000009', '', 'Grow sales', 'sales');

SELECT test.ok(
  'onboarding: marks the profile onboarded and saves the fields',
  (SELECT onboarded AND title = 'Partner' AND networking_goal = 'Grow sales' FROM profiles
    WHERE id = '22222222-2222-4222-8222-222222222222')
);

SELECT test.ok(
  'onboarding: creates exactly one first card with a slug',
  (SELECT count(*) = 1 AND bool_and(slug = 'other-two-primary' AND template = 'sales')
     FROM business_cards WHERE user_id = '22222222-2222-4222-8222-222222222222')
);

SELECT digicon_complete_onboarding('Other Two', 'Partner', 'Other Co');

SELECT test.ok(
  'onboarding: re-running does not create a second card',
  (SELECT count(*) = 1 FROM business_cards WHERE user_id = '22222222-2222-4222-8222-222222222222')
);

SELECT test.must_fail(
  'admin: non-admins CANNOT read admin stats',
  $sql$SELECT digicon_admin_stats()$sql$,
  '42501'
);

SELECT test.must_fail(
  'admin: non-admins CANNOT change plans',
  $sql$SELECT digicon_admin_set_plan('22222222-2222-4222-8222-222222222222', 'pro')$sql$,
  '42501'
);

/* ------------------------------------------------------------------ */
/*  2. Isolation between users                                         */
/* ------------------------------------------------------------------ */

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
SET ROLE authenticated;

SELECT test.ok(
  'isolation: another user CANNOT see the relationship, timeline or follow-ups',
  (SELECT count(*) = 0 FROM relationships WHERE id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
  AND (SELECT count(*) = 0 FROM interactions WHERE relationship_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
  AND (SELECT count(*) = 0 FROM followups_with_contact)
);

SELECT test.must_fail(
  'isolation: CANNOT attach an interaction to another user''s relationship',
  $sql$INSERT INTO interactions (relationship_id, kind, summary)
       VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Note', 'sneaky')$sql$,
  '42501'
);

SELECT test.must_fail(
  'isolation: CANNOT attach a follow-up to another user''s relationship',
  $sql$INSERT INTO followups (relationship_id, title, due_date)
       VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'sneaky', DATE '2030-01-01')$sql$,
  '42501'
);

SELECT test.ok(
  'analytics: Pro users get six trend buckets',
  (SELECT jsonb_array_length(a -> 'trend') = 6 AND jsonb_typeof(a -> 'insights') = 'array'
     FROM digicon_analytics() a)
);

SELECT test.ok(
  'card export: Pro users get their card''s slug',
  (SELECT e ->> 'slug' = :'card_slug' FROM digicon_card_export('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') e)
);

/* ------------------------------------------------------------------ */
/*  3. Public card and capture (anon)                                  */
/* ------------------------------------------------------------------ */

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SET ROLE anon;

SELECT test.ok(
  'get_public_card: anon reads a published card by slug, with owner_plan',
  (SELECT c ->> 'name' = 'Owner One' AND c ->> 'owner_plan' = 'pro' AND NOT (c ? 'user_id')
     FROM get_public_card(:'card_slug') c)
);

SELECT test.must_fail(
  'get_public_card: unpublished cards are DC404',
  format('SELECT get_public_card(%L)', :'hidden_slug'),
  'DC404'
);

SELECT test.ok(
  'connect_from_public_card: anon can share their details',
  (SELECT (r ->> 'ok')::boolean AND r ->> 'owner_name' = 'Owner One'
     FROM connect_from_public_card(:'card_slug', 'Maria Santos', 'maria@santos.ph', '', 'Santos Co',
                                   'CEO', 'Davao Expo', 'Let''s talk') r)
);

SELECT test.must_fail(
  'connect_from_public_card: rejects a one-letter name',
  format('SELECT connect_from_public_card(%L, %L)', :'card_slug', 'M'),
  '22023'
);

SELECT test.must_fail(
  'anon: CANNOT read relationships directly',
  $sql$SELECT count(*) FROM relationships$sql$,
  '42501'
);

SELECT test.must_fail(
  'anon: CANNOT read payment transactions',
  $sql$SELECT count(*) FROM payment_transactions$sql$,
  '42501'
);

SELECT test.ok(
  'billing_plans: the price book is public',
  (SELECT count(*) = 2 FROM billing_plans)
);

RESET ROLE;

SELECT test.ok(
  'get_public_card: counts the view',
  (SELECT views = 1 FROM business_cards WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
);

SELECT test.ok(
  'connect_from_public_card: lands as an inbound connection in the owner''s workspace',
  (SELECT source = 'public_card' AND status = 'New' AND event = 'Davao Expo'
          AND tags = ARRAY['inbound', 'card-scan']
          AND user_id = '11111111-1111-4111-8111-111111111111'
     FROM relationships WHERE email = 'maria@santos.ph')
);

SELECT test.ok(
  'connect_from_public_card: logs "Connected via card" with the message',
  (SELECT count(*) = 1 FROM interactions i JOIN relationships r ON r.id = i.relationship_id
    WHERE r.email = 'maria@santos.ph' AND i.kind = 'Connected via card' AND i.summary = 'Let''s talk')
);

/* ------------------------------------------------------------------ */
/*  4. Admin                                                           */
/* ------------------------------------------------------------------ */

UPDATE profiles SET role = 'admin' WHERE id = '11111111-1111-4111-8111-111111111111';
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
SET ROLE authenticated;

SELECT test.ok(
  'admin: stats count every user, admins apart from paying users',
  (SELECT (s ->> 'users')::int = 2 AND (s ->> 'admins')::int = 1 AND (s ->> 'paid_users')::int = 0
     FROM digicon_admin_stats() s)
);

SELECT test.ok(
  'admin: users list maps role to super_admin',
  (SELECT bool_or(u ->> 'role' = 'super_admin') FROM jsonb_array_elements(digicon_admin_users()) u)
);

SELECT test.ok(
  'admin: can move a user to Pro',
  (SELECT u ->> 'plan' = 'pro'
     FROM digicon_admin_set_plan('22222222-2222-4222-8222-222222222222', 'pro') u)
);

SELECT test.must_fail(
  'admin: only free or pro can be set',
  $sql$SELECT digicon_admin_set_plan('22222222-2222-4222-8222-222222222222', 'platinum')$sql$,
  '22023'
);

RESET ROLE;

/* ------------------------------------------------------------------ */
/*  5. Cascades                                                        */
/* ------------------------------------------------------------------ */

SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;
DELETE FROM relationships WHERE id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
RESET ROLE;

SELECT test.ok(
  'delete: removing a relationship removes its timeline and follow-ups',
  (SELECT count(*) = 0 FROM interactions WHERE relationship_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
  AND (SELECT count(*) = 0 FROM followups WHERE relationship_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
);

/* ------------------------------------------------------------------ */
/*  6. Google sign-in provisioning                                     */
/* ------------------------------------------------------------------ */

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('33333333-3333-4333-8333-333333333333', 'google.user@gmail.com',
   '{"name":"Gina Google","picture":"https://lh3.googleusercontent.com/a/photo","email_verified":true}'::jsonb);

SELECT test.ok(
  'handle_new_user: Google name and picture become the profile name and avatar',
  (SELECT full_name = 'Gina Google' AND avatar_url = 'https://lh3.googleusercontent.com/a/photo'
          AND plan = 'free' AND NOT onboarded
     FROM profiles WHERE id = '33333333-3333-4333-8333-333333333333')
);

/* ------------------------------------------------------------------ */
/*  7. Super admins by confirmed email                                 */
/* ------------------------------------------------------------------ */

RESET ROLE;

-- Google sign-in: arrives confirmed.
INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at) VALUES
  ('44444444-4444-4444-8444-444444444444', 'AlvinSilva77777@gmail.com',
   '{"name":"Alvin Silva","picture":"https://lh3.googleusercontent.com/a/alvin"}'::jsonb, now());

SELECT test.ok(
  'super admin: a confirmed allowlisted Google account is promoted on sign-up',
  (SELECT role = 'admin' AND title = 'Systems Architect, Developer, Programmer'
     FROM profiles WHERE id = '44444444-4444-4444-8444-444444444444')
);

-- Email sign-up: nothing until the address is confirmed.
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('55555555-5555-4555-8555-555555555555', 'alvin.silva@cognitioplus.com', '{}'::jsonb);

SELECT test.ok(
  'super admin: an UNCONFIRMED allowlisted address is NOT promoted',
  (SELECT role = 'owner' FROM profiles WHERE id = '55555555-5555-4555-8555-555555555555')
);

UPDATE auth.users SET email_confirmed_at = now() WHERE id = '55555555-5555-4555-8555-555555555555';

SELECT test.ok(
  'super admin: promoted once the address is confirmed, name filled in',
  (SELECT role = 'admin' AND full_name = 'Alvin Silva'
          AND title = 'Systems Architect, Developer, Programmer'
     FROM profiles WHERE id = '55555555-5555-4555-8555-555555555555')
);

SELECT test.ok(
  'super admin: other confirmed accounts are not promoted',
  (SELECT role = 'owner' FROM profiles WHERE id = '33333333-3333-4333-8333-333333333333')
);

SELECT set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false);
SET ROLE authenticated;

SELECT test.ok(
  'super admin: can use the admin functions',
  (SELECT (s ->> 'users')::int >= 4 FROM digicon_admin_stats() s)
);

SELECT test.must_fail(
  'super admin: the allowlist is invisible to clients',
  $sql$SELECT count(*) FROM digicon_super_admins$sql$,
  '42501'
);

/* ------------------------------------------------------------------ */
/*  8. Profile website and social links                                */
/* ------------------------------------------------------------------ */

UPDATE profiles
   SET website = 'https://asilvainnovations.com',
       socials = '[{"label":"LinkedIn","url":"https://www.linkedin.com/in/alvin"},
                   {"label":"GitHub","url":"https://github.com/alvin"}]'::jsonb
 WHERE id = '55555555-5555-4555-8555-555555555555';

SELECT test.ok(
  'profile links: owner can save a website and social links',
  (SELECT website = 'https://asilvainnovations.com' AND jsonb_array_length(socials) = 2
     FROM profiles WHERE id = '55555555-5555-4555-8555-555555555555')
);

SELECT test.must_fail(
  'profile links: a javascript: website is rejected',
  $sql$UPDATE profiles SET website = 'javascript:alert(1)' WHERE id = '55555555-5555-4555-8555-555555555555'$sql$,
  '23514'
);

SELECT test.must_fail(
  'profile links: a non-http social link is rejected',
  $sql$UPDATE profiles SET socials = '[{"label":"X","url":"data:text/html,hi"}]'::jsonb
        WHERE id = '55555555-5555-4555-8555-555555555555'$sql$,
  '23514'
);

SELECT test.must_fail(
  'profile links: more than 10 social links are rejected',
  $sql$UPDATE profiles SET socials = (SELECT jsonb_agg(jsonb_build_object('label', 'L' || i, 'url', 'https://x.com/' || i))
                                        FROM generate_series(1, 11) i)
        WHERE id = '55555555-5555-4555-8555-555555555555'$sql$,
  '23514'
);

UPDATE profiles SET role = 'owner' WHERE id = '55555555-5555-4555-8555-555555555555';

RESET ROLE;

SELECT test.ok(
  'super admin: a user still CANNOT demote or promote themselves',
  (SELECT role = 'admin' FROM profiles WHERE id = '55555555-5555-4555-8555-555555555555')
);

/* ------------------------------------------------------------------ */
/*  9. Paid plan terms                                                 */
/* ------------------------------------------------------------------ */

-- User 2 was moved to Pro by an admin (open-ended); reset to free for these checks.
UPDATE profiles SET plan = 'free', plan_expires_at = NULL WHERE id = '22222222-2222-4222-8222-222222222222';

SET ROLE service_role;
SELECT digicon_grant_payment('cs_month_1', '22222222-2222-4222-8222-222222222222', 'pro_monthly');
RESET ROLE;

SELECT test.ok(
  'plan term: a monthly payment unlocks Pro for about a month',
  (SELECT plan = 'pro' AND plan_expires_at BETWEEN now() + interval '27 days' AND now() + interval '32 days'
     FROM profiles WHERE id = '22222222-2222-4222-8222-222222222222')
  AND active_plan_for('22222222-2222-4222-8222-222222222222') = 'pro'
);

SET ROLE service_role;
SELECT digicon_grant_payment('cs_year_1', '22222222-2222-4222-8222-222222222222', 'pro_yearly');
RESET ROLE;

SELECT test.ok(
  'plan term: paying again extends from the current expiry, not from today',
  (SELECT plan_expires_at > now() + interval '1 year 27 days' FROM profiles
    WHERE id = '22222222-2222-4222-8222-222222222222')
);

UPDATE profiles SET plan_expires_at = now() - interval '1 day'
 WHERE id = '22222222-2222-4222-8222-222222222222';

SELECT test.ok(
  'plan term: an expired Pro counts as free everywhere',
  active_plan_for('22222222-2222-4222-8222-222222222222') = 'free'
  AND NOT digicon_is_paid('22222222-2222-4222-8222-222222222222')
);

SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;

SELECT test.must_fail(
  'plan term: analytics locks again after expiry',
  $sql$SELECT digicon_analytics()$sql$,
  'DC402'
);

UPDATE profiles SET plan_expires_at = now() + interval '10 years'
 WHERE id = '22222222-2222-4222-8222-222222222222';

RESET ROLE;

SELECT test.ok(
  'plan term: a user CANNOT extend their own expiry',
  (SELECT plan_expires_at < now() FROM profiles WHERE id = '22222222-2222-4222-8222-222222222222')
);

SET ROLE service_role;
SELECT digicon_grant_payment('cs_month_2', '22222222-2222-4222-8222-222222222222', 'pro_monthly');
RESET ROLE;

SELECT test.ok(
  'plan term: paying after expiry starts a fresh month from today',
  (SELECT plan_expires_at BETWEEN now() + interval '27 days' AND now() + interval '32 days'
     FROM profiles WHERE id = '22222222-2222-4222-8222-222222222222')
);

SELECT set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false);
SET ROLE authenticated;
SELECT digicon_admin_set_plan('33333333-3333-4333-8333-333333333333', 'pro');
RESET ROLE;

SELECT test.ok(
  'plan term: an admin grant is open-ended',
  (SELECT plan = 'pro' AND plan_expires_at IS NULL FROM profiles WHERE id = '33333333-3333-4333-8333-333333333333')
  AND active_plan_for('33333333-3333-4333-8333-333333333333') = 'pro'
);

SET ROLE service_role;
SELECT digicon_grant_payment('cs_month_3', '33333333-3333-4333-8333-333333333333', 'pro_monthly');
RESET ROLE;

SELECT test.ok(
  'plan term: a payment never shortens an open-ended admin grant',
  (SELECT plan_expires_at IS NULL FROM profiles WHERE id = '33333333-3333-4333-8333-333333333333')
);

/* ------------------------------------------------------------------ */
/*  10. Card saves with the exact columns the app writes               */
/* ------------------------------------------------------------------ */

SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
SET ROLE authenticated;

-- PUT /cards/:id sends every column from cardRowFromInput(); edit it many times.
UPDATE business_cards
   SET label = 'Primary', template = 'sales', orientation = 'landscape', accent_color = '#ff8800',
       full_name = 'Other Two', job_title = 'Partner', company = 'Other Co', bio = 'Hello',
       phone = '+63917', email = 'other@example.com', website = 'https://other.co',
       address = 'Cebu', photo_url = '', logo_url = '', services = ARRAY['Advisory'],
       socials = '[{"label":"LinkedIn","url":"https://linkedin.com/in/other"}]'::jsonb,
       booking_url = 'https://cal.com/other', is_active = true
 WHERE user_id = '22222222-2222-4222-8222-222222222222';
UPDATE business_cards SET job_title = 'Managing Partner' WHERE user_id = '22222222-2222-4222-8222-222222222222';
UPDATE business_cards SET job_title = 'Chair' WHERE user_id = '22222222-2222-4222-8222-222222222222';
UPDATE business_cards SET job_title = 'Founder' WHERE user_id = '22222222-2222-4222-8222-222222222222';

SELECT test.ok(
  'card save: the full builder payload saves, and repeated edits are not capped',
  (SELECT job_title = 'Founder' AND template = 'sales' AND jsonb_array_length(socials) = 1
     FROM business_cards WHERE user_id = '22222222-2222-4222-8222-222222222222')
);

SELECT test.must_fail(
  'card links: a javascript: social link is rejected',
  $sql$UPDATE business_cards SET socials = '[{"label":"x","url":"javascript:alert(1)"}]'::jsonb
        WHERE user_id = '22222222-2222-4222-8222-222222222222'$sql$,
  '23514'
);

SELECT test.must_fail(
  'card links: a javascript: website is rejected',
  $sql$UPDATE business_cards SET website = 'javascript:alert(1)'
        WHERE user_id = '22222222-2222-4222-8222-222222222222'$sql$,
  '23514'
);

-- PATCH /auth/profile with every Settings field.
UPDATE profiles
   SET full_name = 'Other Two', title = 'Partner', company_name = 'Other Co', phone = '+63917',
       avatar_url = '', networking_goal = 'Win more clients', website = 'https://other.co',
       socials = '[]'::jsonb
 WHERE id = '22222222-2222-4222-8222-222222222222';

RESET ROLE;

SELECT test.ok(
  'profile save: every Settings field saves',
  (SELECT networking_goal = 'Win more clients' AND website = 'https://other.co'
     FROM profiles WHERE id = '22222222-2222-4222-8222-222222222222')
);

/* ------------------------------------------------------------------ */
/*  11. Super admins always have Pro                                   */
/* ------------------------------------------------------------------ */

UPDATE profiles SET plan = 'free', plan_expires_at = NULL WHERE id = '55555555-5555-4555-8555-555555555555';

SELECT test.ok(
  'super admin: counts as Pro even on a stored free plan',
  active_plan_for('55555555-5555-4555-8555-555555555555') = 'pro'
  AND digicon_is_paid('55555555-5555-4555-8555-555555555555')
);

SELECT set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false);
SET ROLE authenticated;

SELECT test.ok(
  'super admin: analytics opens',
  (SELECT jsonb_array_length(a -> 'trend') = 6 FROM digicon_analytics() a)
);

INSERT INTO business_cards (full_name, label) VALUES ('Alvin Silva', 'One'), ('Alvin Silva', 'Two'), ('Alvin Silva', 'Three');

SELECT test.ok(
  'super admin: no free card limit',
  (SELECT count(*) = 3 FROM business_cards WHERE user_id = '55555555-5555-4555-8555-555555555555')
);

SELECT test.ok(
  'super admin: dashboard and entitlements say Pro',
  (SELECT d ->> 'plan' = 'pro' FROM digicon_dashboard() d)
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(digicon_entitlements()) e WHERE NOT (e ->> 'allowed')::boolean)
);

RESET ROLE;

SELECT test.ok(
  'super admin: wallet export capability is granted',
  digicon_has_capability('55555555-5555-4555-8555-555555555555', 'wallet.export')
);

UPDATE profiles SET plan = 'free', plan_expires_at = NULL WHERE id = '33333333-3333-4333-8333-333333333333';

SELECT test.ok(
  'regular user: a non-admin on free stays free',
  active_plan_for('33333333-3333-4333-8333-333333333333') = 'free'
  AND NOT digicon_has_capability('33333333-3333-4333-8333-333333333333', 'wallet.export')
);

/* ------------------------------------------------------------------ */
/*  12. Admin insight                                                  */
/* ------------------------------------------------------------------ */

RESET ROLE;

SELECT test.ok(
  'super admin: promotion stores Pro with no end date',
  (SELECT plan = 'pro' AND plan_expires_at IS NULL FROM profiles WHERE id = '44444444-4444-4444-8444-444444444444')
  AND active_plan_for('44444444-4444-4444-8444-444444444444') = 'pro'
  AND digicon_is_paid('44444444-4444-4444-8444-444444444444')
);

-- Even if someone moves an admin to free, the admin keeps every paid feature.
UPDATE profiles SET plan = 'free' WHERE id = '55555555-5555-4555-8555-555555555555';

SELECT set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false);
SET ROLE authenticated;

SELECT test.ok(
  'super admin: analytics works regardless of the stored plan',
  (SELECT jsonb_array_length(a -> 'trend') = 6 FROM digicon_analytics() a)
);

SELECT test.ok(
  'admin stats: report Pro, onboarding and revenue',
  (SELECT (s ->> 'paid_users')::int >= 1 AND (s ->> 'revenue_total')::numeric > 0
          AND s ? 'onboarded_users' AND s ? 'paid_onboarded' AND s ? 'captured_via_card'
     FROM digicon_admin_stats() s)
);

SELECT test.ok(
  'admin users: per-account plan term, onboarding and usage counts',
  (SELECT u ->> 'plan' = 'pro' AND u ? 'plan_expires_at' AND (u ->> 'onboarded')::boolean
          AND (u ->> 'cards')::int = 1 AND (u ->> 'paid_total')::numeric > 0
     FROM jsonb_array_elements(digicon_admin_users()) u
    WHERE u ->> 'id' = '22222222-2222-4222-8222-222222222222')
);

RESET ROLE;

/* ------------------------------------------------------------------ */
/*  13. OAuth clients ("Sign in with DigiCon") are identity-only       */
/* ------------------------------------------------------------------ */

RESET ROLE;
-- Alvin (admin, Pro) and user 2 each have data at this point.
SELECT set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false);
SELECT set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated","client_id":"partner-app"}', false);
SET ROLE authenticated;

SELECT test.ok(
  'oauth client: CANNOT read the person''s cards, profile or connections',
  (SELECT count(*) = 0 FROM business_cards)
  AND (SELECT count(*) = 0 FROM profiles)
  AND (SELECT count(*) = 0 FROM relationships_with_next_action)
);

SELECT test.must_fail(
  'oauth client: CANNOT write to the workspace',
  $sql$INSERT INTO relationships (name) VALUES ('Planted by an app')$sql$,
  '42501'
);

SELECT test.must_fail(
  'oauth client: an admin''s token CANNOT use admin functions',
  $sql$SELECT digicon_admin_users()$sql$,
  '42501'
);

SELECT test.must_fail(
  'oauth client: CANNOT use paid features',
  $sql$SELECT digicon_analytics()$sql$,
  '42501'
);

RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', false);
SET ROLE authenticated;

SELECT test.ok(
  'first party: the person''s own session still sees everything it owns',
  (SELECT count(*) >= 1 FROM business_cards)
  AND (SELECT count(*) = 1 FROM profiles)
  AND (SELECT jsonb_array_length(digicon_admin_users()) >= 1)
);

RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
