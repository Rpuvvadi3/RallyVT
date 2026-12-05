-- !!!  DESTRUCTIVE: LOCAL TESTING ONLY  !!!
-- Undoes 010_event_bring_items.sql by DROPPING events.bring_items, which DELETES every event's "Recommended to Bring" list.
-- It exists to rehearse a rollback on a disposable local database. It is NOT part of the migrations and must never be run on the
-- shared Neon database, where it would permanently delete real data.
--   Protections: (1) `npm run db:run` refuses any rollback file on a non-local database even with --shared (see scripts/db-guard.js);
--                (2) the check below makes the SQL itself refuse unless the database name contains test/local/tmp/scratch.
-- Touches ONLY that column and its size check. Events themselves, and their legacy bring- tags, are not changed.
-- Safe to run twice (IF EXISTS).

DO $$
BEGIN
  IF current_database() !~* '(test|local|tmp|scratch)' THEN
    RAISE EXCEPTION 'Refusing to run: database "%" does not look like a local test database (name must contain test, local, tmp or scratch). This script DELETES event data.', current_database();
  END IF;
END $$;

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_bring_items_check;
ALTER TABLE events DROP COLUMN IF EXISTS bring_items;
