-- PROPOSED (not applied): Groups & intramural teams.
-- Run after 004_event_drafts.sql. Only ADDS tables and indexes, so it is safe on a database that already has data.
-- It does not alter users, profiles, events, event_invites, event_rsvps or event_saves in any way.
--
-- What it models: students create groups (intramural teams, clubs, anything else), others join and leave, members chat,
-- and events can be attached to a group. A group event is still an ordinary row in `events`: public or invite-only,
-- RSVPs and invites work exactly as they do today. `group_events` only links it to a group.

CREATE TABLE IF NOT EXISTS groups (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 60),
  description  text CHECK (description IS NULL OR length(description) <= 500),
  type         text NOT NULL DEFAULT 'other' CHECK (type IN ('intramural', 'club', 'other')),
  owner_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
-- Two groups can't share a name (ignoring case and surrounding spaces), which also stops an accidental double-create
CREATE UNIQUE INDEX IF NOT EXISTS groups_name_unique ON groups (lower(btrim(name)));
CREATE INDEX IF NOT EXISTS groups_type_idx ON groups (type);

-- One row per person in a group. Leaving a group = deleting the row.
CREATE TABLE IF NOT EXISTS group_members (
  group_id   uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  joined_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)                -- can't join twice
);
CREATE INDEX IF NOT EXISTS group_members_user_idx ON group_members (user_id);          -- "my groups"
CREATE UNIQUE INDEX IF NOT EXISTS group_members_one_owner ON group_members (group_id) WHERE role = 'owner';

-- Group chat. Messages stay when someone leaves (history), but only CURRENT members can read or send.
CREATE TABLE IF NOT EXISTS group_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  sender_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body        text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  client_id   uuid NOT NULL,                     -- the app's id for this send, so a retried send can't post twice
  created_at  timestamptz NOT NULL DEFAULT now(),
  seq         bigint GENERATED ALWAYS AS IDENTITY, -- strictly increasing: the cursor for "give me what's new" (timestamps can tie)
  UNIQUE (group_id, sender_id, client_id)
);
CREATE INDEX IF NOT EXISTS group_messages_feed_idx ON group_messages (group_id, seq);

-- Links an event to the group it belongs to. An event belongs to at most one group.
CREATE TABLE IF NOT EXISTS group_events (
  group_id    uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  event_id    uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  added_by    uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, event_id),
  UNIQUE (event_id)
);
CREATE INDEX IF NOT EXISTS group_events_event_idx ON group_events (event_id);
