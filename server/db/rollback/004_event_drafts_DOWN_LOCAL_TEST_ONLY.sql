-- !!!  DESTRUCTIVE: LOCAL TESTING ONLY  !!!
-- Undoes 004_event_drafts.sql by DELETING the event_drafts table and every saved draft in it.
-- It exists to rehearse a rollback on a disposable local database. It is NOT part of the migrations and must never be run on the
-- shared Neon database, where it would permanently delete students' saved drafts.
--   Protections: (1) `npm run db:run` refuses any rollback file on a non-local database even with --shared (see scripts/db-guard.js);
--                (2) the check below makes the SQL itself refuse unless the database name contains test/local/tmp/scratch.
-- Touches ONLY the one table 004 created (users and events are not touched). No CASCADE. Safe to run twice (IF EXISTS).

DO $$
BEGIN
  IF current_database() !~* '(test|local|tmp|scratch)' THEN
    RAISE EXCEPTION 'Refusing to run: database "%" does not look like a local test database (name must contain test, local, tmp or scratch). This script DELETES saved drafts.', current_database();
  END IF;
END $$;

DROP TABLE IF EXISTS event_drafts;
