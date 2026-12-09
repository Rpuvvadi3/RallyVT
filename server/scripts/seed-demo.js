// Demo data for presenting Rally VT: two accounts that can log in, plus fresh events, friends, chats, a group and notifications.
//
//   hokiebird    "Hokie Bird"     the account you present with
//   hokiefriend  "Jamie Carter"   a friend account, to show chat / friend requests / waitlist offers live on a second device
//
// Times are relative to when you run it, so RE-RUN IT shortly before a demo (the morning of) to make everything current.
// Re-running deletes and re-creates only the demo's own rows (the two accounts' RSVPs, friends, messages, notifications, their
// group, and the events with ids d1000000-...), refreshing all the times. It never touches anyone else's data.
// Passwords are generated the first time and printed once; re-runs keep them unless you pass --reset-passwords.
// Needs the demo hosts and students from db/seed_events.sql (ids 10000000-... and 20000000-...).
//
//   Local:   DATABASE_URL=<local url> node scripts/seed-demo.js
//   Shared:  ALLOW_SHARED_DB_MIGRATION=I_HAVE_TEAM_APPROVAL node scripts/seed-demo.js --shared
// Chat text is encrypted like the server does it, so it needs the same CHAT_ENCRYPTION_KEYS as the server.
require('dotenv').config({ quiet: true });
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { Client } = require('pg');
const { assertSafeTarget, isLocalUrl } = require('./db-guard');
const { sealBody } = require('../src/security/crypto');
const { wallClock, wallToInstant, addCivilDays, weekdayOf, formatIsoDate, parseRecurrence, planSeries, occurrenceId } = require('../src/events/recurrence');

const TZ = 'America/New_York';
const HB = 'd0000000-0000-0000-0000-000000000001'; // Hokie Bird
const HF = 'd0000000-0000-0000-0000-000000000002'; // Jamie Carter
const SERIES = 'd2000000-0000-0000-0000-000000000001';
const GROUP = 'd3000000-0000-0000-0000-000000000001'; // Hokie Pickleball Club (Hokie Bird owns it)
const GROUP_STUDY = 'd3000000-0000-0000-0000-000000000002'; // Torg Study Crew (Maya's)
const GROUP_FOOTBALL = 'd3000000-0000-0000-0000-000000000003'; // IM flag football team (Jordan's)
const host = (n) => `10000000-0000-0000-0000-00000000000${n}`; // 1 Jordan, 2 Tyler, 3 Maya, 4 Devon, 5 Chris, 6 Priya
const student = (n) => `20000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const students = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => student(from + i));
const eventId = (n) => `d1000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

const PLACES = {
  mccomas: ['McComas Hall Outdoor Courts', 37.2206, -80.4225],
  drillfield: ['Drillfield', 37.2276, -80.4222],
  drillfieldNW: ['Drillfield North-West', 37.2283, -80.4236],
  burruss: ['Drillfield South Lawn', 37.2262, -80.4232],
  newman: ['Newman Library', 37.2288, -80.4193],
  torg: ['Torgersen Hall Bridge', 37.2299, -80.4202],
  squires: ['Squires Student Center', 37.2294, -80.4178],
  pritchard: ['Pritchard Hall', 37.2236, -80.4196],
  moss: ['Moss Arts Center', 37.2317, -80.4176],
  owens: ['Owens Food Court', 37.2268, -80.4185],
  huckleberry: ['Huckleberry Trail Trailhead', 37.2302, -80.4171],
  lane: ['Lane Stadium', 37.22, -80.418],
  duckpond: ['Duck Pond', 37.2246, -80.4302],
};

const now = Date.now();
const today = wallClock(now, TZ);
// A clock time in Blacksburg, `days` from today
const at = (days, hour, minute = 0) => new Date(wallToInstant(addCivilDays(today, days), hour * 60 + minute, TZ).ms);
const nextHour = Math.ceil(now / 3600000) * 3600000;
const fromNow = (hours) => new Date(nextHour + hours * 3600000);
const ago = (minutes) => new Date(now - minutes * 60000);
const startedHalfHourAgo = new Date(Math.floor(now / 1800000) * 1800000 - 1800000); // e.g. 4:30 PM, for the event happening now
const clock = (d) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(d);

