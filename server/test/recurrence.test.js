// Recurring events, planning only (mobile/src/features/create-event/recurrence.ts and its use in form.ts / draft-codec.ts):
// scheduling, daylight saving time, month ends, limits, validation and drafts. No database. The mobile project has no test
// runner, so the real app code is loaded here; Node runs the TypeScript directly. Needs Node 22.18+ (skips itself on older versions).
//
// US daylight saving dates used below (America/New_York): clocks jump forward Sun 2026-03-08 (02:00 -> 03:00) and fall back
// Sun 2026-11-01 (02:00 -> 01:00). New York is UTC-5 in winter (EST) and UTC-4 in summer (EDT).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { register } = require('node:module');
const { pathToFileURL } = require('url');

const needsTs = { skip: !process.features.typescript && 'needs Node 22.18+ to run the TypeScript files' };
if (process.features.typescript) register('./ts-resolve-hooks.mjs', pathToFileURL(__filename));

const dir = path.join(__dirname, '..', '..', 'mobile', 'src', 'features', 'create-event');
const rec = () => import(pathToFileURL(path.join(dir, 'recurrence.ts')).href);
const form = () => import(pathToFileURL(path.join(dir, 'form.ts')).href);
const codec = () => import(pathToFileURL(path.join(dir, 'draft-codec.ts')).href);

const NY = 'America/New_York';
const NOW = new Date('2026-12-05T17:00:00Z'); // noon in New York
const NOW_EARLY = new Date('2026-01-01T00:00:00Z');
const c = (year, month1, day) => ({ year, month: month1 - 1, day }); // month 1-12, like people write it
const at = (hour, min = 0) => hour * 60 + min;
const start = (year, month1, day, startMin = at(19), endMin = at(21)) => ({ ...c(year, month1, day), startMin, endMin });
const rule = (over = {}) => ({ frequency: 'weekly', weekdays: [3], end: { kind: 'count', count: 4 }, timezone: NY, ...over });
const days = (expansion) => expansion.occurrences.map((o) => `${o.date.year}-${String(o.date.month + 1).padStart(2, '0')}-${String(o.date.day).padStart(2, '0')}`);
const isoStarts = (expansion) => expansion.occurrences.map((o) => o.startsAt.toISOString());

// ------------------------------------------------------------------ time zones ----------

test('limits are 2 to 52 dates and 366 days; the default timezone is Virginia Tech\'s', needsTs, async () => {
  const r = await rec();
  assert.equal(r.RECURRENCE_MIN_OCCURRENCES, 2);
  assert.equal(r.RECURRENCE_MAX_OCCURRENCES, 52);
  assert.equal(r.RECURRENCE_HORIZON_DAYS, 366);
  assert.equal(r.EVENT_TIMEZONE_DEFAULT, 'America/New_York');
  assert.equal(r.timeZoneLabel(NY), 'Eastern Time (Virginia Tech)');
  assert.equal(r.timeZoneLabel('America/Los_Angeles'), 'America/Los Angeles');
});

test('only real IANA timezone names are accepted', needsTs, async () => {
  const { isValidTimeZone } = await rec();
  for (const ok of ['America/New_York', 'America/Los_Angeles', 'Europe/London', 'Asia/Kolkata', 'Pacific/Auckland', 'America/Argentina/Buenos_Aires', 'UTC']) assert.equal(isValidTimeZone(ok), true, ok);
  for (const bad of ['EST', 'eastern', 'New_York', '', ' ', 'America/Nowhere', 'America/', 'GMT+5', 5, null, undefined, {}]) assert.equal(isValidTimeZone(bad), false, String(bad));
});

test('UTC offsets: New York is -5h in winter and -4h in summer; zones without daylight saving never change', needsTs, async () => {
  const { tzOffsetMs } = await rec();
  const H = 3600 * 1000;
  assert.equal(tzOffsetMs(Date.UTC(2026, 0, 15, 12), NY), -5 * H);
  assert.equal(tzOffsetMs(Date.UTC(2026, 6, 15, 12), NY), -4 * H);
  assert.equal(tzOffsetMs(Date.UTC(2026, 0, 15), 'UTC'), 0);
  assert.equal(tzOffsetMs(Date.UTC(2026, 0, 15), 'America/Phoenix'), -7 * H);
  assert.equal(tzOffsetMs(Date.UTC(2026, 6, 15), 'America/Phoenix'), -7 * H);
  assert.equal(tzOffsetMs(Date.UTC(2026, 0, 15), 'Asia/Kolkata'), 5.5 * H);
  assert.equal(tzOffsetMs(Date.UTC(2026, 0, 15), 'Europe/London'), 0);
  assert.equal(tzOffsetMs(Date.UTC(2026, 6, 15), 'Europe/London'), 1 * H);
});

test('a clock time becomes the right moment in each timezone', needsTs, async () => {
  const { wallToInstant } = await rec();
  const iso = (date, min, zone) => new Date(wallToInstant(date, min, zone).ms).toISOString();
  assert.equal(iso(c(2026, 12, 9), at(19), NY), '2026-12-10T00:00:00.000Z'); // 7 PM EST
  assert.equal(iso(c(2026, 7, 1), at(19), NY), '2026-07-01T23:00:00.000Z'); // 7 PM EDT
  assert.equal(iso(c(2026, 12, 9), at(19), 'America/Los_Angeles'), '2026-12-10T03:00:00.000Z');
  assert.equal(iso(c(2026, 12, 9), at(19), 'UTC'), '2026-12-09T19:00:00.000Z');
  assert.equal(iso(c(2026, 12, 9), at(19), 'Pacific/Auckland'), '2026-12-09T06:00:00.000Z'); // UTC+13 in December
  assert.equal(iso(c(2026, 12, 9), at(0), NY), '2026-12-09T05:00:00.000Z', 'midnight');
  assert.equal(iso(c(2026, 12, 9), at(23, 45), NY), '2026-12-10T04:45:00.000Z');
});

