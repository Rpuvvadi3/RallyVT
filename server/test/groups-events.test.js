// Group events API (/groups/:id/events) against REAL PostgreSQL. Skipped unless TEST_DATABASE_URL points at a local database.
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node --test test/groups-events.test.js
const H = require('./harness');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = require('../src/app');
const { uid, newUser } = H;
const real = { skip: !H.REAL && 'needs TEST_DATABASE_URL (real PostgreSQL)' };

let server, base;
test.before(async () => {
  await H.lock();
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server.close();
  await H.reset();
  await H.close();
});
test.beforeEach(() => H.reset());

async function call(method, url, user, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${user.token}` } : {}) },
    body: body === undefined || method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const q = (sql, p) => H.db.query(sql, p);
const hours = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

// A public event made through the real Create Event API (POST /events)
async function createPublicEvent(host, over = {}) {
  const r = await call('POST', '/events', host, {
    id: uid(), title: 'Pickup game', category: 'sports', startsAt: hours(48), locationName: 'Drillfield',
    latitude: 37.2284, longitude: -80.4234, visibility: 'public', ...over,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.event.id;
}
// Private / past / cancelled events straight into the real tables (the API refuses to create past events)
async function insertEvent(host, { title = 'Private scrimmage', visibility = 'invite_only', invitees = [], startsH = 48, status = 'active' } = {}) {
  const id = uid();
  await q(
    `INSERT INTO events (id, host_id, title, starts_at, ends_at, location_name, latitude, longitude, visibility, status)
     VALUES ($1,$2,$3, now() + ($4 || ' hours')::interval, now() + ($4 || ' hours')::interval + interval '1 hour', 'Drillfield', 37.2284, -80.4234, $5, $6)`,
    [id, host.id, title, String(startsH), visibility, status]
  );
  for (const u of invitees) await q('INSERT INTO event_invites (event_id, user_id) VALUES ($1,$2)', [id, u.id]);
  return id;
}
const makeGroup = async (owner, over = {}) => (await call('POST', '/groups', owner, { name: `Team ${uid().slice(0, 8)}`, type: 'intramural', ...over })).body.group.id;
const join = (gid, u) => call('POST', `/groups/${gid}/join`, u);
const link = (gid, u, eventId) => call('POST', `/groups/${gid}/events`, u, { eventId });
const list = (gid, u, qs = '') => call('GET', `/groups/${gid}/events${qs}`, u);
const unlink = (gid, u, eventId) => call('DELETE', `/groups/${gid}/events/${eventId}`, u);
const ids = (r) => r.body.events.map((e) => e.id);
const linkRows = async (gid) => (await q('SELECT count(*)::int AS n FROM group_events WHERE group_id = $1', [gid])).rows[0].n;

test('login required', real, async () => {
  for (const [m, u] of [['GET', `/groups/${uid()}/events`], ['POST', `/groups/${uid()}/events`], ['DELETE', `/groups/${uid()}/events/${uid()}`]]) {
    assert.equal((await call(m, u, null, {})).status, 401, `${m} ${u}`);
  }
});

test('owner links an event made with Create Event; members see it; the event is unchanged', real, async () => {
  const owner = await newUser(); const member = await newUser(); const outsider = await newUser();
  const gid = await makeGroup(owner);
  await join(gid, member);
  const eid = await createPublicEvent(owner, { title: 'Intramural opener' });
  const before = (await call('GET', `/events/${eid}`, owner)).body.event;

  const r = await link(gid, owner, eid);
  assert.equal(r.status, 201);
  assert.equal(r.body.event.id, eid);
  assert.ok(r.body.linkedAt);

  const asMember = await list(gid, member);
  assert.deepEqual([asMember.status, ids(asMember), asMember.body.canManage], [200, [eid], false]);
  const e = asMember.body.events[0];
  assert.equal(e.title, 'Intramural opener');
  assert.equal(e.host.id, owner.id);
  assert.equal(e.linkedBy, owner.id);
  assert.ok(e.linkedAt && e.startsAt && 'goingCount' in e && 'isGoing' in e, 'same shape as GET /events plus link info');
  assert.equal((await list(gid, owner)).body.canManage, true);
  // the event itself is exactly as before
  assert.deepEqual((await call('GET', `/events/${eid}`, owner)).body.event, before);
  // non-members cannot read the group's events
  const out = await list(gid, outsider);
  assert.deepEqual([out.status, out.body.code], [403, 'not-a-member']);
});

test('intramural team: games, practices and meetups, upcoming vs past, ordered by start', real, async () => {
  const owner = await newUser(); const member = await newUser();
  const gid = await makeGroup(owner, { name: 'Hokies Soccer', type: 'intramural' });
  await join(gid, member);
  const practice = await createPublicEvent(owner, { title: 'Practice', category: 'sports', startsAt: hours(72) });
  const game = await createPublicEvent(owner, { title: 'Game 1', category: 'sports', startsAt: hours(30) });
  const meetup = await createPublicEvent(owner, { title: 'Team dinner', category: 'food', startsAt: hours(100) });
  const old = await insertEvent(owner, { title: 'Last week game', visibility: 'public', startsH: -170 });
  for (const e of [practice, game, meetup, old]) assert.equal((await link(gid, owner, e)).status, 201, e);
  assert.deepEqual(ids(await list(gid, member)), [game, practice, meetup]); // upcoming, soonest first (default)
  assert.deepEqual(ids(await list(gid, member, '?when=upcoming')), [game, practice, meetup]);
  assert.deepEqual(ids(await list(gid, member, '?when=past')), [old]);
  assert.deepEqual(ids(await list(gid, member, '?when=all')), [old, game, practice, meetup]);
  assert.equal((await list(gid, member, '?when=nonsense')).status, 400);
  // clubs and community groups work the same way
  for (const type of ['club', 'other']) {
    const g = await makeGroup(owner, { type });
    const ev = await createPublicEvent(owner, { title: `${type} event` });
    assert.equal((await link(g, owner, ev)).status, 201, type);
  }
});

test('permissions: owner/admin manage, ordinary members and outsiders cannot', real, async () => {
  const owner = await newUser(); const admin = await newUser(); const member = await newUser(); const outsider = await newUser();
  const gid = await makeGroup(owner);
  await join(gid, admin); await join(gid, member);
  await H.setRole(gid, admin.id, 'admin');
  const own = await createPublicEvent(owner, { title: 'Owner event' });
  const adm = await createPublicEvent(admin, { title: 'Admin event' });
  const mem = await createPublicEvent(member, { title: 'Member event' });

  assert.equal((await link(gid, admin, adm)).status, 201); // admins can link their own events
  let r = await link(gid, member, mem);                     // a member hosting a public event still can't link it
  assert.deepEqual([r.status, r.body.code], [403, 'not-a-manager']);
  r = await link(gid, outsider, await createPublicEvent(outsider));
  assert.deepEqual([r.status, r.body.code], [403, 'not-a-member']);
  assert.equal((await link(gid, owner, own)).status, 201);

  r = await unlink(gid, member, own);
  assert.deepEqual([r.status, r.body.code], [403, 'not-a-manager']);
  r = await unlink(gid, outsider, own);
  assert.deepEqual([r.status, r.body.code], [403, 'not-a-member']);
  assert.equal(await linkRows(gid), 2, 'nothing changed');
  assert.equal((await unlink(gid, admin, own)).status, 200); // a manager may remove any group event, not just their own
  assert.deepEqual(ids(await list(gid, member)), [adm]);
});

test('you can only link events you host (the Events API\'s own rule), and strangers\' private events stay hidden', real, async () => {
  const owner = await newUser(); const other = await newUser(); const stranger = await newUser();
  const gid = await makeGroup(owner);
  const theirs = await createPublicEvent(other, { title: 'Someone else\'s public event' });
  let r = await link(gid, owner, theirs); // visible but not hosted by the caller
  assert.deepEqual([r.status, r.body.code], [403, 'not-event-host']);
  const secret = await insertEvent(stranger, { title: 'Secret', invitees: [other] });
  r = await link(gid, owner, secret); // not even visible to the caller: indistinguishable from a missing event
  assert.equal(r.status, 404);
  assert.ok(!JSON.stringify(r.body).includes('Secret'));
  assert.equal(await linkRows(gid), 0);
});

test('private (invite-only) group events: never public, never shown to members who are not invited', real, async () => {
  const owner = await newUser(); const invited = await newUser(); const uninvited = await newUser(); const outsider = await newUser();
  const gid = await makeGroup(owner);
  await join(gid, invited); await join(gid, uninvited);
  const eid = await insertEvent(owner, { title: 'Starters only', invitees: [invited] });
  assert.equal((await link(gid, owner, eid)).status, 201);

  assert.deepEqual(ids(await list(gid, owner)), [eid]);     // host
  assert.deepEqual(ids(await list(gid, invited)), [eid]);   // invited
  const hidden = await list(gid, uninvited);                // member, not invited
  assert.deepEqual([hidden.status, ids(hidden)], [200, []]);
  assert.ok(!JSON.stringify(hidden.body).includes('Starters only'));
  // the event itself is still private everywhere else
  assert.equal((await call('GET', `/events/${eid}`, uninvited)).status, 404);
  assert.equal((await call('GET', `/events/${eid}`, outsider)).status, 404);
  assert.ok(!(await call('GET', '/events', outsider)).body.events.some((e) => e.id === eid));
  assert.equal((await q('SELECT visibility FROM events WHERE id = $1', [eid])).rows[0].visibility, 'invite_only');
  // once someone is invited (or RSVPs), they see it in the group too: visibility always follows the Events rules
  await q('INSERT INTO event_invites (event_id, user_id) VALUES ($1,$2)', [eid, uninvited.id]);
  assert.deepEqual(ids(await list(gid, uninvited)), [eid]);
});

test('duplicates: linking twice is harmless; an event belongs to one group; unlink then move', real, async () => {
  const owner = await newUser();
  const g1 = await makeGroup(owner); const g2 = await makeGroup(owner);
  const eid = await createPublicEvent(owner);
  const first = await link(g1, owner, eid);
  const again = await link(g1, owner, eid);
  assert.deepEqual([first.status, again.status, again.body.duplicate, again.body.linkedAt], [201, 200, true, first.body.linkedAt]);
  assert.equal(await linkRows(g1), 1);
  const other = await link(g2, owner, eid);
  assert.deepEqual([other.status, other.body.code], [409, 'event-in-other-group']);
  assert.equal(await linkRows(g2), 0);
  await unlink(g1, owner, eid);
  assert.equal((await link(g2, owner, eid)).status, 201); // free to join another group once unlinked
  // simultaneous links of one event to two groups: exactly one wins
  const e2 = await createPublicEvent(owner);
  const rs = await Promise.all([link(g1, owner, e2), link(g2, owner, e2), link(g1, owner, e2)]);
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.ok(rs.every((r) => [200, 201, 409].includes(r.status)));
  assert.equal((await q('SELECT count(*)::int AS n FROM group_events WHERE event_id = $1', [e2])).rows[0].n, 1);
});

test('missing and malformed things', real, async () => {
  const owner = await newUser(); const member = await newUser();
  const gid = await makeGroup(owner);
  await join(gid, member);
  const eid = await createPublicEvent(owner);
  assert.equal((await list(uid(), owner)).status, 404);
  assert.equal((await link(uid(), owner, eid)).status, 404);
  assert.equal((await unlink(uid(), owner, eid)).status, 404);
  assert.equal((await list('nope', owner)).status, 404);
  assert.equal((await link('nope', owner, eid)).status, 404);
  assert.equal((await link(gid, owner, uid())).status, 404);              // unknown event
  assert.equal((await call('POST', `/groups/${gid}/events`, owner, {})).status, 400);
  assert.equal((await call('POST', `/groups/${gid}/events`, owner, { eventId: 'abc' })).status, 400);
  assert.equal((await call('POST', `/groups/${gid}/events`, owner, { eventId: 42 })).status, 400);
  assert.equal((await call('POST', `/groups/${gid}/events`, owner, '{bad')).status, 400);
  assert.equal((await unlink(gid, owner, eid)).status, 404);              // never linked
  assert.equal((await unlink(gid, owner, 'nope')).status, 404);
  assert.equal(await linkRows(gid), 0);
});

test('unlinking leaves the original event, its RSVPs and its invites intact', real, async () => {
  const owner = await newUser(); const member = await newUser();
  const gid = await makeGroup(owner);
  await join(gid, member);
  const eid = await createPublicEvent(owner, { title: 'Keep me' });
  await link(gid, owner, eid);
  assert.equal((await call('POST', `/events/${eid}/rsvp`, member)).status, 200);
  const before = (await call('GET', `/events/${eid}`, owner)).body.event;
  assert.equal((await unlink(gid, owner, eid)).status, 200);
  assert.deepEqual(ids(await list(gid, member)), []);
  const after = await call('GET', `/events/${eid}`, member);
  assert.equal(after.status, 200);
  assert.equal(after.body.event.title, 'Keep me');
  assert.equal(after.body.event.isGoing, true);
  assert.deepEqual((await call('GET', `/events/${eid}`, owner)).body.event, before);
  assert.equal((await q('SELECT count(*)::int AS n FROM events WHERE id = $1', [eid])).rows[0].n, 1);
});

test('RSVPs, edits and cancelling work on a group event exactly as before', real, async () => {
  const owner = await newUser(); const member = await newUser();
  const gid = await makeGroup(owner);
  await join(gid, member);
  const eid = await createPublicEvent(owner, { title: 'Scrimmage' });
  await link(gid, owner, eid);
  assert.equal((await call('POST', `/events/${eid}/rsvp`, member)).status, 200);
  assert.equal((await list(gid, member)).body.events[0].isGoing, true);
  assert.equal((await call('DELETE', `/events/${eid}/rsvp`, member)).status, 200);
  assert.equal((await call('POST', `/events/${eid}/save`, member)).status, 200);
  const edit = await call('PATCH', `/events/${eid}`, owner, { id: eid, title: 'Scrimmage (moved)', category: 'sports', startsAt: hours(50), locationName: 'Drillfield', latitude: 37.2284, longitude: -80.4234, visibility: 'public' });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  assert.equal((await list(gid, member)).body.events[0].title, 'Scrimmage (moved)');
  // cancelling keeps it in the group list (flagged cancelled until it's over), and a cancelled event can't be newly linked
  assert.equal((await call('DELETE', `/events/${eid}`, owner)).status, 200);
  assert.equal((await list(gid, member)).body.events[0].status, 'cancelled');
  const cancelled = await insertEvent(owner, { visibility: 'public', status: 'cancelled' });
  const r = await link(gid, owner, cancelled);
  assert.deepEqual([r.status, r.body.code], [409, 'cancelled']);
});

test('losing membership or the group removes access; the events survive', real, async () => {
  const owner = await newUser(); const admin = await newUser(); const member = await newUser();
  const gid = await makeGroup(owner);
  await join(gid, admin); await join(gid, member);
  await H.setRole(gid, admin.id, 'admin');
  const eid = await createPublicEvent(owner);
  const adminEvent = await createPublicEvent(admin);
  await link(gid, owner, eid);
  // a member who leaves can no longer read; an admin who leaves can no longer link or unlink
  await call('POST', `/groups/${gid}/leave`, member);
  assert.equal((await list(gid, member)).status, 403);
  await call('POST', `/groups/${gid}/leave`, admin);
  assert.equal((await link(gid, admin, adminEvent)).status, 403);
  assert.equal((await unlink(gid, admin, eid)).status, 403);
  assert.equal(await linkRows(gid), 1);
  // deleting the group (last member leaves) removes the links but never the events
  await call('POST', `/groups/${gid}/leave`, owner);
  assert.equal((await q('SELECT count(*)::int AS n FROM group_events WHERE event_id = $1', [eid])).rows[0].n, 0);
  assert.equal((await call('GET', `/events/${eid}`, owner)).status, 200);
});

test('browse and public-visibility rules are unchanged by linking', real, async () => {
  const owner = await newUser(); const outsider = await newUser();
  const gid = await makeGroup(owner);
  const eid = await createPublicEvent(owner, { title: 'Open to all' });
  await link(gid, owner, eid);
  const browse = await call('GET', '/events', outsider);
  assert.ok(browse.body.events.some((e) => e.id === eid), 'a public group event is still publicly browsable');
  assert.equal((await call('POST', `/events/${eid}/rsvp`, outsider)).status, 200, 'and anyone can still RSVP');
});
