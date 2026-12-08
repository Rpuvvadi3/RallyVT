// Recurring events on the server: checks the repeat rule a client sends and works out the dates ITSELF. The client never sends
// the list of dates, so a client can't ask for dates the rule wouldn't produce. This is the same date math as the app's preview
// (mobile/src/features/create-event/recurrence.ts); test/recurrence-parity.test.js keeps the two identical.
//
//  - Dates are calculated on CALENDAR DATES in an explicit IANA timezone (default America/New_York), never by adding 24 hours,
//    so "every Tuesday at 7:00 PM" stays 7:00 PM across daylight saving changes. Only the UTC moment moves.
//  - A clock time that doesn't exist (2:30 AM when clocks jump forward) becomes the first valid moment after the gap; a time that
//    happens twice (1:30 AM when clocks fall back) uses the first one.
//  - Monthly repeats keep the start date's day of the month; shorter months use their last day (Jan 31 -> Feb 28 -> Mar 31).
//  - A series has 2 to 52 dates, none later than 366 days from now (the same limit as any single event).
const crypto = require('crypto');

const EVENT_TIMEZONE_DEFAULT = 'America/New_York';
const MIN_OCCURRENCES = 2;
const MAX_OCCURRENCES = 52;
const HORIZON_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000; // the same allowance a single event gets for its start time
const FREQUENCIES = ['daily', 'weekly', 'monthly'];

// ---------------------------------------------------------------- calendar dates ----------

const utc = (c) => Date.UTC(c.year, c.month, c.day);

function addCivilDays(c, days) {
  const d = new Date(Date.UTC(c.year, c.month, c.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}
const weekdayOf = (c) => new Date(utc(c)).getUTCDay();
const daysInMonth = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
const compareCivil = (a, b) => utc(a) - utc(b);

function formatIsoDate(c) {
  return `${String(c.year).padStart(4, '0')}-${String(c.month + 1).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`;
}

// "2026-12-09" -> { year, month (0-11), day }; null for anything that isn't a real date
function parseIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const civil = { year, month: month - 1, day };
  return formatIsoDate(addCivilDays(civil, 0)) === value ? civil : null;
}

// ---------------------------------------------------------------- time zones ----------

const formatters = new Map();
function formatterFor(timeZone) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formatters.set(timeZone, f);
  }
  return f;
}

