// GET /events/recommended through the real route against real PostgreSQL: which events are left out, and that the signals
// stored in the database (friends, groups, history, saves, interests) reach the scoring. The scoring itself is tested in
// recommend.test.js. Skipped unless TEST_DATABASE_URL points at a LOCAL database with the migrations applied. It wipes
// that database's events and users, so it refuses to run anywhere else.
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test npm test
const test = require('node:test');
const assert = require('node:assert/strict');

const url = process.env.TEST_DATABASE_URL;
const isLocal = url && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(url).hostname);
if (url && !isLocal) throw new Error('TEST_DATABASE_URL must be a local database: these tests delete data.');
const real = { skip: !isLocal && 'needs TEST_DATABASE_URL (local PostgreSQL)' };

let db, app, tokens, server, base, lockClient;
let counter = 0;

test.before(async () => {
  if (!isLocal) return;
  // Before anything loads db.js. dotenv doesn't overwrite variables that are already set, so server/.env can't win.
  process.env.DATABASE_URL = url;
  process.env.JWT_SECRET = 'test-secret';
  process.env.CHAT_ENCRYPTION_KEYS = '1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY='; // test only
  process.env.CHAT_ENCRYPTION_ACTIVE_KEY = '';
  db = require('../src/db');
  app = require('../src/app');
  tokens = require('../src/auth/tokens');
  // Same lock as the other real-database test files (test/harness.js), since these tests wipe tables
  lockClient = await db.connect();
  await lockClient.query('SELECT pg_advisory_lock(727001)');
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (!isLocal) return;
  server.close();
  await lockClient.query('SELECT pg_advisory_unlock(727001)');
  lockClient.release();
  await db.end();
});

test.beforeEach(async () => {
  if (isLocal) {
    await db.query(`TRUNCATE notifications, notification_settings, event_waitlist, event_rsvps, event_invites, event_saves,
      group_events, group_members, groups, friendships, events, profiles, users CASCADE`);
  }
});

// ---- helpers ----

async function newUser({ name, interests } = {}) {
  counter += 1;
  const fullName = name || `Test User${counter}`;
  const [first, last] = fullName.split(' ');
  const { rows } = await db.query(
    `INSERT INTO users (email, is_verified, first_name, last_name) VALUES ($1, true, $2, $3) RETURNING id`,
    [`r${counter}@test.invalid`, first, last || '']
  );
  const id = rows[0].id;
  if (interests) {
    await db.query(`INSERT INTO profiles (user_id, full_name, photo_url, interests) VALUES ($1, $2, '', $3)`, [id, fullName, interests]);
  }
  return { id, token: tokens.signSession(id) };
}

const befriend = (a, b) =>
  db.query(`INSERT INTO friendships (requester_id, addressee_id, status, accepted_at) VALUES ($1, $2, 'accepted', now())`, [a.id, b.id]);

const HOUR = 60 * 60 * 1000;

async function newEvent(host, { title = 'Rally', category = 'other', tags = [], startsInMs = 24 * HOUR, visibility = 'public', capacity = null, waitlistEnabled = true, status = 'active' } = {}) {
  const startsAt = new Date(Date.now() + startsInMs);
  const { rows } = await db.query(
    `INSERT INTO events (host_id, title, category, tags, starts_at, ends_at, location_name, latitude, longitude, capacity, visibility, waitlist_enabled, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'Drillfield', 37.2284, -80.4234, $7, $8, $9, $10) RETURNING id`,
    [host.id, title, category, tags, startsAt, new Date(startsAt.getTime() + 2 * HOUR), capacity, visibility, waitlistEnabled, status]
  );
  return rows[0].id;
}

const rsvp = (eventId, user) => db.query('INSERT INTO event_rsvps (event_id, user_id) VALUES ($1, $2)', [eventId, user.id]);
const save = (eventId, user) => db.query('INSERT INTO event_saves (event_id, user_id) VALUES ($1, $2)', [eventId, user.id]);

async function recommended(user, query = '') {
  const res = await fetch(`${base}/events/recommended${query}`, { headers: user ? { authorization: `Bearer ${user.token}` } : {} });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const titles = async (user) => (await recommended(user)).body.recommendations.map((r) => r.event.title);

// ---- tests ----

test('needs a login, and is not mistaken for an event id', real, async () => {
  assert.equal((await recommended(null)).status, 401);
  const me = await newUser();
  const res = await recommended(me);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { recommendations: [] });
});

test('a new user with no interests, friends or history gets an empty list (the app hides the row)', real, async () => {
  const host = await newUser();
  const me = await newUser();
  const id = await newEvent(host, { title: 'Popular', category: 'sports' });
  for (let i = 0; i < 6; i += 1) await rsvp(id, await newUser());
  assert.deepEqual(await titles(me), []);
});