test('clocks jump forward: a time that does not exist moves to the first valid moment after the gap and is flagged', needsTs, async () => {
  const { wallToInstant, wallClock } = await rec();
  const gap = wallToInstant(c(2026, 3, 8), at(2, 30), NY);
  assert.equal(gap.adjusted, true);
  assert.equal(new Date(gap.ms).toISOString(), '2026-03-08T07:30:00.000Z');
  assert.equal(wallClock(gap.ms, NY).minutes, at(3, 30), 'it is 3:30 AM on the clock');
  assert.equal(wallToInstant(c(2026, 3, 8), at(2, 0), NY).adjusted, true, '2:00 does not exist either');
  assert.equal(wallToInstant(c(2026, 3, 8), at(3, 0), NY).adjusted, false, '3:00 exists');
  assert.equal(wallToInstant(c(2026, 3, 8), at(1, 59), NY).adjusted, false, '1:59 exists');
  assert.equal(wallToInstant(c(2026, 3, 7), at(2, 30), NY).adjusted, false, 'the day before is normal');
  assert.equal(wallToInstant(c(2026, 3, 9), at(2, 30), NY).adjusted, false, 'the day after is normal');
  assert.equal(wallToInstant(c(2026, 3, 29), at(1, 30), 'Europe/London').adjusted, true, 'London jumps 01:00 -> 02:00');
});

test('clocks fall back: a time that happens twice uses the first one', needsTs, async () => {
  const { wallToInstant, wallClock } = await rec();
  const twice = wallToInstant(c(2026, 11, 1), at(1, 30), NY);
  assert.equal(twice.adjusted, false);
  assert.equal(new Date(twice.ms).toISOString(), '2026-11-01T05:30:00.000Z', 'the EDT one, an hour before the EST one');
  assert.equal(wallClock(twice.ms, NY).minutes, at(1, 30));
  assert.equal(new Date(wallToInstant(c(2026, 11, 1), at(19), NY).ms).toISOString(), '2026-11-02T00:00:00.000Z', '7 PM that evening is EST');
});

// ------------------------------------------------------------------ daylight saving across a series ----------

test('weekly 7 PM across the spring change: the clock time stays 7 PM, only the UTC moment moves', needsTs, async () => {
  const { expandOccurrences, wallClock } = await rec();
  const e = expandOccurrences(start(2026, 3, 1), rule({ weekdays: [0], end: { kind: 'count', count: 3 } }), NOW_EARLY);
  assert.deepEqual(days(e), ['2026-03-01', '2026-03-08', '2026-03-15']);
  assert.deepEqual(isoStarts(e), ['2026-03-02T00:00:00.000Z', '2026-03-08T23:00:00.000Z', '2026-03-15T23:00:00.000Z']); // EST, then EDT
  for (const o of e.occurrences) assert.equal(wallClock(o.startsAt.getTime(), NY).minutes, at(19), 'still 7 PM on the clock');
  assert.equal(e.crossesDst, true);
  assert.ok(e.occurrences.every((o) => !o.adjusted));
});

test('weekly 7 PM across the fall change: still 7 PM', needsTs, async () => {
  const { expandOccurrences, wallClock } = await rec();
  const e = expandOccurrences(start(2026, 10, 25), rule({ weekdays: [0], end: { kind: 'count', count: 4 } }), NOW_EARLY);
  assert.deepEqual(days(e), ['2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15']);
  assert.deepEqual(isoStarts(e), ['2026-10-25T23:00:00.000Z', '2026-11-02T00:00:00.000Z', '2026-11-09T00:00:00.000Z', '2026-11-16T00:00:00.000Z']);
  for (const o of e.occurrences) assert.equal(wallClock(o.startsAt.getTime(), NY).minutes, at(19));
  assert.equal(e.crossesDst, true);
});

test('a series that never crosses a change does not say it does', needsTs, async () => {
  const { expandOccurrences } = await rec();
  assert.equal(expandOccurrences(start(2026, 12, 9), rule({ end: { kind: 'count', count: 4 } }), NOW).crossesDst, false);
  const phoenix = expandOccurrences(start(2026, 3, 1), rule({ timezone: 'America/Phoenix', weekdays: [0], end: { kind: 'count', count: 3 } }), NOW_EARLY);
  assert.equal(phoenix.crossesDst, false, 'Arizona has no daylight saving');
});

test('daily at 2:30 AM across the spring change: the missing time moves for that one day only', needsTs, async () => {
  const { expandOccurrences } = await rec();
  const e = expandOccurrences(start(2026, 3, 7, at(2, 30), at(4)), rule({ frequency: 'daily', weekdays: [], end: { kind: 'count', count: 3 } }), NOW_EARLY);
  assert.deepEqual(days(e), ['2026-03-07', '2026-03-08', '2026-03-09']);
  assert.deepEqual(e.occurrences.map((o) => o.adjusted), [false, true, false]);
  assert.deepEqual(e.occurrences.map((o) => o.startMin), [at(2, 30), at(3, 30), at(2, 30)]);
  assert.deepEqual(isoStarts(e), ['2026-03-07T07:30:00.000Z', '2026-03-08T07:30:00.000Z', '2026-03-09T06:30:00.000Z']);
});

