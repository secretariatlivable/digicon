/*
 * 99_report.sql — prints every assertion recorded by the numbered test files
 * and fails the run when any of them failed.
 */

\set ON_ERROR_STOP on

/* ================================================================== */
/*  Report                                                             */
/* ================================================================== */

\echo ''
\echo '──────────────────────────────────────────────────────────────'
SELECT
  lpad(seq::text, 2) AS "#",
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS result,
  name
FROM test.results
ORDER BY seq;

\echo ''
SELECT
  count(*) FILTER (WHERE passed)       AS passed,
  count(*) FILTER (WHERE NOT passed)   AS failed,
  count(*)                             AS total
FROM test.results;

\echo ''
SELECT name, detail AS failure_detail
FROM test.results WHERE NOT passed ORDER BY seq;

-- Non-zero exit for CI when anything failed.
DO $$
DECLARE v_failed integer;
BEGIN
  SELECT count(*) INTO v_failed FROM test.results WHERE NOT passed;
  IF v_failed > 0 THEN
    RAISE EXCEPTION '% assertion(s) failed', v_failed;
  END IF;
END $$;
