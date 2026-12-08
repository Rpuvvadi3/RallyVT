-- Security layer for chats and logins. See docs/security-team-notes.md.
-- Run after 009. Safe to run twice. It adds tables and columns, and loosens (never tightens) the message-text checks so
-- encrypted text fits. Existing rows are not changed: scripts/encrypt-chat-backfill.js encrypts old messages afterwards.
--
--   1. users.token_version      raising it signs that account out everywhere ("Log out of all devices")
--   2. body_enc on the 3 message tables, holding AES-256-GCM ciphertext; body (plain text) becomes optional and is
--      left empty for new messages. A row never has both.
--   3. user_blocks              who blocked whom
--   4. message_reports          reported chat messages, with an encrypted copy of what was reported

-- 1. Revocable sessions
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0;

-- 2. Encrypted message text
ALTER TABLE dm_messages    ADD COLUMN IF NOT EXISTS body_enc bytea;
ALTER TABLE event_messages ADD COLUMN IF NOT EXISTS body_enc bytea;
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS body_enc bytea;

ALTER TABLE dm_messages    ALTER COLUMN body DROP NOT NULL;
ALTER TABLE event_messages ALTER COLUMN body DROP NOT NULL;
ALTER TABLE group_messages ALTER COLUMN body DROP NOT NULL;

-- The old checks measured the plain-text body's length and required it. They were created without names, so find them
-- by what they say. Only checks that mention length() are dropped (event_messages' kind/sender checks stay).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conrelid::regclass AS tbl, conname
    FROM pg_constraint
    WHERE contype = 'c'
      AND conrelid IN ('dm_messages'::regclass, 'event_messages'::regclass, 'group_messages'::regclass)
      AND pg_get_constraintdef(oid) ~ 'length\('
      AND conname NOT LIKE '%\_text\_present'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

-- The replacement checks: a message has text (encrypted, or old plain text within the old limits) unless it was
-- deleted, and never both forms at once. ("body IS NOT NULL AND ..." matters: a CHECK that comes out NULL passes.)
-- The app still enforces the length limits before encrypting.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dm_messages_text_present') THEN
    ALTER TABLE dm_messages ADD CONSTRAINT dm_messages_text_present CHECK (
      NOT (body IS NOT NULL AND body_enc IS NOT NULL)
      AND (deleted_at IS NOT NULL OR body_enc IS NOT NULL OR (body IS NOT NULL AND length(body) BETWEEN 1 AND 2000))
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_messages_text_present') THEN
    ALTER TABLE event_messages ADD CONSTRAINT event_messages_text_present CHECK (
      NOT (body IS NOT NULL AND body_enc IS NOT NULL)
      AND (deleted_at IS NOT NULL OR body_enc IS NOT NULL OR (body IS NOT NULL AND length(body) BETWEEN 1 AND 2000))
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'group_messages_text_present') THEN
    ALTER TABLE group_messages ADD CONSTRAINT group_messages_text_present CHECK (
      NOT (body IS NOT NULL AND body_enc IS NOT NULL)
      AND (body_enc IS NOT NULL OR (body IS NOT NULL AND length(btrim(body)) BETWEEN 1 AND 2000))
    );
  END IF;
END $$;

-- Fix from 007: event_messages.sender_id is ON DELETE SET NULL (the app shows "Former member"), but 007 also required
-- "kind = 'system' OR sender_id IS NOT NULL OR deleted_at IS NOT NULL", so deleting any account that had posted in an
-- event chat failed. Replace it with the rule that still matters: system lines never have a sender.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE contype = 'c' AND conrelid = 'event_messages'::regclass
      AND pg_get_constraintdef(oid) ~ 'sender_id IS NOT NULL'
  LOOP
    EXECUTE format('ALTER TABLE event_messages DROP CONSTRAINT %I', r.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_messages_system_has_no_sender') THEN
    ALTER TABLE event_messages ADD CONSTRAINT event_messages_system_has_no_sender CHECK (kind = 'user' OR sender_id IS NULL);
  END IF;
END $$;

-- 3. Blocking. One-way rows; the app treats a block in either direction as "these two can't DM or send friend requests",
-- and hides the blocked person's messages from the blocker in event and group chats.
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx ON user_blocks (blocked_id);

-- 4. Reports. message_id points into dm_messages, event_messages or group_messages (chat_kind says which), so it has
-- no foreign key; body_enc keeps what was reported even if the sender deletes the message.
CREATE TABLE IF NOT EXISTS message_reports (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  chat_kind         text NOT NULL CHECK (chat_kind IN ('dm', 'event', 'group')),
  chat_id           uuid NOT NULL,   -- the other person (dm), event, or group
  message_id        uuid NOT NULL,
  reason            text NOT NULL CHECK (reason IN ('spam', 'harassment', 'inappropriate', 'other')),
  body_enc          bytea,
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, chat_kind, message_id)
);
CREATE INDEX IF NOT EXISTS message_reports_open_idx ON message_reports (status, created_at);
