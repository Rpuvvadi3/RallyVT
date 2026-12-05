// Showing repeating events: what the API tells the app about a series, who can see which dates, how cancelled and finished dates
// behave, and the "For You" suggestions. Part 1 needs no database. Part 2 runs against REAL PostgreSQL and is skipped unless
// TEST_DATABASE_URL points at a local database:
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node --test test/series-display.test.js
const H = require('./harness');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const app = require('../src/app');
const R = require('../src/events/recurrence');
const { nextPerSeries } = require('../src/events/series-view');
const { signSession } = require('../src/auth/tokens');
const { uid, newUser } = H;
const real = { skip: !H.REAL && 'needs TEST_DATABASE_URL (real PostgreSQL)' };
const needsTs = { skip: !H.REAL && 'needs TEST_DATABASE_URL (real PostgreSQL)' };

const NY = 'America/New_York';
const DAY = 24 * 3600 * 1000;
const at = (hour, min = 0) => hour * 60 + min;
const clientSeries = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'mobile', 'src', 'lib', 'events', 'series.ts')).href);
const canLoadTs = !!process.features.typescript;

// ---------------------------------------------------------------- Part 1: one date per series (no database) ----------

const ev = (id, seriesId, index, start) => ({ id, seriesId, seriesIndex: index, startsAt: new Date(Date.parse('2026-12-10T00:00:00Z') + start * DAY).toISOString() });

test('nextPerSeries keeps the first date of each series and every ordinary event, in the original order', () => {
  const list = [ev('s1', null, null, 5), ev('a2', 'A', 1, 8), ev('a0', 'A', 0, 1), ev('b1', 'B', 1, 3), ev('b0', 'B', 0, 2), ev('s2', null, null, 1), ev('a1', 'A', 2, 15)];
  assert.deepEqual(nextPerSeries(list).map((e) => e.id), ['s1', 'a0', 'b0', 's2']);
  assert.deepEqual(nextPerSeries([]), []);
  assert.deepEqual(nextPerSeries([ev('x', null, null, 1), ev('y', null, null, 2)]).map((e) => e.id), ['x', 'y']);
});

test('nextPerSeries: the same moment goes to the lower position, then the lower id, whatever the order', () => {
  const a = ev('b', 'S', 2, 1);
  const b = ev('a', 'S', 2, 1);
  const c = ev('z', 'S', 1, 1);
  assert.deepEqual(nextPerSeries([a, b, c]).map((e) => e.id), ['z']);
  assert.deepEqual(nextPerSeries([c, b, a]).map((e) => e.id), ['z']);
  assert.deepEqual(nextPerSeries([a, b]).map((e) => e.id), ['a']);
});

test('nextPerSeries never returns anything it was not given', () => {
  const list = Array.from({ length: 52 }, (_, i) => ev(`d${i}`, 'BIG', i, i + 1));
  const out = nextPerSeries(list);
  assert.equal(out.length, 1);
  assert.ok(list.includes(out[0]));
});

// ---------------------------------------------------------------- Part 2: against the real database ----------

