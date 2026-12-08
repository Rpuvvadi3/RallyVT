// Recurring events: the repeat rule, and the date math that turns it into a list of dates.
// Pure functions (no React, no network, no imports) so every rule can be unit tested.
//
// How dates work, and why:
//  - A repeat is calculated on CALENDAR DATES in an explicit IANA timezone (default America/New_York, Virginia Tech's), never by
//    adding 24 hours. "Every Tuesday at 7:00 PM" therefore stays 7:00 PM on the clock across daylight saving changes; only the
//    UTC instant moves.
//  - The date and times the host picks in the form are read as wall-clock time in that timezone.
//  - A clock time that doesn't exist (2:30 AM when clocks jump forward) moves to the first valid moment after the gap and is
//    flagged `adjusted`. A clock time that happens twice (1:30 AM when clocks fall back) uses the first one.
//  - Monthly repeats keep the start date's day of the month; shorter months use their last day (Jan 31 -> Feb 28 -> Mar 31).
//  - A series is limited to 52 dates and to the next 366 days (the server's own scheduling horizon).
// This phase only plans and previews dates; saving a repeating event comes with the server work.

export const EVENT_TIMEZONE_DEFAULT = 'America/New_York';
export const RECURRENCE_MIN_OCCURRENCES = 2;
export const RECURRENCE_MAX_OCCURRENCES = 52;
export const RECURRENCE_HORIZON_DAYS = 366;
const MAX_EVENT_DURATION_MS = 24 * 60 * 60 * 1000; // same limit as a single event
const DAY_MS = 24 * 60 * 60 * 1000;

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly';
export const FREQUENCIES: RecurrenceFrequency[] = ['daily', 'weekly', 'monthly'];

// Ends after a number of dates (counting the first), or on a calendar date ("YYYY-MM-DD", that day included)
export type RecurrenceEnd = { kind: 'count'; count: number } | { kind: 'until'; until: string };

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  weekdays: number[]; // 0 = Sunday ... 6 = Saturday; used by weekly repeats only
  end: RecurrenceEnd;
  timezone: string; // IANA name, e.g. "America/New_York"
}

// A calendar date with no time zone. month is 0-11 like JavaScript's Date.
export interface Civil {
  year: number;
  month: number;
  day: number;
}

// What the host picked in the form: the first date and the start/end times (minutes after midnight). End at or before start = next day.
export interface RecurrenceStart extends Civil {
  startMin: number;
  endMin: number;
}

export interface Occurrence {
  index: number; // 0 = the first date
  date: Civil; // the calendar date it starts on (in the rule's timezone)
  endDate: Civil;
  startMin: number; // the clock time it ACTUALLY starts at (differs from the requested time only when `adjusted`)
  endMin: number;
  startsAt: Date; // the real moment
  endsAt: Date;
  adjusted: boolean; // the requested start time doesn't exist that day (daylight saving), so it moved
}

export interface Expansion {
  occurrences: Occurrence[];
  // why the list ended: 'rule' = the count or end date was reached, 'max' = the 52-date limit, 'horizon' = the 366-day limit
  stoppedBy: 'rule' | 'max' | 'horizon';
  crossesDst: boolean; // the UTC offset changes somewhere in the series
}

// ---------------------------------------------------------------- calendar dates ----------

const utc = (c: Civil) => Date.UTC(c.year, c.month, c.day);

export function addCivilDays(c: Civil, days: number): Civil {
  const d = new Date(Date.UTC(c.year, c.month, c.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}

export function weekdayOf(c: Civil): number {
  return new Date(utc(c)).getUTCDay();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

export const compareCivil = (a: Civil, b: Civil) => utc(a) - utc(b);

export function formatIsoDate(c: Civil): string {
  return `${String(c.year).padStart(4, '0')}-${String(c.month + 1).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`;
}

// "2026-12-09" -> a calendar date; null for anything that isn't a real date ("2026-02-30", "12/09/2026", 5)
export function parseIsoDate(value: unknown): Civil | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const civil = { year, month: month - 1, day };
  return formatIsoDate(addCivilDays(civil, 0)) === value ? civil : null;
}

// ---------------------------------------------------------------- time zones ----------

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formatters.set(timeZone, f);
  }
  return f;
}

// A real IANA name ("America/New_York", "UTC"), not a guess like "EST" or "eastern"
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(UTC|[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+)$/.test(value)) return false;
  try {
    formatterFor(value);
    return true;
  } catch {
    return false;
  }
}

export function deviceTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidTimeZone(zone)) return zone;
  } catch {
    // no Intl support: fall through
  }
  return EVENT_TIMEZONE_DEFAULT;
}

