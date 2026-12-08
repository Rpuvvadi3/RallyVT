// Waitlist and notification rules, run through the real routes against real PostgreSQL (the races and row locks can't be
// proven any other way). Skipped unless TEST_DATABASE_URL points at a LOCAL database with the migrations applied. It wipes
// that database's events and users, so it refuses to run anywhere else.
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test npm test
const crypto = require('node:crypto');
const test = require('node:test');
const assert = require('node:assert/strict');

const url = process.env.TEST_DATABASE_URL;
const isLocal = url && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(url).hostname);
if (url && !isLocal) throw new Error('TEST_DATABASE_URL must be a local database: these tests delete data.');
const real = { skip: !isLocal && 'needs TEST_DATABASE_URL (local PostgreSQL)' };

let db, app, tokens, scheduler, waitlist, notify, server, base, lockClient;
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
  scheduler = require('../src/notifications/scheduler');
  waitlist = require('../src/events/waitlist');
  notify = require('../src/notifications/notify');
  // The other real-database test files run at the same time and take this lock for their whole run (test/harness.js).
  // These tests wipe tables, so they wait for it too.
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
  if (isLocal) await db.query('TRUNCATE notifications, notification_settings, event_waitlist, event_rsvps, event_invites, event_saves, events, profiles, users CASCADE');
});

// ---- helpers ----

async function newUser() {
  counter += 1;
  const { rows } = await db.query(`INSERT INTO users (email, is_verified, first_name, last_name) VALUES ($1, true, 'Test', $2) RETURNING id`, [`u${counter}@test.invalid`, `User${counter}`]);
  return { id: rows[0].id, token: tokens.signSession(rows[0].id) };
}

async function call(method, path, user, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${user.token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const HOUR = 60 * 60 * 1000;

async function newEvent(host, { capacity = 1, startsInMs = 24 * HOUR, visibility = 'public', rsvpDeadline = null, waitlistEnabled = true, reminders = '1h' } = {}) {
  const startsAt = new Date(Date.now() + startsInMs);
  const { rows } = await db.query(
    `INSERT INTO events (host_id, title, starts_at, ends_at, rsvp_deadline, location_name, latitude, longitude, capacity, visibility, waitlist_enabled, reminders)
     VALUES ($1, 'Spikeball', $2, $3, $4, 'Drillfield', 37.2284, -80.4234, $5, $6, $7, $8) RETURNING id`,
    [host.id, startsAt, new Date(startsAt.getTime() + 2 * HOUR), rsvpDeadline, capacity, visibility, waitlistEnabled, reminders]
  );
  return rows[0].id;
}

// Makes an event (and its RSVPs) look like they were made long ago, so reminders aren't skipped as "they already know"
const madeLongAgo = (id) => Promise.all([
  db.query(`UPDATE events SET created_at = now() - interval '3 days' WHERE id = $1`, [id]),
  db.query(`UPDATE event_rsvps SET created_at = now() - interval '3 days' WHERE event_id = $1`, [id]),
]);

// An event that's full, with the given people in line in that order
async function fullEvent(host, goer, line = [], options = {}) {
  const id = await newEvent(host, options);
  assert.equal((await call('POST', `/events/${id}/rsvp`, goer)).status, 200);
  for (const person of line) assert.equal((await call('POST', `/events/${id}/waitlist`, person)).status, 200);
  return id;
}

const getEvent = async (id, user) => (await call('GET', `/events/${id}`, user)).body.event;
const inbox = async (user) => (await call('GET', '/notifications', user)).body;
const typesFor = async (user) => (await inbox(user)).notifications.map((n) => n.type);

// Makes a person's reserved spot run out, without waiting 15 minutes
const expireOffer = (id, user) => db.query(`UPDATE event_waitlist SET offer_expires_at = now() - interval '1 second' WHERE event_id = $1 AND user_id = $2`, [id, user.id]);

// ---- joining the line ----

test('people line up in order and each sees their own number', real, async () => {
  const [host, goer, a, b, c] = await Promise.all(Array.from({ length: 5 }, newUser));
  const id = await fullEvent(host, goer, [a, b, c]);

  assert.equal((await getEvent(id, a)).waitlistPosition, 1);
  assert.equal((await getEvent(id, b)).waitlistPosition, 2);
  assert.equal((await getEvent(id, c)).waitlistPosition, 3);
  assert.equal((await getEvent(id, goer)).waitlistPosition, null);
  assert.equal((await getEvent(id, host)).waitlistCount, 3);
});

test('leaving the line moves everyone behind up, with no gaps', real, async () => {
  const [host, goer, a, b, c] = await Promise.all(Array.from({ length: 5 }, newUser));
  const id = await fullEvent(host, goer, [a, b, c]);

  await call('DELETE', `/events/${id}/waitlist`, b);

  assert.equal((await getEvent(id, a)).waitlistPosition, 1);
  assert.equal((await getEvent(id, b)).waitlistPosition, null);
  assert.equal((await getEvent(id, c)).waitlistPosition, 2);
});

test('joining the line is refused when you should not be in it', real, async () => {
  const [host, goer, a] = await Promise.all(Array.from({ length: 3 }, newUser));
  const open = await newEvent(host, { capacity: 5 });
  assert.equal((await call('POST', `/events/${open}/waitlist`, a)).body.code, 'spots-open');

  const unlimited = await newEvent(host, { capacity: null });
  assert.equal((await call('POST', `/events/${unlimited}/waitlist`, a)).body.code, 'spots-open');

  const full = await fullEvent(host, goer);
  assert.equal((await call('POST', `/events/${full}/waitlist`, host)).body.code, 'host');
  assert.equal((await call('POST', `/events/${full}/waitlist`, goer)).body.code, 'going');

  const closed = await fullEvent(host, goer);
  await db.query(`UPDATE events SET rsvp_deadline = now() - interval '1 minute' WHERE id = $1`, [closed]);
  assert.equal((await call('POST', `/events/${closed}/waitlist`, a)).body.code, 'closed');
});

test('an invite-only rally only lets invited people in line', real, async () => {
  const [host, goer, a] = await Promise.all(Array.from({ length: 3 }, newUser));
  const id = await newEvent(host, { visibility: 'invite_only' });
  await db.query('INSERT INTO event_invites (event_id, user_id) VALUES ($1, $2)', [id, goer.id]);
  await call('POST', `/events/${id}/rsvp`, goer);
  assert.equal((await call('POST', `/events/${id}/waitlist`, a)).status, 404); // can't even see it
});

// ---- the reserved spot ----

test('when someone cancels, the spot is reserved for #1 for 15 minutes and they are told', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);

  await call('DELETE', `/events/${id}/rsvp`, goer);

  const forA = await getEvent(id, a);
  const minutes = (new Date(forA.waitlistOfferExpiresAt) - Date.now()) / 60000;
  assert.ok(minutes > 14.9 && minutes <= 15, `offer lasts ${minutes} minutes`);
  assert.equal((await getEvent(id, b)).waitlistOfferExpiresAt, null);
  assert.equal((await getEvent(id, b)).waitlistPosition, 2);

  const { notifications, unreadCount } = await inbox(a);
  assert.equal(unreadCount, 1);
  assert.equal(notifications[0].type, 'waitlist_offer');
  assert.equal(notifications[0].offerExpiresAt, forA.waitlistOfferExpiresAt);
  assert.deepEqual(await typesFor(b), []);
});

