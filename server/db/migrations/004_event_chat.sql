-- Event chat: one Discord-style channel per event for the host and everyone going.
-- Run after 002_events.sql. Only adds things, so it is safe on a database with data.

CREATE TABLE IF NOT EXISTS event_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id    uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  sender_id   uuid REFERENCES users(id) ON DELETE SET NULL,  -- NULL for system lines ("The host changed the time")
  kind        text NOT NULL DEFAULT 'user' CHECK (kind IN ('user', 'system')),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,                                    -- set when deleted; body is erased at the same time
  CHECK (deleted_at IS NOT NULL OR length(body) BETWEEN 1 AND 2000),
  CHECK (kind = 'system' OR sender_id IS NOT NULL OR deleted_at IS NOT NULL)
);

-- Newest-first paging within one chat
CREATE INDEX IF NOT EXISTS event_messages_event_idx ON event_messages (event_id, created_at DESC, id DESC);

-- How far each person has read in each chat (for unread badges)
CREATE TABLE IF NOT EXISTS event_chat_reads (
  event_id      uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  last_read_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