test('the same series in other timezones keeps its own wall clock', needsTs, async () => {
  const { expandOccurrences, wallClock } = await rec();
  for (const zone of ['America/Los_Angeles', 'Europe/London', 'Pacific/Auckland', 'UTC']) {
    const e = expandOccurrences(start(2026, 3, 1, at(18), at(20)), rule({ timezone: zone, weekdays: [0], end: { kind: 'count', count: 8 } }), NOW_EARLY);
    assert.equal(e.occurrences.length, 8, zone);
    for (const o of e.occurrences) assert.equal(wallClock(o.startsAt.getTime(), zone).minutes, at(18), `${zone} ${o.index}`);
  }
});

test('an overnight event ends the next day; the end time is also kept across the change', needsTs, async () => {
  const { expandOccurrences, wallClock } = await rec();
  const e = expandOccurrences(start(2026, 12, 9, at(23), at(1)), rule({ frequency: 'daily', weekdays: [], end: { kind: 'count', count: 2 } }), NOW);
  assert.equal(e.occurrences[0].endsAt.toISOString(), '2026-12-10T06:00:00.000Z');
  assert.deepEqual(e.occurrences[0].endDate, c(2026, 12, 10));
  assert.equal(e.occurrences[0].endMin, at(1));
  const across = expandOccurrences(start(2026, 3, 6, at(23), at(1)), rule({ frequency: 'daily', weekdays: [], end: { kind: 'count', count: 3 } }), NOW_EARLY);
  for (const o of across.occurrences) assert.equal(wallClock(o.endsAt.getTime(), NY).minutes, at(1));
});

// ------------------------------------------------------------------ the rules ----------

