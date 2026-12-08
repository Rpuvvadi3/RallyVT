// Repeating events (011_event_series.sql, src/events/series.js, src/events/recurrence.js) against REAL PostgreSQL.
// Skipped unless TEST_DATABASE_URL points at a local database:
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node --test test/recurring-events.test.js
// Every date below is worked out from TODAY (including the next real daylight saving changes), so the tests keep working as time passes.
const H = require('./harness');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = require('../src/app');
const R = require('../src/events/recurrence');
const { signSession } = require('../src/auth/tokens');
const { uid, newUser } = H;
const real = { skip: !H.REAL && 'needs TEST_DATABASE_URL (real PostgreSQL)' };

const NY = 'America/New_York';
const DAY = 24 * 3600 * 1000;
const at = (hour, min = 0) => hour * 60 + min;

let server, base;
const vtUsers = []; // users with @vt.edu emails (so they can be invited); test.invalid users are cleaned by the harness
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
  const email = `rtest-${id.slice(0, 8)}@vt.edu`;
  await q('INSERT INTO users (id, email, is_verified) VALUES ($1, $2, true)', [id, email]);
  vtUsers.push(id);
  return { id, email, token: signSession(id) };
}

// ---- dates, always relative to today ----
const civilAhead = (days, tz = NY) => {
  const w = R.wallClock(Date.now() + days * DAY, tz);
  return { year: w.year, month: w.month, day: w.day };
};
const iso = R.formatIsoDate;
const noon = (c, tz) => R.wallToInstant(c, 12 * 60, tz).ms;
// The first date (at least `from` days away) on which the clocks change, going forward ('spring') or back ('fall')
function transition(kind, tz = NY, from = 6) {
  for (let d = from; d < 362; d++) {
    const c = civilAhead(d, tz);
    const before = R.tzOffsetMs(noon(R.addCivilDays(c, -1), tz), tz);
    const after = R.tzOffsetMs(noon(c, tz), tz);
    if (kind === 'spring' ? after > before : after < before) return c;
  }
  throw new Error(`no ${kind} change found for ${tz}`);
}
const wall = (ms, tz = NY) => R.wallClock(new Date(ms).getTime(), tz);

// The recurrence part of the request, like the app sends it
const rule = (over = {}) => {
  const { start, ...rest } = over;
  return {
    frequency: 'daily', weekdays: [], end: { kind: 'count', count: 4 }, timezone: NY,
    start: { date: iso(civilAhead(3)), startMin: at(19), endMin: at(21), ...(start || {}) },
    ...rest,
  };
};
// A whole publish request. The top-level startsAt/endsAt are the FIRST date's moments (what the app sends); the server ignores
// them for the series and works out every date itself.
function request(over = {}) {
  const { recurrence = rule(), ...rest } = over;
  let startsAt = new Date(Date.now() + 3 * DAY).toISOString();
  let endsAt = new Date(Date.now() + 3 * DAY + 2 * 3600 * 1000).toISOString();
  if (recurrence && typeof recurrence === 'object') {
    const parsed = R.parseRecurrence(recurrence);
    const plan = parsed.error ? null : R.expandOccurrences(parsed.start, parsed.rule, new Date());
    if (plan && plan.occurrences[0]) {
      startsAt = plan.occurrences[0].startsAt.toISOString();
      endsAt = plan.occurrences[0].endsAt.toISOString();
    }
  }
  return {
    id: uid(), title: 'Study group', category: 'study', startsAt, endsAt, locationName: 'Newman Library',
    latitude: 37.2288144, longitude: -80.4194466, visibility: 'public', recurrence, ...rest,
  };
}
const publish = (user, over) => call('POST', '/events', user, request(over));

const seriesRow = async (id) => (await q(`SELECT *, to_char(start_date, 'YYYY-MM-DD') AS start_text FROM event_series WHERE id = $1`, [id])).rows[0];
const eventsOf = async (seriesId) => (await q('SELECT * FROM events WHERE series_id = $1 ORDER BY series_index', [seriesId])).rows;
const countSeries = async (host) => (await q('SELECT count(*)::int AS n FROM event_series WHERE host_id = $1', [host.id])).rows[0].n;
const countEvents = async (host) => (await q('SELECT count(*)::int AS n FROM events WHERE host_id = $1', [host.id])).rows[0].n;
const getEvent = async (user, id) => (await call('GET', `/events/${id}`, user)).body.event;
const nothingSaved = async (host) => {
  assert.equal(await countSeries(host), 0, 'no series saved');
  assert.equal(await countEvents(host), 0, 'no events saved');
};

// ------------------------------------------------------------------ the database ----------

