// How repeating events appear in lists (mobile/src/lib/events/series.ts): one card per series showing its next date, the "Repeats ..."
// label, and the "all dates" list. Pure functions, no database. Needs Node 22.18+ to load the TypeScript (skips itself on older versions).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const needsTs = { skip: !process.features.typescript && 'needs Node 22.18+ to run the TypeScript file' };
const series = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'mobile', 'src', 'lib', 'events', 'series.ts')).href);

const DAY = 24 * 3600 * 1000;
const NOW = Date.parse('2026-12-05T17:00:00Z');
const at = (days, hours = 19) => new Date(NOW + days * DAY + (hours - 12) * 3600 * 1000).toISOString();
// an event, shaped like the app's RallyEvent for the fields the series code reads
let n = 0;
const ev = (over = {}) => ({ id: over.id ?? `e${String(++n).padStart(3, '0')}`, startsAt: at(1), status: 'active', seriesId: null, seriesIndex: null, ...over });
// a whole series: dates `days` from now, in order
const makeSeries = (sid, days, over = {}) => days.map((d, i) => ev({ id: `${sid}-${i}`, seriesId: sid, seriesIndex: i, startsAt: at(d), ...over }));
const ids = (list) => list.map((e) => e.id);
// what the Browse feed hands to the series code: dates that are active and not over
const over = (e) => Date.parse(e.startsAt) + 2 * 3600 * 1000 <= NOW; // same rule as the app: no end time = 2 hours
const feedInput = (events) => events.filter((e) => e.status === 'active' && !over(e));

test('the label says how the event repeats', needsTs, async () => {
  const { repeatLabel } = await series();
  assert.equal(repeatLabel('daily'), 'Repeats daily');
  assert.equal(repeatLabel('weekly'), 'Repeats weekly');
  assert.equal(repeatLabel('monthly'), 'Repeats monthly');
  for (const none of [null, undefined, '', 'yearly', 'WEEKLY']) assert.equal(repeatLabel(none), null, String(none));
});

test('a series becomes ONE entry: its first date; ordinary events are untouched', needsTs, async () => {
  const { collapseSeries } = await series();
  const a = makeSeries('A', [1, 8, 15, 22]);
  const single1 = ev({ id: 'single1', startsAt: at(2) });
  const single2 = ev({ id: 'single2', startsAt: at(9) });
  const out = collapseSeries([single1, ...a, single2]);
  assert.deepEqual(ids(out), ['single1', 'A-0', 'single2']);
  assert.deepEqual(ids(collapseSeries([single1, single2])), ['single1', 'single2'], 'only ordinary events: nothing changes');
  assert.deepEqual(collapseSeries([]), []);
});

test('several series and ordinary events together: each series keeps its own next date, in the original order', needsTs, async () => {
  const { collapseSeries } = await series();
  const a = makeSeries('A', [2, 9, 16]);
  const b = makeSeries('B', [1, 3, 5]);
  const c = makeSeries('C', [4, 11]);
  const s = ev({ id: 'solo', startsAt: at(6) });
  // interleaved on purpose
  const mixed = [a[0], b[0], s, a[1], c[0], b[1], a[2], c[1], b[2]];
  assert.deepEqual(ids(collapseSeries(mixed)), ['A-0', 'B-0', 'solo', 'C-0']);
});

test('which date is kept never depends on the order the list arrives in', needsTs, async () => {
  const { collapseSeries } = await series();
  const all = [...makeSeries('A', [3, 10, 17, 24]), ...makeSeries('B', [1, 2, 9]), ev({ id: 'solo', startsAt: at(5) })];
  const expected = new Set(['A-0', 'B-0', 'solo']);
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let round = 0; round < 200; round++) {
    const shuffled = [...all].sort(() => rand() - 0.5);
    assert.deepEqual(new Set(ids(collapseSeries(shuffled))), expected, `round ${round}`);
  }
});

test('two dates that start at the same moment: the lower position wins, then the id (so it is always the same one)', needsTs, async () => {
  const { collapseSeries } = await series();
  const d1 = ev({ id: 'zzz', seriesId: 'S', seriesIndex: 1, startsAt: at(2) });
  const d0 = ev({ id: 'aaa', seriesId: 'S', seriesIndex: 5, startsAt: at(2) });
  assert.deepEqual(ids(collapseSeries([d0, d1])), ['zzz']);
  assert.deepEqual(ids(collapseSeries([d1, d0])), ['zzz']);
  const x = ev({ id: 'b', seriesId: 'T', seriesIndex: 0, startsAt: at(2) });
  const y = ev({ id: 'a', seriesId: 'T', seriesIndex: 0, startsAt: at(2) });
  assert.deepEqual(ids(collapseSeries([x, y])), ['a']);
});

