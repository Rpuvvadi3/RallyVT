-- Friend requests and friendships. One row per pair: 'pending' until the other person accepts.
CREATE TABLE IF NOT EXISTS friendships (
  requester_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  accepted_seen  boolean NOT NULL DEFAULT false,   -- requester has seen the "accepted your request" notice
  created_at     timestamptz NOT NULL DEFAULT now(),
  accepted_at    timestamptz,
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
-- Only one row per pair, whichever direction it was sent
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_idx
  ON friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
CREATE INDEX IF NOT EXISTS friendships_addressee_idx ON friendships (addressee_id);
