-- Browse & Join Events (MVP)
-- Depends on: users table (id uuid) from the account creation migration.

-- PostGIS adds map/location features (distance, "nearest" sorting).
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE events (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  title            text NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  description      text,
  category         text NOT NULL DEFAULT 'other'
                   CHECK (category IN ('sports', 'study', 'food', 'social', 'outdoors', 'arts', 'other')),
  tags             text[] NOT NULL DEFAULT '{}',   -- e.g. {pickleball, drillfield}
  cover_image_url  text,

  starts_at        timestamptz NOT NULL,
  ends_at          timestamptz,
  rsvp_deadline    timestamptz,                    -- NULL = can RSVP until it starts
  cancel_deadline  timestamptz,                    -- set by the host; NULL = can cancel until it starts

  location_name    text NOT NULL,                  -- "McComas Hall Outdoor Courts"
  location_details text,                           -- "Court #3, south fence"
  latitude         double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude        double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  -- Filled in automatically from latitude/longitude; used for distance queries.
  location         geography(Point, 4326)
                   GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED,

  capacity         integer CHECK (capacity > 0),  -- NULL = unlimited spots
  visibility       text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'invite_only')),
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),

  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CHECK (ends_at IS NULL OR ends_at > starts_at),
  CHECK (cancel_deadline IS NULL OR cancel_deadline <= starts_at)
);

CREATE INDEX events_starts_at_idx ON events (starts_at);
CREATE INDEX events_location_idx  ON events USING GIST (location);
CREATE INDEX events_host_idx      ON events (host_id);

-- One row per person going (RSVP is yes/no; "interested" = saving the event, see event_saves).
-- Cancelling an RSVP = deleting the row. Rows for ended events are attendance history:
-- the API must not delete them once the event is over.
CREATE TABLE event_rsvps (
  event_id       uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id        uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  checked_in_at  timestamptz,                      -- set when they tap "I'm Here"
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)                  -- can't RSVP twice
);

CREATE INDEX event_rsvps_user_idx ON event_rsvps (user_id);  -- "My Events"

-- Who can see an invite-only event.
CREATE TABLE event_invites (
  event_id    uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

CREATE INDEX event_invites_user_idx ON event_invites (user_id);

-- Bookmarked events ("Saved" tab). Count per event = how many people are interested (shown to the host).
CREATE TABLE event_saves (
  event_id    uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

CREATE INDEX event_saves_user_idx ON event_saves (user_id);