test('it never changes or loses what it was given (same objects, input untouched)', needsTs, async () => {
  const { collapseSeries } = await series();
  const list = [...makeSeries('A', [1, 8, 15]), ev({ id: 'solo' })];
  const copy = JSON.stringify(list);
  const out = collapseSeries(list);
  assert.equal(JSON.stringify(list), copy, 'input unchanged');
  assert.ok(out.every((e) => list.includes(e)), 'only ever returns the very events it was given');
  assert.equal(list.length, 4);
});

test('a series of 52 dates is still one entry', needsTs, async () => {
  const { collapseSeries } = await series();
  const dates = makeSeries('BIG', Array.from({ length: 52 }, (_, i) => i + 1));
  assert.deepEqual(ids(collapseSeries(dates)), ['BIG-0']);
});

// ------------------------------------------------------------------ the next date: cancelled and past ----------

test('the next date skips dates that are over, and dates that were cancelled', needsTs, async () => {
  const { collapseSeries } = await series();
  const dates = makeSeries('A', [-14, -7, 0.3, 7, 14, 21]); // two over, one later today, three coming
  dates[2].status = 'cancelled'; // later today: cancelled
  dates[3].status = 'cancelled'; // next week: cancelled too
  const shown = collapseSeries(feedInput(dates));
  assert.deepEqual(ids(shown), ['A-4'], 'the next date that is both still coming and not cancelled');
});

test('a series whose dates are all cancelled or over does not appear at all', needsTs, async () => {
  const { collapseSeries } = await series();
  const dead = makeSeries('DEAD', [-7, 1, 8]);
  dead[1].status = 'cancelled';
  dead[2].status = 'cancelled';
  const live = makeSeries('ALIVE', [2, 9]);
  assert.deepEqual(ids(collapseSeries(feedInput([...dead, ...live]))), ['ALIVE-0']);
});

test('a cancelled FIRST date does not make the card show a cancelled date', needsTs, async () => {
  const { collapseSeries } = await series();
  const dates = makeSeries('A', [1, 8, 15]);
  dates[0].status = 'cancelled';
  const shown = collapseSeries(feedInput(dates));
  assert.deepEqual(ids(shown), ['A-1']);
  assert.equal(shown[0].status, 'active');
});

test('"more dates" counts the OTHER dates that can still be joined', needsTs, async () => {
  const { moreDatesCount } = await series();
  const dates = makeSeries('A', [-7, 1, 8, 15, 22]);
  dates[3].status = 'cancelled';
  const isOver = (e) => over(e);
  assert.equal(moreDatesCount(dates, dates[1], isOver), 2, 'the 8th and the 22nd: not itself, not the cancelled one, not the one that is over');
  assert.equal(moreDatesCount(dates, dates[4], isOver), 2);
  assert.equal(moreDatesCount([ev({ id: 'solo' })], ev({ id: 'solo' }), isOver), 0, 'an ordinary event has none');
  assert.equal(moreDatesCount(dates, ev({ id: 'x' }), isOver), 0);
  const other = makeSeries('B', [1, 2, 3]);
  assert.equal(moreDatesCount([...dates, ...other], dates[1], isOver), 2, 'dates of other series are not counted');
});

// ------------------------------------------------------------------ the "all dates" list ----------

test('"all dates": every date that is not over, in order, cancelled ones included; nothing from other series', needsTs, async () => {
  const { upcomingDates } = await series();
  const a = makeSeries('A', [-7, 15, 1, 8]); // out of order on purpose
  a[3].status = 'cancelled';
  const b = makeSeries('B', [2, 3]);
  const solo = ev({ id: 'solo' });
  const list = upcomingDates([...b, ...a, solo], 'A', over);
  assert.deepEqual(ids(list), ['A-2', 'A-3', 'A-1'], 'the over date is left out; the rest are in date order; the cancelled one is shown');
  assert.equal(list.find((e) => e.id === 'A-3').status, 'cancelled');
  assert.deepEqual(upcomingDates([...a, solo], null, over), []);
  assert.deepEqual(upcomingDates([...a, solo], undefined, over), []);
  assert.deepEqual(upcomingDates([...a, solo], 'no-such-series', over), []);
});