test('friends going comes first, with the friend named', real, async () => {
  const host = await newUser();
  const me = await newUser({ name: 'Me Myself', interests: ['Intramural Sports'] });
  const marcus = await newUser({ name: 'Marcus Lee', interests: [] });
  await befriend(me, marcus);
  await newEvent(host, { title: 'Sports pickup', category: 'sports' });
  const withFriend = await newEvent(host, { title: 'Board game night', category: 'social' });
  await rsvp(withFriend, marcus);

  const { body } = await recommended(me);
  assert.deepEqual(body.recommendations.map((r) => r.event.title), ['Board game night', 'Sports pickup']);
  assert.deepEqual(body.recommendations[0].reason, { type: 'friends', text: 'Marcus is going' });
  assert.deepEqual(body.recommendations[1].reason, { type: 'interest', text: 'Because you like Intramural Sports' });
  assert.equal(body.recommendations[0].event.friendsGoing[0].fullName, 'Marcus Lee'); // the usual event shape
});

test('leaves out what the user hosts, is going to, saved or is in line for, and what they cannot join', real, async () => {
  const host = await newUser();
  const goer = await newUser();
  const me = await newUser({ interests: ['Intramural Sports'] });
  const sports = { category: 'sports' };
  await newEvent(me, { ...sports, title: 'Mine' });
  await rsvp(await newEvent(host, { ...sports, title: 'Going' }), me);
  await save(await newEvent(host, { ...sports, title: 'Saved' }), me);
  const full = await newEvent(host, { ...sports, title: 'In line', capacity: 1 });
  await rsvp(full, goer);
  await db.query('INSERT INTO event_waitlist (event_id, user_id) VALUES ($1, $2)', [full, me.id]);
  await rsvp(await newEvent(host, { ...sports, title: 'Full, no waitlist', capacity: 1, waitlistEnabled: false }), goer);
  await newEvent(host, { ...sports, title: 'Invite only', visibility: 'invite_only' });
  await newEvent(host, { ...sports, title: 'Cancelled', status: 'cancelled' });
  await newEvent(host, { ...sports, title: 'Already started', startsInMs: -HOUR });
  await newEvent(host, { ...sports, title: 'Too far out', startsInMs: 40 * 24 * HOUR });
  await rsvp(await newEvent(host, { ...sports, title: 'Full, has waitlist', capacity: 1 }), goer);
  await newEvent(host, { ...sports, title: 'Open' });

  assert.deepEqual((await titles(me)).sort(), ['Full, has waitlist', 'Open']);
});

test('history, saves and groups all count', real, async () => {
  const priya = await newUser({ name: 'Priya Shah', interests: [] });
  const other = await newUser();
  const me = await newUser();

  // Went to one of Priya's study rallies last week, and saved a spikeball one
  await rsvp(await newEvent(priya, { title: 'Past study', category: 'study', startsInMs: -7 * 24 * HOUR }), me);
  await save(await newEvent(other, { title: 'Saved spikeball', category: 'sports', tags: ['spikeball'] }), me);

  // A group I'm in posted an event
  const { rows } = await db.query(`INSERT INTO groups (name, owner_id) VALUES ('Hokie Pickleball', $1) RETURNING id`, [other.id]);
  await db.query(`INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'member')`, [rows[0].id, other.id, me.id]);
  const groupEvent = await newEvent(other, { title: 'Group pickleball', category: 'outdoors' });
  await db.query('INSERT INTO group_events (group_id, event_id, added_by) VALUES ($1, $2, $3)', [rows[0].id, groupEvent, other.id]);

  await newEvent(other, { title: 'Study again', category: 'study' });
  await newEvent(priya, { title: 'Priya food', category: 'food' });
  await newEvent(other, { title: 'More spikeball', category: 'other', tags: ['Spikeball'] });
  await newEvent(other, { title: 'Unrelated', category: 'arts' });

  const { body } = await recommended(me);
  const reasons = Object.fromEntries(body.recommendations.map((r) => [r.event.title, r.reason]));
  assert.deepEqual(reasons['Group pickleball'], { type: 'group', text: 'From Hokie Pickleball' });
  assert.deepEqual(reasons['Study again'], { type: 'category', text: "You've been to 1 study rally" });
  assert.deepEqual(reasons['Priya food'], { type: 'host', text: "You've been to Priya's rallies before" });
  assert.deepEqual(reasons['More spikeball'], { type: 'similar', text: "Like rallies you've saved" });
  assert.equal(reasons.Unrelated, undefined);
  assert.equal(body.recommendations[0].event.title, 'Group pickleball'); // 4 points beats 3
});

test('a bad location is ignored instead of failing', real, async () => {
  const me = await newUser();
  assert.equal((await recommended(me, '?lat=abc&lng=999')).status, 200);
});
