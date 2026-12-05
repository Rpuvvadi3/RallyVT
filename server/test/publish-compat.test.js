// Publishing safely when the server may be OLDER than the app (mobile/src/features/create-event/publish.ts).
//
// An older server doesn't know about repeating events: it has no /capabilities route, ignores the repeat rule, and creates only the
// first date. These tests run the app's real publish code against real HTTP servers, including a simulated old one, and check that:
//  - a repeating event is NEVER sent to a server that can't publish it (and the form is left alone: the app just gets "unsupported")
//  - a server that claims to support it but returns an incomplete series is reported as a PARTIAL publish, never as success,
//    and nothing is sent twice
//  - an ordinary single event publishes exactly as before, to old and new servers alike, without any extra request
// Needs Node 22.18+ to load the TypeScript (skips itself on older versions). Part 3 also needs the real local database.
const H = require('./harness');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('path');
const { pathToFileURL } = require('url');

const app = require('../src/app');
const R = require('../src/events/recurrence');
const { uid, newUser } = H;
const needsTs = { skip: !process.features.typescript && 'needs Node 22.18+ to run the TypeScript file' };
const needsDb = { skip: (!process.features.typescript && 'needs Node 22.18+') || (!H.REAL && 'needs TEST_DATABASE_URL (real PostgreSQL)') };
const pub = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'mobile', 'src', 'features', 'create-event', 'publish.ts')).href);

const DAY = 24 * 3600 * 1000;
const NY = 'America/New_York';

// ---------------------------------------------------------------- helpers ----------

