-- Mock users for testing (profiles are made through the app).
-- Fixed ids so the app can use them until login is built. Safe to run twice.
INSERT INTO users (id, email, is_verified) VALUES
  ('00000000-0000-0000-0000-000000000001', 'aryanmshah99@vt.edu', true),
  ('00000000-0000-0000-0000-000000000002', 'raagapuvvadi@vt.edu', true),
  ('00000000-0000-0000-0000-000000000003', 'simranl@vt.edu', true),
  ('00000000-0000-0000-0000-000000000004', 'adityasunke@vt.edu', true)
ON CONFLICT DO NOTHING;