test('daily repeats cross month and year ends', needsTs, async () => {
  const { expandOccurrences } = await rec();
  const e = expandOccurrences(start(2026, 12, 28), rule({ frequency: 'daily', weekdays: [], end: { kind: 'count', count: 7 } }), NOW);
  assert.deepEqual(days(e), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  assert.equal(e.stoppedBy, 'rule');
});

test('weekly: only the chosen weekdays; the first date is the first chosen day on or after the start', needsTs, async () => {
  const { expandOccurrences, weekdayOf } = await rec();
  // 2026-12-09 is a Wednesday; repeat on Tue (2) and Thu (4)
  assert.equal(weekdayOf(c(2026, 12, 9)), 3);
  const e = expandOccurrences(start(2026, 12, 9), rule({ weekdays: [2, 4], end: { kind: 'count', count: 5 } }), NOW);
  assert.deepEqual(days(e), ['2026-12-10', '2026-12-15', '2026-12-17', '2026-12-22', '2026-12-24']);
  assert.deepEqual(expandOccurrences(start(2026, 12, 9), rule({ weekdays: [3], end: { kind: 'count', count: 3 } }), NOW).occurrences.map((o) => o.date.day), [9, 16, 23], 'the start day itself when it is chosen');
  const everyDay = expandOccurrences(start(2026, 12, 9), rule({ weekdays: [0, 1, 2, 3, 4, 5, 6], end: { kind: 'count', count: 8 } }), NOW);
  assert.deepEqual(days(everyDay).slice(0, 3), ['2026-12-09', '2026-12-10', '2026-12-11']);
  assert.deepEqual(expandOccurrences(start(2026, 12, 9), rule({ weekdays: [], end: { kind: 'count', count: 3 } }), NOW).occurrences, [], 'no weekdays = no dates');
});

test('monthly on the 31st uses the last day of shorter months, and goes back to the 31st', needsTs, async () => {
  const { expandOccurrences } = await rec();
  const e = expandOccurrences(start(2026, 1, 31), rule({ frequency: 'monthly', weekdays: [], end: { kind: 'count', count: 6 } }), NOW_EARLY);
  assert.deepEqual(days(e), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30']);
});

test('monthly: the 29th and 30th, leap years, and year ends', needsTs, async () => {
  const { expandOccurrences } = await rec();
  const monthly = (s, count, now) => days(expandOccurrences(s, rule({ frequency: 'monthly', weekdays: [], end: { kind: 'count', count } }), now));
  assert.deepEqual(monthly(start(2026, 1, 30), 3, NOW_EARLY), ['2026-01-30', '2026-02-28', '2026-03-30']);
  assert.deepEqual(monthly(start(2026, 1, 29), 3, NOW_EARLY), ['2026-01-29', '2026-02-28', '2026-03-29'], 'not a leap year');
  assert.deepEqual(monthly(start(2028, 1, 31), 3, new Date('2027-12-01T00:00:00Z')), ['2028-01-31', '2028-02-29', '2028-03-31'], 'a leap year has a 29th');
  assert.deepEqual(monthly(start(2026, 11, 30), 4, new Date('2026-11-01T00:00:00Z')), ['2026-11-30', '2026-12-30', '2027-01-30', '2027-02-28'], 'across a year end, and the 30th becomes Feb 28');
  // from 2026-01-01 the 366-day limit ends on 2027-01-02, so the January and February dates are (correctly) left out
  assert.deepEqual(monthly(start(2026, 11, 30), 4, NOW_EARLY), ['2026-11-30', '2026-12-30']);
  assert.deepEqual(monthly(start(2026, 3, 15), 3, NOW_EARLY), ['2026-03-15', '2026-04-15', '2026-05-15']);
});

test('ends on a date: that day is included, and an end before the start gives nothing', needsTs, async () => {
  const { expandOccurrences } = await rec();
  const daily = rule({ frequency: 'daily', weekdays: [] });
  assert.deepEqual(days(expandOccurrences(start(2026, 12, 9), { ...daily, end: { kind: 'until', until: '2026-12-12' } }, NOW)), ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
  assert.deepEqual(days(expandOccurrences(start(2026, 12, 9), { ...daily, end: { kind: 'until', until: '2026-12-09' } }, NOW)), ['2026-12-09']);
  assert.deepEqual(expandOccurrences(start(2026, 12, 9), { ...daily, end: { kind: 'until', until: '2026-12-08' } }, NOW).occurrences, []);
  assert.deepEqual(expandOccurrences(start(2026, 12, 9), { ...daily, end: { kind: 'until', until: 'garbage' } }, NOW).occurrences, [], 'a bad end date never throws');
  const weekly = expandOccurrences(start(2026, 12, 9), rule({ weekdays: [3], end: { kind: 'until', until: '2026-12-23' } }), NOW);
  assert.deepEqual(days(weekly), ['2026-12-09', '2026-12-16', '2026-12-23'], 'the end date itself counts');
  assert.equal(weekly.stoppedBy, 'rule');
});

test('at most 52 dates', needsTs, async () => {
  const { expandOccurrences } = await rec();
  const counted = expandOccurrences(start(2026, 12, 9), rule({ frequency: 'weekly', weekdays: [3], end: { kind: 'count', count: 100 } }), NOW);
  assert.equal(counted.occurrences.length, 52);
  assert.equal(counted.stoppedBy, 'max');
  const exactly52 = expandOccurrences(start(2026, 12, 9), rule({ weekdays: [3], end: { kind: 'count', count: 52 } }), new Date('2026-12-05T17:00:00Z'));
  assert.equal(exactly52.occurrences.length, 52, 'a weekly year fits: 52 Wednesdays end 2027-12-01');
  assert.equal(exactly52.stoppedBy, 'rule', '52 was asked for and 52 is what it got');
  const daily = expandOccurrences(start(2026, 12, 9), rule({ frequency: 'daily', weekdays: [], end: { kind: 'until', until: '2030-01-01' } }), NOW);
  assert.equal(daily.occurrences.length, 52);
  assert.equal(daily.stoppedBy, 'max');
});

test('nothing later than 366 days from now', needsTs, async () => {
  const { expandOccurrences } = await rec();
  const monthly = expandOccurrences(start(2026, 12, 9), rule({ frequency: 'monthly', weekdays: [], end: { kind: 'until', until: '2030-01-01' } }), NOW);
  // Dec 9 2026 ... Nov 9 2027 are 12 dates; Dec 9 2027 7 PM is 369 days away
  assert.equal(monthly.occurrences.length, 12);
  assert.equal(monthly.stoppedBy, 'horizon');
  assert.deepEqual(days(monthly).slice(-1), ['2027-11-09']);
  const horizon = NOW.getTime() + 366 * 24 * 3600 * 1000;
  assert.ok(monthly.occurrences.every((o) => o.startsAt.getTime() <= horizon));
  const asked = expandOccurrences(start(2026, 12, 9), rule({ frequency: 'monthly', weekdays: [], end: { kind: 'count', count: 20 } }), NOW);
  assert.equal(asked.occurrences.length, 12, '20 were asked for, only 12 fit');
  assert.equal(asked.stoppedBy, 'horizon');
  // the boundary is exact
  const edge = expandOccurrences(start(2026, 12, 9), rule({ frequency: 'daily', weekdays: [], end: { kind: 'until', until: '2030-01-01' } }), new Date('2026-12-09T00:00:00Z'));
  assert.equal(edge.occurrences.length, 52);
});

test('the list is always in order, with no repeats', needsTs, async () => {
  const { expandOccurrences } = await rec();
  for (const r of [rule({ weekdays: [1, 3, 5], end: { kind: 'count', count: 30 } }), rule({ frequency: 'daily', weekdays: [], end: { kind: 'count', count: 30 } }), rule({ frequency: 'monthly', weekdays: [], end: { kind: 'count', count: 12 } })]) {
    const e = expandOccurrences(start(2026, 12, 9), r, NOW);
    const times = e.occurrences.map((o) => o.startsAt.getTime());
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    assert.equal(new Set(times).size, times.length);
    assert.deepEqual(e.occurrences.map((o) => o.index), e.occurrences.map((_, i) => i));
  }
});

// ------------------------------------------------------------------ validation ----------

test('a good rule has no problem', needsTs, async () => {
  const { validateRecurrence } = await rec();
  assert.equal(validateRecurrence(start(2026, 12, 9), rule(), NOW), null);
  assert.equal(validateRecurrence(start(2026, 12, 9), rule({ frequency: 'daily', weekdays: [], end: { kind: 'count', count: 2 } }), NOW), null, '2 is the minimum');
  assert.equal(validateRecurrence(start(2026, 12, 9), rule({ end: { kind: 'count', count: 52 } }), NOW), null, '52 is the maximum');
  assert.equal(validateRecurrence(start(2026, 12, 9), rule({ frequency: 'daily', weekdays: [], end: { kind: 'until', until: '2026-12-10' } }), NOW), null, 'two days is enough');
});

test('validation: timezone and frequency', needsTs, async () => {
  const { validateRecurrence } = await rec();
  for (const timezone of ['EST', 'eastern', '', 'America/Nowhere', undefined]) assert.match(validateRecurrence(start(2026, 12, 9), rule({ timezone }), NOW), /valid event timezone/, String(timezone));
  assert.match(validateRecurrence(start(2026, 12, 9), rule({ frequency: 'yearly' }), NOW), /how often/);
  assert.match(validateRecurrence(start(2026, 12, 9), rule({ frequency: undefined }), NOW), /how often/);
});

test('validation: weekly needs at least one real weekday', needsTs, async () => {
  const { validateRecurrence } = await rec();
  for (const weekdays of [[], [7], [-1], [1.5], ['Mon'], [null], undefined]) assert.match(validateRecurrence(start(2026, 12, 9), rule({ weekdays }), NOW), /at least one day/, JSON.stringify(weekdays));
  assert.equal(validateRecurrence(start(2026, 12, 9), rule({ frequency: 'daily', weekdays: [] }), NOW), null, 'daily does not need weekdays');
});

test('validation: the number of dates must be a whole number from 2 to 52', needsTs, async () => {
  const { validateRecurrence } = await rec();
  for (const count of [0, 1, 53, 100, 2.5, -3, NaN, Infinity, '8', null, undefined]) {
    assert.match(validateRecurrence(start(2026, 12, 9), rule({ end: { kind: 'count', count } }), NOW), /between 2 and 52/, String(count));
  }
});

test('validation: the end date must be a real date, not before the start, and leave at least two dates', needsTs, async () => {
  const { validateRecurrence } = await rec();
  const until = (u, over = {}) => rule({ frequency: 'daily', weekdays: [], end: { kind: 'until', until: u }, ...over });
  for (const bad of ['2026-02-30', '12/09/2026', '2026-13-01', '2026-12-9', '', 'soon', 20261209, null]) assert.match(validateRecurrence(start(2026, 12, 9), until(bad), NOW), /Pick the date the repeat ends/, String(bad));
  assert.match(validateRecurrence(start(2026, 12, 9), until('2026-12-08'), NOW), /on or after the first date/);
  assert.match(validateRecurrence(start(2026, 12, 9), until('2026-12-09'), NOW), /only one date/);
  assert.match(validateRecurrence(start(2026, 12, 9), rule({ weekdays: [3], end: { kind: 'until', until: '2026-12-15' } }), NOW), /only one date/, 'a weekly repeat whose end falls before the 2nd Wednesday');
});

test('validation: the first date must be in the future in the event timezone', needsTs, async () => {
  const { validateRecurrence } = await rec();
  assert.match(validateRecurrence(start(2026, 12, 1), rule(), NOW), /in the future/);
  assert.match(validateRecurrence(start(2026, 12, 5, at(11), at(12)), rule({ weekdays: [6] }), NOW), /in the future/, 'today, but 11 AM New York has passed');
  assert.equal(validateRecurrence(start(2026, 12, 5, at(13), at(14)), rule({ weekdays: [6] }), NOW), null, 'today at 1 PM New York is still ahead');
  // 6 PM New York is 15:00 in Los Angeles: the same clock time is a different moment in another timezone
  assert.match(validateRecurrence(start(2026, 12, 5, at(11), at(12)), rule({ weekdays: [6], timezone: 'Asia/Tokyo' }), NOW), /in the future/);
});

test('validation: a first date near the 366-day limit leaves only one date', needsTs, async () => {
  const { validateRecurrence } = await rec();
  const message = validateRecurrence(start(2027, 12, 3), rule({ frequency: 'monthly', weekdays: [], end: { kind: 'count', count: 6 } }), NOW);
  assert.match(message, /Only one date fits in the next 366 days/);
});

test('validation: an event that daylight saving stretches past 24 hours is caught', needsTs, async () => {
  const { validateRecurrence, expandOccurrences } = await rec();
  // starts 11 PM EDT Sat Oct 31, ends 10:45 PM EST Sun Nov 1: 23h45m on the clock, but 24h45m really (the extra hour)
  const s = start(2026, 10, 31, at(23), at(22, 45));
  const r = rule({ frequency: 'daily', weekdays: [], end: { kind: 'count', count: 3 } });
  const e = expandOccurrences(s, r, new Date('2026-10-01T00:00:00Z'));
  assert.equal(e.occurrences[0].endsAt.getTime() - e.occurrences[0].startsAt.getTime(), (24 * 60 + 45) * 60000);
  assert.match(validateRecurrence(s, r, new Date('2026-10-01T00:00:00Z')), /longer than 24 hours/);
  assert.equal(validateRecurrence(start(2026, 10, 31, at(19), at(21)), r, new Date('2026-10-01T00:00:00Z')), null, 'a normal event that night is fine');
});

// ------------------------------------------------------------------ building and describing a rule ----------

test('defaults: weekly starts on the start day; each frequency has a usual length; the timezone is Virginia Tech', needsTs, async () => {
  const { defaultRule } = await rec();
  assert.deepEqual(defaultRule('weekly', c(2026, 12, 9)), { frequency: 'weekly', weekdays: [3], end: { kind: 'count', count: 8 }, timezone: NY });
  assert.deepEqual(defaultRule('daily', c(2026, 12, 9)), { frequency: 'daily', weekdays: [], end: { kind: 'count', count: 7 }, timezone: NY });
  assert.deepEqual(defaultRule('monthly', c(2026, 12, 9), 'UTC'), { frequency: 'monthly', weekdays: [], end: { kind: 'count', count: 6 }, timezone: 'UTC' });
});

test('describing a rule in words', needsTs, async () => {
  const { describeRule } = await rec();
  assert.equal(describeRule(rule({ frequency: 'daily', weekdays: [] }), c(2026, 12, 9)), 'Every day');
  assert.equal(describeRule(rule({ weekdays: [3] }), c(2026, 12, 9)), 'Every week on Wed');
  assert.equal(describeRule(rule({ weekdays: [4, 2] }), c(2026, 12, 9)), 'Every week on Tue and Thu');
  assert.equal(describeRule(rule({ weekdays: [1, 3, 5] }), c(2026, 12, 9)), 'Every week on Mon, Wed and Fri');
  for (const [day, text] of [[1, '1st'], [2, '2nd'], [3, '3rd'], [4, '4th'], [11, '11th'], [12, '12th'], [13, '13th'], [21, '21st'], [22, '22nd'], [31, '31st']]) {
    assert.equal(describeRule(rule({ frequency: 'monthly', weekdays: [] }), c(2026, 1, day)), `Every month on the ${text}`);
  }
});

test('calendar dates: strict parsing and formatting', needsTs, async () => {
  const { parseIsoDate, formatIsoDate, addCivilDays, daysInMonth, weekdayOf } = await rec();
  assert.deepEqual(parseIsoDate('2026-12-09'), c(2026, 12, 9));
  assert.equal(formatIsoDate(c(2026, 1, 5)), '2026-01-05');
  for (const bad of ['2026-02-30', '2026-04-31', '2027-02-29', '2026-00-10', '2026-12-00', '2026-1-1', '26-12-09', '', null, 5]) assert.equal(parseIsoDate(bad), null, String(bad));
  assert.deepEqual(parseIsoDate('2028-02-29'), c(2028, 2, 29), 'a real leap day');
  assert.deepEqual(addCivilDays(c(2026, 12, 31), 1), c(2027, 1, 1));
  assert.deepEqual(addCivilDays(c(2026, 3, 1), -1), c(2026, 2, 28));
  assert.equal(daysInMonth(2028, 1), 29);
  assert.equal(daysInMonth(2026, 1), 28);
  assert.equal(weekdayOf(c(2026, 3, 8)), 0, 'Sunday');
});

// ------------------------------------------------------------------ drafts ----------

const NOW_LOCAL = new Date(2026, 11, 5, 12, 0, 0); // a fixed "now" so restored drafts keep their (future) date
async function filled(over = {}) {
  const f = await form();
  return {
    ...f.initialForm(NOW_LOCAL),
    title: 'Study group',
    categoryKey: 'study',
    place: { name: 'Newman Library', latitude: 37.2288144, longitude: -80.4194466, source: 'campus' },
    date: new Date(2026, 11, 9),
    startMin: at(19),
    endMin: at(21),
    ...over,
  };
}

test('a repeat setting is saved in a draft and comes back exactly', needsTs, async () => {
  const { serializeForm, restoreForm } = await codec();
  const settings = [
    { frequency: 'weekly', weekdays: [2, 4], end: { kind: 'count', count: 10 }, timezone: NY },
    { frequency: 'daily', weekdays: [], end: { kind: 'until', until: '2027-01-15' }, timezone: 'America/Los_Angeles' },
    { frequency: 'monthly', weekdays: [], end: { kind: 'count', count: 52 }, timezone: NY },
  ];
  for (const recurrence of settings) {
    const saved = JSON.parse(JSON.stringify(serializeForm(await filled({ recurrence }))));
    assert.deepEqual(saved.recurrence, recurrence);
    const restored = restoreForm(saved, NOW_LOCAL);
    assert.deepEqual(restored.form.recurrence, recurrence);
    assert.equal(restored.form.title, 'Study group', 'the rest of the draft is unaffected');
  }
  assert.equal(JSON.parse(JSON.stringify(serializeForm(await filled()))).recurrence, null, 'no repeat is saved as null');
});

test('drafts without a repeat setting (saved before this existed) open with no repeat', needsTs, async () => {
  const { serializeForm, restoreForm } = await codec();
  const old = JSON.parse(JSON.stringify(serializeForm(await filled())));
  delete old.recurrence;
  assert.equal(restoreForm(old, NOW_LOCAL).form.recurrence, null);
});

test('a damaged repeat setting in a draft is repaired or dropped, never crashing and never leaving nonsense', needsTs, async () => {
  const { serializeForm, restoreForm } = await codec();
  const base = JSON.parse(JSON.stringify(serializeForm(await filled())));
  const restore = (recurrence) => restoreForm({ ...base, recurrence }, NOW_LOCAL).form.recurrence;

  for (const junk of ['weekly', 5, true, [], null, {}, { frequency: 'yearly' }, { frequency: 5 }, { frequency: 'WEEKLY' }]) assert.equal(restore(junk), null, JSON.stringify(junk));
  assert.deepEqual(restore({ frequency: 'daily' }), { frequency: 'daily', weekdays: [], end: { kind: 'count', count: 7 }, timezone: NY }, 'missing parts get safe values');
  assert.deepEqual(restore({ frequency: 'weekly', weekdays: [9, -1, 'a', 2, 2, 4.5, 4], end: { kind: 'count', count: 6 }, timezone: NY }).weekdays, [2, 4], 'only real, unique weekdays, in order');
  assert.deepEqual(restore({ frequency: 'weekly', weekdays: [], end: { kind: 'count', count: 6 } }).weekdays, [3], 'a weekly repeat with no days falls back to the start day (a Wednesday)');
  assert.deepEqual(restore({ frequency: 'daily', weekdays: [1, 2] }).weekdays, [], 'weekdays only apply to weekly');
  assert.equal(restore({ frequency: 'daily', end: { kind: 'count', count: 999 } }).end.count, 52, 'too many: the maximum');
  assert.equal(restore({ frequency: 'daily', end: { kind: 'count', count: 0 } }).end.count, 2, 'too few: the minimum');
  assert.equal(restore({ frequency: 'daily', end: { kind: 'count', count: 7.9 } }).end.count, 7);
  assert.deepEqual(restore({ frequency: 'weekly', weekdays: [3], end: { kind: 'count', count: 'ten' } }).end, { kind: 'count', count: 8 }, 'not a number: the usual length');
  assert.deepEqual(restore({ frequency: 'daily', end: { kind: 'until', until: '2026-02-30' } }).end, { kind: 'count', count: 7 }, 'a date that does not exist');
  assert.deepEqual(restore({ frequency: 'daily', end: { kind: 'until', until: '2027-02-01' } }).end, { kind: 'until', until: '2027-02-01' });
  assert.deepEqual(restore({ frequency: 'daily', end: { kind: 'sometime' } }).end, { kind: 'count', count: 7 });
  for (const timezone of ['EST', 'nowhere', '', 7, null]) assert.equal(restore({ frequency: 'daily', timezone }).timezone, NY, `timezone ${timezone}`);
  assert.equal(restore({ frequency: 'daily', timezone: 'Europe/London' }).timezone, 'Europe/London');
});

test('a draft saved while "Happening Right Now" was on does not repeat', needsTs, async () => {
  const { serializeForm, restoreForm } = await codec();
  const recurrence = { frequency: 'daily', weekdays: [], end: { kind: 'count', count: 5 }, timezone: NY };
  const saved = JSON.parse(JSON.stringify(serializeForm(await filled({ recurrence }))));
  saved.liveNow = true;
  assert.equal(restoreForm(saved, NOW_LOCAL).form.recurrence, null);
});

// ------------------------------------------------------------------ the form ----------

test('"Happening Right Now" turns repeating off, and repeating is refused with it', needsTs, async () => {
  const f = await form();
  const recurrence = { frequency: 'weekly', weekdays: [3], end: { kind: 'count', count: 4 }, timezone: NY };
  const repeating = await filled({ recurrence });
  const live = { ...repeating, ...f.startLiveNow(repeating, NOW_LOCAL) };
  assert.equal(live.liveNow, true);
  assert.equal(live.recurrence, null, 'turning it on clears the repeat');
  assert.match(f.validateForm({ ...repeating, liveNow: true }, NOW_LOCAL).recurrence, /Happening Right Now/, 'and it can never be both');
});

test('a form with no repeat, or a good one, has no repeat error; a bad one does', needsTs, async () => {
  const f = await form();
  assert.equal(f.validateForm(await filled(), NOW_LOCAL).recurrence, undefined);
  const good = { frequency: 'weekly', weekdays: [3], end: { kind: 'count', count: 4 }, timezone: NY };
  assert.equal(f.validateForm(await filled({ recurrence: good }), NOW_LOCAL).recurrence, undefined);
  assert.match(f.validateForm(await filled({ recurrence: { ...good, weekdays: [] } }), NOW_LOCAL).recurrence, /at least one day/);
  assert.match(f.validateForm(await filled({ recurrence: { ...good, end: { kind: 'count', count: 99 } } }), NOW_LOCAL).recurrence, /between 2 and 52/);
  assert.match(f.validateForm(await filled({ recurrence: { ...good, timezone: 'EST' } }), NOW_LOCAL).recurrence, /valid event timezone/);
  // the rest of the form's checks still run alongside
  const errors = f.validateForm(await filled({ title: '', recurrence: { ...good, weekdays: [] } }), NOW_LOCAL);
  assert.ok(errors.title && errors.recurrence);
});

test('a form that only has a repeat setting is not "blank" (so Save Draft & Exit really saves it)', needsTs, async () => {
  const f = await form();
  assert.equal(f.isBlank(f.initialForm(NOW_LOCAL)), true);
  assert.equal(f.initialForm(NOW_LOCAL).recurrence, null);
  const recurrence = { frequency: 'daily', weekdays: [], end: { kind: 'count', count: 3 }, timezone: NY };
  assert.equal(f.isBlank({ ...f.initialForm(NOW_LOCAL), recurrence }), false);
});

test('editing an existing event never opens it as repeating', needsTs, async () => {
  const f = await form();
  const event = {
    title: 'Pickup game', description: null, category: 'sports', tags: [], startsAt: new Date(2026, 11, 20, 18).toISOString(), endsAt: new Date(2026, 11, 20, 20).toISOString(),
    locationName: 'Drillfield', locationDetails: null, latitude: 37.2277829, longitude: -80.4219915, capacity: null, visibility: 'public', rsvpDeadline: null, cancelDeadline: null,
  };
  assert.equal(f.formFromEvent(event, NOW_LOCAL).recurrence, null);
});

test('publishing a repeat sends the RULE and the first date and times, never a list of dates', needsTs, async () => {
  const f = await form();
  const recurrence = { frequency: 'weekly', weekdays: [2, 4], end: { kind: 'count', count: 6 }, timezone: NY };
  const payload = f.buildPayload(await filled({ recurrence }), '00000000-0000-4000-8000-000000000001');
  assert.deepEqual(payload.recurrence, {
    frequency: 'weekly', weekdays: [2, 4], end: { kind: 'count', count: 6 }, timezone: NY,
    start: { date: '2026-12-09', startMin: at(19), endMin: at(21) },
  });
  assert.ok(!('occurrences' in payload) && !('dates' in payload), 'no list of dates');
  assert.ok(!JSON.stringify(payload).includes('"recurrence":{"occurrences"'));
});

test('an ordinary event sends no repeat data at all', needsTs, async () => {
  const f = await form();
  const payload = f.buildPayload(await filled(), '00000000-0000-4000-8000-000000000002');
  assert.ok(!('recurrence' in payload));
  assert.equal(payload.startsAt, new Date(2026, 11, 9, 19).toISOString(), 'read on this device\'s clock, as before');
});

test('the first date in the request is the FIRST DATE OF THE REPEAT, read in the repeat\'s timezone', needsTs, async () => {
  const f = await form();
  const r = await rec();
  // 2026-12-09 is a Wednesday; repeating Tue/Thu starts on Thursday the 10th. 7 PM in New York is 00:00 UTC the next day (EST).
  const shifted = f.buildPayload(await filled({ recurrence: { frequency: 'weekly', weekdays: [2, 4], end: { kind: 'count', count: 4 }, timezone: NY } }), '00000000-0000-4000-8000-000000000003');
  assert.equal(shifted.startsAt, '2026-12-11T00:00:00.000Z');
  assert.equal(shifted.endsAt, '2026-12-11T02:00:00.000Z');
  // the same wall-clock time in Los Angeles is a different moment
  const la = f.buildPayload(await filled({ recurrence: { frequency: 'daily', weekdays: [], end: { kind: 'count', count: 3 }, timezone: 'America/Los_Angeles' } }), '00000000-0000-4000-8000-000000000004');
  assert.equal(la.startsAt, '2026-12-10T03:00:00.000Z');
  assert.equal(r.EVENT_TIMEZONE_DEFAULT, NY);
});

test('deadlines are measured from the first date, so the server can keep the same distance on every date', needsTs, async () => {
  const f = await form();
  const recurrence = { frequency: 'daily', weekdays: [], end: { kind: 'count', count: 3 }, timezone: NY };
  const payload = f.buildPayload(await filled({ recurrence, rsvpOption: '1d', cancelOption: '1h' }), '00000000-0000-4000-8000-000000000005');
  assert.equal(new Date(payload.startsAt).getTime() - new Date(payload.rsvpDeadline).getTime(), 24 * 3600 * 1000);
  assert.equal(new Date(payload.startsAt).getTime() - new Date(payload.cancelDeadline).getTime(), 3600 * 1000);
});

test('what the app sends passes the SERVER\'S own checks and produces the dates the preview shows', needsTs, async () => {
  const f = await form();
  const r = await rec();
  const server = require('../src/events/recurrence');
  const now = new Date('2026-12-05T17:00:00Z');
  const cases = [
    { frequency: 'weekly', weekdays: [2, 4], end: { kind: 'count', count: 8 }, timezone: NY },
    { frequency: 'daily', weekdays: [], end: { kind: 'until', until: '2027-01-15' }, timezone: NY },
    { frequency: 'monthly', weekdays: [], end: { kind: 'count', count: 6 }, timezone: 'America/Los_Angeles' },
    { frequency: 'weekly', weekdays: [0, 6], end: { kind: 'count', count: 52 }, timezone: 'Europe/London' },
  ];
  for (const recurrence of cases) {
    const form0 = await filled({ recurrence });
    const payload = f.buildPayload(form0, '00000000-0000-4000-8000-000000000006');
    const parsed = server.parseRecurrence(payload.recurrence);
    assert.equal(parsed.error, undefined, `${JSON.stringify(recurrence)}: ${parsed.error}`);
    const plan = server.planSeries(parsed.start, parsed.rule, now);
    assert.equal(plan.error, undefined, plan.error);
    const preview = r.expandOccurrences({ year: 2026, month: 11, day: 9, startMin: at(19), endMin: at(21) }, recurrence, now);
    assert.deepEqual(plan.occurrences.map((o) => o.startsAt.toISOString()), preview.occurrences.map((o) => o.startsAt.toISOString()), 'the server creates exactly the dates the preview showed');
    assert.equal(payload.startsAt, plan.occurrences[0].startsAt.toISOString(), 'and the first date matches');
  }
});

test('an invalid repeat is stopped by the app before it is sent', needsTs, async () => {
  const f = await form();
  const bad = { frequency: 'weekly', weekdays: [], end: { kind: 'count', count: 4 }, timezone: NY };
  assert.match(f.validateForm(await filled({ recurrence: bad }), NOW_LOCAL).recurrence, /at least one day/);
});