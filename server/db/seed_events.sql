-- Demo events for the Events / Map / My Events / History screens.
-- Run after 001-003 and seed.sql:  npm run db:run -- db/seed_events.sql
--
-- * Times are relative to when you run this, so there is always something "happening now".
--   Re-running it deletes and re-creates ONLY these demo events (fixed ids below), refreshing the times.
-- * Demo hosts and demo students use fake demo.*@vt.edu emails and have no password (they can't log in).
-- * The team accounts from seed.sql get RSVPs, saves, and invites so their My Events tabs have data.
--   Raaga (...0002) gets the most: going, saved, invited, hosting, and attended events.

-- ---------------------------------------------------------------------------------------------
-- Demo hosts
INSERT INTO users (id, email, is_verified, first_name, last_name, class_year) VALUES
  ('10000000-0000-0000-0000-000000000001', 'demo.jordan@vt.edu', true, 'Jordan', 'Vance', '2028'),
  ('10000000-0000-0000-0000-000000000002', 'demo.tyler@vt.edu', true, 'Tyler', 'Moore', '2027'),
  ('10000000-0000-0000-0000-000000000003', 'demo.maya@vt.edu', true, 'Maya', 'Kapoor', '2029'),
  ('10000000-0000-0000-0000-000000000004', 'demo.devon@vt.edu', true, 'Devon', 'Brooks', '2030'),
  ('10000000-0000-0000-0000-000000000005', 'demo.chris@vt.edu', true, 'Chris', 'Alvarez', '2027'),
  ('10000000-0000-0000-0000-000000000006', 'demo.priya@vt.edu', true, 'Priya', 'Natarajan', '2028')
ON CONFLICT (id) DO NOTHING;

INSERT INTO profiles (user_id, full_name, photo_url, year, major) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Jordan Vance',
   'https://lh3.googleusercontent.com/aida-public/AB6AXuBis28wzY4WB1LBfnfDSG4JkUkFnOjoF0l_ELiVJlQVzr1WT9XxLs5xZw9JhJiphDGIw_9UGNJkxfz_6WIGZsaalTt7OLkF5ajKtRrYzOWKazXHEi-2y8hAOprgeUB-DLMdbkrkOeFJra58S3rRT_ksg7qloRanHk52muhjQ_NJ30xiBZGS2SIweBDOYe2Owt7onWx2C00rBiJaWX1sXp7rlxlLfrzpvYQE-B2ld444ZaLtFfiLqPS9',
   'Junior', 'BIT'),
  ('10000000-0000-0000-0000-000000000002', 'Tyler Moore', '', 'Senior', 'MechE'),
  ('10000000-0000-0000-0000-000000000003', 'Maya Kapoor', '', 'Sophomore', 'CS'),
  ('10000000-0000-0000-0000-000000000004', 'Devon Brooks', '', 'Freshman', 'General Eng'),
  ('10000000-0000-0000-0000-000000000005', 'Chris Alvarez', '', 'Senior', 'Communication'),
  ('10000000-0000-0000-0000-000000000006', 'Priya Natarajan', '', 'Junior', 'Art')
ON CONFLICT (user_id) DO NOTHING;

