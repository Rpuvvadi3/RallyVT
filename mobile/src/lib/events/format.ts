import type { MaterialIcons } from '@expo/vector-icons';

import { rally } from '@/constants/event-theme';

import type { EventCategory, RallyEvent } from './types';

export type IconName = keyof typeof MaterialIcons.glyphMap;
export type Coords = { latitude: number; longitude: number };

// Used for distances when we don't have the user's location (or they're off campus)
export const DRILLFIELD: Coords = { latitude: 37.2276, longitude: -80.4222 };

export const CATEGORY_META: Record<
  EventCategory,
  { label: string; icon: IconName; color: string; tint: string }
> = {
  sports: { label: 'Sports', icon: 'sports-volleyball', color: rally.primaryContainer, tint: rally.primaryFixed },
  study: { label: 'Study', icon: 'menu-book', color: rally.tertiaryContainer, tint: rally.tertiaryFixed },
  food: { label: 'Food', icon: 'fastfood', color: rally.secondary, tint: rally.secondaryFixed },
  social: { label: 'Social', icon: 'celebration', color: rally.secondaryContainer, tint: rally.burntOrangeTint },
  outdoors: { label: 'Outdoors', icon: 'park', color: rally.tertiary, tint: rally.tertiaryFixed },
  arts: { label: 'Arts', icon: 'palette', color: rally.primary, tint: rally.primaryFixed },
  other: { label: 'Other', icon: 'event', color: rally.onSurfaceVariant, tint: rally.surfaceContainer },
};

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DEFAULT_LENGTH = 2 * HOUR; // used when an event has no ends_at

export const startTime = (e: RallyEvent) => new Date(e.startsAt).getTime();

export function endTime(e: RallyEvent) {
  return e.endsAt ? new Date(e.endsAt).getTime() : startTime(e) + DEFAULT_LENGTH;
}

// "Happening now" = started and not over yet
export function isLive(e: RallyEvent, now = Date.now()) {
  return startTime(e) <= now && now < endTime(e);
}

export function isPast(e: RallyEvent, now = Date.now()) {
  return endTime(e) <= now;
}

// Joining is allowed until the RSVP deadline, or until the event ends if there isn't one
export function rsvpClosed(e: RallyEvent, now = Date.now()) {
  const deadline = e.rsvpDeadline ? new Date(e.rsvpDeadline).getTime() : endTime(e);
  return now >= deadline;
}

export function cancelDeadline(e: RallyEvent) {
  return e.cancelDeadline ?? e.startsAt;
}

export function cancelWindowOpen(e: RallyEvent, now = Date.now()) {
  return now < new Date(cancelDeadline(e)).getTime();
}

// Spots anyone can take. A spot reserved for someone on the waitlist is already spoken for.
export function spotsLeft(e: RallyEvent) {
  return e.capacity == null ? null : Math.max(e.capacity - e.goingCount - (e.heldCount ?? 0), 0);
}

// "12m left", "1h 5m left", "Under 1m left"
export function timeLeft(iso: string, now = Date.now()) {
  const mins = Math.floor((new Date(iso).getTime() - now) / MINUTE);
  if (mins < 1) return 'Under 1m left';
  return mins < 60 ? `${mins}m left` : `${Math.floor(mins / 60)}h ${mins % 60}m left`;
}

// "Just now", "5m ago", "3h ago", "2d ago"
export function timeAgo(iso: string, now = Date.now()) {
  const mins = Math.floor((now - new Date(iso).getTime()) / MINUTE);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return hrs < 24 ? `${hrs}h ago` : `${Math.floor(hrs / 24)}d ago`;
}

function sameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString();
}