test('nobody else can take a reserved spot: not a newcomer, not someone behind in line', real, async () => {
  const [host, goer, a, b, newcomer] = await Promise.all(Array.from({ length: 5 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  await call('DELETE', `/events/${id}/rsvp`, goer);

  const taken = await call('POST', `/events/${id}/rsvp`, newcomer);
  assert.equal(taken.status, 409);
  assert.equal(taken.body.code, 'full');
  assert.equal((await call('POST', `/events/${id}/rsvp`, b)).body.code, 'full');
  assert.equal((await call('POST', `/events/${id}/waitlist/claim`, b)).body.code, 'offer-gone');
  assert.equal((await call('POST', `/events/${id}/waitlist/claim`, newcomer)).body.code, 'offer-gone');

  // A newcomer can still get in line, behind everyone
  assert.equal((await call('POST', `/events/${id}/waitlist`, newcomer)).status, 200);
  assert.equal((await getEvent(id, newcomer)).waitlistPosition, 3);
  assert.equal((await getEvent(id, newcomer)).heldCount, 1);
  assert.equal((await getEvent(id, a)).goingCount, 0);
});

test('claiming the spot makes you going, removes you from the line, and clears the unread card', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  await call('DELETE', `/events/${id}/rsvp`, goer);

  const claimed = await call('POST', `/events/${id}/waitlist/claim`, a);
  assert.equal(claimed.status, 200);
  assert.equal(claimed.body.event.isGoing, true);
  assert.equal(claimed.body.event.waitlistPosition, null);
  assert.equal(claimed.body.event.heldCount, 0);
  assert.equal(claimed.body.event.goingCount, 1);

  const claimedCard = (await inbox(a)).notifications[0];
  assert.equal((await inbox(a)).unreadCount, 0);
  assert.equal(claimedCard.offerExpiresAt, null);
  assert.equal(claimedCard.data.claimed, true);
  assert.match(claimedCard.body, /You claimed this spot/);
  assert.equal((await getEvent(id, b)).waitlistPosition, 1);
  assert.equal((await getEvent(id, b)).waitlistOfferExpiresAt, null); // the event is full again
  assert.equal((await call('POST', `/events/${id}/waitlist/claim`, a)).body.code, 'offer-gone'); // can't claim twice
});

test('RSVPing while you hold the offer counts as claiming it', real, async () => {
  const [host, goer, a] = await Promise.all(Array.from({ length: 3 }, newUser));
  const id = await fullEvent(host, goer, [a]);
  await call('DELETE', `/events/${id}/rsvp`, goer);
  const rsvp = await call('POST', `/events/${id}/rsvp`, a);
  assert.equal(rsvp.body.event.isGoing, true);
  assert.equal(rsvp.body.event.heldCount, 0);
});

test('passing sends the spot straight to the next person', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  await call('DELETE', `/events/${id}/rsvp`, goer);

  await call('DELETE', `/events/${id}/waitlist`, a);

  assert.ok((await getEvent(id, b)).waitlistOfferExpiresAt);
  assert.deepEqual(await typesFor(b), ['waitlist_offer']);
  assert.deepEqual(await typesFor(a), []); // no dead card left behind
  assert.equal((await inbox(a)).unreadCount, 0);
  assert.equal((await getEvent(id, a)).waitlistPosition, null);
});

test('an expired offer moves on when the scheduler runs: they are told and the next person gets the spot', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  await call('DELETE', `/events/${id}/rsvp`, goer);
  await expireOffer(id, a);

  await scheduler.tick();

  assert.equal((await getEvent(id, a)).waitlistPosition, null);
  assert.deepEqual(await typesFor(a), ['waitlist_expired']); // replaces the offer card
  assert.ok((await getEvent(id, b)).waitlistOfferExpiresAt);
  assert.deepEqual(await typesFor(b), ['waitlist_offer']);
});

