-- Sign up & log in
-- Run after 001_users_profiles.sql. Only adds things, so it is safe on a database with data.

-- Account details collected on the "Create Account" step
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS first_name  text,
  ADD COLUMN IF NOT EXISTS last_name   text,
  ADD COLUMN IF NOT EXISTS class_year  text CHECK (class_year IN ('2027', '2028', '2029', '2030', 'grad')),
  ADD COLUMN IF NOT EXISTS photo_url   text;

-- 6-digit codes emailed during sign up. One active code per email; a new code replaces the old one.
CREATE TABLE IF NOT EXISTS email_verifications (
  email       text PRIMARY KEY,
  code_hash   text NOT NULL,                 -- sha256 of the code, never the code itself
  attempts    int  NOT NULL DEFAULT 0,       -- wrong guesses so far
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