// The app's network connection, pointed at a test server (same shape as the real one in api.ts)
const transportFor = (base, token) => async ({ method, path: p, body, timeoutMs }) => {
  try {
    const res = await fetch(base + p, {
      method,
      headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    let parsed = null;
    try { parsed = await res.json(); } catch { parsed = null; }
    return { status: res.status, body: parsed };
  } catch {
    return null;
  }
};

// Every fake server is closed after each test, even when an assertion fails (an open server would keep the test process alive forever,
// so a failing test would hang instead of reporting the failure)
const openServers = [];
test.afterEach(() => {
  for (const close of openServers.splice(0)) {
    try {
      close();
    } catch {
      // already closed
    }
  }
});

// A tiny HTTP server whose behaviour each test decides. handler(method, path, body) -> { status, json } | 'hang'. Records every request.
async function fakeServer(handler) {
  const calls = [];
  const sockets = new Set();
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    calls.push(`${req.method} ${req.url}`);
    const out = await handler(req.method, req.url, body);
    if (out === 'hang') return; // never answers
    res.writeHead(out.status, { 'content-type': 'application/json' });
    res.end(out.json === undefined ? '' : JSON.stringify(out.json));
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((r) => server.listen(0, r));
  const close = () => { for (const s of sockets) s.destroy(); server.close(); };
  openServers.push(close);
  return { base: `http://127.0.0.1:${server.address().port}`, calls, close };
}

const singleRow = (id, over = {}) => ({ id, title: 'Study group', visibility: 'public', starts_at: new Date(Date.now() + 3 * DAY).toISOString(), location_name: 'Newman Library', ...over });

// What the OLD server (before repeating events existed) does: no /capabilities, and POST /events saves ONE event and says "created"
const oldServer = () => fakeServer((method, url, body) => {
  if (method === 'POST' && url === '/events') return { status: 201, json: { event: singleRow(body.id), invitedCount: 0 } };
  return { status: 404, json: { error: 'Not found' } };
});

// A complete, correct answer for a repeating publish of `n` dates
function seriesAnswer(n, over = {}) {
  const sid = uid();
  const events = Array.from({ length: n }, (_, i) => singleRow(uid(), { series_id: sid, series_index: i, starts_at: new Date(Date.now() + (3 + i) * DAY).toISOString() }));
  return { event: events[0], events, series: { id: sid, timezone: NY, startDate: '2026-12-09', occurrenceCount: n, stoppedBy: 'rule' }, invitedCount: 0, ...over };
}
// A server that supports repeats and answers correctly
const newServer = (n = 5) => fakeServer((method, url) => {
  if (method === 'GET' && url === '/capabilities') return { status: 200, json: { version: 1, features: { recurringEvents: true, bringItems: true }, limits: { maxOccurrences: 52, horizonDays: 366 } } };
  if (method === 'POST' && url === '/events') return { status: 201, json: seriesAnswer(n) };
  return { status: 404, json: {} };
});

const payload = (over = {}) => ({
  id: uid(), title: 'Study group', description: null, category: 'study', tags: [], bringItems: [], startsAt: new Date(Date.now() + 3 * DAY).toISOString(),
  endsAt: new Date(Date.now() + 3 * DAY + 7200000).toISOString(), rsvpDeadline: null, cancelDeadline: null, locationName: 'Newman Library', locationDetails: null,
  latitude: 37.2288, longitude: -80.4194, capacity: null, waitlistEnabled: true, reminders: '1h', visibility: 'public', invites: [], ...over,
});
const repeatPayload = (over = {}) => payload({
  recurrence: { frequency: 'daily', weekdays: [], end: { kind: 'count', count: 5 }, timezone: NY, start: { date: '2026-12-09', startMin: 1140, endMin: 1260 } }, ...over,
});

test.beforeEach(async () => {
  if (process.features.typescript) (await pub()).resetSupportCache();
});

// ---------------------------------------------------------------- 1. an older / unready server: nothing is sent ----------

test('an OLD server: a repeating publish sends NOTHING and the app is told it is unsupported', needsTs, async () => {
  const { publishEvent } = await pub();
  const s = await oldServer();
  const result = await publishEvent(transportFor(s.base), repeatPayload(), { expectedDates: 5 });
  s.close();
  assert.deepEqual(result, { kind: 'unsupported' });
  assert.deepEqual(s.calls, ['GET /capabilities'], 'it only asked; it never sent the event (which the old server would have turned into ONE event)');
});

test('the same OLD server still publishes an ordinary single event exactly as before, with no extra request', needsTs, async () => {
  const { publishEvent } = await pub();
  const s = await oldServer();
  const p = payload();
  const result = await publishEvent(transportFor(s.base), p);
  s.close();
  assert.equal(result.kind, 'created');
  assert.equal(result.event.id, p.id);
  assert.deepEqual(result.events.map((e) => e.id), [p.id]);
  assert.equal(result.series, null);
  assert.equal(result.replay, false);
  assert.deepEqual(s.calls, ['POST /events'], 'no capability check for a single event');
});

test('a server whose database is not updated says "no" and nothing is sent', needsTs, async () => {
  const { publishEvent } = await pub();
  const s = await fakeServer((m, url) => (url === '/capabilities' ? { status: 200, json: { version: 1, features: { recurringEvents: false } } } : { status: 201, json: { event: singleRow('x') } }));
  const result = await publishEvent(transportFor(s.base), repeatPayload());
  s.close();
  assert.deepEqual(result, { kind: 'unsupported' });
  assert.deepEqual(s.calls, ['GET /capabilities']);
});

test('an odd answer from /capabilities (a web page, no features, wrong type) is "no", never "yes"', needsTs, async () => {
  const { interpretCapabilities } = await pub();
  for (const [status, body] of [
    [200, null], [200, {}], [200, 'ok'], [200, '<html>'], [200, { features: null }], [200, { features: {} }], [200, { features: { recurringEvents: 'true' } }],
    [200, { features: { recurringEvents: 1 } }], [200, { features: { recurringEvents: false } }], [200, { feature: { recurringEvents: true } }], [404, { features: { recurringEvents: true } }], [405, null],
  ]) {
    assert.equal(interpretCapabilities(status, body), 'unsupported', `${status} ${JSON.stringify(body)}`);
  }
  assert.equal(interpretCapabilities(200, { features: { recurringEvents: true } }), 'supported');
});

test('when the server cannot be asked (error, login problem, no connection, no answer) nothing is sent and the app is told it is unverified', needsTs, async () => {
  const { publishEvent, interpretCapabilities } = await pub();
  for (const status of [500, 502, 503, 504, 401, 403, 429, 302]) assert.equal(interpretCapabilities(status, {}), 'unknown', String(status));

  for (const status of [500, 503, 401]) {
    const s = await fakeServer((m, url) => (url === '/capabilities' ? { status, json: { error: 'x' } } : { status: 201, json: { event: singleRow('x') } }));
    const result = await publishEvent(transportFor(s.base), repeatPayload());
    s.close();
    assert.deepEqual(result, { kind: 'unverified' }, `capabilities answered ${status}`);
    assert.deepEqual(s.calls, ['GET /capabilities'], `nothing sent after a ${status}`);
  }
  const down = await fakeServer(() => ({ status: 200, json: {} }));
  const base = down.base;
  down.close(); // nothing is listening any more
  assert.deepEqual(await publishEvent(transportFor(base), repeatPayload()), { kind: 'unverified' }, 'connection refused');

  const hung = await fakeServer(() => 'hang');
  const result = await publishEvent(transportFor(hung.base), repeatPayload(), { capabilityTimeoutMs: 150 });
  hung.close();
  assert.deepEqual(result, { kind: 'unverified' }, 'no answer in time');
  assert.deepEqual(hung.calls, ['GET /capabilities']);
});

// ---------------------------------------------------------------- 2. a server that supports repeats ----------

test('an up-to-date server: ask first, then publish, and the whole series is reported', needsTs, async () => {
  const { publishEvent } = await pub();
  const s = await newServer(5);
  const result = await publishEvent(transportFor(s.base), repeatPayload(), { expectedDates: 5 });
  s.close();
  assert.equal(result.kind, 'created');
  assert.equal(result.events.length, 5);
  assert.deepEqual(result.events.map((e) => e.series_index), [0, 1, 2, 3, 4]);
  assert.equal(result.series.occurrenceCount, 5);
  assert.equal(result.event.id, result.events[0].id);
  assert.deepEqual(s.calls, ['GET /capabilities', 'POST /events']);
});

test('"supported" is remembered for the session, so a retry is never blocked by a flaky check; "no" is asked again every time', needsTs, async () => {
  const { publishEvent } = await pub();
  let mode = 'old';
  const s = await fakeServer((method, url) => {
    if (url === '/capabilities') return mode === 'old' ? { status: 404, json: {} } : { status: 200, json: { features: { recurringEvents: true } } };
    return { status: 201, json: seriesAnswer(3) };
  });
  const t = transportFor(s.base);
  assert.equal((await publishEvent(t, repeatPayload(), { expectedDates: 3 })).kind, 'unsupported');
  assert.equal((await publishEvent(t, repeatPayload(), { expectedDates: 3 })).kind, 'unsupported');
  assert.equal(s.calls.filter((c) => c === 'GET /capabilities').length, 2, '"no" is not remembered');
  mode = 'new'; // the server gets updated
  assert.equal((await publishEvent(t, repeatPayload(), { expectedDates: 3 })).kind, 'created');
  assert.equal((await publishEvent(t, repeatPayload(), { expectedDates: 3 })).kind, 'created');
  assert.equal(s.calls.filter((c) => c === 'GET /capabilities').length, 3, 'after a "yes" it is not asked again');
  s.close();
});

test('a retry (the same request again) of a repeating publish returns the saved series as a normal success', needsTs, async () => {
  const { publishEvent } = await pub();
  const answer = seriesAnswer(4);
  const s = await fakeServer((method, url) => (url === '/capabilities' ? { status: 200, json: { features: { recurringEvents: true } } } : { status: 200, json: { ...answer, replay: true } }));
  const result = await publishEvent(transportFor(s.base), repeatPayload(), { expectedDates: 4 });
  s.close();
  assert.equal(result.kind, 'created');
  assert.equal(result.replay, true);
  assert.equal(result.events.length, 4);
});

test('after the server says yes, the usual answers still map as before (errors, conflicts, lost answers)', needsTs, async () => {
  const { publishEvent } = await pub();
  for (const [status, json, expected] of [
    [400, { error: 'Please fix', fields: { recurrence: 'bad' } }, 'invalid'], [422, { error: 'x', fields: { invites: 'x' }, unknownInvites: ['a@vt.edu'] }, 'invalid'],
    [401, {}, 'unauthorized'], [409, {}, 'conflict'], [503, { error: 'not ready' }, 'unavailable'], [500, {}, 'failed'], [418, {}, 'failed'],
    [502, {}, 'unknown'], [504, {}, 'unknown'], [201, {}, 'unknown'], [200, { nothing: true }, 'unknown'],
  ]) {
    const s = await fakeServer((m, url) => (url === '/capabilities' ? { status: 200, json: { features: { recurringEvents: true } } } : { status, json }));
    const result = await publishEvent(transportFor(s.base), repeatPayload(), { expectedDates: 5 });
    s.close();
    assert.equal(result.kind, expected, `${status} -> ${expected}`);
  }
});

test('a lost answer to the publish itself is "unknown" (safe to retry, the same request id), never "partial"', needsTs, async () => {
  const { publishEvent } = await pub();
  let posts = 0;
  const s = await fakeServer((method, url) => {
    if (url === '/capabilities') return { status: 200, json: { features: { recurringEvents: true } } };
    posts++;
    return { status: 502, json: {} };
  });
  const result = await publishEvent(transportFor(s.base), repeatPayload(), { expectedDates: 5 });
  s.close();
  assert.deepEqual(result, { kind: 'unknown' });
  assert.equal(posts, 1);
});

// ---------------------------------------------------------------- 3. an incomplete series is never "published!" ----------

test('a server that LOOKS supported but only creates the first date: reported as partial, not success, and sent only once', needsTs, async () => {
  const { publishEvent } = await pub();
  let posts = 0;
  const s = await fakeServer((method, url, body) => {
    if (url === '/capabilities') return { status: 200, json: { features: { recurringEvents: true } } };
    posts++;
    return { status: 201, json: { event: singleRow(body.id), invitedCount: 0 } }; // an old server's answer: one event, no series
  });
  const result = await publishEvent(transportFor(s.base), repeatPayload(), { expectedDates: 5 });
  s.close();
  assert.equal(result.kind, 'partial');
  assert.equal(result.created, 1);
  assert.equal(result.expected, 5);
  assert.match(result.reason, /repeating series/);
  assert.equal(posts, 1, 'no automatic retry');
});

test('every way an answer can be incomplete or inconsistent is a partial publish', needsTs, async () => {
  const { verifySeries } = await pub();
  const good = () => seriesAnswer(4);
  assert.equal(verifySeries(good(), 4).ok, true, 'control: the good answer passes');

  const mutations = {
    'no series': (b) => { delete b.series; },
    'series is not an object': (b) => { b.series = 'x'; },
    'series has no id': (b) => { delete b.series.id; },
    'no list of dates': (b) => { delete b.events; },
    'dates is not a list': (b) => { b.events = 'x'; },
    'fewer dates than the series says': (b) => { b.events.pop(); },
    'more dates than the series says': (b) => { b.events.push({ ...b.events[0], id: uid(), series_index: 9 }); },
    'only one date': (b) => { b.events = [b.events[0]]; b.series.occurrenceCount = 1; },
    'count is not a number': (b) => { b.series.occurrenceCount = '4'; },
    'count above 52': (b) => { b.series.occurrenceCount = 53; },
    'a date repeated': (b) => { b.events[2] = { ...b.events[1] }; },
    'a date with no id': (b) => { delete b.events[1].id; },
    'a date from another series': (b) => { b.events[2].series_id = uid(); },
    'a date with no series': (b) => { b.events[2].series_id = null; },
    'positions repeated': (b) => { b.events[3].series_index = 1; },
    'a position out of range': (b) => { b.events[3].series_index = 7; },
    'a negative position': (b) => { b.events[0].series_index = -1; },
    'a fractional position': (b) => { b.events[1].series_index = 1.5; },
    'no positions': (b) => { for (const e of b.events) delete e.series_index; },
    'the first date is not the first event': (b) => { b.event = b.events[2]; },
    'no first event': (b) => { delete b.event; },
    'the rule was met but the count differs from the preview': (b) => { b.series.stoppedBy = 'rule'; },
  };
  for (const [label, mutate] of Object.entries(mutations)) {
    const body = good();
    mutate(body);
    const out = verifySeries(body, label.startsWith('the rule was met') ? 9 : 4);
    assert.equal(out.ok, false, label);
    assert.ok(out.reason && typeof out.created === 'number', label);
  }
  assert.equal(verifySeries(null, 4).ok, false);
  assert.equal(verifySeries(undefined, 4).ok, false);
  assert.equal(verifySeries({}, 4).created, 0, 'an empty answer created nothing it knows of');
});

test('a series that was legitimately cut short by the 52-date or 366-day limit is a normal success', needsTs, async () => {
  const { verifySeries } = await pub();
  for (const stoppedBy of ['horizon', 'max']) {
    const body = seriesAnswer(12);
    body.series.stoppedBy = stoppedBy;
    assert.equal(verifySeries(body, 20).ok, true, `${stoppedBy}: 12 of the 20 the preview showed`);
    assert.equal(verifySeries(body, null).ok, true);
  }
  const rule = seriesAnswer(12);
  assert.equal(verifySeries(rule, 12).ok, true, 'rule met, same count as the preview');
  assert.equal(verifySeries(rule, null).ok, true, 'no preview count to compare');
  assert.equal(verifySeries(seriesAnswer(52), 52).ok, true, '52 is allowed');
});

test('events out of order in the answer are put in order, and the result lists every date', needsTs, async () => {
  const { verifySeries } = await pub();
  const body = seriesAnswer(5);
  body.events.reverse();
  const out = verifySeries(body, 5);
  assert.equal(out.ok, true);
  assert.deepEqual(out.events.map((e) => e.series_index), [0, 1, 2, 3, 4]);
});

// ---------------------------------------------------------------- 4. ordinary events are untouched ----------

test('an ordinary event: no capability request, no series checks, the same answers as always', needsTs, async () => {
  const { publishEvent } = await pub();
  for (const [status, json, expected] of [[201, { event: singleRow('a'), invitedCount: 2 }, 'created'], [200, { event: singleRow('a'), replay: true }, 'created'], [400, { error: 'x', fields: {} }, 'invalid'], [409, {}, 'conflict'], [503, {}, 'unavailable'], [502, {}, 'unknown']]) {
    const s = await fakeServer(() => ({ status, json }));
    const result = await publishEvent(transportFor(s.base), payload());
    s.close();
    assert.equal(result.kind, expected, `${status}`);
    assert.deepEqual(s.calls, ['POST /events'], 'one request, no capability check');
    if (expected === 'created') {
      assert.equal(result.events.length, 1);
      assert.equal(result.series, null);
    }
  }
  const noAnswer = await fakeServer(() => 'hang');
  noAnswer.close();
  assert.deepEqual(await publishEvent(transportFor(noAnswer.base), payload()), { kind: 'unknown' }, 'no answer: unknown, as before');
});

test('an ordinary event is never held to the series checks, even if a server happens to send extra fields', needsTs, async () => {
  const { publishEvent } = await pub();
  const s = await fakeServer(() => ({ status: 201, json: { event: singleRow('e1'), events: [singleRow('e1')], series: null, invitedCount: 0 } }));
  const result = await publishEvent(transportFor(s.base), payload());
  s.close();
  assert.equal(result.kind, 'created');
  assert.equal(result.series, null);
});

// ---------------------------------------------------------------- 5. against the REAL current server ----------

// The database is locked once for the whole file (other test files share it) and cleaned up at the end
test.before(() => H.lock());
test.after(async () => {
  await H.reset();
  await H.close();
});
async function realServer() {
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: async () => { server.close(); await H.reset(); } };
}
const rows = async (host) => (await H.db.query('SELECT count(*)::int AS n FROM events WHERE host_id = $1', [host.id])).rows[0].n;
const seriesCount = async (host) => (await H.db.query('SELECT count(*)::int AS n FROM event_series WHERE host_id = $1', [host.id])).rows[0].n;
function realPayload(over = {}) {
  const day = R.wallClock(Date.now() + 3 * DAY, NY);
  const recurrence = { frequency: 'daily', weekdays: [], end: { kind: 'count', count: 5 }, timezone: NY, start: { date: R.formatIsoDate({ year: day.year, month: day.month, day: day.day }), startMin: 1140, endMin: 1260 } };
  const parsed = R.parseRecurrence(recurrence);
  const first = R.expandOccurrences(parsed.start, parsed.rule, new Date()).occurrences[0];
  return payload({ recurrence, startsAt: first.startsAt.toISOString(), endsAt: first.endsAt.toISOString(), ...over });
}

test('the REAL current server: the app asks, publishes the whole series, and a retry creates nothing new', needsDb, async () => {
  const { publishEvent } = await pub();
  const server = await realServer();
  try {
    const host = await newUser();
    const t = transportFor(server.base, host.token);
    const p = realPayload();
    const first = await publishEvent(t, p, { expectedDates: 5 });
    assert.equal(first.kind, 'created', JSON.stringify(first));
    assert.equal(first.events.length, 5);
    assert.equal(first.series.occurrenceCount, 5);
    assert.equal(first.replay, false);
    assert.equal(await rows(host), 5);
    assert.equal(await seriesCount(host), 1);

    const again = await publishEvent(t, p, { expectedDates: 5 }); // same request id: what a retry sends
    assert.equal(again.kind, 'created');
    assert.equal(again.replay, true);
    assert.deepEqual(again.events.map((e) => e.id), first.events.map((e) => e.id));
    assert.equal(await rows(host), 5, 'no duplicates');
    assert.equal(await seriesCount(host), 1);
  } finally {
    await server.close();
  }
});

test('the REAL current server: an ordinary event still publishes with a single request and no series', needsDb, async () => {
  const { publishEvent } = await pub();
  const server = await realServer();
  try {
    const host = await newUser();
    const calls = [];
    const t = transportFor(server.base, host.token);
    const spy = async (req) => { calls.push(`${req.method} ${req.path}`); return t(req); };
    const result = await publishEvent(spy, payload());
    assert.equal(result.kind, 'created', JSON.stringify(result));
    assert.equal(result.events.length, 1);
    assert.equal(result.series, null);
    assert.deepEqual(calls, ['POST /events']);
    assert.equal(await rows(host), 1);
  } finally {
    await server.close();
  }
});

test('the REAL server, but a connection that loses the series in the answer: partial, and the app does NOT send it again', needsDb, async () => {
  const { publishEvent } = await pub();
  const server = await realServer();
  try {
    const host = await newUser();
    const t = transportFor(server.base, host.token);
    const calls = [];
    // as if an old proxy or server trimmed the answer down to the first event
    const trimming = async (req) => {
      calls.push(`${req.method} ${req.path}`);
      const out = await t(req);
      if (req.method === 'POST' && out && out.body && out.body.events) return { status: out.status, body: { event: out.body.event, invitedCount: out.body.invitedCount } };
      return out;
    };
    const result = await publishEvent(trimming, realPayload(), { expectedDates: 5 });
    assert.equal(result.kind, 'partial');
    assert.equal(result.created, 1);
    assert.equal(result.expected, 5);
    assert.equal(calls.filter((c) => c === 'POST /events').length, 1, 'sent once, never retried automatically');
    assert.equal(await rows(host), 5, 'the server really did create them all; the app just could not confirm it, so it refuses to call it success');
  } finally {
    await server.close();
  }
});
