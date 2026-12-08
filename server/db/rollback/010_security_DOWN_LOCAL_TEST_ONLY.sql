-- !!!  DESTRUCTIVE: LOCAL TESTING ONLY  !!!
-- Undoes 010_security.sql on a disposable database.
--   Protections: (1) `npm run db:run` refuses any rollback file on a non-local database even with --shared (see scripts/db-guard.js);
--                (2) the check below makes the SQL itself refuse unless the database name contains test/local/tmp/scratch.
-- Encrypted messages can't be turned back into plain text in SQL, so messages that only exist encrypted are DELETED,
-- along with all blocks and reports. There is deliberately no decrypt-back script.

DO $$
BEGIN
  IF current_database() !~* '(test|local|tmp|scratch)' THEN
    RAISE EXCEPTION 'Refusing to run: database "%" does not look like a local test database (name must contain test, local, tmp or scratch). This script DELETES encrypted messages, blocks and reports.', current_database();
  END IF;
END $$;

DROP TABLE IF EXISTS message_reports;
DROP TABLE IF EXISTS user_blocks;

DELETE FROM dm_messages    WHERE body IS NULL AND deleted_at IS NULL;
DELETE FROM event_messages WHERE body IS NULL AND deleted_at IS NULL;
DELETE FROM group_messages WHERE body IS NULL;

UPDATE dm_messages    SET body = '' WHERE body IS NULL;
UPDATE event_messages SET body = '' WHERE body IS NULL;

ALTER TABLE dm_messages    DROP CONSTRAINT IF EXISTS dm_messages_text_present;
ALTER TABLE event_messages DROP CONSTRAINT IF EXISTS event_messages_text_present;
ALTER TABLE group_messages DROP CONSTRAINT IF EXISTS group_messages_text_present;
ALTER TABLE event_messages DROP CONSTRAINT IF EXISTS event_messages_system_has_no_sender;

ALTER TABLE dm_messages    DROP COLUMN IF EXISTS body_enc;
ALTER TABLE event_messages DROP COLUMN IF EXISTS body_enc;
ALTER TABLE group_messages DROP COLUMN IF EXISTS body_enc;

ALTER TABLE dm_messages    ALTER COLUMN body SET NOT NULL;
ALTER TABLE event_messages ALTER COLUMN body SET NOT NULL;
ALTER TABLE group_messages ALTER COLUMN body SET NOT NULL;

-- The original checks from 005, 007 and 008
ALTER TABLE dm_messages    ADD CHECK (deleted_at IS NOT NULL OR length(body) BETWEEN 1 AND 2000);
ALTER TABLE event_messages ADD CHECK (deleted_at IS NOT NULL OR length(body) BETWEEN 1 AND 2000);
ALTER TABLE group_messages ADD CHECK (length(btrim(body)) BETWEEN 1 AND 2000);
DELETE FROM event_messages WHERE kind = 'user' AND sender_id IS NULL AND deleted_at IS NULL; -- 007's sender rule
ALTER TABLE event_messages ADD CHECK (kind = 'system' OR sender_id IS NOT NULL OR deleted_at IS NOT NULL);

ALTER TABLE users DROP COLUMN IF EXISTS token_version;
