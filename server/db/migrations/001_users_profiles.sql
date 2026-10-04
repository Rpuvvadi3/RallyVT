-- Users & Profiles
-- Run this before 002_events.sql (events point at users).

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text UNIQUE NOT NULL,
  password_hash  text,                              -- filled in once sign up is built
  is_verified    boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE profiles (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name   text NOT NULL,
  photo_url   text NOT NULL,
  pronouns    text,
  year        text,
  major       text,
  bio         text CHECK (length(bio) <= 160),
  interests   text[] NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
