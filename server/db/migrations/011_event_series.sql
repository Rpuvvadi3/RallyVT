-- Recurring events. Run after 010_event_bring_items.sql. Only ADDS things, so it is safe on a database that already has data:
-- one new table, two new nullable columns on events (every existing event simply gets NULL), and indexes.
--
-- How a repeating event is stored: every date is a REAL row in `events` (so RSVPs, capacity, waitlists, reminders, chat, invites,
-- edits and cancelling all work per date, exactly as for any event). `event_series` holds what they share: the host, the repeat rule
-- and its IANA timezone. events.series_id / series_index say which series an event belongs to and which date (0, 1, 2 ...) it is.
-- The server (server/src/events/recurrence.js) works out all the dates from the rule and creates the series and every date in one
-- transaction; the app never sends the list of dates.
--
-- The app code that reads series_id needs this applied FIRST.

CREATE TABLE IF NOT EXISTS event_series (
  -- The id of the publish request. Retrying the same request finds this row instead of making a second series.
  id               uuid PRIMARY KEY,
  host_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- { frequency: 'daily'|'weekly'|'monthly', weekdays: [0-6], end: { kind: 'count', count } | { kind: 'until', until: 'YYYY-MM-DD' }, timezone }
  rule             jsonb NOT NULL
                   CHECK (jsonb_typeof(rule) = 'object' AND rule->>'frequency' IN ('daily', 'weekly', 'monthly')),
  timezone         text NOT NULL DEFAULT 'America/New_York',      -- IANA name; the clock times below are read in it

  -- The first date and clock times that were asked for (in `timezone`), kept so the series can be understood later
  start_date       date NOT NULL,
  start_minute     smallint NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute       smallint NOT NULL CHECK (end_minute BETWEEN 0 AND 1439 AND end_minute <> start_minute),

  occurrence_count integer NOT NULL CHECK (occurrence_count BETWEEN 2 AND 52),   -- how many dates were created
  -- Why the list ended: the count/end date was reached ('rule'), the 52-date limit ('max'), or the 366-day limit ('horizon')
  stopped_by       text NOT NULL CHECK (stopped_by IN ('rule', 'max', 'horizon')),

  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS event_series_host_idx ON event_series (host_id);

-- Deleting a series (only ever done by hand, or when the host's account is deleted) deletes its dates with it.
ALTER TABLE events ADD COLUMN IF NOT EXISTS series_id    uuid REFERENCES event_series(id) ON DELETE CASCADE;
ALTER TABLE events ADD COLUMN IF NOT EXISTS series_index integer CHECK (series_index BETWEEN 0 AND 51);

DO $$
BEGIN
  -- An event is either not in a series (both NULL) or is date number series_index of one (both set)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_series_pair_check') THEN
    ALTER TABLE events ADD CONSTRAINT events_series_pair_check CHECK ((series_id IS NULL) = (series_index IS NULL));
  END IF;
END $$;

-- A series can't have two events with the same position (so a retried publish can never double a date)
CREATE UNIQUE INDEX IF NOT EXISTS events_series_position_idx ON events (series_id, series_index) WHERE series_id IS NOT NULL;