// The calendar date and clock time a moment has in a timezone
export function wallClock(ms: number, timeZone: string): Civil & { minutes: number } {
  const p: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { year: p.year, month: p.month - 1, day: p.day, minutes: (p.hour % 24) * 60 + p.minute };
}

// How far the timezone is from UTC at a moment, in milliseconds (New York: -5 hours in winter, -4 in summer)
export function tzOffsetMs(ms: number, timeZone: string): number {
  const w = wallClock(ms, timeZone);
  const seconds = Math.floor(ms / 1000);
  const parts = formatterFor(timeZone).formatToParts(new Date(ms));
  const second = Number(parts.find((x) => x.type === 'second')?.value ?? 0);
  return Date.UTC(w.year, w.month, w.day, Math.floor(w.minutes / 60), w.minutes % 60, second) - seconds * 1000;
}

// The moment a clock time on a calendar date happens in a timezone.
//   Exists once: that moment.  Happens twice (clocks fall back): the first one.
//   Doesn't exist (clocks spring forward): the first valid moment after the gap, with adjusted = true.
export function wallToInstant(date: Civil, minutes: number, timeZone: string): { ms: number; adjusted: boolean } {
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

// ---------------------------------------------------------------- building a rule ----------

export const DEFAULT_COUNTS: Record<RecurrenceFrequency, number> = { daily: 7, weekly: 8, monthly: 6 };

// A sensible starting rule when the host picks Daily / Weekly / Monthly
export function defaultRule(frequency: RecurrenceFrequency, first: Civil, timeZone: string = EVENT_TIMEZONE_DEFAULT): RecurrenceRule {
  return { frequency, weekdays: frequency === 'weekly' ? [weekdayOf(first)] : [], end: { kind: 'count', count: DEFAULT_COUNTS[frequency] }, timezone: timeZone };
}

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Every day", "Every week on Tue and Thu", "Every month on the 31st"
export function describeRule(rule: RecurrenceRule, first: Civil): string {
  if (rule.frequency === 'daily') return 'Every day';
  if (rule.frequency === 'weekly') {
    const names = [...rule.weekdays].sort((a, b) => a - b).map((d) => WEEKDAY_SHORT[d]);
    return names.length === 0 ? 'Every week' : `Every week on ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]}`;
  }
  return `Every month on the ${ordinal(first.day)}`;
}

function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

// "Eastern Time (Virginia Tech)" for the default, otherwise the IANA name made readable
export function timeZoneLabel(timeZone: string): string {
  return timeZone === EVENT_TIMEZONE_DEFAULT ? 'Eastern Time (Virginia Tech)' : timeZone.replace(/_/g, ' ');
}

// ---------------------------------------------------------------- expanding a rule into dates ----------

// The first date a rule can use for weekly repeats is the first selected weekday ON or AFTER the start date
function* candidateDates(first: Civil, rule: RecurrenceRule): Generator<Civil> {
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
      yield { year, month, day: Math.min(first.day, daysInMonth(year, month)) }; // the 31st becomes the last day of a shorter month
    }
  }
}

// The dates of a series, in order. Stops at the end rule, 52 dates, or 366 days from `now`, whichever comes first.
// An invalid rule returns what it can (never throws); use validateRecurrence for the message to show.
export function expandOccurrences(start: RecurrenceStart, rule: RecurrenceRule, now: Date): Expansion {
  const timeZone = isValidTimeZone(rule.timezone) ? rule.timezone : EVENT_TIMEZONE_DEFAULT;
  const horizon = now.getTime() + RECURRENCE_HORIZON_DAYS * DAY_MS;
  const until = rule.end.kind === 'until' ? parseIsoDate(rule.end.until) : null;
  const wanted = rule.end.kind === 'count' ? Math.floor(rule.end.count) : Infinity;
  const limit = Math.min(Number.isFinite(wanted) ? wanted : RECURRENCE_MAX_OCCURRENCES, RECURRENCE_MAX_OCCURRENCES);
  const overnight = start.endMin <= start.startMin;
  const occurrences: Occurrence[] = [];
  let stoppedBy: Expansion['stoppedBy'] = 'rule';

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
    const shown = wallClock(begin.ms, timeZone);
    occurrences.push({
      index: occurrences.length,
      date,
      endDate,
      startMin: shown.minutes,
      endMin: wallClock(end.ms, timeZone).minutes,
      startsAt: new Date(begin.ms),
      endsAt: new Date(end.ms),
      adjusted: begin.adjusted,
    });
    if (rule.end.kind === 'count' && occurrences.length >= limit) {
      stoppedBy = wanted > RECURRENCE_MAX_OCCURRENCES ? 'max' : 'rule'; // reached the count (or the 52-date limit)
      break;
    }
  }

  const firstOffset = occurrences.length > 0 ? tzOffsetMs(occurrences[0].startsAt.getTime(), timeZone) : 0;
  const crossesDst = occurrences.some((o) => tzOffsetMs(o.startsAt.getTime(), timeZone) !== firstOffset);
  return { occurrences, stoppedBy, crossesDst };
}