test('an expired offer cannot be claimed, even before the scheduler has run, and the refusal still moves the line on', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  await call('DELETE', `/events/${id}/rsvp`, goer);
  await expireOffer(id, a);

  // Between expiring and the sweep they don't show as holding anything
  const stale = await getEvent(id, a);
  assert.equal(stale.waitlistOfferExpiresAt, null);
  assert.equal(stale.waitlistPosition, null);
  assert.equal(stale.heldCount, 0);

  const claim = await call('POST', `/events/${id}/waitlist/claim`, a);
  assert.equal(claim.status, 409);
  assert.equal(claim.body.code, 'offer-gone');
  assert.equal((await getEvent(id, a)).goingCount, 0);

  assert.ok((await getEvent(id, b)).waitlistOfferExpiresAt, 'the refused request should still have passed the spot on');
  assert.ok((await typesFor(a)).includes('waitlist_expired'));
});

test('after their offer expires someone can rejoin at the back and gets a fresh offer', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  await call('DELETE', `/events/${id}/rsvp`, goer);
  await expireOffer(id, a);
  await scheduler.tick();

  await call('POST', `/events/${id}/waitlist`, a);
  assert.equal((await getEvent(id, a)).waitlistPosition, 2);

  await call('DELETE', `/events/${id}/waitlist`, b); // b passes, so a is offered again
  assert.ok((await getEvent(id, a)).waitlistOfferExpiresAt);
  const offers = (await inbox(a)).notifications.filter((n) => n.type === 'waitlist_offer');
  assert.equal(offers.length, 1);
  assert.equal(offers[0].read, false);
  assert.ok(offers[0].offerExpiresAt);
  assert.equal(offers[0].data.claimed, undefined);
});

test('the offer is cut short by the RSVP deadline', real, async () => {
  const [host, goer, a] = await Promise.all(Array.from({ length: 3 }, newUser));
  const deadline = new Date(Date.now() + 5 * 60 * 1000);
  const id = await fullEvent(host, goer, [a], { rsvpDeadline: deadline });
  await call('DELETE', `/events/${id}/rsvp`, goer);
  assert.equal(new Date((await getEvent(id, a)).waitlistOfferExpiresAt).getTime(), deadline.getTime());
});

test('when RSVPs close, the people still waiting are told and removed', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  await db.query(`UPDATE events SET rsvp_deadline = now() - interval '1 second' WHERE id = $1`, [id]);

  await scheduler.tick();
  await scheduler.tick(); // and only told once

  assert.deepEqual(await typesFor(a), ['waitlist_closed']);
  assert.deepEqual(await typesFor(b), ['waitlist_closed']);
  assert.equal((await getEvent(id, a)).waitlistCount, 0);
});