// ------------------------------------------------------------------ the Browse feed ----------

const startedAnHourAgo = new Date(NOW - 3600 * 1000).toISOString(); // a 2-hour event that is half over
const isLiveNow = (e) => Date.parse(e.startsAt) <= NOW && NOW < Date.parse(e.startsAt) + 2 * 3600 * 1000;

test('feed: a series is one card; a date that is happening now shows only under Happening Now', needsTs, async () => {
  const { collapseForFeed } = await series();
  const a = makeSeries('A', [0, 7, 14]);
  a[0].startsAt = startedAnHourAgo; // the first date started an hour ago and is still going
  const b = makeSeries('B', [1, 8]);
  const feed = collapseForFeed(feedInput([...a, ...b, ev({ id: 'solo', startsAt: at(3) })]), { hideLive: false, isLive: isLiveNow });
  assert.deepEqual(ids(feed.live), ['A-0']);
  assert.deepEqual(ids(feed.rest), ['B-0', 'solo']);
  const everyone = [...feed.live, ...feed.rest];
  assert.equal(new Set(everyone.map((e) => e.seriesId).filter(Boolean)).size, everyone.filter((e) => e.seriesId).length, 'no series appears twice, in either list');
});

test('feed: with "hide live" on, the series still shows its NEXT date instead of vanishing', needsTs, async () => {
  const { collapseForFeed } = await series();
  const a = makeSeries('A', [0, 7, 14]);
  a[0].startsAt = startedAnHourAgo;
  const feed = collapseForFeed(feedInput(a), { hideLive: true, isLive: isLiveNow });
  assert.deepEqual(ids(feed.live), []);
  assert.deepEqual(ids(feed.rest), ['A-1']);
  const single = collapseForFeed(feedInput([ev({ id: 'liveSolo', startsAt: startedAnHourAgo })]), { hideLive: true, isLive: isLiveNow });
  assert.deepEqual([...single.live, ...single.rest], [], 'an ordinary live event is hidden as before');
});

test('feed: ordinary events behave exactly as they did before', needsTs, async () => {
  const { collapseForFeed } = await series();
  const events = [ev({ id: 'a', startsAt: at(3) }), ev({ id: 'live1', startsAt: startedAnHourAgo }), ev({ id: 'b', startsAt: at(1) }), ev({ id: 'c', startsAt: at(9) })];
  const feed = collapseForFeed(feedInput(events), { hideLive: false, isLive: isLiveNow });
  assert.deepEqual(ids(feed.live), ['live1']);
  assert.deepEqual(ids(feed.rest), ['a', 'b', 'c'], 'same events, same order');
});

test('feed: filters decide which dates qualify FIRST, then the series shrinks to its first qualifying date', needsTs, async () => {
  const { collapseSeries } = await series();
  const dates = makeSeries('A', [1, 2, 3, 4]);
  const tuesday = dates[2]; // pretend the "Tomorrow plus 2" filter only matches this date
  const qualifying = feedInput(dates).filter((e) => e === tuesday);
  assert.deepEqual(ids(collapseSeries(qualifying)), ['A-2'], 'the date that matches the filter is the one shown');
  // collapsing first would have shown the wrong date and lost the match
  assert.deepEqual(ids(collapseSeries(feedInput(dates)).filter((e) => e === tuesday)), [], 'which is why the order matters');
});

// ------------------------------------------------------------------ visibility ----------

test('visibility: the code can only ever show dates it was given (so a hidden date can never appear)', needsTs, async () => {
  const { collapseSeries, collapseForFeed, upcomingDates, moreDatesCount } = await series();
  // the server only sends a person the dates they may see; here they can see dates 3 and 4 of a 6-date series
  const seen = makeSeries('A', [1, 8, 15, 22, 29, 36]).slice(2, 4);
  const visible = new Set(ids(seen));
  assert.ok(ids(collapseSeries(seen)).every((id) => visible.has(id)));
  const feed = collapseForFeed(seen, { hideLive: false, isLive: () => false });
  assert.ok([...feed.live, ...feed.rest].every((e) => visible.has(e.id)));
  assert.ok(upcomingDates(seen, 'A', () => false).every((e) => visible.has(e.id)));
  assert.equal(moreDatesCount(seen, seen[0], () => false), 1, 'counts only what they can see');
  assert.deepEqual(ids(collapseSeries(seen)), ['A-2'], 'and the next date is the first one THEY can see');
  assert.deepEqual(collapseSeries([]), [], 'someone who can see none of the dates sees none');
});
