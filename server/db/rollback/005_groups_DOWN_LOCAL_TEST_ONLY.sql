-- !!!  DESTRUCTIVE: LOCAL TESTING ONLY  !!!
-- Undoes 005_groups.sql by DELETING the groups tables and everything in them (groups, members, chat messages, group-event links).
-- It exists to rehearse a rollback on a disposable local database. It is NOT part of the migrations and must never be run on the
-- shared Neon database, where it would permanently delete real group data.
--   Protections: (1) `npm run db:run` refuses any rollback file on a non-local database even with --shared (see scripts/db-guard.js);
--                (2) the check below makes the SQL itself refuse unless the database name contains test/local/tmp/scratch.
-- Touches ONLY the five structures 005 created (indexes, the identity sequence and constraints go with their tables). No CASCADE is
-- used on purpose: if anything unexpected depends on these tables, the script fails instead of silently dropping more.
-- Run as one batch (all-or-nothing). Safe to run twice (IF EXISTS).

DO $$
BEGIN
  IF current_database() !~* '(test|local|tmp|scratch)' THEN
    RAISE EXCEPTION 'Refusing to run: database "%" does not look like a local test database (name must contain test, local, tmp or scratch). This script DELETES group data.', current_database();
  END IF;
END $$;

DROP TABLE IF EXISTS group_events;    -- links to events (the events themselves are NOT touched)
DROP TABLE IF EXISTS group_messages;
DROP TABLE IF EXISTS group_members;
DROP TABLE IF EXISTS groups;