test('running the scheduler repeatedly changes nothing and notifies nobody twice', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  await call('DELETE', `/events/${id}/rsvp`, goer);
  const before = (await getEvent(id, a)).waitlistOfferExpiresAt;

  await scheduler.tick();
  await scheduler.tick();

  assert.equal((await getEvent(id, a)).waitlistOfferExpiresAt, before);
  assert.deepEqual(await typesFor(a), ['waitlist_offer']);
  assert.deepEqual(await typesFor(b), []);
});

// ---- the host changing things ----

test('raising capacity offers one spot per opening, in order', real, async () => {
  const [host, goer, a, b, c] = await Promise.all(Array.from({ length: 5 }, newUser));
  const id = await fullEvent(host, goer, [a, b, c]);
  const current = await getEvent(id, host);

  const res = await call('PATCH', `/events/${id}`, host, editBody(current, { capacity: 3 }));
  assert.equal(res.status, 200);

  assert.ok((await getEvent(id, a)).waitlistOfferExpiresAt);
  assert.ok((await getEvent(id, b)).waitlistOfferExpiresAt);
  assert.equal((await getEvent(id, c)).waitlistOfferExpiresAt, null);
  assert.equal((await getEvent(id, c)).heldCount, 2);
});

test('removing the capacity offers everyone in line a spot', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  const current = await getEvent(id, host);
  assert.equal((await call('PATCH', `/events/${id}`, host, editBody(current, { capacity: null }))).status, 200);
  assert.ok((await getEvent(id, a)).waitlistOfferExpiresAt);
  assert.ok((await getEvent(id, b)).waitlistOfferExpiresAt);
});

test('capacity cannot drop below the spots taken or reserved', real, async () => {
  const [host, g1, g2, a] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await newEvent(host, { capacity: 2 });
  await call('POST', `/events/${id}/rsvp`, g1);
  await call('POST', `/events/${id}/rsvp`, g2);
  await call('POST', `/events/${id}/waitlist`, a);
  await call('DELETE', `/events/${id}/rsvp`, g2); // 1 going, 1 reserved for a

  const current = await getEvent(id, host);
  const res = await call('PATCH', `/events/${id}`, host, editBody(current, { capacity: 1 }));
  assert.equal(res.status, 400);
  assert.match(res.body.fields.capacity, /2 spots are taken or reserved/);
});

test('a host edit tells people going and people in line, but not the host', real, async () => {
  const [host, goer, a] = await Promise.all(Array.from({ length: 3 }, newUser));
  const id = await fullEvent(host, goer, [a]);
  const current = await getEvent(id, host);

  const res = await call('PATCH', `/events/${id}`, host, editBody(current, { locationName: 'War Memorial Chapel' }));
  assert.equal(res.body.notifiedCount, 2);

  const [card] = (await inbox(goer)).notifications;
  assert.equal(card.type, 'event_updated');
  assert.equal(card.body, 'The host updated the location.');
  assert.equal(card.eventId, id);
  assert.equal(card.actor.id, host.id);
  assert.deepEqual(await typesFor(a), ['event_updated']);
  assert.deepEqual(await typesFor(host), []);
});

test('cancelling tells everyone, clears the line, and a stale claim is refused', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await newEvent(host, { capacity: 2 });
  await call('POST', `/events/${id}/rsvp`, goer);
  const other = await newUser();
  await call('POST', `/events/${id}/rsvp`, other);
  await call('POST', `/events/${id}/waitlist`, a);
  await call('POST', `/events/${id}/waitlist`, b);
  await call('DELETE', `/events/${id}/rsvp`, other); // a now holds an offer

  const res = await call('DELETE', `/events/${id}`, host);
  assert.equal(res.body.notifiedCount, 3);

  assert.equal((await inbox(goer)).notifications[0].type, 'event_cancelled');
  assert.equal((await inbox(a)).notifications[0].type, 'event_cancelled');
  assert.deepEqual(await typesFor(a), ['event_cancelled']); // the dead offer card is gone
  assert.equal((await inbox(b)).notifications[0].type, 'event_cancelled');
  assert.equal((await call('POST', `/events/${id}/waitlist/claim`, a)).body.code, 'offer-gone');
  assert.equal((await getEvent(id, a)).waitlistCount, 0);
});

test('declining an invite removes you from the line, and the scheduler passes on any reserved spot', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await newEvent(host, { visibility: 'invite_only' });
  for (const u of [goer, a, b]) await db.query('INSERT INTO event_invites (event_id, user_id) VALUES ($1, $2)', [id, u.id]);
  await call('POST', `/events/${id}/rsvp`, goer);
  await call('POST', `/events/${id}/waitlist`, a);
  await call('POST', `/events/${id}/waitlist`, b);
  await call('DELETE', `/events/${id}/rsvp`, goer); // a holds an offer

  assert.equal((await call('POST', `/events/${id}/invite/decline`, a)).status, 200);
  await scheduler.tick();
  assert.ok((await getEvent(id, b)).waitlistOfferExpiresAt);
});

