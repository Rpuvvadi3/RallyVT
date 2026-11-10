-- Fuller demo profiles (pronouns, bio, interests) so viewing someone's profile shows real content.
-- Run after seed_events.sql:  npm run db:run -- db/seed_profiles.sql
-- Only fills profiles whose bio is still empty, so it never overwrites real data and is safe to re-run.

-- Pronouns, bio and interests for each demo host and demo student, matched by user id
UPDATE profiles AS p
SET pronouns = v.pronouns, bio = v.bio, interests = v.interests, updated_at = now()
FROM (VALUES
  ('10000000-0000-0000-0000-000000000001'::uuid, 'he/him', 'BIT junior who runs Thursday pickup games on the Drillfield. Always looking for one more player.', ARRAY['Intramural Sports', 'Outdoor Rec']),
  ('10000000-0000-0000-0000-000000000002'::uuid, 'he/him', 'MechE senior, Formula SAE member, and the guy with the spare cleats. Ask me about Lane Stadium tailgates.', ARRAY['Intramural Sports', 'Live Music']),
  ('10000000-0000-0000-0000-000000000003'::uuid, 'she/her', 'CS sophomore who loves hackathons and late-night Torg study sessions. Will trade debugging help for coffee.', ARRAY['Hackathons', 'Study Groups', 'Board Games']),
  ('10000000-0000-0000-0000-000000000004'::uuid, 'he/him', 'First-year engineer still learning where every building is. Down for anything outdoors, especially hiking.', ARRAY['Outdoor Rec', 'Study Groups']),
  ('10000000-0000-0000-0000-000000000005'::uuid, 'he/him', 'Communication senior and WUVT DJ. I host listening parties and know every open mic in Blacksburg.', ARRAY['Live Music', 'Greek Life']),
  ('10000000-0000-0000-0000-000000000006'::uuid, 'she/her', 'Studio art junior. I sketch on the Drillfield most afternoons and run a chill weekly board game night.', ARRAY['Board Games', 'Live Music']),
  ('20000000-0000-0000-0000-000000000001'::uuid, 'they/them', 'Architecture junior living in Cowgill Hall. Coffee, models, and the occasional sunrise hike up Dragon''s Tooth.', ARRAY['Outdoor Rec', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000002'::uuid, 'she/her', 'Bio sophomore on the pre-med track. Big fan of study groups that end with Cookout runs.', ARRAY['Study Groups', 'Intramural Sports']),
  ('20000000-0000-0000-0000-000000000003'::uuid, 'he/him', 'ECE freshman building robots for fun. Looking for a hackathon team this semester.', ARRAY['Hackathons', 'Board Games']),
  ('20000000-0000-0000-0000-000000000004'::uuid, 'she/her', 'Finance senior, investment club treasurer, and intramural volleyball captain. Let''s get a team together.', ARRAY['Intramural Sports', 'Greek Life']),
  ('20000000-0000-0000-0000-000000000005'::uuid, 'they/them', 'BIT junior who codes by day and plays bass in a basement band by night.', ARRAY['Live Music', 'Hackathons']),
  ('20000000-0000-0000-0000-000000000006'::uuid, 'they/them', 'Psych sophomore curious about why people do anything. Usually at the Duck Pond with a book.', ARRAY['Outdoor Rec', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000007'::uuid, 'he/him', 'MechE freshman and Ultimate Frisbee rookie. I will show up to any pickup game you invite me to.', ARRAY['Intramural Sports', 'Outdoor Rec']),
  ('20000000-0000-0000-0000-000000000008'::uuid, 'they/them', 'CS senior, TA for data structures, and part-time Catan champion. Ask me for interview tips.', ARRAY['Board Games', 'Hackathons', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000009'::uuid, 'they/them', 'Architecture junior who never sleeps before studio crits. Live music is how I recharge.', ARRAY['Live Music', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000010'::uuid, 'he/him', 'Bio sophomore and research lab assistant. Weekend trips to the New River are my favorite.', ARRAY['Outdoor Rec', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000011'::uuid, 'they/them', 'ECE freshman who just joined the robotics club. Teach me your favorite board game.', ARRAY['Board Games', 'Hackathons']),
  ('20000000-0000-0000-0000-000000000012'::uuid, 'she/her', 'Finance senior heading to New York after May. Trying to make every last football Saturday count.', ARRAY['Greek Life', 'Intramural Sports']),
  ('20000000-0000-0000-0000-000000000013'::uuid, 'he/him', 'BIT junior and cricket club member. Happy to help anyone set up their first website.', ARRAY['Intramural Sports', 'Hackathons']),
  ('20000000-0000-0000-0000-000000000014'::uuid, 'she/her', 'Psych sophomore who volunteers at the counseling center. Always up for a good study session.', ARRAY['Study Groups', 'Live Music']),
  ('20000000-0000-0000-0000-000000000015'::uuid, 'they/them', 'MechE freshman, rock climber, and proud owner of too many carabiners.', ARRAY['Outdoor Rec', 'Intramural Sports']),
  ('20000000-0000-0000-0000-000000000016'::uuid, 'he/him', 'CS senior building a campus app with friends. Hackathon regular and amateur pizza critic.', ARRAY['Hackathons', 'Board Games']),
  ('20000000-0000-0000-0000-000000000017'::uuid, 'they/them', 'Architecture junior who photographs every building on campus. Hokie Stone is my favorite material.', ARRAY['Outdoor Rec', 'Live Music']),
  ('20000000-0000-0000-0000-000000000018'::uuid, 'she/her', 'Bio sophomore and swim club member. Ask me about the best spots to study in Newman Library.', ARRAY['Intramural Sports', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000019'::uuid, 'he/him', 'ECE freshman who loves soldering and late-night pizza. Looking for study buddies for calc.', ARRAY['Study Groups', 'Hackathons']),
  ('20000000-0000-0000-0000-000000000020'::uuid, 'she/her', 'Finance senior and sorority philanthropy chair. I organize the best charity events on campus.', ARRAY['Greek Life', 'Live Music']),
  ('20000000-0000-0000-0000-000000000021'::uuid, 'they/them', 'BIT junior and esports club captain. Board games when the Wi-Fi goes down.', ARRAY['Board Games', 'Hackathons']),
  ('20000000-0000-0000-0000-000000000022'::uuid, 'they/them', 'Psych sophomore who runs on iced coffee. Spends weekends hiking the Cascades trail.', ARRAY['Outdoor Rec', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000023'::uuid, 'she/her', 'MechE freshman on the rocketry team. Always looking for people to grab Owens food with.', ARRAY['Hackathons', 'Intramural Sports']),
  ('20000000-0000-0000-0000-000000000024'::uuid, 'he/him', 'CS senior who plays guitar at open mics. Ask me for my Spotify playlist.', ARRAY['Live Music', 'Hackathons']),
  ('20000000-0000-0000-0000-000000000025'::uuid, 'they/them', 'Architecture junior. If you see someone carrying a giant model across the Drillfield, that''s me.', ARRAY['Study Groups', 'Board Games']),
  ('20000000-0000-0000-0000-000000000026'::uuid, 'he/him', 'Bio sophomore and intramural soccer goalie. Future vet, current dog person.', ARRAY['Intramural Sports', 'Outdoor Rec']),
  ('20000000-0000-0000-0000-000000000027'::uuid, 'they/them', 'ECE freshman figuring out campus one event at a time. Love meeting new people at game nights.', ARRAY['Board Games', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000028'::uuid, 'she/her', 'Finance senior who never misses a home game. Let''s split a ride to the next away game.', ARRAY['Greek Life', 'Intramural Sports']),
  ('20000000-0000-0000-0000-000000000029'::uuid, 'he/him', 'BIT junior and amateur photographer. I bring my camera to every campus event.', ARRAY['Outdoor Rec', 'Live Music']),
  ('20000000-0000-0000-0000-000000000030'::uuid, 'they/them', 'Psych sophomore researching sleep habits, ironically awake at 2am. Study groups welcome.', ARRAY['Study Groups', 'Board Games']),
  ('20000000-0000-0000-0000-000000000031'::uuid, 'she/her', 'MechE freshman and cross-country runner. Catch me on the Huckleberry Trail most mornings.', ARRAY['Outdoor Rec', 'Intramural Sports']),
  ('20000000-0000-0000-0000-000000000032'::uuid, 'he/him', 'CS senior interning in cybersecurity. Organizer of the monthly campus hackathon meetup.', ARRAY['Hackathons', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000033'::uuid, 'they/them', 'Architecture junior and ceramics hobbyist. I make mugs for friends, so be my friend.', ARRAY['Live Music', 'Board Games']),
  ('20000000-0000-0000-0000-000000000034'::uuid, 'she/her', 'Bio sophomore working in a plant genetics lab. Weekend farmers market regular.', ARRAY['Outdoor Rec', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000035'::uuid, 'he/him', 'ECE freshman who loves video games and building PCs. Ask me about my keyboard collection.', ARRAY['Board Games', 'Hackathons']),
  ('20000000-0000-0000-0000-000000000036'::uuid, 'she/her', 'Finance senior and club tennis player. Looking for a doubles partner this spring.', ARRAY['Intramural Sports', 'Greek Life']),
  ('20000000-0000-0000-0000-000000000037'::uuid, 'they/them', 'BIT junior who builds spreadsheets for fun. Trivia night is my natural habitat.', ARRAY['Board Games', 'Study Groups']),
  ('20000000-0000-0000-0000-000000000038'::uuid, 'they/them', 'Psych sophomore and a cappella singer. Come to our concert at the Moss Arts Center.', ARRAY['Live Music', 'Greek Life']),
  ('20000000-0000-0000-0000-000000000039'::uuid, 'he/him', 'MechE freshman and mountain biker. Pandapas Pond trails every weekend I can.', ARRAY['Outdoor Rec', 'Intramural Sports']),
  ('20000000-0000-0000-0000-000000000040'::uuid, 'she/her', 'CS senior and women-in-tech mentor. Hackathons, hot cocoa, and helping first years find their people.', ARRAY['Hackathons', 'Study Groups'])
) AS v(id, pronouns, bio, interests)
WHERE p.user_id = v.id AND p.bio IS NULL;
