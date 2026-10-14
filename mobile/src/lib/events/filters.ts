import { endTime, startOfDay, startTime, walkMinutes, type Coords } from './format';
import type { RallyEvent } from './types';

const DAY = 24 * 60 * 60 * 1000;

export type DayFilter = 'any' | 'today' | 'tomorrow' | 'week' | 'date';
export type SizeFilter = 'any' | 'small' | 'medium' | 'large';

export type EventFilters = {
  day: DayFilter;
  date: string | null; // 'YYYY-MM-DD' when day === 'date'
  time: string | null; // 'HH:MM' (24h) — shows events going on at that exact time
  maxWalk: number | null; // minutes
  openSpots: boolean;
  size: SizeFilter;
  hideLive: boolean;
};

export const DEFAULT_FILTERS: EventFilters = {
  day: 'any',
  date: null,
  time: null,
  maxWalk: null,
  openSpots: false,
  size: 'any',
  hideLive: false,
};

export const SIZE_OPTIONS: { value: SizeFilter; label: string }[] = [
  { value: 'any', label: 'Any size' },
  { value: 'small', label: 'Small (<10)' },
  { value: 'medium', label: 'Medium (10-29)' },
  { value: 'large', label: 'Large (30+)' },
];

export const WALK_OPTIONS = [5, 10, 15];

// Next half hour from now, as 'HH:MM' — the starting value when someone picks a time
export function nextHalfHour() {
  const d = new Date(Math.ceil(Date.now() / (30 * 60 * 1000)) * 30 * 60 * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function slotLabel(slot: string) {
  const [h, m] = slot.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function dateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// The calendar days (local midnight timestamps) the day filter allows
function allowedDays(f: EventFilters, today: Date): number[] | null {
  const base = startOfDay(today).getTime();
  switch (f.day) {
    case 'today':
      return [base];
    case 'tomorrow':
      return [base + DAY];
    case 'week':
      return Array.from({ length: 7 }, (_, i) => base + i * DAY);
    case 'date':
      if (!f.date) return null;
      return [new Date(`${f.date}T00:00:00`).getTime()];
    default:
      return null; // any day
  }
}

function matchesWhen(e: RallyEvent, f: EventFilters, today: Date) {
  let days = allowedDays(f, today);
  if (!f.time) {
    // Day only: events that start that day (so tonight's late event doesn't show up under "Tomorrow")
    return days ? days.some((d) => startTime(e) >= d && startTime(e) < d + DAY) : true;
  }
  // With a time: the event must be going on at that time on one of the allowed days.
  // For "any day", check the days the event touches.
  if (!days) {
    const first = startOfDay(new Date(startTime(e))).getTime();
    const last = startOfDay(new Date(endTime(e))).getTime();
    days = [];
    for (let d = first; d <= last; d += DAY) days.push(d);
  }
  const [h, m] = f.time.split(':').map(Number);
  const offset = (h * 60 + m) * 60 * 1000;
  return days.some((d) => {
    const at = d + offset;
    return startTime(e) <= at && at < endTime(e);
  });
}

function sizeOf(e: RallyEvent): SizeFilter {
  const expected = e.capacity ?? e.goingCount;
  return expected < 10 ? 'small' : expected < 30 ? 'medium' : 'large';
}

export function applyFilters(events: RallyEvent[], f: EventFilters, origin: Coords, now = new Date()) {
  return events.filter((e) => {
    if (!matchesWhen(e, f, now)) return false;
    if (f.maxWalk != null && walkMinutes(e, origin) > f.maxWalk) return false;
    if (f.openSpots && e.capacity != null && e.goingCount >= e.capacity) return false;
    if (f.size !== 'any' && sizeOf(e) !== f.size) return false;
    return true;
  });
}

// For the badge on the filter button. hideLive is counted by the screens that use it.
export function activeFilterCount(f: EventFilters) {
  return [
    f.day !== 'any',
    f.time != null,
    f.maxWalk != null,
    f.openSpots,
    f.size !== 'any',
    f.hideLive,
  ].filter(Boolean).length;
}

// "Tomorrow · 7:00 PM" style summary of the When filter
export function whenSummary(f: EventFilters) {
  const day =
    f.day === 'today'
      ? 'Today'
      : f.day === 'tomorrow'
        ? 'Tomorrow'
        : f.day === 'week'
          ? 'This week'
          : f.day === 'date' && f.date
            ? new Date(`${f.date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
            : null;
  const time = f.time ? `at ${slotLabel(f.time)}` : null;
  return [day, time].filter(Boolean).join(' ') || null;
}
