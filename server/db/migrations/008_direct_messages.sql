-- Direct messages: private one-to-one chats between friends.
-- Run after 006_friends.sql. Only adds things, so it is safe on a database with data.

-- One conversation per pair of people, stored with the smaller id first so a pair can only appear once.
-- Created the first time either person sends a message.
CREATE TABLE IF NOT EXISTS dm_threads (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_message_at  timestamptz NOT NULL DEFAULT now(),   -- for ordering the Messages list
  CHECK (user_a < user_b),
  UNIQUE (user_a, user_b)
);
CREATE INDEX IF NOT EXISTS dm_threads_user_b_idx ON dm_threads (user_b);

CREATE TABLE IF NOT EXISTS dm_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id   uuid NOT NULL REFERENCES dm_threads(id) ON DELETE CASCADE,
  sender_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,                         -- set when deleted; body is erased at the same time
  CHECK (deleted_at IS NOT NULL OR length(body) BETWEEN 1 AND 2000)
);

-- Newest-first paging within one conversation
CREATE INDEX IF NOT EXISTS dm_messages_thread_idx ON dm_messages (thread_id, created_at DESC, id DESC);

-- How far each person has read in each conversation (for unread badges)
CREATE TABLE IF NOT EXISTS dm_reads (
  thread_id     uuid NOT NULL REFERENCES dm_threads(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, user_id)
);
