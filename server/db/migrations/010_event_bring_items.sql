-- Recommended to Bring: the items an organizer lists on an event ("Water Bottle", "Yoga Mat", ...), kept exactly as typed.
-- Run after 009_notifications_waitlist.sql. Only ADDS one column (and a size check), so it is safe on a database that already has data:
-- every existing event simply gets an empty list. Events made before this column existed keep their items as "bring-..." tags,
-- which the API still reads (server/src/events/bring.js), so nothing is lost or has to be converted.
--
-- The app (server code that selects bring_items) needs this applied FIRST. Per-item rules (1-30 characters, no repeats) are checked by
-- the API (server/src/events/validate.js); the database only enforces the list size.

ALTER TABLE events ADD COLUMN IF NOT EXISTS bring_items text[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_bring_items_check') THEN
    ALTER TABLE events ADD CONSTRAINT events_bring_items_check CHECK (cardinality(bring_items) <= 10);
  END IF;
END $$;