async function main() {
  const args = assertSafeTarget(process.env.DATABASE_URL, process.argv.slice(2));
  const resetPasswords = args.includes('--reset-passwords');
  console.log(`Target: ${isLocalUrl(process.env.DATABASE_URL) ? 'LOCAL database' : 'NON-LOCAL (shared) database'}`);

  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  const q = (sql, params) => c.query(sql, params);
  const passwords = {};
  try {
    await q('BEGIN');

    const needed = await q('SELECT count(*)::int AS n FROM users WHERE id = ANY($1)', [[...[1, 2, 3, 4, 5, 6].map(host), ...students(1, 40)]]);
    if (needed.rows[0].n !== 46) throw new Error('The demo hosts and students are missing: run db/seed_events.sql first.');

    // ---------------------------------------------------------------- the two accounts
    const accounts = [
      { id: HB, email: 'hokiebird@vt.edu', first: 'Hokie', last: 'Bird', classYear: '2027', prefix: 'HokieBird!',
        profile: ['Hokie Bird', 'he/him', 'Senior', 'Communication', 'Rally VT demo account. Always down for pickleball, game nights, and anything on the Drillfield.', ['Intramural Sports', 'Board Games', 'Outdoor Rec', 'Live Music']] },
      { id: HF, email: 'hokiefriend@vt.edu', first: 'Jamie', last: 'Carter', classYear: '2028', prefix: 'HokieFriend!',
        profile: ['Jamie Carter', 'she/her', 'Junior', 'Computer Science', 'CS major, pickleball rookie, will trade notes for boba.', ['Hackathons', 'Study Groups', 'Intramural Sports']] },
    ];
    for (const a of accounts) {
      const existing = await q('SELECT id, password_hash FROM users WHERE email = $1', [a.email]);
      if (existing.rows[0] && existing.rows[0].id !== a.id) throw new Error(`${a.email} already belongs to another account; not touching it.`);
      let hash = existing.rows[0]?.password_hash;
      if (!hash || resetPasswords) {
        passwords[a.email] = a.prefix + crypto.randomInt(1000, 10000);
        hash = await bcrypt.hash(passwords[a.email], 12);
      }
      await q(
        `INSERT INTO users (id, email, password_hash, is_verified, first_name, last_name, class_year)
         VALUES ($1, $2, $3, true, $4, $5, $6)
         ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_verified = true,
           first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, class_year = EXCLUDED.class_year`,
        [a.id, a.email, hash, a.first, a.last, a.classYear]
      );
      const [fullName, pronouns, year, major, bio, interests] = a.profile;
      await q(
        `INSERT INTO profiles (user_id, full_name, photo_url, pronouns, year, major, bio, interests)
         VALUES ($1, $2, '', $3, $4, $5, $6, $7)
         ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, pronouns = EXCLUDED.pronouns, year = EXCLUDED.year,
           major = EXCLUDED.major, bio = EXCLUDED.bio, interests = EXCLUDED.interests, updated_at = now()`,
        [a.id, fullName, pronouns, year, major, bio, interests]
      );
    }

    // ---------------------------------------------------------------- clear the previous run (only the demo's own rows)
    const me = [HB, HF];
    await q("DELETE FROM events WHERE id::text LIKE 'd1000000-0000-0000-0000-%'");
    await q('DELETE FROM event_series WHERE host_id = ANY($1)', [me]); // its dates go with it (ON DELETE CASCADE)
    await q('DELETE FROM groups WHERE id = ANY($1)', [[GROUP, GROUP_STUDY, GROUP_FOOTBALL]]);
    for (const table of ['event_rsvps', 'event_saves', 'event_invites', 'event_waitlist', 'event_chat_reads', 'notifications', 'notification_settings']) {
      await q(`DELETE FROM ${table} WHERE user_id = ANY($1)`, [me]);
    }
    await q('DELETE FROM friendships WHERE requester_id = ANY($1) OR addressee_id = ANY($1)', [me]);
    await q('DELETE FROM dm_threads WHERE user_a = ANY($1) OR user_b = ANY($1)', [me]);
    await q('DELETE FROM event_messages WHERE sender_id = ANY($1)', [me]);

    // ---------------------------------------------------------------- events
    const covers = Object.fromEntries(
      (await q("SELECT id::text, cover_image_url FROM events WHERE id::text LIKE 'e0000000-0000-0000-0000-%' AND cover_image_url IS NOT NULL")).rows.map((r) => [r.id.slice(-2), r.cover_image_url])
    );
    const EVENTS = [
      // n, host, title, description, category, tags, place, details, start, end, capacity, extras
      [1, host(2), 'Pickup Spikeball on the Drillfield', 'Two nets up by War Memorial. Drop in whenever, bring water!', 'sports', ['spikeball', 'drop-in'], 'drillfieldNW', 'By War Memorial', startedHalfHourAgo, fromNow(1), null, { cover: covers['02'], rsvpAt: ago(240) }],
      [2, host(3), 'Late Night Torg Bridge Study Jam', 'Whiteboards booked, outlets everywhere. Bring CS 3114 or any project.', 'study', ['cs3114', 'free-cookies'], 'torg', 'Center Pod', fromNow(3), fromNow(6), null, { cover: covers['04'], bring: ['Laptop charger', 'Headphones'] }],
      [3, host(1), 'Sunset Pickleball at McComas', 'Doubles rotation, paddles provided. All levels welcome. We grab Qdoba after!', 'sports', ['pickleball', 'gear-provided'], 'mccomas', 'Courts 3 & 4', at(1, 17, 30), at(1, 19, 30), 8, { cover: covers['01'] }],
      [4, host(5), 'Pizza & Boba Social', 'Meet new Hokies over pizza and boba on the patio. First 30 drinks are on us.', 'social', ['free-food', 'meet-people'], 'squires', 'Plaza Patio', at(1, 12), at(1, 14), 40, {}],
      [5, host(5), 'Board Game Night: Catan & Codenames', 'Bring a game or play ours. Snacks provided, newcomers welcome.', 'social', ['board-games', 'snacks'], 'squires', 'Room 219', at(2, 19), at(2, 22), 24, {}],
      [6, host(6), 'Huckleberry Trail Sunset Walk', 'Easy 3-mile walk, hot chocolate after. Meet at the trailhead behind the library.', 'outdoors', ['walk', 'hot-chocolate'], 'huckleberry', 'Behind Newman Library', at(2, 16), at(2, 17, 30), null, {}],
      [7, host(4), 'Mario Kart Tournament', 'Grab Turner Place takeout first, then an 8-player bracket. Bring controllers if you have them.', 'social', ['mario-kart', 'bring-controllers'], 'pritchard', '1st Floor Lounge', at(3, 20), at(3, 23), 16, { cover: covers['06'] }],
      [8, host(6), 'Hokie Pantry Volunteer Shift', 'Help sort donations before finals week. Two-hour shift, snacks for volunteers.', 'other', ['volunteer', 'service'], 'squires', 'Room 342', at(4, 11), at(4, 13), 12, { bring: ['Water bottle', 'Closed-toe shoes'] }],
      [9, host(6), 'Open Mic & Sketch Night', 'Music, poetry, comedy, or just come draw. Sign up at the door.', 'arts', ['open-mic', 'art'], 'moss', 'Experience Studio', at(5, 19), at(5, 21, 30), 60, {}],
      [10, host(1), 'Flag Football Pickup', '5v5, bring a team or get placed on one. Pinnies provided.', 'sports', ['flag-football'], 'burruss', 'Near Burruss Hall', at(6, 13), at(6, 15), 20, {}],
      [11, host(6), "Priya's Birthday Picnic", 'Cake, frisbee, and good company on the lawn. Bring a blanket!', 'social', ['birthday'], 'drillfield', 'Near Burruss Hall steps', at(3, 14), at(3, 17), 25, { visibility: 'invite_only' }],
      [12, host(3), 'Finals Resume Review', 'Get your resume reviewed by upperclassmen before the spring career fair.', 'study', ['career'], 'newman', 'Room 101', at(8, 10), at(8, 12), 15, {}],
      [13, host(3), 'Mini Hackathon: Build a Campus App', '6-hour build sprint. Teams of up to 4. Pizza at 7.', 'study', ['hackathon', 'pizza'], 'torg', 'North End', at(10, 14), at(10, 20), 40, {}],
      [14, HB, "Hokie Bird's Tailgate Cookout", 'Burgers, veggie dogs and cornhole before the game. Come hungry, wear maroon!', 'food', ['tailgate', 'cornhole'], 'lane', 'Lot 1, by Gate 7', at(1, 15), at(1, 18), 25, { bring: ['Folding chairs', 'Sunscreen', 'Snacks to share'] }],
      [15, host(2), 'Frisbee Golf at the Duck Pond', 'Casual 9-hole loop. Discs provided.', 'outdoors', ['frisbee-golf'], 'duckpond', 'Main path entrance', at(4, 15), at(4, 17), null, { status: 'cancelled' }],
      // Already happened (History)
      [21, host(5), 'Lane Stadium Rally', 'Pre-game hype rally with the Marching Virginians.', 'social', ['game-day'], 'lane', 'Gate 7 Plaza', at(-8, 18), at(-8, 20), null, {}],
      [22, host(3), 'Torg Cram Night', 'All-night study session before finals.', 'study', ['finals'], 'torg', null, at(-3, 20), at(-3, 23, 30), null, {}],
      [23, HB, 'Intro to Pickleball Clinic', 'Beginner clinic: rules, scoring, and drills. Paddles provided.', 'sports', ['pickleball'], 'mccomas', 'Courts 1 & 2', at(-5, 16), at(-5, 18), 16, {}],
    ];
    for (const [n, hostId, title, description, category, tags, place, details, start, end, capacity, x] of EVENTS) {
      const [locationName, lat, lng] = PLACES[place];
      await q(
        `INSERT INTO events (id, host_id, title, description, category, tags, cover_image_url, starts_at, ends_at, location_name, location_details,
                             latitude, longitude, capacity, visibility, status, bring_items, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
        [eventId(n), hostId, title, description, category, tags, x.cover ?? null, start, end, locationName, details, lat, lng, capacity,
         x.visibility ?? 'public', x.status ?? 'active', x.bring ?? [], new Date(Math.min(start.getTime(), now) - 3 * 86400000)]
      );
    }

    // Weekly pickleball hosted by Hokie Bird: a real repeating series, worked out the same way the server does it
    const firstDay = addCivilDays(today, 2);
    const parsed = parseRecurrence({
      frequency: 'weekly', weekdays: [weekdayOf(firstDay)], end: { kind: 'count', count: 4 }, timezone: TZ,
      start: { date: formatIsoDate(firstDay), startMin: 18 * 60, endMin: 20 * 60 },
    });
    if (parsed.error) throw new Error(parsed.error);
    const plan = planSeries(parsed.start, parsed.rule, new Date());
    if (plan.error) throw new Error(plan.error);
    await q(
      `INSERT INTO event_series (id, host_id, rule, timezone, start_date, start_minute, end_minute, occurrence_count, stopped_by)
       VALUES ($1, $2, $3::jsonb, $4, $5::date, $6, $7, $8, $9)`,
      [SERIES, HB, JSON.stringify(parsed.rule), TZ, formatIsoDate(firstDay), parsed.start.startMin, parsed.start.endMin, plan.occurrences.length, plan.stoppedBy]
    );
    const seriesIds = plan.occurrences.map((o) => occurrenceId(SERIES, o.index));
    for (const [i, o] of plan.occurrences.entries()) {
      await q(
        `INSERT INTO events (id, host_id, title, description, category, tags, starts_at, ends_at, location_name, location_details,
                             latitude, longitude, capacity, visibility, bring_items, series_id, series_index)
         VALUES ($1, $2, 'Weekly Pickleball Doubles', 'Rotating doubles every week. All levels, paddles provided. Come once or every week!',
                 'sports', '{pickleball,doubles,weekly}', $3, $4, $5, 'Courts 3 & 4', $6, $7, 16, 'public', '{Water bottle}', $8, $9)`,
        [seriesIds[i], HB, o.startsAt, o.endsAt, ...PLACES.mccomas, SERIES, o.index]
      );
    }

    // ---------------------------------------------------------------- who's going, saved, invited, in line
    const rsvp = async (n, users, at = ago(2880)) => {
      const id = typeof n === 'number' ? eventId(n) : n;
      for (const u of users) await q('INSERT INTO event_rsvps (event_id, user_id, created_at, updated_at) VALUES ($1, $2, $3, $3) ON CONFLICT DO NOTHING', [id, u, at]);
    };
    await rsvp(1, [HB, HF, ...students(1, 11)], ago(240));
    await rsvp(2, [HB, ...students(12, 25)]);
    await rsvp(3, [HF, ...students(26, 32)]); // capacity 8: full, Hokie Bird is first on the waitlist
    await rsvp(4, students(3, 28));
    await rsvp(5, [HB, HF, ...students(30, 38)]);
    await rsvp(6, students(5, 10));
    await rsvp(7, students(15, 23));
    await rsvp(8, students(33, 39));
    await rsvp(9, students(1, 30));
    await rsvp(10, [HB, ...students(20, 33)]);
    await rsvp(11, [HF, ...students(1, 9)]);
    await rsvp(12, students(10, 18));
    await rsvp(13, students(17, 38));
    await rsvp(14, [HF, ...students(2, 13)]);
    await rsvp(15, [HB, ...students(6, 12)]);
    await rsvp(21, [HB, ...students(1, 40)]);
    await rsvp(22, [HB, HF, ...students(4, 22)]);
    await rsvp(23, students(5, 18));
    await rsvp(seriesIds[0], [HF, ...students(20, 27)]);
    await rsvp(seriesIds[1], students(22, 26));

    await q('INSERT INTO event_waitlist (event_id, user_id, created_at) VALUES ($1, $2, $3)', [eventId(3), HB, ago(300)]);
    await q('INSERT INTO event_waitlist (event_id, user_id, created_at) VALUES ($1, $2, $3)', [eventId(3), student(33), ago(200)]);

    for (const n of [4, 6, 13]) await q('INSERT INTO event_saves (event_id, user_id) VALUES ($1, $2)', [eventId(n), HB]);
    await q('INSERT INTO event_saves (event_id, user_id) VALUES ($1, $2)', [eventId(9), HF]);
    for (const u of [HB, HF, ...students(1, 20)]) await q('INSERT INTO event_invites (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [eventId(11), u]);

    // ---------------------------------------------------------------- friends
    const friends = async (a, b, status, at) =>
      q(`INSERT INTO friendships (requester_id, addressee_id, status, accepted_seen, created_at, accepted_at) VALUES ($1, $2, $3, true, $4, $5)`,
        [a, b, status, at, status === 'accepted' ? at : null]);
    await friends(HF, HB, 'accepted', ago(30 * 1440));
    for (const [i, u] of [host(3), host(1), host(6), ...students(1, 6)].entries()) await friends(i % 2 ? u : HB, i % 2 ? HB : u, 'accepted', ago((20 - i) * 1440));
    for (const u of students(7, 9)) await friends(u, HF, 'accepted', ago(10 * 1440));
    await friends(host(2), HB, 'pending', ago(90)); // waiting for Hokie Bird to accept
    await friends(student(14), HB, 'pending', ago(600));
    await friends(HB, host(5), 'pending', ago(1440)); // sent by Hokie Bird

    // ---------------------------------------------------------------- direct messages (encrypted, like the server stores them)
    const dm = async (other, lines, readBy) => {
      const [a, b] = [HB, other].sort();
      const thread = (await q('INSERT INTO dm_threads (user_a, user_b, created_at, last_message_at) VALUES ($1, $2, $3, $4) RETURNING id', [a, b, lines[0][2], lines[lines.length - 1][2]])).rows[0].id;
      for (const [sender, text, at] of lines) {
        const id = crypto.randomUUID();
        await q('INSERT INTO dm_messages (id, thread_id, sender_id, body_enc, created_at) VALUES ($1, $2, $3, $4, $5)', [id, thread, sender, sealBody(text, 'dm_messages', thread, id), at]);
      }
      for (const [u, at] of readBy) await q('INSERT INTO dm_reads (thread_id, user_id, last_read_at) VALUES ($1, $2, $3)', [thread, u, at]);
    };
    await dm(HF, [
      [HF, 'are you going to sunset pickleball tomorrow?', ago(180)],
      [HB, "It's full :( I'm first on the waitlist though", ago(176)],
      [HF, "I might not make it, I have a lab that runs late. If I drop you'll get my spot!", ago(170)],
      [HB, 'Deal. Are you still coming to my tailgate?', ago(60)],
      [HF, 'Wouldn\'t miss it, I\'ll bring chairs 🪑', ago(12)],
    ], [[HF, ago(12)], [HB, ago(60)]]);
    await dm(host(3), [
      [host(3), 'Hey! Saving you a seat at the study jam tonight', ago(300)],
      [HB, 'Thank you!! Bringing cookies', ago(290)],
      [host(3), 'Legend 🍪', ago(285)],
    ], [[HB, ago(280)], [host(3), ago(280)]]);

    // ---------------------------------------------------------------- event chats
    const chat = async (n, lines) => {
      for (const [sender, text, at] of lines) {
        const id = crypto.randomUUID();
        await q("INSERT INTO event_messages (id, event_id, sender_id, kind, body_enc, created_at) VALUES ($1, $2, $3, 'user', $4, $5)", [id, eventId(n), sender, sealBody(text, 'event_messages', eventId(n), id), at]);
      }
    };
    await chat(1, [
      [host(2), 'Nets are up! Look for the maroon canopy.', ago(35)],
      [student(3), 'omw, 5 min', ago(28)],
      [HB, 'Bringing an extra ball 🏐', ago(20)],
      [student(7), 'We need one more for the second net!', ago(6)],
    ]);
    await chat(14, [
      [HB, "Grill's going on at 3. Lot 1 by Gate 7, look for the giant Hokie Bird flag!", ago(400)],
      [HF, 'Bringing chairs + cornhole boards', ago(380)],
      [student(4), 'Can I bring a friend?', ago(150)],
      [HB, "Of course, the more the merrier. Just have them RSVP so I can count burgers 🍔", ago(140)],
    ]);
    await q('INSERT INTO event_chat_reads (event_id, user_id, last_read_at) VALUES ($1, $2, $3)', [eventId(14), HB, ago(140)]);

    // ---------------------------------------------------------------- group
    await q(`INSERT INTO groups (id, name, description, type, owner_id, created_at) VALUES ($1, 'Hokie Pickleball Club', $2, 'club', $3, $4)`,
      [GROUP, 'Weekly doubles, beginner clinics and the occasional tournament. All levels welcome!', HB, ago(25 * 1440)]);
    const members = [[HB, 'owner'], [HF, 'admin'], [host(1), 'member'], ...students(20, 27).map((u) => [u, 'member'])];
    for (const [u, role] of members) await q('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4)', [GROUP, u, role, ago(20 * 1440)]);
    await q('INSERT INTO group_events (group_id, event_id, added_by) VALUES ($1, $2, $3)', [GROUP, seriesIds[0], HB]);
    for (const [sender, text, at] of [
      [HB, 'Weekly doubles is on the calendar! Same courts, every week.', ago(2000)],
      [host(1), 'Can we do a ladder tournament before winter break?', ago(1500)],
      [HF, "I'll make the bracket 📋", ago(1490)],
      [student(22), 'Count me in', ago(700)],
      [HB, 'Bring water this week, it gets cold once the sun goes down 🥶', ago(45)],
    ]) {
      const id = crypto.randomUUID();
      await q('INSERT INTO group_messages (id, group_id, sender_id, body_enc, client_id, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, GROUP, sender, sealBody(text, 'group_messages', GROUP, id), crypto.randomUUID(), at]);
    }

    // Two more groups Hokie Bird belongs to (owned by others)
    const moreGroups = [
      {
        id: GROUP_STUDY, name: 'Torg Study Crew', type: 'other', owner: host(3),
        description: 'Late-night study tables on the Torg Bridge. CS, math, whatever you have due.',
        members: [[HB, 'member'], [HF, 'admin'], ...students(12, 18).map((u) => [u, 'member'])],
        event: 2,
        chat: [
          [host(3), 'Booked the whiteboards on the bridge for tonight 📝', ago(600)],
          [student(13), 'Is anyone doing the 3114 project? I need a rubber duck', ago(420)],
          [HF, 'Me! Sitting at the center pod', ago(410)],
          [HB, "I'll bring cookies again 🍪", ago(120)],
          [host(3), 'MVP', ago(110)],
        ],
      },
      {
        id: GROUP_FOOTBALL, name: 'Gobbler Gang IM Flag Football', type: 'intramural', owner: host(1),
        description: 'Co-rec intramural flag football team. Games Sunday afternoons, practice on the Drillfield.',
        members: [[HB, 'admin'], ...students(20, 28).map((u) => [u, 'member'])],
        event: 10,
        chat: [
          [host(1), 'Practice this weekend before our playoff game, pickup game counts!', ago(1300)],
          [student(24), 'Who has the pinnies?', ago(900)],
          [HB, 'I have them, bringing all 10', ago(880)],
          [student(21), 'Let\'s gooo 🦃🏈', ago(300)],
        ],
      },
    ];
    for (const g of moreGroups) {
      await q('INSERT INTO groups (id, name, description, type, owner_id, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [g.id, g.name, g.description, g.type, g.owner, ago(30 * 1440)]);
      for (const [u, role] of [[g.owner, 'owner'], ...g.members]) {
        await q('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4)', [g.id, u, role, ago(25 * 1440)]);
      }
      await q('INSERT INTO group_events (group_id, event_id, added_by) VALUES ($1, $2, $3)', [g.id, eventId(g.event), g.owner]);
      for (const [sender, text, at] of g.chat) {
        const id = crypto.randomUUID();
        await q('INSERT INTO group_messages (id, group_id, sender_id, body_enc, client_id, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, g.id, sender, sealBody(text, 'group_messages', g.id, id), crypto.randomUUID(), at]);
      }
    }

    // ---------------------------------------------------------------- notifications (worded like the server's own, see notifications/notify.js)
    const note = (type, n, title, body, actor, at, read, data = {}) =>
      q(`INSERT INTO notifications (user_id, type, title, body, event_id, actor_id, data, read_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [HB, type, title, body, eventId(n), actor, JSON.stringify(data), read ? at : null, at]);
    await note('event_updated', 5, 'Board Game Night: Catan & Codenames', 'The host updated the time.', host(5), ago(95), false, { changes: ['time'] });
    await note('event_reminder', 1, 'Pickup Spikeball on the Drillfield', `Starts at ${clock(startedHalfHourAgo)} at Drillfield North-West.`, null, new Date(startedHalfHourAgo.getTime() - 3600000), true, { startsAt: startedHalfHourAgo, before: '1h' });
    await note('event_cancelled', 15, 'Frisbee Golf at the Duck Pond', 'The host cancelled this rally.', host(2), ago(1440), true);
    await note('event_updated', 10, 'Flag Football Pickup', 'The host updated the location.', host(1), ago(40), false, { changes: ['location'] });
    const tailgate = EVENTS.find((e) => e[0] === 14)[8];
    const hoursToTailgate = Math.max(1, Math.round((tailgate.getTime() - now) / 3600000));
    await q(
      `INSERT INTO notifications (user_id, type, title, body, event_id, data, group_key, created_at) VALUES ($1, 'event_reminder', $2, $3, $4, $5, $6, $7)`,
      [HB, "Hokie Bird's Tailgate Cookout", `An event you are hosting begins in ${hoursToTailgate} ${hoursToTailgate === 1 ? 'hour' : 'hours'}.`, eventId(14),
       JSON.stringify({ startsAt: tailgate, before: '1d' }), `reminder:${eventId(14)}:1d:${tailgate.toISOString()}`, ago(5)]
    );

    await q('COMMIT');
  } catch (err) {
    await q('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await c.end();
  }

  console.log('Demo data is ready: 2 accounts, 18 events + a 4-date weekly series, friends, DMs, event chats, 3 groups and notifications.');
  if (Object.keys(passwords).length) {
    console.log('New passwords (shown only now, save them):');
    for (const [email, pw] of Object.entries(passwords)) console.log(`  ${email.replace('@vt.edu', '')}  ${pw}`);
  } else {
    console.log('Passwords unchanged (pass --reset-passwords for new ones).');
  }
}

main().catch((err) => {
  console.error('Seeding the demo failed (nothing was changed):', err.message);
  process.exitCode = 1;
});
