-- Event drafts: "Save as Draft & Exit" on the Create Event screen.
-- Run after 003_auth.sql. Only ADDS a table, so it is safe on a database that already has data.
--
-- One in-progress form per user (saving again replaces it). A draft is NOT an event: it lives only in this table, is only
-- ever readable by the user who saved it, and never shows up in Browse/Join, My Events, History or the map.

CREATE TABLE IF NOT EXISTS event_drafts (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data        jsonb NOT NULL
              CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 20000),  -- the form, as the app saved it
  updated_at  timestamptz NOT NULL DEFAULT now()
);
