-- Event waitlists, the in-app notifications inbox, and the host's waitlist and reminder choices.
-- Run after 002_events.sql. Adds new tables, plus two columns on events with defaults, so it is safe on a database with
-- data: existing events get a waitlist and the 1-hour reminder, which is how they already behaved.

-- One row per person in line for a full event. Their number isn't stored: it's worked out from seq, so nobody has to be
-- renumbered when someone leaves.
-- offer_expires_at: NULL = still waiting. A time = a spot is reserved for this person only, until then.
-- Claiming the spot, passing on it, or letting it expire removes the row.
CREATE TABLE IF NOT EXISTS event_waitlist (
  event_id          uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id           uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  seq               bigint GENERATED ALWAYS AS IDENTITY,  -- order in line (lower = sooner)
  offer_expires_at  timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)                         -- can't be in line twice
);

CREATE INDEX IF NOT EXISTS event_waitlist_order_idx ON event_waitlist (event_id, seq);
CREATE INDEX IF NOT EXISTS event_waitlist_user_idx  ON event_waitlist (user_id);

-- One row per card in someone's inbox. The list of valid types lives in server/src/notifications/notify.js, so adding a
-- type doesn't need a migration.
CREATE TABLE IF NOT EXISTS notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- who sees it
  type        text NOT NULL,
  title       text NOT NULL,
  body        text,
  event_id    uuid REFERENCES events(id) ON DELETE CASCADE,           -- the event it's about, if any
  actor_id    uuid REFERENCES users(id)  ON DELETE SET NULL,          -- the person who caused it, if any
  data        jsonb NOT NULL DEFAULT '{}',                            -- extras, e.g. { "changes": ["time"] }
  group_key   text,                                                   -- same key = one card per user, see notify.js
  read_at     timestamptz,                                            -- NULL = unread
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_feed_idx ON notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS notifications_group_idx ON notifications (user_id, group_key) WHERE group_key IS NOT NULL;

-- The host's choices in Create Event.
-- waitlist_enabled: whether a full event lets people line up for a spot (only matters when there's a capacity).
-- reminders: when the host and everyone going are reminded: '1h' (1 hour before), '1d' (1 day before), or 'both'.
ALTER TABLE events ADD COLUMN IF NOT EXISTS waitlist_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE events ADD COLUMN IF NOT EXISTS reminders text NOT NULL DEFAULT '1h';
DO $$
BEGIN
  ALTER TABLE events ADD CONSTRAINT events_reminders_check CHECK (reminders IN ('1h', '1d', 'both'));
EXCEPTION WHEN duplicate_object THEN NULL; -- already added: running this file twice is fine
END $$;

-- Which optional notification settings a user turned off. No row = everything on.
CREATE TABLE IF NOT EXISTS notification_settings (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  muted       text[] NOT NULL DEFAULT '{}',                           -- e.g. {reminders, event_updates}
  updated_at  timestamptz NOT NULL DEFAULT now()
);