// A real IANA name ("America/New_York", "UTC"), not a guess like "EST" or "eastern"
function isValidTimeZone(value) {
  if (typeof value !== 'string' || !/^(UTC|[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+)$/.test(value)) return false;
  try {
    formatterFor(value);
    return true;
  } catch {
    return false;
  }
}

function wallClock(ms, timeZone) {
  const p = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { year: p.year, month: p.month - 1, day: p.day, minutes: (p.hour % 24) * 60 + p.minute, second: p.second };
}

// How far the timezone is from UTC at a moment, in milliseconds (New York: -5 hours in winter, -4 in summer)
function tzOffsetMs(ms, timeZone) {
  const w = wallClock(ms, timeZone);
  return Date.UTC(w.year, w.month, w.day, Math.floor(w.minutes / 60), w.minutes % 60, w.second) - Math.floor(ms / 1000) * 1000;
}

// The moment a clock time on a calendar date happens in a timezone. Happens twice: the first one. Doesn't exist: the first valid
// moment after the gap, adjusted = true.
function wallToInstant(date, minutes, timeZone) {
  const asUtc = Date.UTC(date.year, date.month, date.day, Math.floor(minutes / 60), minutes % 60);
  const before = tzOffsetMs(asUtc - DAY_MS, timeZone);
  const after = tzOffsetMs(asUtc + DAY_MS, timeZone);
  const candidates = [...new Set([before, after])]
    .map((offset) => asUtc - offset)
    .filter((ms) => {
      const w = wallClock(ms, timeZone);
      return w.year === date.year && w.month === date.month && w.day === date.day && w.minutes === minutes;
    });
  if (candidates.length > 0) return { ms: Math.min(...candidates), adjusted: false };
  return { ms: asUtc - before, adjusted: true };
}

// ---------------------------------------------------------------- expanding a rule into dates ----------

function* candidateDates(first, rule) {
  if (rule.frequency === 'daily') {
    for (let k = 0; k < 4000; k++) yield addCivilDays(first, k);
  } else if (rule.frequency === 'weekly') {
    const days = new Set(rule.weekdays);
    if (days.size === 0) return;
    for (let k = 0; k < 4000; k++) {
      const c = addCivilDays(first, k);
      if (days.has(weekdayOf(c))) yield c;
    }
  } else {
    for (let k = 0; k < 200; k++) {
      const total = first.month + k;
      const year = first.year + Math.floor(total / 12);
      const month = total % 12;
      yield { year, month, day: Math.min(first.day, daysInMonth(year, month)) };
    }
  }
}

// rule: { frequency, weekdays, end: { kind: 'count', count } | { kind: 'until', until: 'YYYY-MM-DD' }, timezone }
// start: { year, month, day, startMin, endMin }   (minutes after midnight; an end at or before the start means the next day)
// Returns { occurrences: [{ index, date, endDate, startMin, endMin, startsAt: Date, endsAt: Date, adjusted }], stoppedBy, crossesDst }
function expandOccurrences(start, rule, now) {
  const timeZone = isValidTimeZone(rule.timezone) ? rule.timezone : EVENT_TIMEZONE_DEFAULT;
  const horizon = now.getTime() + HORIZON_DAYS * DAY_MS;
  const until = rule.end.kind === 'until' ? parseIsoDate(rule.end.until) : null;
  const wanted = rule.end.kind === 'count' ? Math.floor(rule.end.count) : Infinity;
  const limit = Math.min(Number.isFinite(wanted) ? wanted : MAX_OCCURRENCES, MAX_OCCURRENCES);
  const overnight = start.endMin <= start.startMin;
  const occurrences = [];
  let stoppedBy = 'rule';

  if ((rule.end.kind === 'until' && !until) || (rule.end.kind === 'count' && !(wanted >= 1))) return { occurrences, stoppedBy, crossesDst: false };

  for (const date of candidateDates(start, rule)) {
    if (until && compareCivil(date, until) > 0) {
      stoppedBy = 'rule';
      break;
    }
    const begin = wallToInstant(date, start.startMin, timeZone);
    if (begin.ms > horizon) {
      stoppedBy = 'horizon';
      break;
    }
    if (occurrences.length >= limit) {
      stoppedBy = 'max';
      break;
    }
    const endDate = overnight ? addCivilDays(date, 1) : date;
    const end = wallToInstant(endDate, start.endMin, timeZone);
    occurrences.push({
      index: occurrences.length,
      date,
      endDate,
      startMin: wallClock(begin.ms, timeZone).minutes,
      endMin: wallClock(end.ms, timeZone).minutes,
      startsAt: new Date(begin.ms),
      endsAt: new Date(end.ms),
      adjusted: begin.adjusted,
    });
    if (rule.end.kind === 'count' && occurrences.length >= limit) {
      stoppedBy = wanted > MAX_OCCURRENCES ? 'max' : 'rule';
      break;
    }
  }

  const firstOffset = occurrences.length > 0 ? tzOffsetMs(occurrences[0].startsAt.getTime(), timeZone) : 0;
  const crossesDst = occurrences.some((o) => tzOffsetMs(o.startsAt.getTime(), timeZone) !== firstOffset);
  return { occurrences, stoppedBy, crossesDst };
}

// ---------------------------------------------------------------- checking a request ----------

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isMinute = (v) => Number.isInteger(v) && v >= 0 && v < 1440;

// Checks the `recurrence` object of POST /events. Returns { error } (one plain sentence) or { rule, start }.
// Nothing here trusts the client: every part is checked, and unknown keys (such as a made-up list of dates) are ignored.
function parseRecurrence(input) {
  if (!isObject(input)) return { error: 'The repeat setting is not valid.' };

  if (!FREQUENCIES.includes(input.frequency)) return { error: 'Pick how often the event repeats (daily, weekly or monthly).' };
  let weekdays = [];
  if (input.frequency === 'weekly') {
    const ok = Array.isArray(input.weekdays) && input.weekdays.length > 0 && input.weekdays.length <= 7 && input.weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    if (!ok) return { error: 'Pick at least one day of the week.' };
    weekdays = [...new Set(input.weekdays)].sort((a, b) => a - b);
  }

  if (!isObject(input.end)) return { error: 'Choose when the repeat ends.' };
  let end;
  if (input.end.kind === 'count') {
    const n = input.end.count;
    if (!Number.isInteger(n) || n < MIN_OCCURRENCES || n > MAX_OCCURRENCES) return { error: `Choose between ${MIN_OCCURRENCES} and ${MAX_OCCURRENCES} dates.` };
    end = { kind: 'count', count: n };
  } else if (input.end.kind === 'until') {
    if (!parseIsoDate(input.end.until)) return { error: 'Pick the date the repeat ends.' };
    end = { kind: 'until', until: input.end.until };
  } else {
    return { error: 'Choose when the repeat ends.' };
  }

  let timezone = EVENT_TIMEZONE_DEFAULT;
  if (input.timezone !== undefined && input.timezone !== null) {
    if (!isValidTimeZone(input.timezone)) return { error: 'Pick a valid event timezone.' };
    timezone = input.timezone;
  }

  if (!isObject(input.start)) return { error: 'The first date and time are missing.' };
  const date = parseIsoDate(input.start.date);
  if (!date) return { error: 'The first date is not valid.' };
  if (!isMinute(input.start.startMin) || !isMinute(input.start.endMin)) return { error: 'The start and end times are not valid.' };
  if (input.start.startMin === input.start.endMin) return { error: 'The end time must be different from the start time.' };
  if (end.kind === 'until' && compareCivil(parseIsoDate(end.until), date) < 0) return { error: 'The end date must be on or after the first date.' };

  return {
    rule: { frequency: input.frequency, weekdays, end, timezone },
    start: { ...date, startMin: input.start.startMin, endMin: input.start.endMin },
  };
}

// The dates of a valid request, checked as a whole. Returns { error } or { occurrences, stoppedBy, crossesDst }.
function planSeries(start, rule, now = new Date()) {
  const plan = expandOccurrences(start, rule, now);
  if (plan.occurrences.length > 0 && plan.occurrences[0].startsAt.getTime() < now.getTime() - CLOCK_SKEW_MS) {
    return { error: 'The first date must be in the future.' };
  }
  if (plan.occurrences.length < MIN_OCCURRENCES) {
    if (rule.end.kind === 'until') return { error: 'That end date leaves only one date. Pick a later end date.' };
    return { error: plan.stoppedBy === 'horizon' ? `Only one date fits in the next ${HORIZON_DAYS} days. Pick an earlier first date.` : 'A repeat needs at least two dates.' };
  }
  if (plan.occurrences.some((o) => o.endsAt.getTime() - o.startsAt.getTime() > MAX_DURATION_MS)) {
    return { error: 'On one date a daylight saving change makes the event longer than 24 hours. Shorten it.' };
  }
  return plan;
}

// A stable id for each date of a series, made from the series id and its position. A retried publish therefore produces the SAME
// ids and cannot create a second copy. (A version-5-style UUID from a SHA-1 of the two.)
function occurrenceId(seriesId, index) {
  const b = crypto.createHash('sha1').update(`rally-series:${seriesId.toLowerCase()}:${index}`).digest().subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

module.exports = {
  EVENT_TIMEZONE_DEFAULT,
  MIN_OCCURRENCES,
  MAX_OCCURRENCES,
  HORIZON_DAYS,
  FREQUENCIES,
  addCivilDays,
  weekdayOf,
  daysInMonth,
  formatIsoDate,
  parseIsoDate,
  isValidTimeZone,
  wallClock,
  tzOffsetMs,
  wallToInstant,
  expandOccurrences,
  parseRecurrence,
  planSeries,
  occurrenceId,
};