export function startOfDay(d: Date) {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

// Short day tag: "Today", "Tonight", "Tmrw", "Thu", "Sep 28" (adds the year if it isn't this year,
// unless compact is set for tight spots like the date chip)
export function dayLabel(iso: string, { compact = false } = {}) {
  const now = new Date();
  const d = new Date(iso);
  if (sameDay(d, now)) return d.getHours() >= 18 ? 'Tonight' : 'Today';
  const tomorrow = new Date(now.getTime() + DAY);
  if (sameDay(d, tomorrow)) return 'Tmrw';
  const days = (startOfDay(d).getTime() - startOfDay(now).getTime()) / DAY;
  if (days > 0 && days < 7) return d.toLocaleDateString('en-US', { weekday: 'short' });
  const showYear = !compact && d.getFullYear() !== now.getFullYear();
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(showYear && { year: 'numeric' }) });
}

// "Sat, Sep 14, 2026"
export function fullDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

// { time: "5:30", period: "PM" }
export function clockParts(iso: string | Date) {
  const d = new Date(iso);
  const h = d.getHours();
  return {
    time: `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`,
    period: h < 12 ? 'AM' : 'PM',
  };
}

export function clock(iso: string | Date) {
  const { time, period } = clockParts(iso);
  return `${time} ${period}`;
}

// "Tue • 3:30 PM", "Nov 6 • 2:00 PM" (for chips and labels)
export function dayAndClock(iso: string) {
  return `${dayLabel(iso)} • ${clock(iso)}`;
}

// "today at 3:30 PM", "tomorrow at 9:00 AM", "Tue at 3:30 PM" (for the middle of a sentence)
export function whenPhrase(iso: string) {
  const day = dayLabel(iso);
  const spoken = { Today: 'today', Tonight: 'tonight', Tmrw: 'tomorrow' }[day] ?? day;
  return `${spoken} at ${clock(iso)}`;
}

// "5:30 PM - 7:30 PM (2 hrs)"
export function timeRange(e: RallyEvent) {
  if (!e.endsAt) return clock(e.startsAt);
  const hours = (endTime(e) - startTime(e)) / HOUR;
  const length = hours === 1 ? '1 hr' : `${Number(hours.toFixed(1))} hrs`;
  return `${clock(e.startsAt)} - ${clock(e.endsAt)} (${length})`;
}

// "in 45 min", "in 2 hours", "in 3 days"
export function timeUntil(iso: string, now = Date.now()) {
  const mins = Math.round((new Date(iso).getTime() - now) / MINUTE);
  if (mins < 60) return `in ${Math.max(mins, 1)} min`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `in ${hrs} ${hrs === 1 ? 'hour' : 'hours'}`;
  const days = Math.round(hrs / 24);
  return `in ${days} ${days === 1 ? 'day' : 'days'}`;
}

export function milesBetween(from: Coords, to: Coords) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(to.latitude - from.latitude);
  const dLon = toRad(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function distanceLabel(e: RallyEvent, origin: Coords) {
  const miles = milesBetween(origin, e);
  return miles < 0.1 ? `${Math.round(miles * 5280)} ft` : `${miles.toFixed(1)} mi`;
}

// Walking at about 3 mph
export function walkMinutes(e: RallyEvent, origin: Coords) {
  return Math.max(1, Math.round((milesBetween(origin, e) / 3) * 60));
}

// "Jordan Vance" -> "Jordan V."
export function shortName(fullName: string) {
  const [first, ...rest] = fullName.trim().split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first;
}

export function initials(fullName: string) {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

// "Junior • BIT"
export function hostSubtitle(e: RallyEvent) {
  return [e.host.year, e.host.major].filter(Boolean).join(' • ');
}

// Start of the current VT semester: Spring = Jan–May, Summer = Jun–Jul, Fall = Aug–Dec
export function semesterStart(now = new Date()) {
  const m = now.getMonth();
  const startMonth = m >= 7 ? 7 : m >= 5 ? 5 : 0;
  return new Date(now.getFullYear(), startMonth, 1);
}

// "Fall 2026"
export function semesterName(now = new Date()) {
  const m = now.getMonth();
  return `${m >= 7 ? 'Fall' : m >= 5 ? 'Summer' : 'Spring'} ${now.getFullYear()}`;
}

// Case-insensitive "does any of these fields contain the query"
export function matchesQuery(query: string, fields: (string | null | undefined)[]) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => f?.toLowerCase().includes(q));
}