let server, base;
const vtUsers = [];
test.before(async () => {
  await H.lock();
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
async function cleanVt() {
  if (vtUsers.length > 0) await H.db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [vtUsers.splice(0)]);
}
test.after(async () => {
  server.close();
  await cleanVt();
  await H.reset();
  await H.close();
});
test.beforeEach(async () => {
  await cleanVt();
  await H.reset();
});

async function call(method, url, user, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${user.token}` } : {}) },
    body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const q = (sql, p) => H.db.query(sql, p);
async function vtUser() {
  const id = uid();
  const email = `stest-${id.slice(0, 8)}@vt.edu`;
  await q('INSERT INTO users (id, email, is_verified) VALUES ($1, $2, true)', [id, email]);
  vtUsers.push(id);
  return { id, email, token: signSession(id) };
}

const civilAhead = (days) => {
  const w = R.wallClock(Date.now() + days * DAY, NY);
  return { year: w.year, month: w.month, day: w.day };
};
const rule = (over = {}) => {
  const { start, ...rest } = over;
  return { frequency: 'daily', weekdays: [], end: { kind: 'count', count: 5 }, timezone: NY, start: { date: R.formatIsoDate(civilAhead(3)), startMin: at(19), endMin: at(21), ...(start || {}) }, ...rest };
};
function request(over = {}) {
  const { recurrence = rule(), ...rest } = over;
  const parsed = recurrence ? R.parseRecurrence(recurrence) : null;
  const first = parsed && !parsed.error ? R.expandOccurrences(parsed.start, parsed.rule, new Date()).occurrences[0] : null;
  return {
    id: uid(), title: 'Study group', category: 'study', locationName: 'Newman Library', latitude: 37.2288144, longitude: -80.4194466, visibility: 'public',
    startsAt: (first ? first.startsAt : new Date(Date.now() + 3 * DAY)).toISOString(), endsAt: (first ? first.endsAt : new Date(Date.now() + 3 * DAY + 3600000)).toISOString(),
    recurrence, ...rest,
  };
}
const publish = (user, over) => call('POST', '/events', user, request(over));
const list = async (user) => (await call('GET', '/events', user)).body.events;
const of = (events, seriesId) => events.filter((e) => e.seriesId === seriesId).sort((a, b) => a.seriesIndex - b.seriesIndex);
const getEvent = async (user, id) => (await call('GET', `/events/${id}`, user)).body.event;

test('every date says how its series repeats; an ordinary event says nothing', real, async () => {
  const host = await newUser(); const guest = await newUser();
  for (const [frequency, extra] of [['daily', {}], ['weekly', { weekdays: [R.weekdayOf(civilAhead(3))] }], ['monthly', {}]]) {
    const res = await publish(host, { recurrence: rule({ frequency, ...extra, end: { kind: 'count', count: 3 } }) });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    for (const e of res.body.events) {
      const shown = await getEvent(guest, e.id);
      assert.equal(shown.seriesFrequency, frequency, `${frequency}: ${e.series_index}`);
      assert.equal(shown.seriesId, res.body.series.id);
    }
  }
  const single = await call('POST', '/events', host, { id: uid(), title: 'Solo', category: 'study', startsAt: new Date(Date.now() + DAY).toISOString(), endsAt: new Date(Date.now() + DAY + 3600000).toISOString(), locationName: 'Newman', latitude: 37.2, longitude: -80.4, visibility: 'public' });
  const shown = await getEvent(guest, single.body.event.id);
  assert.equal(shown.seriesFrequency, null);
  assert.equal(shown.seriesId, null);
  assert.equal(shown.seriesIndex, null);
});

test('the events list has every date a person may see, each with its series, position and frequency', real, async () => {
  const host = await newUser(); const guest = await newUser();
  const res = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 6 } }) });
  const dates = of(await list(guest), res.body.series.id);
  assert.equal(dates.length, 6);
  assert.deepEqual(dates.map((e) => e.seriesIndex), [0, 1, 2, 3, 4, 5]);
  assert.ok(dates.every((e) => e.seriesFrequency === 'daily'));
  assert.ok(dates.every((e, i) => i === 0 || new Date(dates[i - 1].startsAt) < new Date(e.startsAt)), 'in date order');
  assert.equal(new Set(dates.map((e) => e.id)).size, 6);
});

test('the next date skips cancelled dates and dates that are over, on real data, for the host and for everyone else', needsTs, async (t) => {
  if (!canLoadTs) return t.skip('needs Node 22.18+ to run the TypeScript file');
  const { collapseSeries } = await clientSeries();
  const host = await newUser(); const guest = await newUser();
  const res = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 5 } }) });
  const ids = res.body.events.map((e) => e.id);
  assert.equal((await call('DELETE', `/events/${ids[0]}`, host)).status, 200, 'cancel the first date');
  assert.equal((await call('DELETE', `/events/${ids[1]}`, host)).status, 200, 'and the second');
  await q(`UPDATE events SET starts_at = starts_at - interval '40 days', ends_at = ends_at - interval '40 days', rsvp_deadline = NULL, cancel_deadline = NULL WHERE id = $1`, [ids[2]]); // the third has happened

  // what the Browse feed does: public, active, not over (then one date per series)
  const feedFor = (events) => collapseSeries(of(events, res.body.series.id).filter((e) => e.status === 'active' && e.visibility === 'public' && new Date(e.endsAt).getTime() > Date.now()));
  for (const [who, user] of [['a guest', guest], ['the host', host]]) {
    const events = await list(user);
    const shown = feedFor(events);
    assert.equal(shown.length, 1, who);
    assert.equal(shown[0].id, ids[3], `${who}: the next date is the 4th, not a cancelled or finished one`);
  }
  // cancelled dates are still visible to the people who host or joined them, marked cancelled
  const hostSees = of(await list(host), res.body.series.id);
  assert.deepEqual(hostSees.map((e) => e.status), ['cancelled', 'cancelled', 'active', 'active', 'active']);
  const guestSees = of(await list(guest), res.body.series.id);
  assert.deepEqual(guestSees.map((e) => e.seriesIndex), [3, 4], 'a stranger sees only dates that are still on');
});

test('a series with no dates left to join does not show up for a stranger at all', real, async () => {
  const host = await newUser(); const guest = await newUser();
  const res = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 3 } }) });
  for (const e of res.body.events) await call('DELETE', `/events/${e.id}`, host);
  assert.equal(of(await list(guest), res.body.series.id).length, 0);
  assert.equal(of(await list(host), res.body.series.id).length, 3, 'the host still sees what happened to them');
});

test('visibility: an invite-only series is seen only by the host and the people invited, date by date', real, async () => {
  const host = await newUser(); const stranger = await newUser();
  const friend = await vtUser();
  const res = await publish(host, { visibility: 'invite_only', invites: [friend.email], recurrence: rule({ end: { kind: 'count', count: 4 } }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const sid = res.body.series.id;
  assert.equal(of(await list(host), sid).length, 4);
  assert.equal(of(await list(friend), sid).length, 4);
  assert.equal(of(await list(stranger), sid).length, 0, 'nothing of the series leaks into a stranger\'s list');
  for (const e of res.body.events) {
    assert.equal((await call('GET', `/events/${e.id}`, stranger)).status, 404);
    assert.equal((await call('GET', `/events/${e.id}`, friend)).status, 200);
  }
  assert.ok(of(await list(friend), sid).every((e) => e.visibility === 'invite_only'), 'so the Browse feed (public events only) never shows it');
  // a stranger who is not invited to a date cannot see it just because they can see the series' other dates
  const publicRes = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 3 } }) });
  await q(`UPDATE events SET visibility = 'invite_only' WHERE id = $1`, [publicRes.body.events[1].id]); // one date made private
  const seen = of(await list(stranger), publicRes.body.series.id).map((e) => e.seriesIndex);
  assert.deepEqual(seen, [0, 2], 'a date they may not see is simply missing from what they get');
});

test('visibility: joining one date does not reveal or join the others', real, async () => {
  const host = await newUser(); const guest = await newUser(); const other = await newUser();
  const res = await publish(host, { capacity: 3, recurrence: rule({ end: { kind: 'count', count: 3 } }) });
  const [d0, d1, d2] = res.body.events.map((e) => e.id);
  assert.equal((await call('POST', `/events/${d1}/rsvp`, guest)).status, 200);
  const seen = of(await list(guest), res.body.series.id);
  assert.deepEqual(seen.map((e) => e.isGoing), [false, true, false]);
  assert.deepEqual(seen.map((e) => e.goingCount), [0, 1, 0]);
  assert.deepEqual(of(await list(other), res.body.series.id).map((e) => e.goingCount), [0, 1, 0], 'counts are per date for everyone');
  assert.equal((await call('DELETE', `/events/${d1}/rsvp`, guest)).status, 200);
  assert.deepEqual(of(await list(guest), res.body.series.id).map((e) => e.goingCount), [0, 0, 0]);
  assert.ok(d0 && d2);
});

test('My Events: dates a person hosts or joined are still in their list, including cancelled ones', real, async () => {
  const host = await newUser(); const guest = await newUser();
  const res = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 4 } }) });
  const ids = res.body.events.map((e) => e.id);
  await call('POST', `/events/${ids[2]}/rsvp`, guest);
  await call('DELETE', `/events/${ids[2]}`, host);
  const guestSees = of(await list(guest), res.body.series.id);
  assert.deepEqual(guestSees.map((e) => e.seriesIndex), [0, 1, 2, 3], 'the date they joined stays in their list...');
  assert.deepEqual(guestSees.map((e) => e.status), ['active', 'active', 'cancelled', 'active'], '...marked cancelled, so it is not offered as an upcoming date');
  assert.equal((await getEvent(guest, ids[2])).isGoing, true);
  // someone who never joined it does not get the cancelled date in their list at all
  const stranger = await newUser();
  assert.deepEqual(of(await list(stranger), res.body.series.id).map((e) => e.seriesIndex), [0, 1, 3]);
  assert.equal(of(await list(host), res.body.series.id).length, 4, 'the host has all four');
});

test('an ordinary event is listed exactly as before, next to a series', real, async () => {
  const host = await newUser(); const guest = await newUser();
  const solo = await call('POST', '/events', host, { id: uid(), title: 'Solo', category: 'food', startsAt: new Date(Date.now() + 2 * DAY).toISOString(), endsAt: new Date(Date.now() + 2 * DAY + 3600000).toISOString(), locationName: 'Squires', latitude: 37.2, longitude: -80.4, visibility: 'public' });
  await publish(host, { recurrence: rule({ end: { kind: 'count', count: 3 } }) });
  const events = await list(guest);
  const mine = events.find((e) => e.id === solo.body.event.id);
  assert.ok(mine);
  assert.equal(mine.seriesId, null);
  assert.equal(mine.seriesFrequency, null);
  assert.equal(events.length, 4, 'the ordinary event and all three dates are in the list (the app decides how to group them)');
});

// ------------------------------------------------------------------ "For You" ----------

test('"For You" suggests a series once (its next date), leaving room for other events', real, async () => {
  const host = await newUser(); const viewer = await newUser();
  await q(`INSERT INTO profiles (user_id, full_name, photo_url, interests) VALUES ($1, 'Viewer', '', ARRAY['Study Groups'])`, [viewer.id]);
  const repeating = await publish(host, { recurrence: rule({ frequency: 'daily', end: { kind: 'count', count: 5 } }) });
  // a different study event, later than all the dates of the series (so it scores slightly lower)
  const later = await call('POST', '/events', host, { id: uid(), title: 'Library night', category: 'study', startsAt: new Date(Date.now() + 12 * DAY).toISOString(), endsAt: new Date(Date.now() + 12 * DAY + 3600000).toISOString(), locationName: 'Newman', latitude: 37.2, longitude: -80.4, visibility: 'public' });
  const res = await call('GET', '/events/recommended', viewer);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const events = res.body.recommendations.map((r) => r.event);
  const fromSeries = events.filter((e) => e.seriesId === repeating.body.series.id);
  assert.equal(fromSeries.length, 1, 'one suggestion for the whole series');
  assert.equal(fromSeries[0].id, repeating.body.events[0].id, 'its next date');
  assert.equal(fromSeries[0].seriesFrequency, 'daily');
  assert.ok(events.some((e) => e.id === later.body.event.id), 'so the other study event gets a place too (without this, two dates of the series would have taken both study slots)');
});

test('"For You" never suggests a date the viewer cannot see, or a cancelled one', real, async () => {
  const host = await newUser(); const viewer = await newUser();
  await q(`INSERT INTO profiles (user_id, full_name, photo_url, interests) VALUES ($1, 'Viewer', '', ARRAY['Study Groups'])`, [viewer.id]);
  const res = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 4 } }) });
  await call('DELETE', `/events/${res.body.events[0].id}`, host);
  const suggested = (await call('GET', '/events/recommended', viewer)).body.recommendations.map((r) => r.event).filter((e) => e.seriesId === res.body.series.id);
  assert.equal(suggested.length, 1);
  assert.equal(suggested[0].id, res.body.events[1].id, 'the next date that is still on');
  const priv = await publish(host, { visibility: 'invite_only', invites: [(await vtUser()).email], recurrence: rule({ end: { kind: 'count', count: 3 } }) });
  const none = (await call('GET', '/events/recommended', viewer)).body.recommendations.map((r) => r.event).filter((e) => e.seriesId === priv.body.series.id);
  assert.equal(none.length, 0, 'an invite-only series is never suggested to a stranger');
});

test('group events: the group\'s list carries each date\'s series and frequency', real, async () => {
  const owner = await newUser(); const member = await newUser();
  const gid = (await call('POST', '/groups', owner, { name: `Team ${uid().slice(0, 8)}`, type: 'club' })).body.group.id;
  await call('POST', `/groups/${gid}/join`, member);
  const res = await publish(owner, { recurrence: rule({ frequency: 'weekly', weekdays: [R.weekdayOf(civilAhead(3))], end: { kind: 'count', count: 3 } }) });
  assert.equal((await call('POST', `/groups/${gid}/events`, owner, { eventIds: res.body.events.map((e) => e.id) })).status, 201);
  const listed = (await call('GET', `/groups/${gid}/events`, member)).body.events;
  assert.equal(listed.length, 3);
  assert.ok(listed.every((e) => e.seriesId === res.body.series.id && e.seriesFrequency === 'weekly'));
});
