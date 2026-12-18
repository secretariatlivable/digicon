/*
  # Scan-to-capture and the Relationship Value Model

  1. Overview
     Connections can now be captured by scanning a QR code or a photo of a paper
     business card, and every relationship gets a computed Strength, face value
     and potential value (src/lib/relationshipValue.ts). This migration adds the
     data those need. Design: docs/superpowers/specs/2026-12-18-scan-capture-relationship-value-design.md

  2. Changes
     - relationships.decision_role  — "Their role": '', Decision-maker, Influencer, Gatekeeper, Peer.
     - relationships.currency       — ISO 4217 code for opportunity_value, default 'PHP'.
                                      Existing rows become 'USD', which the old form promised.
     - relationships.source         — now also 'qr_scan' and 'card_scan'.
     - relationships_guard()        — a signed-in user may label their own insert as a scan;
                                      'public_card' stays reserved for connect_from_public_card().
     - relationships_after_insert() — a scanned connection opens its timeline with "Met in person".
     - relationships_with_next_action — recreated with interactions_90d and two_way_90d.

  3. New tables
     - card_scans (id, user_id, created_at): one row per paper-card scan, for the
       monthly quota enforced by the scan-business-card Edge Function. The image
       itself is never stored anywhere.

  4. Security
     - card_scans: RLS on; a user can read their own rows; nobody but the service
       role (the Edge Function) can insert, update or delete.
     - The recreated view keeps security_invoker = true, so relationships RLS still applies.

  Idempotent: safe to re-run.
*/

SET search_path = public;

/* ---------- relationships: new columns and source values ---------- */

ALTER TABLE public.relationships ADD COLUMN IF NOT EXISTS decision_role text NOT NULL DEFAULT '';
-- The old form labelled opportunity_value "USD", so rows that exist when the
-- column is first added are USD; new rows default to PHP. Guarded so a re-run
-- never relabels anything.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'relationships' AND column_name = 'currency'
  ) THEN
    ALTER TABLE public.relationships ADD COLUMN currency text NOT NULL DEFAULT 'USD';
    ALTER TABLE public.relationships ALTER COLUMN currency SET DEFAULT 'PHP';
  END IF;
END $$;

ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_decision_role_check;
ALTER TABLE public.relationships ADD CONSTRAINT relationships_decision_role_check
  CHECK (decision_role IN ('', 'Decision-maker', 'Influencer', 'Gatekeeper', 'Peer'));

ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_currency_check;
ALTER TABLE public.relationships ADD CONSTRAINT relationships_currency_check
  CHECK (currency ~ '^[A-Z]{3}$');

ALTER TABLE public.relationships DROP CONSTRAINT IF EXISTS relationships_source_check;
ALTER TABLE public.relationships ADD CONSTRAINT relationships_source_check
  CHECK (source IN ('manual', 'public_card', 'qr_scan', 'card_scan'));

/* ---------- triggers ---------------------------------------------- */

CREATE OR REPLACE FUNCTION public.relationships_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- A user may say how *they* captured a connection (typed or scanned).
    -- Only connect_from_public_card() (definer) may record an inbound capture.
    IF current_user IN ('authenticated', 'anon') AND NEW.source NOT IN ('qr_scan', 'card_scan') THEN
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
  ELSIF NEW.source IN ('qr_scan', 'card_scan') THEN
    -- Scanning someone's QR or card means you met them: a two-way interaction.
    INSERT INTO public.interactions (relationship_id, user_id, kind, summary)
    VALUES (NEW.id, NEW.user_id, 'Met in person',
            CASE NEW.source WHEN 'qr_scan' THEN 'Scanned their QR code' ELSE 'Scanned their business card' END
            || coalesce(' at ' || nullif(NEW.met_at, ''), '') || '.');
  END IF;
  RETURN NULL;
END;
$$;

/* ---------- view: interaction counts for Strength ----------------- */

-- Recreated (not replaced) because r.* now expands to more columns.
DROP VIEW IF EXISTS public.relationships_with_next_action;
CREATE VIEW public.relationships_with_next_action
WITH (security_invoker = true) AS
SELECT r.*,
       nf.title                       AS next_action,
       nf.due_date::text              AS next_action_due,
       coalesce(ic.total, 0)::int     AS interactions_90d,
       coalesce(ic.two_way, 0)::int   AS two_way_90d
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

/* ---------- card_scans: monthly quota ledger ---------------------- */

CREATE TABLE IF NOT EXISTS public.card_scans (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_card_scans_user_created ON public.card_scans (user_id, created_at DESC);

ALTER TABLE public.card_scans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_card_scans" ON public.card_scans;
CREATE POLICY "select_own_card_scans" ON public.card_scans FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
-- No INSERT/UPDATE/DELETE policies: only the service role writes this table.

REVOKE ALL ON public.card_scans FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.card_scans FROM authenticated;
GRANT SELECT ON public.card_scans TO authenticated;
GRANT ALL ON public.card_scans TO service_role;
