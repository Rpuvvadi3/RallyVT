// The server works out a repeating event's dates itself (src/events/recurrence.js); the app shows a preview of the SAME dates
// (mobile/src/features/create-event/recurrence.ts). They are two copies of one algorithm, so this test runs both on a large
// set of rules (every frequency, many timezones, daylight saving edges, month ends, overnight events, all end types, the caps)
// and requires identical answers: same dates, same moments, same adjusted flags, same reason for stopping.
// No database. Needs Node 22.18+ to load the TypeScript copy (skips itself on older versions).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { register } = require('node:module');
const { pathToFileURL } = require('url');

const needsTs = { skip: !process.features.typescript && 'needs Node 22.18+ to run the TypeScript files' };
if (process.features.typescript) register('./ts-resolve-hooks.mjs', pathToFileURL(__filename));

const server = require('../src/events/recurrence');
const client = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'mobile', 'src', 'features', 'create-event', 'recurrence.ts')).href);

const DAY = 24 * 3600 * 1000;
// US daylight saving, EU daylight saving, southern-hemisphere daylight saving, and a zone with none
const ZONES = ['America/New_York', 'Europe/London', 'Pacific/Auckland', 'America/Phoenix'];
// first dates around the changes (US spring/fall, EU spring/fall, NZ), month ends, a leap day, and a plain date
const FIRST_DATES = ['2026-03-06', '2026-03-27', '2026-09-24', '2026-10-25', '2026-01-31', '2026-11-30', '2028-01-29', '2028-02-27', '2026-12-09'];
const TIMES = [[19 * 60, 21 * 60], [2 * 60 + 30, 4 * 60], [23 * 60, 60], [0, 23 * 60 + 30]];
const ENDS = (first) => [
  { kind: 'count', count: 2 }, { kind: 'count', count: 10 }, { kind: 'count', count: 52 }, { kind: 'count', count: 70 },
  { kind: 'until', until: first }, { kind: 'until', until: addDays(first, 20) }, { kind: 'until', until: '2030-01-01' },
];
function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const civil = (iso) => server.parseIsoDate(iso);

const shape = (e) => ({
  stoppedBy: e.stoppedBy,
  crossesDst: e.crossesDst,
  occurrences: e.occurrences.map((o) => ({
    index: o.index, date: o.date, endDate: o.endDate, startMin: o.startMin, endMin: o.endMin,
    startsAt: o.startsAt.getTime(), endsAt: o.endsAt.getTime(), adjusted: o.adjusted,
  })),
});

test('server and app produce identical dates for every combination below (thousands of rules)', needsTs, async () => {
  const app = await client();
  let checked = 0;
  let totalDates = 0;
  for (const timezone of ZONES) {
    for (const iso of FIRST_DATES) {
      const c = civil(iso);
      const now = new Date(Date.UTC(c.year, c.month, c.day - 3)); // three days before the first date
      for (const [startMin, endMin] of TIMES) {
        const start = { ...civil(iso), startMin, endMin };
        const rules = [];
        for (const end of ENDS(iso)) {
          rules.push({ frequency: 'daily', weekdays: [], end, timezone });
          rules.push({ frequency: 'weekly', weekdays: [new Date(Date.UTC(start.year, start.month, start.day)).getUTCDay()], end, timezone });
          rules.push({ frequency: 'weekly', weekdays: [2, 4], end, timezone });
          rules.push({ frequency: 'weekly', weekdays: [0, 1, 2, 3, 4, 5, 6], end, timezone });
          rules.push({ frequency: 'monthly', weekdays: [], end, timezone });
        }
        for (const rule of rules) {
          const a = shape(app.expandOccurrences(start, rule, now));
          const b = shape(server.expandOccurrences(start, rule, now));
          assert.deepEqual(b, a, `${timezone} ${iso} ${startMin}-${endMin} ${JSON.stringify(rule)}`);
          checked++;
          totalDates += a.occurrences.length;
        }
      }
    }
  }
  assert.ok(checked > 4000, `only ${checked} rules were compared`);
  assert.ok(totalDates > 15000, 'and they produced plenty of dates');
});

test('moments in time agree: clock time -> instant, offsets, validity of timezone names', needsTs, async () => {
  const app = await client();
  for (const zone of [...ZONES, 'America/Los_Angeles', 'UTC', 'Asia/Kolkata']) {
    assert.equal(app.isValidTimeZone(zone), server.isValidTimeZone(zone), zone);
    for (let day = 0; day < 400; day += 3) {
      const ms = Date.UTC(2026, 0, 1) + day * DAY + 5 * 3600 * 1000;
      assert.equal(app.tzOffsetMs(ms, zone), server.tzOffsetMs(ms, zone), `${zone} offset day ${day}`);
    }
    for (const minutes of [0, 59, 60, 90, 150, 179, 180, 600, 1439]) {
      for (const iso of ['2026-03-08', '2026-03-29', '2026-04-05', '2026-10-25', '2026-11-01', '2026-09-27', '2026-06-15']) {
        const a = app.wallToInstant(civil(iso), minutes, zone);
        const b = server.wallToInstant(civil(iso), minutes, zone);
        assert.deepEqual(b, a, `${zone} ${iso} ${minutes}`);
      }
    }
  }
  for (const bad of ['EST', 'eastern', '', 'America/Nowhere', 'GMT+5', null, 5]) assert.equal(app.isValidTimeZone(bad), server.isValidTimeZone(bad), String(bad));
});

test('the server rejects the same bad rules the app rejects', needsTs, async () => {
  const app = await client();
  const NOW = new Date('2026-12-05T17:00:00Z');
  const base = { frequency: 'weekly', weekdays: [3], end: { kind: 'count', count: 4 }, timezone: 'America/New_York' };
  const startReq = { date: '2026-12-09', startMin: 19 * 60, endMin: 21 * 60 };
  const cases = [
    base,
    { ...base, weekdays: [] }, { ...base, weekdays: [7] }, { ...base, end: { kind: 'count', count: 1 } }, { ...base, end: { kind: 'count', count: 53 } },
    { ...base, end: { kind: 'until', until: '2026-12-09' } }, { ...base, end: { kind: 'until', until: '2026-12-08' } }, { ...base, end: { kind: 'until', until: '2026-02-30' } },
    { ...base, timezone: 'EST' }, { ...base, frequency: 'yearly' }, { ...base, frequency: 'daily', weekdays: [], end: { kind: 'until', until: '2026-12-10' } },
  ];
  for (const rule of cases) {
    const c = civil(startReq.date);
    const clientProblem = app.validateRecurrence({ ...c, startMin: startReq.startMin, endMin: startReq.endMin }, rule, NOW);
    const parsed = server.parseRecurrence({ ...rule, start: startReq });
    const serverProblem = parsed.error ?? server.planSeries(parsed.start, parsed.rule, NOW).error ?? null;
    assert.equal(serverProblem === null, clientProblem === null, `${JSON.stringify(rule)}: app says ${clientProblem}, server says ${serverProblem}`);
  }
});