// ---- races (the reason for the row lock) ----

test('many people grabbing the last spot: exactly one gets it, the rest are refused', real, async () => {
  const host = await newUser();
  const people = await Promise.all(Array.from({ length: 10 }, newUser));
  // Several rounds, because one round can pass by luck of timing even with the row lock removed
  for (let round = 0; round < 8; round += 1) {
    const id = await newEvent(host, { capacity: 1 });
    const results = await Promise.all(people.map((p) => call('POST', `/events/${id}/rsvp`, p)));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 9);
    assert.equal((await getEvent(id, host)).goingCount, 1);
  }
});

test('a burst of successful RSVPs, more than the connection pool holds, all finish', { ...real, timeout: 20000 }, async () => {
  const host = await newUser();
  const people = await Promise.all(Array.from({ length: 25 }, newUser));
  const id = await newEvent(host, { capacity: 100 });
  const results = await Promise.all(people.map((p) => call('POST', `/events/${id}/rsvp`, p)));
  assert.ok(results.every((r) => r.status === 200));
  assert.equal((await getEvent(id, host)).goingCount, 25);
});

test('a claim racing a newcomer RSVP: the claimer wins and the event never overfills', real, async () => {
  const [host, goer, a] = await Promise.all(Array.from({ length: 3 }, newUser));
  const others = await Promise.all(Array.from({ length: 6 }, newUser));
  const id = await fullEvent(host, goer, [a]);
  await call('DELETE', `/events/${id}/rsvp`, goer);

  const [claim, ...rest] = await Promise.all([
    call('POST', `/events/${id}/waitlist/claim`, a),
    ...others.map((p) => call('POST', `/events/${id}/rsvp`, p)),
  ]);
  assert.equal(claim.status, 200);
  assert.ok(rest.every((r) => r.status === 409));
  assert.equal((await getEvent(id, host)).goingCount, 1);
});

