-- !!!  DESTRUCTIVE: LOCAL TESTING ONLY  !!!
-- Undoes 011_event_series.sql by DROPPING the event_series table and events.series_id / series_index. Every series' rule is
-- DELETED. The individual events stay (as ordinary events), because the link columns are dropped BEFORE the table so nothing cascades.
-- It exists to rehearse a rollback on a disposable local database. It is NOT part of the migrations and must never be run on the
-- shared Neon database, where it would permanently delete real data.
--   Protections: (1) `npm run db:run` refuses any rollback file on a non-local database even with --shared (see scripts/db-guard.js);
--                (2) the check below makes the SQL itself refuse unless the database name contains test/local/tmp/scratch.
-- Run as one batch (all-or-nothing). Safe to run twice (IF EXISTS).

DO $$
BEGIN
  IF current_database() !~* '(test|local|tmp|scratch)' THEN
    RAISE EXCEPTION 'Refusing to run: database "%" does not look like a local test database (name must contain test, local, tmp or scratch). This script DELETES event series.', current_database();
  END IF;
END $$;

DROP INDEX IF EXISTS events_series_position_idx;
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_series_pair_check;
ALTER TABLE events DROP COLUMN IF EXISTS series_index;
ALTER TABLE events DROP COLUMN IF EXISTS series_id;
DROP TABLE IF EXISTS event_series;