// ---------------------------------------------------------------- checking a rule ----------

// null when the rule is fine, otherwise one plain sentence for the host. `now` is the moment of checking.
export function validateRecurrence(start: RecurrenceStart, rule: RecurrenceRule, now: Date): string | null {
  if (!isValidTimeZone(rule.timezone)) return 'Pick a valid event timezone.';
  if (!FREQUENCIES.includes(rule.frequency)) return 'Pick how often the event repeats.';
  if (rule.frequency === 'weekly') {
    const ok = Array.isArray(rule.weekdays) && rule.weekdays.length > 0 && rule.weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    if (!ok) return 'Pick at least one day of the week.';
  }
  if (rule.end.kind === 'count') {
    const n = rule.end.count;
    if (!Number.isInteger(n) || n < RECURRENCE_MIN_OCCURRENCES || n > RECURRENCE_MAX_OCCURRENCES) {
      return `Choose between ${RECURRENCE_MIN_OCCURRENCES} and ${RECURRENCE_MAX_OCCURRENCES} dates.`;
    }
  } else {
    const until = parseIsoDate(rule.end.until);
    if (!until) return 'Pick the date the repeat ends.';
    if (compareCivil(until, start) < 0) return 'The end date must be on or after the first date.';
  }
  if (wallToInstant(start, start.startMin, rule.timezone).ms <= now.getTime()) return 'The first date must be in the future.';

  const { occurrences, stoppedBy } = expandOccurrences(start, rule, now);
  if (occurrences.length < RECURRENCE_MIN_OCCURRENCES) {
    if (rule.end.kind === 'until') return 'That end date leaves only one date. Pick a later end date.';
    return stoppedBy === 'horizon' ? `Only one date fits in the next ${RECURRENCE_HORIZON_DAYS} days. Pick an earlier first date.` : 'A repeat needs at least two dates.';
  }
  if (occurrences.some((o) => o.endsAt.getTime() - o.startsAt.getTime() > MAX_EVENT_DURATION_MS)) {
    return 'On one date a daylight saving change makes the event longer than 24 hours. Shorten it.';
  }
  return null;
}

// ---------------------------------------------------------------- drafts ----------

export function serializeRecurrence(rule: RecurrenceRule | null): Record<string, unknown> | null {
  return rule ? { frequency: rule.frequency, weekdays: [...rule.weekdays], end: { ...rule.end }, timezone: rule.timezone } : null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

// A saved draft's repeat setting -> a usable rule, or null. Written by an older or damaged app is fine: anything unusable is
// replaced by a safe value (never an exception, never nonsense in the form).
export function restoreRecurrence(value: unknown, first: Civil): RecurrenceRule | null {
  if (!isObject(value) || !FREQUENCIES.includes(value.frequency as RecurrenceFrequency)) return null;
  const frequency = value.frequency as RecurrenceFrequency;
  const weekdays =
    frequency === 'weekly'
      ? [...new Set(Array.isArray(value.weekdays) ? value.weekdays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [])].sort((a, b) => a - b)
      : [];
  const end = isObject(value.end) ? value.end : {};
  let restoredEnd: RecurrenceEnd = { kind: 'count', count: DEFAULT_COUNTS[frequency] };
  if (end.kind === 'until' && parseIsoDate(end.until)) restoredEnd = { kind: 'until', until: end.until as string };
  else if (end.kind === 'count' && typeof end.count === 'number' && Number.isFinite(end.count)) {
    restoredEnd = { kind: 'count', count: Math.min(RECURRENCE_MAX_OCCURRENCES, Math.max(RECURRENCE_MIN_OCCURRENCES, Math.floor(end.count))) };
  }
  return {
    frequency,
    weekdays: frequency === 'weekly' && weekdays.length === 0 ? [weekdayOf(first)] : weekdays,
    end: restoredEnd,
    timezone: isValidTimeZone(value.timezone) ? value.timezone : EVENT_TIMEZONE_DEFAULT,
  };
}