test('migration 011: the series table, the two event columns, and the rules the database enforces itself', real, async () => {
  const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name = 'event_series' ORDER BY ordinal_position`)).rows.map((r) => r.column_name);
  assert.deepEqual(cols, ['id', 'host_id', 'rule', 'timezone', 'start_date', 'start_minute', 'end_minute', 'occurrence_count', 'stopped_by', 'created_at']);
  const ev = (await q(`SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'events' AND column_name IN ('series_id', 'series_index') ORDER BY column_name`)).rows;
  assert.deepEqual(ev, [{ column_name: 'series_id', is_nullable: 'YES' }, { column_name: 'series_index', is_nullable: 'YES' }], 'optional: ordinary events are unaffected');
  assert.equal((await q(`SELECT 1 FROM pg_indexes WHERE indexname = 'events_series_position_idx'`)).rowCount, 1);

  const host = await newUser();
  const sid = uid();
  const insertSeries = (over = {}) => q(
    `INSERT INTO event_series (id, host_id, rule, timezone, start_date, start_minute, end_minute, occurrence_count, stopped_by) VALUES ($1, $2, $3::jsonb, 'America/New_York', '2026-12-09', 1140, 1260, $4, 'rule')`,
    [over.id ?? sid, host.id, over.rule ?? JSON.stringify({ frequency: 'daily' }), over.count ?? 4]
  );
  await assert.rejects(() => insertSeries({ count: 1 }), (e) => e.code === '23514', 'at least 2 dates');
  await assert.rejects(() => insertSeries({ count: 53 }), (e) => e.code === '23514', 'at most 52 dates');
  await assert.rejects(() => insertSeries({ rule: JSON.stringify({ frequency: 'yearly' }) }), (e) => e.code === '23514', 'frequency checked');
  await assert.rejects(() => insertSeries({ rule: JSON.stringify([1]) }), (e) => e.code === '23514', 'the rule must be an object');
  await insertSeries();
  await assert.rejects(() => insertSeries(), (e) => e.code === '23505', 'one series per id');

  const insertEvent = (id, index, seriesId = sid) => q(
    `INSERT INTO events (id, host_id, title, starts_at, ends_at, location_name, latitude, longitude, visibility, series_id, series_index)
     VALUES ($1, $2, 'x', now() + interval '2 days', now() + interval '2 days 1 hour', 'Drillfield', 37.2, -80.4, 'public', $3, $4)`,
    [id, host.id, seriesId, index]
  );
  await insertEvent(uid(), 0);
  await assert.rejects(() => insertEvent(uid(), 0), (e) => e.code === '23505', 'a series cannot have two dates at one position');
  await assert.rejects(() => insertEvent(uid(), 52), (e) => e.code === '23514', 'position 0-51');
  await assert.rejects(() => q(`INSERT INTO events (host_id, title, starts_at, location_name, latitude, longitude, series_id) VALUES ($1, 'x', now() + interval '2 days', 'D', 37.2, -80.4, $2)`, [host.id, sid]), (e) => e.code === '23514', 'series_id without series_index');
  await assert.rejects(() => insertEvent(uid(), 1, uid()), (e) => e.code === '23503', 'the series must exist');
});

// ------------------------------------------------------------------ publishing ----------

test('publishing a weekly repeat creates every date as a real event, in one request, with the series recorded', real, async () => {
  const host = await newUser();
  const start = civilAhead(3);
  const res = await publish(host, { recurrence: rule({ frequency: 'weekly', weekdays: [R.weekdayOf(start)], end: { kind: 'count', count: 4 } }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const { event, events, series } = res.body;
  assert.equal(events.length, 4);
  assert.equal(event.id, events[0].id, '`event` is the first date');
  assert.deepEqual(events.map((e) => e.series_index), [0, 1, 2, 3]);
  assert.equal(new Set(events.map((e) => e.id)).size, 4, 'four different events');
  assert.equal(series.occurrenceCount, 4);
  assert.equal(series.stoppedBy, 'rule');
  assert.equal(series.timezone, NY);
  assert.equal(series.startDate, iso(start));

  const row = await seriesRow(series.id);
  assert.equal(row.host_id, host.id);
  assert.equal(row.occurrence_count, 4);
  assert.equal(row.start_text, iso(start));
  assert.deepEqual([row.start_minute, row.end_minute], [at(19), at(21)]);
  assert.deepEqual(row.rule, { frequency: 'weekly', weekdays: [R.weekdayOf(start)], end: { kind: 'count', count: 4 }, timezone: NY });

  const rows = await eventsOf(series.id);
  assert.equal(rows.length, 4);
  for (const [i, r] of rows.entries()) {
    assert.equal(r.series_id, series.id);
    assert.equal(r.host_id, host.id, 'the host comes from the login, for every date');
    const w = wall(r.starts_at);
    assert.equal(w.minutes, at(19), `date ${i} starts at 7 PM New York`);
    assert.deepEqual({ year: w.year, month: w.month, day: w.day }, R.addCivilDays(start, 7 * i), `date ${i} is ${i} weeks after the first`);
    assert.equal(wall(r.ends_at).minutes, at(21));
  }
  // each date is readable as an ordinary event, and says which series and position it is
  const first = await getEvent(host, rows[0].id);
  assert.equal(first.seriesId, series.id);
  assert.equal(first.seriesIndex, 0);
  assert.equal((await getEvent(host, rows[3].id)).seriesIndex, 3);
  const listed = (await call('GET', '/events', host)).body.events.filter((e) => e.seriesId === series.id);
  assert.equal(listed.length, 4);
});

test('every existing event field is kept on every date', real, async () => {
  const host = await newUser();
  const first = R.expandOccurrences(R.parseRecurrence(rule()).start, R.parseRecurrence(rule()).rule, new Date()).occurrences[0];
  const res = await publish(host, {
    title: 'Pickup soccer', description: 'All levels welcome', category: 'sports', tags: ['tailgate'], bringItems: ['Water Bottle', 'Yoga Mat', "S'mores & Cocoa"],
    locationName: 'Drillfield', locationDetails: 'By the flagpole', latitude: 37.2277829, longitude: -80.4219915, capacity: 12, waitlistEnabled: false, reminders: 'both',
    rsvpDeadline: new Date(first.startsAt.getTime() - DAY).toISOString(), cancelDeadline: new Date(first.startsAt.getTime() - 3600 * 1000).toISOString(),
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const rows = await eventsOf(res.body.series.id);
  assert.equal(rows.length, 4);
  for (const r of rows) {
    assert.equal(r.title, 'Pickup soccer');
    assert.equal(r.description, 'All levels welcome');
    assert.equal(r.category, 'sports');
    assert.deepEqual(r.tags, ['tailgate']);
    assert.deepEqual(r.bring_items, ['Water Bottle', 'Yoga Mat', "S'mores & Cocoa"]);
    assert.equal(r.location_name, 'Drillfield');
    assert.equal(r.location_details, 'By the flagpole');
    assert.equal(r.latitude, 37.2277829);
    assert.equal(r.longitude, -80.4219915);
    assert.equal(r.capacity, 12);
    assert.equal(r.waitlist_enabled, false);
    assert.equal(r.reminders, 'both');
    assert.equal(r.visibility, 'public');
    assert.equal(r.status, 'active');
    // the deadlines keep the same distance from each date's own start
    assert.equal(new Date(r.starts_at).getTime() - new Date(r.rsvp_deadline).getTime(), DAY);
    assert.equal(new Date(r.starts_at).getTime() - new Date(r.cancel_deadline).getTime(), 3600 * 1000);
  }
  const shown = await getEvent(host, rows[2].id);
  assert.deepEqual(shown.bringItems, ['Water Bottle', 'Yoga Mat', "S'mores & Cocoa"]);
  assert.equal(shown.capacity, 12);
});

test('daily, weekly on chosen days, and monthly (the 31st uses the last day of shorter months)', real, async () => {
  const host = await newUser();
  const dates = async (res) => (await eventsOf(res.body.series.id)).map((r) => wall(r.starts_at));

  const daily = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 5 } }) });
  const d0 = civilAhead(3);
  assert.deepEqual((await dates(daily)).map((w) => ({ year: w.year, month: w.month, day: w.day })), [0, 1, 2, 3, 4].map((k) => R.addCivilDays(d0, k)));

  const weekdays = await publish(host, { recurrence: rule({ frequency: 'weekly', weekdays: [2, 4], end: { kind: 'count', count: 6 } }) });
  const w = await dates(weekdays);
  // worked out independently: walk forward from the start date and take the next six Tuesdays and Thursdays
  const expectedDays = [];
  for (let k = 0; expectedDays.length < 6; k++) {
    const c = R.addCivilDays(d0, k);
    if ([2, 4].includes(R.weekdayOf(c))) expectedDays.push(c);
  }
  assert.deepEqual(w.map((x) => ({ year: x.year, month: x.month, day: x.day })), expectedDays, 'only Tuesdays and Thursdays');

  // a start on the 31st
  let thirtyFirst = null;
  for (let d = 2; d < 300 && !thirtyFirst; d++) if (civilAhead(d).day === 31) thirtyFirst = civilAhead(d);
  const monthly = await publish(host, { recurrence: rule({ frequency: 'monthly', end: { kind: 'count', count: 4 }, start: { date: iso(thirtyFirst) } }) });
  assert.equal(monthly.status, 201, JSON.stringify(monthly.body));
  const m = await dates(monthly);
  for (const [k, x] of m.entries()) {
    const month = (thirtyFirst.month + k) % 12;
    const year = thirtyFirst.year + Math.floor((thirtyFirst.month + k) / 12);
    assert.deepEqual({ year: x.year, month: x.month, day: x.day }, { year, month, day: Math.min(31, R.daysInMonth(year, month)) }, `month ${k}`);
    assert.equal(x.minutes, at(19));
  }
});

test('the first date is the first chosen weekday on or after the start date', real, async () => {
  const host = await newUser();
  const start = civilAhead(3);
  const other = (R.weekdayOf(start) + 2) % 7; // a weekday two days later in the week
  const res = await publish(host, { recurrence: rule({ frequency: 'weekly', weekdays: [other], end: { kind: 'count', count: 3 } }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const rows = await eventsOf(res.body.series.id);
  assert.deepEqual(R.weekdayOf(wall(rows[0].starts_at)), other);
  assert.deepEqual(res.body.series.startDate, iso(start), 'the series remembers the date that was asked for');
});

// ------------------------------------------------------------------ endings and limits ----------

test('ends on a date: that day is included', real, async () => {
  const host = await newUser();
  const start = civilAhead(3);
  const res = await publish(host, { recurrence: rule({ end: { kind: 'until', until: iso(R.addCivilDays(start, 4)) } }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const rows = await eventsOf(res.body.series.id);
  assert.equal(rows.length, 5);
  const last = wall(rows[4].starts_at);
  assert.deepEqual({ year: last.year, month: last.month, day: last.day }, R.addCivilDays(start, 4), 'the end date itself has an event');
  assert.equal(res.body.series.stoppedBy, 'rule');
  assert.deepEqual((await seriesRow(res.body.series.id)).rule.end, { kind: 'until', until: iso(R.addCivilDays(start, 4)) });
});

test('at most 52 dates, and never later than 366 days from now', real, async () => {
  const host = await newUser();
  const fifty2 = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 52 } }) });
  assert.equal(fifty2.status, 201, JSON.stringify(fifty2.body));
  assert.equal((await eventsOf(fifty2.body.series.id)).length, 52);
  assert.equal(fifty2.body.series.stoppedBy, 'rule');

  const far = await publish(host, { recurrence: rule({ end: { kind: 'until', until: iso(civilAhead(360)) } }) });
  assert.equal(far.status, 201);
  assert.equal(far.body.series.occurrenceCount, 52, 'a far end date is cut at 52 dates');
  assert.equal(far.body.series.stoppedBy, 'max');

  const horizon = Date.now() + 366 * DAY;
  const monthly = await publish(host, { recurrence: rule({ frequency: 'monthly', end: { kind: 'count', count: 30 } }) });
  assert.equal(monthly.status, 201, JSON.stringify(monthly.body));
  const rows = await eventsOf(monthly.body.series.id);
  assert.ok(rows.length >= 12 && rows.length <= 13, `about a year of months, got ${rows.length}`);
  assert.equal(monthly.body.series.stoppedBy, 'horizon');
  assert.ok(rows.every((r) => new Date(r.starts_at).getTime() <= horizon), 'nothing later than 366 days from now');
  assert.equal((await seriesRow(monthly.body.series.id)).occurrence_count, rows.length, 'the series records how many were really created');
});

// ------------------------------------------------------------------ daylight saving ----------

test('the clock time stays the same when the clocks change (fall back and spring forward, in several timezones)', real, async () => {
  const host = await newUser();
  for (const [tz, kind] of [[NY, 'fall'], [NY, 'spring'], ['Europe/London', 'spring'], ['Europe/London', 'fall'], ['America/Los_Angeles', 'fall'], ['Pacific/Auckland', 'spring']]) {
    const t = transition(kind, tz);
    const start = R.addCivilDays(t, -3);
    const res = await publish(host, { recurrence: rule({ timezone: tz, end: { kind: 'count', count: 6 }, start: { date: iso(start), startMin: at(19), endMin: at(21) } }) });
    assert.equal(res.status, 201, `${tz} ${kind}: ${JSON.stringify(res.body)}`);
    const rows = await eventsOf(res.body.series.id);
    assert.equal(rows.length, 6);
    for (const r of rows) {
      assert.equal(wall(r.starts_at, tz).minutes, at(19), `${tz} ${kind}: still 7 PM on the clock`);
      assert.equal(wall(r.ends_at, tz).minutes, at(21));
    }
    const offsets = rows.map((r) => R.tzOffsetMs(new Date(r.starts_at).getTime(), tz));
    assert.notEqual(offsets[0], offsets[5], `${tz} ${kind}: the UTC offset really changed during the series`);
    const hours = rows.map((r) => new Date(r.starts_at).getUTCHours());
    assert.notEqual(hours[0], hours[5], `${tz} ${kind}: so the UTC hour moved`);
    assert.equal(res.body.series.timezone, tz);
  }
});

test('a clock time that does not exist (clocks jump forward) moves to the first valid moment, for that date only', real, async () => {
  const host = await newUser();
  const t = transition('spring', NY);
  const res = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 3 }, start: { date: iso(R.addCivilDays(t, -1)), startMin: at(2, 30), endMin: at(4) } }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const rows = await eventsOf(res.body.series.id);
  assert.deepEqual(rows.map((r) => wall(r.starts_at).minutes), [at(2, 30), at(3, 30), at(2, 30)]);
  assert.equal(new Date(rows[1].starts_at).getTime(), R.wallToInstant(t, at(2, 30), NY).ms);
});

test('a clock time that happens twice (clocks fall back) uses the first one', real, async () => {
  const host = await newUser();
  const t = transition('fall', NY);
  const res = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 3 }, start: { date: iso(R.addCivilDays(t, -1)), startMin: at(1, 30), endMin: at(3) } }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const rows = await eventsOf(res.body.series.id);
  assert.deepEqual(rows.map((r) => wall(r.starts_at).minutes), [at(1, 30), at(1, 30), at(1, 30)]);
  // on the change day it is the EARLIER 1:30 (still summer time): one hour before the later one
  assert.equal(new Date(rows[1].starts_at).getTime(), R.wallToInstant(t, at(1, 30), NY).ms);
  assert.equal(R.tzOffsetMs(new Date(rows[1].starts_at).getTime(), NY), R.tzOffsetMs(new Date(rows[0].starts_at).getTime(), NY), 'the same offset as the day before');
});

test('the timezone defaults to America/New_York, and a zone without daylight saving never shifts', real, async () => {
  const host = await newUser();
  const { timezone, ...noZone } = rule();
  const res = await publish(host, { recurrence: noZone });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.series.timezone, NY);
  assert.equal((await seriesRow(res.body.series.id)).timezone, NY);
  assert.equal((await publish(host, { recurrence: { ...noZone, timezone: null } })).body.series.timezone, NY, 'null also means the default');

  const phoenix = await publish(host, { recurrence: rule({ timezone: 'America/Phoenix', end: { kind: 'count', count: 52 } }) });
  const hours = new Set((await eventsOf(phoenix.body.series.id)).map((r) => new Date(r.starts_at).getUTCHours()));
  assert.equal(hours.size, 1, 'Arizona has no daylight saving: every date is the same UTC hour');
});

test('an overnight event ends the next day on every date', real, async () => {
  const host = await newUser();
  const res = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 3 }, start: { startMin: at(23), endMin: at(1) } }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  for (const r of await eventsOf(res.body.series.id)) {
    // judged on the clock and calendar, not elapsed hours (a clock change can make the night an hour longer or shorter)
    const s = wall(r.starts_at);
    const e = wall(r.ends_at);
    assert.equal(s.minutes, at(23));
    assert.equal(e.minutes, at(1));
    assert.deepEqual({ year: e.year, month: e.month, day: e.day }, R.addCivilDays({ year: s.year, month: s.month, day: s.day }, 1), 'ends the next calendar day');
  }
});

// ------------------------------------------------------------------ the server does not trust the client ----------

test('the server works out the dates itself: a made-up list of dates, or wrong first moments, change nothing', real, async () => {
  const host = await newUser();
  const forged = request({ recurrence: { ...rule({ end: { kind: 'count', count: 3 } }), occurrences: Array.from({ length: 200 }, (_, i) => new Date(Date.now() + i * DAY).toISOString()), dates: ['2030-01-01'], count: 99 } });
  forged.startsAt = new Date(Date.now() + 40 * DAY).toISOString(); // not the real first date
  forged.endsAt = new Date(Date.now() + 40 * DAY + 3600 * 1000).toISOString();
  forged.occurrences = [forged.startsAt];
  const res = await call('POST', '/events', host, forged);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const rows = await eventsOf(res.body.series.id);
  assert.equal(rows.length, 3, 'exactly what the rule says');
  const expected = R.expandOccurrences(R.parseRecurrence(rule()).start, R.parseRecurrence(rule()).rule, new Date()).occurrences;
  assert.deepEqual(rows.map((r) => new Date(r.starts_at).getTime()), expected.slice(0, 3).map((o) => o.startsAt.getTime()), 'the dates are the server\'s own');
  assert.equal(rows[0].series_index, 0);
});

test('bad repeat rules are refused with a clear message, and nothing is saved', real, async () => {
  const host = await newUser();
  const yesterday = iso(civilAhead(-1));
  const far = iso(civilAhead(365));
  const bad = [
    ['not an object', 'weekly'], ['a list', [1, 2]], ['a number', 5], ['empty object', {}],
    ['frequency', rule({ frequency: 'yearly' })], ['frequency missing', rule({ frequency: undefined })],
    ['weekly, no days', rule({ frequency: 'weekly', weekdays: [] })], ['weekly, day 7', rule({ frequency: 'weekly', weekdays: [7] })],
    ['weekly, day -1', rule({ frequency: 'weekly', weekdays: [-1] })], ['weekly, text', rule({ frequency: 'weekly', weekdays: ['Mon'] })], ['weekly, missing', rule({ frequency: 'weekly', weekdays: undefined })],
    ['end missing', rule({ end: undefined })], ['end kind', rule({ end: { kind: 'forever' } })],
    ['count 1', rule({ end: { kind: 'count', count: 1 } })], ['count 53', rule({ end: { kind: 'count', count: 53 } })], ['count text', rule({ end: { kind: 'count', count: '5' } })],
    ['count fraction', rule({ end: { kind: 'count', count: 2.5 } })], ['count huge', rule({ end: { kind: 'count', count: 1e9 } })], ['count null', rule({ end: { kind: 'count', count: null } })],
    ['until nonsense', rule({ end: { kind: 'until', until: 'soon' } })], ['until not a date', rule({ end: { kind: 'until', until: '2026-02-30' } })], ['until format', rule({ end: { kind: 'until', until: '12/09/2026' } })],
    ['until before start', rule({ end: { kind: 'until', until: iso(civilAhead(1)) } })], ['until = start (one date)', rule({ end: { kind: 'until', until: iso(civilAhead(3)) } })],
    ['timezone EST', rule({ timezone: 'EST' })], ['timezone nonsense', rule({ timezone: 'eastern' })], ['timezone number', rule({ timezone: 5 })], ['timezone unknown city', rule({ timezone: 'America/Nowhere' })],
    ['start missing', rule({ start: null })], ['start date', rule({ start: { date: '2026-02-30' } })], ['start date text', rule({ start: { date: 'tomorrow' } })],
    ['startMin -1', rule({ start: { startMin: -1 } })], ['startMin 1440', rule({ start: { startMin: 1440 } })], ['startMin text', rule({ start: { startMin: '19:00' } })], ['startMin fraction', rule({ start: { startMin: 90.5 } })],
    ['endMin 1440', rule({ start: { endMin: 1440 } })], ['end = start time', rule({ start: { startMin: at(19), endMin: at(19) } })],
    ['first date yesterday', rule({ start: { date: yesterday } })],
    ['only one date fits the year', rule({ frequency: 'monthly', start: { date: far } })],
  ];
  // `start: null` must really send null (rule() would spread it away)
  for (const [label, recurrence] of bad) {
    const sent = label === 'start missing' ? { ...recurrence, start: null } : recurrence;
    const res = await publish(host, { recurrence: sent });
    assert.equal(res.status, 400, `${label}: ${JSON.stringify(res.body)}`);
    assert.ok(res.body.fields && res.body.fields.recurrence, `${label}: a message for the repeat setting`);
  }
  await nothingSaved(host);
  const past = await publish(host, { recurrence: rule({ start: { date: yesterday } }) });
  assert.ok(past.body.fields.startsAt, 'a first date in the past also marks the start time');
});

test('an event stretched past 24 hours by a daylight saving change is refused', real, async () => {
  const host = await newUser();
  const t = transition('fall', NY);
  // 11 PM the evening before the change until 10:45 PM the next day: 23h45m on the clock, 24h45m really
  const stretched = rule({ end: { kind: 'count', count: 3 }, start: { date: iso(R.addCivilDays(t, -1)), startMin: at(23), endMin: at(22, 45) } });
  // an honest app sends the first date's real start and end, so the ordinary "at most 24 hours" check refuses it right away
  const honest = await publish(host, { recurrence: stretched });
  assert.equal(honest.status, 400);
  assert.ok(honest.body.fields.endsAt, JSON.stringify(honest.body));
  // a client that sends misleading first times is caught by the server's own check of every date
  const misleading = request({ recurrence: stretched });
  misleading.startsAt = new Date(Date.now() + 3 * DAY).toISOString();
  misleading.endsAt = new Date(Date.now() + 3 * DAY + 3600 * 1000).toISOString();
  const caught = await call('POST', '/events', host, misleading);
  assert.equal(caught.status, 400);
  assert.match(caught.body.fields.recurrence, /longer than 24 hours/);
  await nothingSaved(host);
});

test('the rest of the event is still checked: a bad title, bring list, or deadline stops the series too', real, async () => {
  const host = await newUser();
  for (const over of [{ title: '' }, { title: 'x'.repeat(61) }, { bringItems: ['a', 'A'] }, { capacity: 0 }, { category: 'nope' }, { latitude: 0, longitude: 0 }, { visibility: 'private' }, { locationName: '' }]) {
    const res = await publish(host, over);
    assert.equal(res.status, 400, JSON.stringify(over));
  }
  await nothingSaved(host);
  // an RSVP deadline that would fall after a date's end is refused (the app's presets never do this)
  const first = R.expandOccurrences(R.parseRecurrence(rule()).start, R.parseRecurrence(rule()).rule, new Date()).occurrences[0];
  const lateRsvp = await publish(host, { rsvpDeadline: new Date(first.endsAt.getTime() + 3600 * 1000).toISOString() });
  assert.equal(lateRsvp.status, 400);
  await nothingSaved(host);
});

test('login is required, and the host is always the person logged in', real, async () => {
  assert.equal((await call('POST', '/events', null, request())).status, 401);
  const alice = await newUser(); const bob = await newUser();
  const res = await publish(alice, { hostId: bob.id, host_id: bob.id, host: { id: bob.id } });
  assert.equal(res.status, 201);
  assert.equal(res.body.series.id && (await seriesRow(res.body.series.id)).host_id, alice.id);
  assert.ok((await eventsOf(res.body.series.id)).every((r) => r.host_id === alice.id));
  assert.equal(await countSeries(bob), 0);
});

// ------------------------------------------------------------------ retries and duplicates ----------

test('sending the same publish again returns the saved series and creates nothing new', real, async () => {
  const host = await newUser();
  const body = request({ recurrence: rule({ end: { kind: 'count', count: 5 } }), bringItems: ['Yoga Mat'] });
  const first = await call('POST', '/events', host, body);
  const again = await call('POST', '/events', host, body);
  const thrice = await call('POST', '/events', host, body);
  assert.deepEqual([first.status, again.status, thrice.status], [201, 200, 200]);
  assert.equal(again.body.replay, true);
  assert.deepEqual(again.body.events.map((e) => e.id), first.body.events.map((e) => e.id), 'the same events');
  assert.equal(again.body.series.id, first.body.series.id);
  assert.equal(again.body.events.length, 5);
  assert.equal(await countSeries(host), 1);
  assert.equal(await countEvents(host), 5);
  assert.deepEqual(first.body.events.map((e) => e.id), [0, 1, 2, 3, 4].map((i) => R.occurrenceId(body.id, i)), 'each date\'s id comes from the request id and its position');
});

test('the same publish arriving many times at once still makes one series', real, async () => {
  const host = await newUser();
  const body = request({ recurrence: rule({ end: { kind: 'count', count: 8 } }) });
  const results = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/events', host, body)));
  const statuses = results.map((r) => r.status).sort();
  assert.equal(statuses.filter((s) => s === 201).length, 1, `exactly one created it: ${statuses}`);
  assert.ok(statuses.every((s) => s === 201 || s === 200), `the rest were replays: ${statuses}`);
  assert.equal(await countSeries(host), 1);
  assert.equal(await countEvents(host), 8);
  const ids = new Set(results.flatMap((r) => r.body.events.map((e) => e.id)));
  assert.equal(ids.size, 8, 'everyone was told about the same 8 events');
});

test('a retry that arrives after the first date has passed still gets the saved series (not a "must be in the future" error)', real, async () => {
  const host = await newUser();
  const body = request({ recurrence: rule({ end: { kind: 'count', count: 3 } }) });
  assert.equal((await call('POST', '/events', host, body)).status, 201);
  await q(`UPDATE events SET starts_at = starts_at - interval '30 days', ends_at = ends_at - interval '30 days', rsvp_deadline = NULL, cancel_deadline = NULL WHERE host_id = $1`, [host.id]);
  const late = await call('POST', '/events', host, body);
  assert.equal(late.status, 200, JSON.stringify(late.body));
  assert.equal(late.body.replay, true);
  assert.equal(await countEvents(host), 3);
});

test('the same request id with different details returns the saved series; nothing is changed or added', real, async () => {
  const host = await newUser();
  const id = uid();
  const a = await call('POST', '/events', host, request({ id, title: 'Original', recurrence: rule({ end: { kind: 'count', count: 3 } }) }));
  const b = await call('POST', '/events', host, request({ id, title: 'Different', recurrence: rule({ end: { kind: 'count', count: 9 } }) }));
  assert.equal(a.status, 201);
  assert.equal(b.status, 200);
  assert.equal(b.body.events.length, 3);
  assert.equal(b.body.events[0].title, 'Original');
  assert.equal(await countEvents(host), 3);
});

test('another person cannot use or take over someone else\'s request id', real, async () => {
  const alice = await newUser(); const bob = await newUser();
  const body = request({ recurrence: rule({ end: { kind: 'count', count: 3 } }) });
  assert.equal((await call('POST', '/events', alice, body)).status, 201);
  const stolen = await call('POST', '/events', bob, body);
  assert.equal(stolen.status, 409);
  assert.equal(await countSeries(bob), 0);
  assert.equal(await countEvents(bob), 0);
  assert.equal(await countEvents(alice), 3, 'and Alice\'s series is untouched');
});

test('a request id that a single event already uses is refused, and a clash on one date undoes the whole series (all or nothing)', real, async () => {
  const host = await newUser();
  const single = await call('POST', '/events', host, { id: uid(), title: 'Single', category: 'study', startsAt: new Date(Date.now() + 3 * DAY).toISOString(), endsAt: new Date(Date.now() + 3 * DAY + 3600 * 1000).toISOString(), locationName: 'Newman', latitude: 37.2, longitude: -80.4, visibility: 'public' });
  assert.equal(single.status, 201);
  assert.equal((await publish(host, { id: single.body.event.id })).status, 409, 'the id belongs to a single event');
  assert.equal(await countSeries(host), 0);

  // a date of the new series would take the id of an event that already exists: nothing at all may be saved
  const id = uid();
  await q(
    `INSERT INTO events (id, host_id, title, starts_at, ends_at, location_name, latitude, longitude, visibility) VALUES ($1, $2, 'Squatter', now() + interval '9 days', now() + interval '9 days 1 hour', 'D', 37.2, -80.4, 'public')`,
    [R.occurrenceId(id, 2), host.id]
  );
  const before = await countEvents(host);
  const res = await publish(host, { id, recurrence: rule({ end: { kind: 'count', count: 5 } }) });
  assert.equal(res.status, 409);
  assert.equal(await countEvents(host), before, 'none of the five dates was kept');
  assert.equal(await countSeries(host), 0, 'and no series row either');
});

test('an ordinary event is created exactly as before: no series, same answer shape', real, async () => {
  const host = await newUser();
  const single = (over = {}) => ({ id: uid(), title: 'Single', category: 'study', startsAt: new Date(Date.now() + 3 * DAY).toISOString(), endsAt: new Date(Date.now() + 3 * DAY + 3600 * 1000).toISOString(), locationName: 'Newman', latitude: 37.2, longitude: -80.4, visibility: 'public', ...over });
  for (const over of [{}, { recurrence: null }]) {
    const res = await call('POST', '/events', host, single(over));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.ok(res.body.event.id);
    assert.equal(res.body.events, undefined);
    assert.equal(res.body.series, undefined);
    assert.equal(res.body.event.series_id, null);
    assert.equal(res.body.event.series_index, null);
    const shown = await getEvent(host, res.body.event.id);
    assert.equal(shown.seriesId, null);
    assert.equal(shown.seriesIndex, null);
  }
  const body = single();
  assert.equal((await call('POST', '/events', host, body)).status, 201);
  assert.equal((await call('POST', '/events', host, body)).status, 200, 'single events still replay');
  assert.equal(await countSeries(host), 0);
});

// ------------------------------------------------------------------ each date stands alone ----------

test('every date has its own RSVPs, capacity, waitlist and cancellations', real, async () => {
  const host = await newUser(); const ann = await newUser(); const ben = await newUser();
  const res = await publish(host, { capacity: 1, recurrence: rule({ end: { kind: 'count', count: 3 } }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const [d0, d1, d2] = res.body.events.map((e) => e.id);

  assert.equal((await call('POST', `/events/${d0}/rsvp`, ann)).status, 200);
  assert.equal((await getEvent(ann, d0)).isGoing, true);
  assert.equal((await getEvent(ann, d1)).isGoing, false, 'going to one date does not mean going to the others');
  assert.equal((await getEvent(ann, d1)).goingCount, 0);

  const full = await call('POST', `/events/${d0}/rsvp`, ben);
  assert.equal(full.status, 409);
  assert.equal(full.body.code, 'full', 'the first date is full');
  assert.equal((await call('POST', `/events/${d1}/rsvp`, ben)).status, 200, 'but the next date has its own spot');
  assert.equal((await call('POST', `/events/${d0}/waitlist`, ben)).status, 200, 'Ben can still join the first date\'s waitlist');
  assert.equal((await getEvent(ben, d0)).waitlistPosition, 1);
  assert.equal((await getEvent(ben, d2)).waitlistPosition, null, 'and is not in line for the others');

  // Ann cancels the first date only: Ben is offered that spot; her other dates are unaffected
  assert.equal((await call('POST', `/events/${d2}/rsvp`, ann)).status, 200);
  assert.equal((await call('DELETE', `/events/${d0}/rsvp`, ann)).status, 200);
  assert.equal((await getEvent(ann, d0)).isGoing, false);
  assert.equal((await getEvent(ann, d2)).isGoing, true, 'still going to the third date');
  assert.ok((await getEvent(ben, d0)).waitlistOfferExpiresAt, 'Ben was offered the spot Ann gave up');
  assert.equal((await getEvent(ben, d1)).isGoing, true);
  assert.equal((await q('SELECT count(*)::int AS n FROM event_rsvps WHERE event_id = $1', [d1])).rows[0].n, 1);
});

test('one date can be edited or cancelled without touching the others or the series', real, async () => {
  const host = await newUser(); const guest = await newUser();
  const res = await publish(host, { recurrence: rule({ end: { kind: 'count', count: 4 } }) });
  const ids = res.body.events.map((e) => e.id);
  const seriesBefore = await seriesRow(res.body.series.id);
  await call('POST', `/events/${ids[1]}/rsvp`, guest);

  const rows = await eventsOf(res.body.series.id);
  const edit = await call('PATCH', `/events/${ids[2]}`, host, {
    title: 'Study group (moved)', category: 'study', tags: [], startsAt: new Date(rows[2].starts_at).toISOString(), endsAt: new Date(rows[2].ends_at).toISOString(),
    locationName: 'Squires', latitude: 37.2295934, longitude: -80.4179647,
  });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  const after = await eventsOf(res.body.series.id);
  assert.deepEqual(after.map((r) => r.title), ['Study group', 'Study group', 'Study group (moved)', 'Study group']);
  assert.deepEqual(after.map((r) => r.location_name), ['Newman Library', 'Newman Library', 'Squires', 'Newman Library']);
  assert.ok(after.every((r) => r.series_id === res.body.series.id), 'the edited date is still part of the series');

  const cancel = await call('DELETE', `/events/${ids[1]}`, host);
  assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
  assert.deepEqual((await eventsOf(res.body.series.id)).map((r) => r.status), ['active', 'cancelled', 'active', 'active']);
  assert.equal((await getEvent(guest, ids[1])).status, 'cancelled');
  assert.deepEqual(await seriesRow(res.body.series.id), seriesBefore, 'the series record is unchanged');
  assert.equal((await call('PATCH', `/events/${ids[0]}`, guest, { title: 'Hijacked', category: 'study', startsAt: new Date(rows[0].starts_at).toISOString(), endsAt: new Date(rows[0].ends_at).toISOString(), locationName: 'x', latitude: 37.2, longitude: -80.4 })).status, 403, 'only the host edits a date');
});

test('invitations: an invite-only series invites the same people to every date, and strangers see none of it', real, async () => {
  const host = await newUser(); const stranger = await newUser();
  const friend = await vtUser();
  const res = await publish(host, { visibility: 'invite_only', invites: [friend.email], recurrence: rule({ end: { kind: 'count', count: 4 } }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.invitedCount, 1);
  const ids = res.body.events.map((e) => e.id);
  const invites = (await q('SELECT event_id, user_id FROM event_invites WHERE event_id = ANY($1::uuid[])', [ids])).rows;
  assert.equal(invites.length, 4);
  assert.ok(invites.every((r) => r.user_id === friend.id));
  assert.deepEqual(new Set(invites.map((r) => r.event_id)), new Set(ids), 'one invitation per date');
  for (const id of ids) {
    assert.equal((await getEvent(friend, id)).isInvited, true);
    assert.equal((await call('GET', `/events/${id}`, stranger)).status, 404);
  }
  assert.equal((await call('POST', `/events/${ids[2]}/rsvp`, stranger)).status, 404);
  assert.equal((await call('POST', `/events/${ids[2]}/rsvp`, friend)).status, 200, 'the invited person can RSVP to a date');
  // nobody is invited who has no account, and then nothing is saved
  const unknown = await publish(host, { visibility: 'invite_only', invites: ['nobody-here@vt.edu'] });
  assert.equal(unknown.status, 422);
  assert.deepEqual(unknown.body.unknownInvites, ['nobody-here@vt.edu']);
  assert.equal(await countSeries(host), 1, 'only the first series exists');
  assert.equal((await publish(host, { visibility: 'invite_only', invites: [] })).status, 400);
});

test('publishing a series sends no notifications (no flood of one message per date)', real, async () => {
  const host = await newUser(); const friend = await vtUser();
  const before = (await q('SELECT count(*)::int AS n FROM notifications')).rows[0].n;
  const res = await publish(host, { visibility: 'invite_only', invites: [friend.email], recurrence: rule({ end: { kind: 'count', count: 10 } }) });
  assert.equal(res.status, 201);
  assert.equal((await q('SELECT count(*)::int AS n FROM notifications')).rows[0].n, before);
});

// ------------------------------------------------------------------ group events ----------

async function groupWith(owner, ...members) {
  const gid = (await call('POST', '/groups', owner, { name: `Team ${uid().slice(0, 8)}`, type: 'club' })).body.group.id;
  for (const m of members) await call('POST', `/groups/${gid}/join`, m);
  return gid;
}
const linkAll = (gid, user, eventIds) => call('POST', `/groups/${gid}/events`, user, { eventIds });
const linked = async (gid) => (await q('SELECT count(*)::int AS n FROM group_events WHERE group_id = $1', [gid])).rows[0].n;

test('group events: every date of a series can be linked to the group in one step, and members see them all', real, async () => {
  const owner = await newUser(); const member = await newUser(); const outsider = await newUser();
  const gid = await groupWith(owner, member);
  const res = await publish(owner, { title: 'Club meeting', recurrence: rule({ end: { kind: 'count', count: 6 } }) });
  const ids = res.body.events.map((e) => e.id);

  const link = await linkAll(gid, owner, ids);
  assert.equal(link.status, 201, JSON.stringify(link.body));
  assert.equal(link.body.linked, 6);
  assert.equal(link.body.duplicates, 0);
  assert.equal(await linked(gid), 6);

  const listed = await call('GET', `/groups/${gid}/events`, member);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.events.map((e) => e.id).sort(), [...ids].sort());
  assert.ok(listed.body.events.every((e) => e.seriesId === res.body.series.id));
  assert.deepEqual(listed.body.events.map((e) => e.seriesIndex).sort(), [0, 1, 2, 3, 4, 5]);
  assert.equal((await call('GET', `/groups/${gid}/events`, outsider)).status, 403, 'group permissions are unchanged');

  // doing it again is harmless
  const again = await linkAll(gid, owner, ids);
  assert.equal(again.status, 200);
  assert.deepEqual([again.body.linked, again.body.duplicates], [0, 6]);
  assert.equal(await linked(gid), 6);
  // the one-event-at-a-time link still works the way it always did
  const gid2 = await groupWith(owner);
  const lone = (await publish(owner, { recurrence: null })).body.event;
  assert.equal((await call('POST', `/groups/${gid2}/events`, owner, { eventId: lone.id })).status, 201);
  assert.equal(await linked(gid2), 1);
});

test('group events: only an owner or admin who also hosts the events can link them, and a bad batch links nothing', real, async () => {
  const owner = await newUser(); const member = await newUser(); const outsider = await newUser();
  const gid = await groupWith(owner, member);
  const mine = (await publish(owner, { recurrence: rule({ end: { kind: 'count', count: 3 } }) })).body.events.map((e) => e.id);
  const members = (await publish(member, { recurrence: rule({ end: { kind: 'count', count: 3 } }) })).body.events.map((e) => e.id);

  const asMember = await linkAll(gid, member, members);
  assert.equal(asMember.status, 403);
  assert.equal(asMember.body.code, 'not-a-manager', 'a plain member cannot add events, even their own');
  const asOutsider = await linkAll(gid, outsider, mine);
  assert.equal(asOutsider.status, 403);
  assert.equal(asOutsider.body.code, 'not-a-member');
  const notHost = await linkAll(gid, owner, members);
  assert.equal(notHost.status, 403);
  assert.equal(notHost.body.code, 'not-event-host', 'the owner cannot link events another person hosts');
  const mixed = await linkAll(gid, owner, [...mine, members[0]]);
  assert.equal(mixed.status, 403);
  assert.equal(await linked(gid), 0, 'one wrong event and none of the batch was linked');
  assert.equal((await linkAll(uid(), owner, mine)).status, 404, 'unknown group');
  assert.equal((await linkAll(gid, owner, [...mine, uid()])).status, 404, 'an unknown event');
  assert.equal(await linked(gid), 0);

  for (const eventIds of [[], 'x', [mine[0], mine[0]], ['nope'], [5], Array.from({ length: 53 }, () => uid()), [null]]) {
    assert.equal((await call('POST', `/groups/${gid}/events`, owner, { eventIds })).status, 400, JSON.stringify(eventIds).slice(0, 60));
  }
  assert.equal((await call('POST', `/groups/${gid}/events`, null, { eventIds: mine })).status, 401);
  assert.equal(await linked(gid), 0);

  // a promoted admin may link (they also host the events)
  await H.setRole(gid, member.id, 'admin');
  assert.equal((await linkAll(gid, member, members)).status, 201);
  assert.equal(await linked(gid), 3);
});

test('group events: an event that already belongs to another group, or was cancelled, stops the whole batch', real, async () => {
  const owner = await newUser();
  const g1 = await groupWith(owner); const g2 = await groupWith(owner);
  const ids = (await publish(owner, { recurrence: rule({ end: { kind: 'count', count: 4 } }) })).body.events.map((e) => e.id);
  assert.equal((await call('POST', `/groups/${g2}/events`, owner, { eventId: ids[1] })).status, 201, 'one date is in the other group already');
  const clash = await linkAll(g1, owner, ids);
  assert.equal(clash.status, 409);
  assert.equal(clash.body.code, 'event-in-other-group');
  assert.equal(await linked(g1), 0, 'none of the four was linked to the first group');
  assert.equal(await linked(g2), 1, 'and the other group is unchanged');

  await call('DELETE', `/events/${ids[3]}`, owner);
  const cancelled = await linkAll(g1, owner, [ids[0], ids[2], ids[3]]);
  assert.equal(cancelled.status, 409);
  assert.equal(cancelled.body.code, 'cancelled');
  assert.equal(await linked(g1), 0);
  assert.equal((await linkAll(g1, owner, [ids[0], ids[2]])).status, 201, 'the rest can be linked');
  assert.equal(await linked(g1), 2);
});

test('group events: unlinking one date keeps the event, and it can be linked again', real, async () => {
  const owner = await newUser();
  const gid = await groupWith(owner);
  const res = await publish(owner, { recurrence: rule({ end: { kind: 'count', count: 3 } }) });
  const ids = res.body.events.map((e) => e.id);
  assert.equal((await linkAll(gid, owner, ids)).status, 201);
  assert.equal((await call('DELETE', `/groups/${gid}/events/${ids[1]}`, owner)).status, 200, 'unlink one date');
  assert.equal(await linked(gid), 2);
  assert.equal((await eventsOf(res.body.series.id)).length, 3, 'unlinking never deletes the event');
  assert.equal((await linkAll(gid, owner, ids)).body.linked, 1, 'and the missing date can be linked again');
});