-- ---------------------------------------------------------------------------------------------
-- 40 demo students (attendees), ids 20000000-0000-0000-0000-0000000000NN
INSERT INTO users (id, email, is_verified, first_name, last_name, class_year)
SELECT ('20000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'demo.student' || n || '@vt.edu', true,
       (ARRAY['Alex','Jamie','Taylor','Riley','Morgan','Chris','Sam','Avery','Drew','Casey','Quinn','Logan','Harper','Rowan','Emery','Jules'])[1 + (n * 7) % 16],
       (ARRAY['Patel','Nguyen','Smith','Garcia','Kim','Johnson','Lee','Brown','Davis','Wilson','Lopez','Chen','Okafor'])[1 + (n * 3) % 13],
       (ARRAY['2027','2028','2029','2030'])[1 + n % 4]
FROM generate_series(1, 40) AS n
ON CONFLICT (id) DO NOTHING;

INSERT INTO profiles (user_id, full_name, photo_url, year, major)
SELECT u.id, u.first_name || ' ' || u.last_name, '',
       (ARRAY['Senior','Junior','Sophomore','Freshman'])[1 + (n % 4)],
       (ARRAY['CS','BIT','Biology','MechE','Finance','Architecture','Psychology','ECE'])[1 + (n * 5) % 8]
FROM generate_series(1, 40) AS n
JOIN users u ON u.id = ('20000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
ON CONFLICT (user_id) DO NOTHING;

-- ---------------------------------------------------------------------------------------------
-- Demo events (ids e0000000-0000-0000-0000-0000000000NN). Deleting them also removes their RSVPs,
-- saves, and invites (ON DELETE CASCADE), so re-running starts clean.
DELETE FROM events WHERE id::text LIKE 'e0000000-0000-0000-0000-%';

CREATE TEMP TABLE seed_now AS SELECT date_trunc('hour', now()) AS t;

INSERT INTO events (id, host_id, title, description, category, tags, cover_image_url, starts_at, ends_at,
                    rsvp_deadline, cancel_deadline, location_name, location_details, latitude, longitude,
                    capacity, visibility, status)
SELECT v.id::uuid, v.host::uuid, v.title, v.description, v.category, v.tags, v.cover,
       s.t + v.start_off, s.t + v.end_off,
       CASE WHEN v.rsvp_off IS NULL THEN NULL ELSE s.t + v.rsvp_off END,
       CASE WHEN v.cancel_off IS NULL THEN NULL ELSE s.t + v.cancel_off END,
       v.loc, v.details, v.lat, v.lng, v.capacity, v.visibility, 'active'
FROM seed_now s, (VALUES
  -- id, host, title, description, category, tags, cover, start, end, rsvp deadline, cancel deadline, location, details, lat, lng, capacity, visibility
  ('e0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Sunset Pickleball & Spikeball Session',
   'Paddles and balls provided! Beginners and competitive players all welcome. 2v2 rotation games for the first hour, spikeball nets alongside. We usually grab Qdoba or D2 after!',
   'sports', ARRAY['pickleball','mccomas','casual','gear-provided'],
   'https://lh3.googleusercontent.com/aida-public/AB6AXuAZva5SPp4VUgy5p4R9E_NcA1n4YDee5Td46ekZe8xnVy4c08YK3lK10Xh2KJ5qkJVV-NKv-uO3ZBYf-A6FjKQ3kubS52F0Vy_n0VJ03TvFTcl-1wwt28hsaML2BqpJl7new5KiarUDAXSJEgXY-IPdKWl1vP9TzjNaibl7LUiwXHFDWQjJ2oOgHLln0SOu4vh1OHVGRdwoXCAV27FnryeRFbyVJ0jP6MnhjkgPJKjmeYtZJ1x7Fv84',
   interval '2 hours', interval '4 hours', interval '90 minutes', interval '1 hour',
   'McComas Hall Outdoor Courts', 'Court #3 (South fence near beach volleyball)', 37.2206, -80.4225, 12, 'public'),
  ('e0000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Pickup Spikeball & Frisbee on the Drillfield',
   'By War Memorial side. Bring water, 2 nets open right now! Drop in whenever.',
   'sports', ARRAY['drillfield','drop-in'],
   'https://lh3.googleusercontent.com/aida-public/AB6AXuCBNPRzQ8yvGze9926o94am_UQ2IPihPBvyGeeclW3deI-LUEBbUrYR5aaqT7OxlMg6Hv3MQdCY-Bb3gedwV1kcOuKVrv6bAyrDB2bS87JCveXWxPI2W7ygQlRS0PwU5LvpVDinzgKJ2uUWW6rnc9DtoUEs9vMMbYeVmA4921Me0p4Tl0NjemZZtq3HkrcBZdEwmP_4GKs8zUmlt9U7vDGw9ghP-n4JbzIVwVCSN00gWVpJPCPHb2aS',
   interval '-30 minutes', interval '90 minutes', NULL, NULL,
   'Drillfield North-West', 'By War Memorial', 37.2283, -80.4236, NULL, 'public'),
  ('e0000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', 'CS 3114 Silent Cram Lounge',
   'Quiet focus pod on the 4th floor. Bring headphones and your project.',
   'study', ARRAY['cs3114','quiet'], NULL,
   interval '-1 hour', interval '2 hours', interval '-30 minutes', NULL,
   'Newman Library', '4th Floor, Pod B', 37.2288, -80.4193, 10, 'public'),
  ('e0000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000003', 'Late Night Torg Bridge Study Jam',
   'Warm cookies provided! Bring your CS 3114 homework or any project. Whiteboards booked until 11:30 PM.',
   'study', ARRAY['free-cookies','outlets','whiteboards'],
   'https://lh3.googleusercontent.com/aida-public/AB6AXuDOabx4_JO3PZHukErepx4uevhBkr5oS6IIQafCzk89owqlObozxyneaZx9YvSt22zMX4360kZ9jX33J99bEPSWuaCs0LkyH_HEZ7UhGhGhUuTO77JvjA_NMjbrTho32szim0ZqZqZaYRXJD28FVPY5rhMvj48QzKWIPjp65fbQ80L1VVRTRnfjo7tykP5mCFc069hosTmddpGhJIL3Du8kU_1Wp9AwZ_gPuSGIYJpyHw8utMZFR7Wb',
   interval '5 hours', interval '8 hours', NULL, NULL,
   'Torgersen Hall Bridge', 'Center Pod', 37.2299, -80.4202, NULL, 'public'),
  ('e0000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000005', 'Late Night Pizza & Boba Social',
   'Meet new Hokies over pizza and boba on the patio. First 30 drinks are on us.',
   'social', ARRAY['free-food','meet-people'], NULL,
   interval '6 hours', interval '8 hours', NULL, NULL,
   'Squires Student Center', 'Plaza Patio', 37.2294, -80.4178, 40, 'public'),
  ('e0000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000004', 'Turner Place Food Run & Mario Kart',
   'Grabbing Qdoba & Origami Hibachi first, then an 8-player Mario Kart tournament in Pritchard!',
   'food', ARRAY['mario-kart','bring-controllers'],
   'https://lh3.googleusercontent.com/aida-public/AB6AXuDkjXOmgEcv3HPNfvzifopH7bsFFFH7ABpOJG-s6q7yucOqpV5OwMCoAxLF0hq49bdCPsBlcfmYWN7qd4qiiZQ8ZPJmCiE8eIua__nrOJIS1MXV2yKFJ5gHWKGPQL3HTWTQ8ZxnOAvIyAkWqc06O5qWh1_N6XFyyI5pQi_5ex47w8sRmEnaafsd57h3T19D4KNIuYyoDMH92mc_Z1ArN_uYlWpV3cyVYRbKzgqZSmwXZe6GaH4JfUXB',
   interval '20 hours', interval '23 hours', NULL, NULL,
   'Pritchard Hall', '1st Floor Lounge', 37.2236, -80.4196, 8, 'public'),
  ('e0000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000003', 'Torg Bridge Midterm Study Group',
   'CS 3114 and MATH 2214 review. We split into tables by class.',
   'study', ARRAY['cs3114','math2214','midterms'], NULL,
   interval '26 hours', interval '28 hours 30 minutes', NULL, interval '14 hours',
   'Torgersen Hall Bridge', 'Study Carrels, Tables 4-6', 37.2299, -80.4202, 20, 'public'),
  ('e0000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000002', 'Drillfield Ultimate Frisbee Pickup',
   'Casual 7v7. We will have pinnies and cones. All skill levels.',
   'outdoors', ARRAY['ultimate','drillfield'], NULL,
   interval '72 hours', interval '74 hours', NULL, NULL,
   'Drillfield Center', 'Near War Memorial', 37.2268, -80.4249, 28, 'public'),
  ('e0000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000005', 'Board Game Night: Catan & Codenames',
   'Bring a game or play ours. Snacks provided, newcomers welcome.',
   'social', ARRAY['board-games','snacks'], NULL,
   interval '50 hours', interval '53 hours', NULL, NULL,
   'Squires Student Center', 'Room 219', 37.2294, -80.4178, 24, 'public'),
  ('e0000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000006', 'Huckleberry Trail Sunrise Walk',
   'Easy 3-mile walk and coffee after. Meet at the trailhead by the library.',
   'outdoors', ARRAY['sunrise','coffee'], NULL,
   interval '110 hours', interval '112 hours', NULL, NULL,
   'Huckleberry Trail Trailhead', 'Behind Newman Library', 37.2302, -80.4171, NULL, 'public'),
  ('e0000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000006', 'Open Mic & Sketch Night',
   'Music, poetry, comedy, or just come draw. Sign up at the door.',
   'arts', ARRAY['open-mic','art'], NULL,
   interval '240 hours', interval '242 hours 30 minutes', NULL, NULL,
   'Moss Arts Center', 'Experience Studio', 37.2317, -80.4176, 60, 'public'),
  ('e0000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-000000000003', 'Mini Hackathon: Build a Campus App',
   '6-hour build sprint. Teams of up to 4. Pizza at 7.',
   'study', ARRAY['hackathon','pizza'], NULL,
   interval '360 hours', interval '366 hours', NULL, NULL,
   'Torgersen Hall Bridge', 'North End', 37.2299, -80.4202, 40, 'public'),
  ('e0000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-000000000005', 'Pancake Breakfast Fundraiser',
   'All-you-can-eat pancakes for $5. Proceeds go to the Hokie Pantry.',
   'food', ARRAY['breakfast','fundraiser'], NULL,
   interval '576 hours', interval '579 hours', NULL, NULL,
   'Owens Food Court', 'Main Dining Room', 37.2268, -80.4185, NULL, 'public'),
  ('e0000000-0000-0000-0000-000000000014', '10000000-0000-0000-0000-000000000001', 'Flag Football Pickup Tournament',
   '5v5, bring a team or get placed on one. Brackets posted day-of.',
   'sports', ARRAY['flag-football','tournament'], NULL,
   interval '960 hours', interval '964 hours', NULL, NULL,
   'Drillfield South Lawn', 'Near Burruss Hall', 37.2262, -80.4232, 50, 'public'),
  ('e0000000-0000-0000-0000-000000000015', '10000000-0000-0000-0000-000000000005', 'Spring Semester Kickoff Rally',
   'Welcome back! Games, giveaways, and food trucks on the Drillfield.',
   'social', ARRAY['kickoff','food-trucks'], NULL,
   interval '2280 hours', interval '2283 hours', NULL, NULL,
   'Drillfield', 'Center Lawn', 37.2276, -80.4222, NULL, 'public'),
  -- Hosted by Raaga
  ('e0000000-0000-0000-0000-000000000016', '00000000-0000-0000-0000-000000000002', 'Pickleball Doubles Mixer',
   'Rotate partners every game. All levels, paddles provided.',
   'sports', ARRAY['pickleball','doubles'], NULL,
   interval '99 hours', interval '101 hours', NULL, interval '75 hours',
   'McComas Hall Outdoor Courts', 'Courts 3 & 4', 37.2206, -80.4225, 16, 'public'),
  -- Invite-only
  ('e0000000-0000-0000-0000-000000000017', '10000000-0000-0000-0000-000000000006', 'Priya''s Birthday Picnic',
   'Cake, frisbee, and good company on the lawn. Bring a blanket!',
   'social', ARRAY['birthday'], NULL,
   interval '52 hours', interval '55 hours', NULL, NULL,
   'Drillfield', 'Near Burruss Hall steps', 37.2262, -80.4232, 25, 'invite_only'),
  ('e0000000-0000-0000-0000-000000000018', '10000000-0000-0000-0000-000000000001', 'Capstone Team Dinner',
   'End-of-sprint dinner. Reservation is under Jordan.',
   'food', ARRAY['capstone'], NULL,
   interval '30 hours', interval '32 hours', NULL, interval '20 hours',
   'Owens Food Court', 'Back room', 37.2268, -80.4185, 6, 'invite_only'),
  -- Past events
  ('e0000000-0000-0000-0000-000000000021', '10000000-0000-0000-0000-000000000005', 'Lane Stadium Rally',
   'Pre-game hype rally with the Marching Virginians.', 'social', ARRAY['game-day'], NULL,
   interval '-696 hours', interval '-694 hours', NULL, NULL, 'Lane Stadium', 'Gate 7 Plaza', 37.2200, -80.4180, NULL, 'public'),
  ('e0000000-0000-0000-0000-000000000022', '10000000-0000-0000-0000-000000000003', 'Torg Cram Night',
   'All-night study session before the first round of midterms.', 'study', ARRAY['midterms'], NULL,
   interval '-360 hours', interval '-356 hours', NULL, NULL, 'Torgersen Hall Bridge', NULL, 37.2299, -80.4202, NULL, 'public'),
  ('e0000000-0000-0000-0000-000000000023', '10000000-0000-0000-0000-000000000005', 'Gobblerfest',
   'The big fall festival: student orgs, music, and free food.', 'social', ARRAY['festival'], NULL,
   interval '-264 hours', interval '-260 hours', NULL, NULL, 'Drillfield', NULL, 37.2276, -80.4222, NULL, 'public'),
  ('e0000000-0000-0000-0000-000000000024', '10000000-0000-0000-0000-000000000003', 'Career Fair Resume Review',
   'Get your resume reviewed by upperclassmen before the fair.', 'study', ARRAY['career'], NULL,
   interval '-96 hours', interval '-94 hours', NULL, NULL, 'Newman Library', 'Room 101', 37.2288, -80.4193, 15, 'public'),
  ('e0000000-0000-0000-0000-000000000025', '00000000-0000-0000-0000-000000000002', 'Intro to Pickleball Clinic',
   'Beginner clinic: rules, scoring, and drills. Paddles provided.', 'sports', ARRAY['pickleball'], NULL,
   interval '-480 hours', interval '-478 hours', NULL, NULL, 'McComas Hall Outdoor Courts', 'Courts 1 & 2', 37.2206, -80.4225, 16, 'public'),
  ('e0000000-0000-0000-0000-000000000026', '00000000-0000-0000-0000-000000000002', 'CS 2114 Study Session',
   'Review for the first exam. Bring your questions.', 'study', ARRAY['cs2114'], NULL,
   interval '-192 hours', interval '-190 hours', NULL, NULL, 'Newman Library', 'Room 207', 37.2288, -80.4193, 12, 'public'),
  ('e0000000-0000-0000-0000-000000000027', '10000000-0000-0000-0000-000000000002', 'Spring Pickup Soccer',
   'Weekly 7v7 on the Drillfield.', 'sports', ARRAY['soccer'], NULL,
   interval '-4800 hours', interval '-4798 hours', NULL, NULL, 'Drillfield', NULL, 37.2276, -80.4222, NULL, 'public'),
  ('e0000000-0000-0000-0000-000000000028', '10000000-0000-0000-0000-000000000003', 'Study Group Potluck',
   'Everyone brings a dish. Celebrating the end of midterms.', 'food', ARRAY['potluck'], NULL,
   interval '-120 hours', interval '-118 hours', NULL, NULL, 'Pritchard Hall', '1st Floor Lounge', 37.2236, -80.4196, 12, 'invite_only')
) AS v(id, host, title, description, category, tags, cover, start_off, end_off, rsvp_off, cancel_off,
       loc, details, lat, lng, capacity, visibility);

-- ---------------------------------------------------------------------------------------------
-- Demo students going / invited. Each event takes a rotating window of students:
-- "going" students are the first `going` in the window, "invited" (invite-only) the first `invited`.
CREATE TEMP TABLE seed_counts (id uuid, going int, invited int, start_at int);
INSERT INTO seed_counts VALUES
  ('e0000000-0000-0000-0000-000000000001', 8, 0, 1),
  ('e0000000-0000-0000-0000-000000000002', 18, 0, 5),
  ('e0000000-0000-0000-0000-000000000003', 8, 0, 9),
  ('e0000000-0000-0000-0000-000000000004', 19, 0, 13),
  ('e0000000-0000-0000-0000-000000000005', 26, 0, 17),
  ('e0000000-0000-0000-0000-000000000006', 7, 0, 21),
  ('e0000000-0000-0000-0000-000000000007', 13, 0, 25),
  ('e0000000-0000-0000-0000-000000000008', 16, 0, 29),
  ('e0000000-0000-0000-0000-000000000009', 11, 0, 33),
  ('e0000000-0000-0000-0000-000000000010', 6, 0, 37),
  ('e0000000-0000-0000-0000-000000000011', 33, 0, 2),
  ('e0000000-0000-0000-0000-000000000012', 22, 0, 6),
  ('e0000000-0000-0000-0000-000000000013', 35, 0, 10),
  ('e0000000-0000-0000-0000-000000000014', 18, 0, 14),
  ('e0000000-0000-0000-0000-000000000015', 38, 0, 18),
  ('e0000000-0000-0000-0000-000000000016', 6, 0, 22),
  ('e0000000-0000-0000-0000-000000000017', 10, 23, 26),
  ('e0000000-0000-0000-0000-000000000018', 4, 5, 30),
  ('e0000000-0000-0000-0000-000000000021', 40, 0, 1),
  ('e0000000-0000-0000-0000-000000000022', 20, 0, 3),
  ('e0000000-0000-0000-0000-000000000023', 40, 0, 7),
  ('e0000000-0000-0000-0000-000000000024', 15, 0, 11),
  ('e0000000-0000-0000-0000-000000000025', 14, 0, 15),
  ('e0000000-0000-0000-0000-000000000026', 9, 0, 19),
  ('e0000000-0000-0000-0000-000000000027', 19, 0, 23),
  ('e0000000-0000-0000-0000-000000000028', 9, 11, 27);

CREATE TEMP TABLE seed_students AS
SELECT n, ('20000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid AS id FROM generate_series(1, 40) AS n;

-- Position of student n in an event's window: 0, 1, 2, ... starting at start_at and wrapping around
INSERT INTO event_invites (event_id, user_id)
SELECT c.id, s.id FROM seed_counts c JOIN seed_students s ON ((s.n - c.start_at + 40) % 40) < c.invited
ON CONFLICT DO NOTHING;

INSERT INTO event_rsvps (event_id, user_id)
SELECT c.id, s.id FROM seed_counts c JOIN seed_students s ON ((s.n - c.start_at + 40) % 40) < c.going
ON CONFLICT DO NOTHING;

-- A few saves so hosts see "N saved"
INSERT INTO event_saves (event_id, user_id)
SELECT c.id, s.id FROM seed_counts c JOIN seed_students s ON ((s.n - c.start_at + 40) % 40) BETWEEN c.going AND c.going + 6
WHERE c.id IN (SELECT id FROM events WHERE visibility = 'public')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------------------------
-- Team accounts (from seed.sql)
-- Raaga (...0002): going, saved, invited, attended
INSERT INTO event_rsvps (event_id, user_id) VALUES
  ('e0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000018', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000023', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000027', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000028', '00000000-0000-0000-0000-000000000002'),
  -- Aryan, Simran, Aditya
  ('e0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001'),
  ('e0000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000003'),
  ('e0000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-000000000004')
ON CONFLICT DO NOTHING;

INSERT INTO event_saves (event_id, user_id) VALUES
  ('e0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000024', '00000000-0000-0000-0000-000000000002'),
  ('e0000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001'),
  ('e0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003')
ON CONFLICT DO NOTHING;

INSERT INTO event_invites (event_id, user_id) VALUES
  ('e0000000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000002'), -- pending
  ('e0000000-0000-0000-0000-000000000018', '00000000-0000-0000-0000-000000000002'), -- accepted (going)
  ('e0000000-0000-0000-0000-000000000028', '00000000-0000-0000-0000-000000000002'), -- attended
  ('e0000000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000003')
ON CONFLICT DO NOTHING;

DROP TABLE seed_now, seed_counts, seed_students;