test('a burst of people joining the line get distinct numbers with no gaps', real, async () => {
  const [host, goer] = await Promise.all(Array.from({ length: 2 }, newUser));
  const people = await Promise.all(Array.from({ length: 8 }, newUser));
  const id = await fullEvent(host, goer);
  await Promise.all(people.map((p) => call('POST', `/events/${id}/waitlist`, p)));
  const numbers = (await Promise.all(people.map(async (p) => (await getEvent(id, p)).waitlistPosition))).sort((x, y) => x - y);
  assert.deepEqual(numbers, [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('double-tapping claim only uses the spot once', real, async () => {
  const [host, goer, a, b] = await Promise.all(Array.from({ length: 4 }, newUser));
  const id = await fullEvent(host, goer, [a, b]);
  await call('DELETE', `/events/${id}/rsvp`, goer);
  const results = await Promise.all([1, 2, 3].map(() => call('POST', `/events/${id}/waitlist/claim`, a)));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal((await getEvent(id, b)).goingCount, 1);
  assert.equal((await getEvent(id, b)).waitlistOfferExpiresAt, null);
});

// ---- reminders ----

test('a reminder goes out once, within the hour before the start, to people going', real, async () => {
  const [host, goer, a] = await Promise.all(Array.from({ length: 3 }, newUser));
  const id = await newEvent(host, { capacity: 5, startsInMs: 30 * 60 * 1000 });
  await call('POST', `/events/${id}/rsvp`, goer);
  await db.query(`UPDATE event_rsvps SET created_at = now() - interval '1 day' WHERE event_id = $1`, [id]);

  await scheduler.tick();
  await scheduler.tick();

  const cards = (await inbox(goer)).notifications;
  assert.deepEqual(cards.map((n) => n.type), ['event_reminder']);
  assert.equal(cards[0].category, 'reminders');
  assert.match(cards[0].body, /^Starts at \d+:\d\d (AM|PM) at Drillfield\.$/);
  assert.deepEqual(await typesFor(a), []);
});

test('no reminder for someone who RSVPed inside the hour, a far-off event, or a cancelled one', real, async () => {
  const [host, late, early] = await Promise.all(Array.from({ length: 3 }, newUser));
  const soon = await newEvent(host, { capacity: 5, startsInMs: 30 * 60 * 1000 });
  await call('POST', `/events/${soon}/rsvp`, late); // joined 30 minutes before it starts

  const farOff = await newEvent(host, { capacity: 5, startsInMs: 5 * HOUR });
  await call('POST', `/events/${farOff}/rsvp`, early);

  const cancelled = await newEvent(host, { capacity: 5, startsInMs: 30 * 60 * 1000 });
  await call('POST', `/events/${cancelled}/rsvp`, early);
  await db.query(`UPDATE event_rsvps SET created_at = now() - interval '1 day' WHERE event_id = $1`, [cancelled]);
  await call('DELETE', `/events/${cancelled}`, host);

  await scheduler.tick();

  assert.deepEqual(await typesFor(late), []);
  assert.deepEqual(await typesFor(early), ['event_cancelled']);
});

test('the host is reminded an hour before, even with nobody signed up, in their own words', real, async () => {
  const [host, goer] = await Promise.all(Array.from({ length: 2 }, newUser));
  const id = await newEvent(host, { capacity: 5, startsInMs: 59.5 * 60 * 1000 });
  await db.query(`UPDATE events SET created_at = now() - interval '1 day' WHERE id = $1`, [id]);

  await scheduler.tick();
  await scheduler.tick();

  const cards = (await inbox(host)).notifications;
  assert.deepEqual(cards.map((n) => n.type), ['event_reminder']);
  assert.equal(cards[0].title, 'Spikeball');
  assert.equal(cards[0].body, 'An event you are hosting begins in 1 hour.');
  assert.equal(cards[0].eventId, id);

  // Someone going to the same event still gets the regular wording, and the host isn't reminded twice
  await db.query(`INSERT INTO event_rsvps (event_id, user_id, created_at) VALUES ($1, $2, now() - interval '1 day')`, [id, goer.id]);
  await scheduler.tick();
  assert.match((await inbox(goer)).notifications[0].body, /^Starts at /);
  assert.equal((await inbox(host)).notifications.length, 1);
});

test('a host reminder tells the truth about the time left', real, async () => {
  const host = await newUser();
  const id = await newEvent(host, { capacity: 5, startsInMs: 30 * 60 * 1000 }); // e.g. the host moved the start closer
  await db.query(`UPDATE events SET created_at = now() - interval '1 day' WHERE id = $1`, [id]);

  await scheduler.tick();

  assert.match((await inbox(host)).notifications[0].body, /^An event you are hosting begins in (29|30) minutes\.$/);
});

test('no host reminder if they created it inside the hour, cancelled it, or muted reminders', real, async () => {
  const [justMade, cancelledBy, muted] = await Promise.all(Array.from({ length: 3 }, newUser));
  await newEvent(justMade, { capacity: 5, startsInMs: 30 * 60 * 1000 });

  const cancelled = await newEvent(cancelledBy, { capacity: 5, startsInMs: 30 * 60 * 1000 });
  await db.query(`UPDATE events SET created_at = now() - interval '1 day' WHERE id = $1`, [cancelled]);
  await call('DELETE', `/events/${cancelled}`, cancelledBy);

  const mutedEvent = await newEvent(muted, { capacity: 5, startsInMs: 30 * 60 * 1000 });
  await db.query(`UPDATE events SET created_at = now() - interval '1 day' WHERE id = $1`, [mutedEvent]);
  await call('PUT', '/notifications/preferences', muted, { muted: ['reminders'] });

  await scheduler.tick();

  assert.deepEqual(await typesFor(justMade), []);
  assert.deepEqual(await typesFor(cancelledBy), []);
  assert.deepEqual(await typesFor(muted), []);
});

test('reminders follow the host: 1 day before says the day, and the host gets their own wording', real, async () => {
  const [host, goer] = await Promise.all(Array.from({ length: 2 }, newUser));
  const id = await newEvent(host, { capacity: 5, startsInMs: 23.5 * HOUR, reminders: '1d' });
  await call('POST', `/events/${id}/rsvp`, goer);
  await madeLongAgo(id);

  await scheduler.tick();
  await scheduler.tick();

  const cards = (await inbox(goer)).notifications;
  assert.deepEqual(cards.map((n) => n.type), ['event_reminder']);
  assert.match(cards[0].body, /^Starts (today|tomorrow) at \d+:\d\d (AM|PM) at Drillfield\.$/);
  assert.equal((await inbox(host)).notifications[0].body, 'An event you are hosting begins in 1 day.');
});

test('"both" sends a day-before and an hour-before reminder; each choice sends only its own', real, async () => {
  const [host, goer] = await Promise.all(Array.from({ length: 2 }, newUser));
  const both = await newEvent(host, { capacity: 5, startsInMs: 23.5 * HOUR, reminders: 'both' });
  const hourOnly = await newEvent(host, { capacity: 5, startsInMs: 23.5 * HOUR, reminders: '1h' });
  const dayOnly = await newEvent(host, { capacity: 5, startsInMs: 30 * 60 * 1000, reminders: '1d' });
  for (const id of [both, hourOnly, dayOnly]) {
    await call('POST', `/events/${id}/rsvp`, goer);
    await madeLongAgo(id);
  }

  await scheduler.tick();
  let bodies = (await inbox(goer)).notifications.map((n) => `${n.eventId === both ? 'both' : n.eventId === hourOnly ? 'hourOnly' : 'dayOnly'}: ${n.body}`);
  assert.deepEqual(bodies.map((b) => b.split(':')[0]), ['both']); // a day before: only "both" (dayOnly is too close now)

  // A day later, the same event is 30 minutes away: now the hour-before one arrives too
  await db.query(`UPDATE events SET starts_at = now() + interval '30 minutes', ends_at = now() + interval '150 minutes' WHERE id = $1`, [both]);
  await scheduler.tick();
  const cards = (await inbox(goer)).notifications.filter((n) => n.eventId === both);
  assert.equal(cards.length, 2);
  assert.ok(cards.some((n) => /^Starts at /.test(n.body)));
  assert.ok(cards.some((n) => /^Starts (today|tomorrow) at /.test(n.body)));
  bodies = (await inbox(goer)).notifications.filter((n) => n.eventId !== both);
  assert.deepEqual(bodies, []); // "1h" at 23.5 hours and "1d" at 30 minutes: nothing (yet)
});

// ---- the host's waitlist choice ----

test('with the waitlist off, a full event is just full', real, async () => {
  const [host, goer, a] = await Promise.all(Array.from({ length: 3 }, newUser));
  const id = await newEvent(host, { waitlistEnabled: false });
  await call('POST', `/events/${id}/rsvp`, goer);

  const joined = await call('POST', `/events/${id}/waitlist`, a);
  assert.equal(joined.status, 409);
  assert.equal(joined.body.code, 'no-waitlist');
  const event = await getEvent(id, a);
  assert.equal(event.waitlistEnabled, false);
  assert.equal(event.waitlistCount, 0);
});

test('turning the waitlist off tells the people waiting, keeps a reserved spot, and notifies nobody else', real, async () => {
  const [host, goer, a, b, c] = await Promise.all(Array.from({ length: 5 }, newUser));
  const id = await fullEvent(host, goer, [a, b, c]);
  await call('DELETE', `/events/${id}/rsvp`, goer); // a now holds the spot

  const edit = await call('PATCH', `/events/${id}`, host, editBody(await getEvent(id, host), { waitlistEnabled: false }));
  assert.equal(edit.status, 200);
  assert.deepEqual(edit.body.changes, []);
  assert.equal(edit.body.event.waitlistEnabled, false);

  for (const person of [b, c]) {
    const cards = (await inbox(person)).notifications;
    assert.deepEqual(cards.map((n) => n.type), ['waitlist_closed']);
    assert.equal(cards[0].body, 'The host turned off the waitlist for this rally.');
  }
  assert.deepEqual(await typesFor(a), ['waitlist_offer']); // no "event updated" for a settings change
  assert.equal((await call('POST', `/events/${id}/waitlist/claim`, a)).status, 200);
  assert.equal((await getEvent(id, host)).waitlistCount, 0);
});

test('Create Event saves the waitlist and reminder choices, and rejects bad ones', real, async () => {
  const host = await newUser();
  const startsAt = new Date(Date.now() + 2 * 24 * HOUR);
  const body = (extra) => ({
    id: crypto.randomUUID(),
    title: 'Spikeball',
    category: 'sports',
    startsAt: startsAt.toISOString(),
    endsAt: new Date(startsAt.getTime() + 2 * HOUR).toISOString(),
    locationName: 'Drillfield',
    latitude: 37.2284,
    longitude: -80.4234,
    capacity: 5,
    visibility: 'public',
    ...extra,
  });

  const made = await call('POST', '/events', host, body({ waitlistEnabled: false, reminders: 'both' }));
  assert.equal(made.status, 201);
  const event = await getEvent(made.body.event.id, host);
  assert.equal(event.waitlistEnabled, false);
  assert.equal(event.reminders, 'both');

  const defaults = await call('POST', '/events', host, body({}));
  assert.equal((await getEvent(defaults.body.event.id, host)).waitlistEnabled, true);
  assert.equal((await getEvent(defaults.body.event.id, host)).reminders, '1h');

  const bad = await call('POST', '/events', host, body({ waitlistEnabled: 'yes', reminders: 'weekly' }));
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields.waitlistEnabled && bad.body.fields.reminders);
});

// ---- the inbox ----

test('read, read-all, dismiss, and unread counts only touch your own notifications', real, async () => {
  const [a, b] = await Promise.all(Array.from({ length: 2 }, newUser));
  for (const body of ['one', 'two', 'three']) {
    await notify.createNotification(a.id, { type: 'event_updated', title: 'Spikeball', body });
  }
  await notify.createNotification(b.id, { type: 'event_updated', title: 'Spikeball', body: 'for b' });

  const cards = (await inbox(a)).notifications;
  assert.deepEqual(cards.map((n) => n.category), ['events', 'events', 'events']);
  assert.equal((await call('GET', '/notifications/unread-count', a)).body.unreadCount, 3);

  assert.equal((await call('POST', `/notifications/${cards[0].id}/read`, b)).status, 404);
  assert.equal((await call('DELETE', `/notifications/${cards[0].id}`, b)).status, 404);

  assert.equal((await call('POST', `/notifications/${cards[0].id}/read`, a)).body.unreadCount, 2);
  assert.equal((await call('DELETE', `/notifications/${cards[1].id}`, a)).body.unreadCount, 1);
  assert.equal((await call('POST', '/notifications/read-all', a)).body.unreadCount, 0);
  assert.equal((await inbox(b)).unreadCount, 1);
  assert.equal((await call('POST', '/notifications/not-a-uuid/read', a)).status, 404);
  assert.equal((await call('GET', '/notifications')).status, 401);
});

test('a group key keeps one card, and a repeat send updates it and marks it unread', real, async () => {
  const a = await newUser();
  const send = (body) => notify.createNotification(a.id, { type: 'event_updated', title: 'Spikeball', body, groupKey: 'event:1' });
  await send('one');
  await send('two');

  let cards = (await inbox(a)).notifications;
  assert.equal(cards.length, 1);
  assert.equal(cards[0].body, 'two');

  await call('POST', '/notifications/read-all', a);
  await send('three');
  cards = (await inbox(a)).notifications;
  assert.equal(cards.length, 1);
  assert.equal(cards[0].body, 'three');
  assert.equal(cards[0].read, false);
});

test('DMs, group chats, and friend requests stay out of the notification center', real, async () => {
  const a = await newUser();
  for (const type of ['direct_message', 'group_message', 'friend_request']) {
    await assert.rejects(notify.createNotification(a.id, { type, title: 'Maya' }), /Unknown notification type/);
  }
  for (const setting of ['messages', 'friend_requests']) {
    assert.equal((await call('PUT', '/notifications/preferences', a, { muted: [setting] })).status, 400);
  }
  assert.deepEqual(await typesFor(a), []);
});

test('muted settings stop those notifications, but offers and cancellations always arrive', real, async () => {
  const [host, goer, a] = await Promise.all(Array.from({ length: 3 }, newUser));
  assert.equal((await call('PUT', '/notifications/preferences', a, { muted: ['event_updates', 'reminders'] })).status, 200);
  assert.deepEqual((await call('GET', '/notifications/preferences', a)).body.muted, ['event_updates', 'reminders']);
  assert.equal((await call('PUT', '/notifications/preferences', a, { muted: ['waitlist'] })).status, 400);
  assert.equal((await call('PUT', '/notifications/preferences', a, { muted: 'reminders' })).status, 400);

  assert.equal(await notify.createNotification(a.id, { type: 'event_reminder', title: 'Spikeball' }), false);

  const id = await fullEvent(host, goer, [a]);
  const current = await getEvent(id, host);
  await call('PATCH', `/events/${id}`, host, editBody(current, { locationName: 'Somewhere else' }));
  assert.deepEqual(await typesFor(a), []);

  await call('DELETE', `/events/${id}/rsvp`, goer);
  assert.deepEqual(await typesFor(a), ['waitlist_offer']);

  await call('DELETE', `/events/${id}`, host);
  assert.deepEqual(await typesFor(a), ['event_cancelled']);
});

test('an unknown notification type is a loud mistake, not a silent drop', real, async () => {
  const a = await newUser();
  await assert.rejects(notify.createNotification(a.id, { type: 'typo', title: 'x' }), /Unknown notification type/);
});

test('a notification failure inside a transaction rolls back the change with it', real, async () => {
  const a = await newUser();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await assert.rejects(notify.notifyUsers([a.id, '00000000-0000-0000-0000-000000000000'], { type: 'event_updated', title: 'Spikeball' }, client));
    await client.query('ROLLBACK');
  } finally {
    client.release();
  }
  assert.deepEqual(await typesFor(a), []);
});

// A valid PATCH /events/:id body from an event the API returned, with some fields changed
function editBody(event, changes) {
  return {
    title: event.title,
    description: event.description,
    category: event.category,
    tags: event.tags,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    locationName: event.locationName,
    locationDetails: event.locationDetails,
    latitude: event.latitude,
    longitude: event.longitude,
    capacity: event.capacity,
    ...changes,
  };
}
