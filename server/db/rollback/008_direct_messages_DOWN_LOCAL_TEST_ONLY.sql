-- !!!  DESTRUCTIVE: LOCAL TESTING ONLY  !!!
-- Undoes 008_direct_messages.sql by DELETING the direct message tables and every message in them.
-- It exists to rehearse a rollback on a disposable local database. It is NOT part of the migrations and must never be run on the
-- shared Neon database, where it would permanently delete real conversations.
--   Protections: (1) `npm run db:run` refuses any rollback file on a non-local database even with --shared (see scripts/db-guard.js);
--                (2) the check below makes the SQL itself refuse unless the database name contains test/local/tmp/scratch.
-- Touches ONLY the three tables 008 created (their indexes and constraints go with them). No CASCADE on purpose.
-- Run as one batch (all-or-nothing). Safe to run twice (IF EXISTS).

DO $$
BEGIN
  IF current_database() !~* '(test|local|tmp|scratch)' THEN
    RAISE EXCEPTION 'Refusing to run: database "%" does not look like a local test database (name must contain test, local, tmp or scratch). This script DELETES direct messages.', current_database();
  END IF;
END $$;

DROP TABLE IF EXISTS dm_reads;
DROP TABLE IF EXISTS dm_messages;
DROP TABLE IF EXISTS dm_threads;
