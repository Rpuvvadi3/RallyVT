// Form state, validation and the request payload for Event Creation.
// The server (server/src/events/validate.js) re-checks everything here and is the source of truth.

import { findLandmark, LANDMARKS } from './landmarks';

export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 1000;
export const DETAILS_MAX = 200;
export const CAPACITY_MAX = 500;
export const MAX_INVITES = 50;
export const TIME_STEP = 15; // minutes
const MINUTES_PER_DAY = 24 * 60;
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;

// ---- Categories: Stitch labels -> events.category values allowed by 002_events.sql (+ optional tag) ----
export type CategoryKey = 'sports' | 'study' | 'social' | 'tailgate' | 'outdoors' | 'club' | 'gaming' | 'food' | 'arts';
export type DbCategory = 'sports' | 'study' | 'food' | 'social' | 'outdoors' | 'arts' | 'other';

export interface CategoryOption {
  key: CategoryKey;
  label: string;
  category: DbCategory;
  tags: string[];
}

export const CATEGORIES: CategoryOption[] = [
  { key: 'sports', label: 'Sports & Rec', category: 'sports', tags: [] },
  { key: 'study', label: 'Study Sesh', category: 'study', tags: [] },
  { key: 'social', label: 'Social & Mixer', category: 'social', tags: [] },
  { key: 'tailgate', label: 'Tailgate', category: 'social', tags: ['tailgate'] },
  { key: 'outdoors', label: 'Outdoors', category: 'outdoors', tags: [] },
  { key: 'club', label: 'Club Meetup', category: 'social', tags: ['club-meetup'] },
  { key: 'gaming', label: 'Gaming', category: 'other', tags: ['gaming'] },
  { key: 'food', label: 'Food Run', category: 'food', tags: [] },
  { key: 'arts', label: 'Arts', category: 'arts', tags: [] },
];

// ---- Recommended to bring: saved as tags like "bring-water-bottle" (events.tags text[]; no schema change) ----
export interface BringOption {
  key: string;
  label: string;
}

export const BRING_OPTIONS: BringOption[] = [
  { key: 'hokie-passport', label: 'Hokie Passport' },
  { key: 'water-bottle', label: 'Water Bottle' },
  { key: 'sports-gear', label: 'Sports Gear' },
  { key: 'laptop-charger', label: 'Laptop / Charger' },
  { key: 'lawn-blanket', label: 'Lawn Blanket' },
];

// ---- Form state ----
export type DateChip = 'today' | 'tomorrow' | 'custom';
export type Visibility = 'public' | 'invite_only';

// The schedule fields that "Happening Right Now" overwrites (kept so switching it off restores them)
export interface Schedule {
  dateChip: DateChip;
  date: Date;
  startMin: number;
  endMin: number;
}

export interface FormState {
  title: string;
  categoryKey: CategoryKey | null;
  dateChip: DateChip;
  date: Date; // local midnight of the event's start day
  startMin: number; // minutes after local midnight
  endMin: number;
  landmarkId: string | null;
  locationQuery: string;
  locationDetails: string;
  unlimited: boolean;
  capacityText: string;
  visibility: Visibility;
  inviteInput: string;
  invites: string[];
  description: string;
  bring: string[]; // BringOption keys
  liveNow: boolean; // "Happening Right Now": start = the moment of publishing
  savedSchedule: Schedule | null;
  extraTags: string[]; // tags this form has no control for (kept as-is when editing an existing event)
}

export type FormErrors = Partial<Record<'title' | 'category' | 'startsAt' | 'endsAt' | 'location' | 'locationDetails' | 'capacity' | 'invites' | 'description', string>>;

// ---- Dates and times (all in the device's local timezone; see the plan's date/time limits) ----
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function atMinutes(date: Date, minutes: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(minutes / 60), minutes % 60, 0, 0);
}

// An end time at or before the start time on the clock means "the next day" (an overnight event)
export function resolveTimes(date: Date, startMin: number, endMin: number) {
  const startsAt = atMinutes(date, startMin);
  const overnight = endMin <= startMin;
  const endsAt = overnight ? atMinutes(addDays(date, 1), endMin) : atMinutes(date, endMin);
  return { startsAt, endsAt, overnight };
}

export function formatTime(minutes: number): string {
  const hours24 = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  return `${hours12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return hours === 1 ? '1 hour' : `${hours} hours`;
  return `${hours} hr ${minutes} min`;
}

// Moves a time of day by `delta` minutes, staying inside the same day (00:00 to 23:45)
export function clampMinutes(minutes: number): number {
  return Math.min(MINUTES_PER_DAY - TIME_STEP, Math.max(0, minutes));
}

export function initialForm(now: Date = new Date()): FormState {
  // Default: starts in about an hour (next quarter hour), lasts 2 hours
  const start = new Date(now);
  start.setMinutes(Math.ceil(start.getMinutes() / TIME_STEP) * TIME_STEP, 0, 0);
  start.setTime(start.getTime() + 60 * 60 * 1000);
  const date = startOfDay(start);
  const startMin = start.getHours() * 60 + start.getMinutes();
  return {
    title: '',
    categoryKey: null,
    dateChip: isSameDay(date, now) ? 'today' : 'tomorrow',
    date,
    startMin,
    endMin: (startMin + 120) % MINUTES_PER_DAY,
    landmarkId: null,
    locationQuery: '',
    locationDetails: '',
    unlimited: false,
    capacityText: '24',
    visibility: 'public',
    inviteInput: '',
    invites: [],
    description: '',
    bring: [],
    liveNow: false,
    savedSchedule: null,
    extraTags: [],
  };
}

// ---- Editing: an existing event (as GET /events/:id sends it) -> form state ----
export interface EditableEvent {
  title: string;
  description: string | null;
  category: DbCategory;
  tags: string[];
  startsAt: string;
  endsAt: string | null;
  locationName: string;
  locationDetails: string | null;
  latitude: number;
  longitude: number;
  capacity: number | null;
  visibility: Visibility;
}

// The landmark this event was saved at: same name, or failing that the closest one within ~150 m
function landmarkFor(event: EditableEvent): string | null {
  const byName = LANDMARKS.find((landmark) => landmark.label === event.locationName);
  if (byName) return byName.id;
  let best: { id: string; meters: number } | null = null;
  for (const landmark of LANDMARKS) {
    const dLat = (landmark.latitude - event.latitude) * 111_000;
    const dLng = (landmark.longitude - event.longitude) * 111_000 * Math.cos((event.latitude * Math.PI) / 180);
    const meters = Math.hypot(dLat, dLng);
    if (!best || meters < best.meters) best = { id: landmark.id, meters };
  }
  return best && best.meters <= 150 ? best.id : null;
}

export function formFromEvent(event: EditableEvent, now: Date = new Date()): FormState {
  const start = new Date(event.startsAt);
  const end = event.endsAt ? new Date(event.endsAt) : new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const date = startOfDay(start);
  const startMin = start.getHours() * 60 + start.getMinutes();
  // Most specific category first: "Tailgate" is social + the tailgate tag, so it must win over plain "Social"
  const category =
    CATEGORIES.find((option) => option.category === event.category && option.tags.length > 0 && option.tags.every((tag) => event.tags.includes(tag))) ??
    CATEGORIES.find((option) => option.category === event.category && option.tags.length === 0);
  const used = new Set(category?.tags ?? []);
  const bring = BRING_OPTIONS.filter((option) => event.tags.includes(`bring-${option.key}`)).map((option) => option.key);
  bring.forEach((key) => used.add(`bring-${key}`));
  const today = startOfDay(now);
  return {
    ...initialForm(now),
    title: event.title,
    categoryKey: category?.key ?? null,
    dateChip: isSameDay(date, today) ? 'today' : isSameDay(date, addDays(today, 1)) ? 'tomorrow' : 'custom',
    date,
    startMin,
    endMin: end.getHours() * 60 + end.getMinutes(),
    landmarkId: landmarkFor(event),
    locationDetails: event.locationDetails ?? '',
    unlimited: event.capacity == null,
    capacityText: event.capacity == null ? '24' : String(event.capacity),
    visibility: event.visibility,
    description: event.description ?? '',
    bring,
    extraTags: event.tags.filter((tag) => !used.has(tag)),
  };
}

// ---- Happening Right Now ----
// Starts at the current minute and keeps the same length when refreshed. The server accepts a start up to 5 minutes
// in the past for a NEW event, so the screen refreshes a stale "now" right before sending (never during a retry).
const LIVE_DEFAULT_LENGTH = 60;
const LIVE_STALE_MS = 60 * 1000;

export function startLiveNow(form: FormState, now: Date): Partial<FormState> {
  const startMin = now.getHours() * 60 + now.getMinutes();
  return {
    liveNow: true,
    savedSchedule: form.savedSchedule ?? { dateChip: form.dateChip, date: form.date, startMin: form.startMin, endMin: form.endMin },
    dateChip: 'today',
    date: startOfDay(now),
    startMin,
    endMin: (startMin + LIVE_DEFAULT_LENGTH) % MINUTES_PER_DAY,
  };
}

export function stopLiveNow(form: FormState): Partial<FormState> {
  const saved = form.savedSchedule ?? initialForm();
  return {
    liveNow: false,
    savedSchedule: null,
    dateChip: saved.dateChip,
    date: saved.date,
    startMin: saved.startMin,
    endMin: saved.endMin,
  };
}

// A patch that moves a stale "now" forward (keeping the event length), or null when it is still fresh
export function refreshLiveNow(form: FormState, now: Date): Partial<FormState> | null {
  if (!form.liveNow) return null;
  const { startsAt } = resolveTimes(form.date, form.startMin, form.endMin);
  if (now.getTime() - startsAt.getTime() < LIVE_STALE_MS) return null;
  const length = (form.endMin - form.startMin + MINUTES_PER_DAY) % MINUTES_PER_DAY || LIVE_DEFAULT_LENGTH;
  const startMin = now.getHours() * 60 + now.getMinutes();
  return { dateChip: 'today', date: startOfDay(now), startMin, endMin: (startMin + length) % MINUTES_PER_DAY };
}

// True when nothing has been filled in yet (nothing worth saving as a draft)
export function isBlank(form: FormState): boolean {
  return (
    form.title.trim() === '' &&
    form.categoryKey === null &&
    form.landmarkId === null &&
    form.locationDetails.trim() === '' &&
    form.description.trim() === '' &&
    form.invites.length === 0 &&
    form.bring.length === 0 &&
    !form.liveNow
  );
}

// ---- Calendar: weeks (Sunday first) of a month, with null for the blanks before the 1st and after the last day ----
export function monthGrid(year: number, month: number): (Date | null)[][] {
  const cells: (Date | null)[] = [];
  const leading = new Date(year, month, 1).getDay();
  for (let i = 0; i < leading; i++) cells.push(null);
  const days = new Date(year, month + 1, 0).getDate();
  for (let day = 1; day <= days; day++) cells.push(new Date(year, month, day));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// ---- Invitees: "alex" and "Alex@VT.edu" both mean alex@vt.edu ----
const VT_EMAIL_RE = /^[a-z0-9._-]+@vt\.edu$/;

export function normalizeInvite(raw: string): string {
  const value = raw.trim().toLowerCase();
  return value.includes('@') ? value : `${value}@vt.edu`;
}

export function isValidInvite(email: string): boolean {
  return VT_EMAIL_RE.test(email);
}

// ---- Capacity ----
export function parseCapacity(form: Pick<FormState, 'unlimited' | 'capacityText'>): number | null | undefined {
  if (form.unlimited) return null;
  const text = form.capacityText.trim();
  if (!/^\d+$/.test(text)) return undefined;
  const value = Number(text);
  return value >= 1 && value <= CAPACITY_MAX ? value : undefined;
}

// ---- Validation ----
// `skipStartCheck` is used when re-sending a request whose outcome we never learned: the server may already have
// saved it, and it answers a repeat of a saved request with success even after the start time has passed.
export function validateForm(form: FormState, now: Date, options: { skipStartCheck?: boolean } = {}): FormErrors {
  const errors: FormErrors = {};

  const title = form.title.trim();
  if (!title) errors.title = 'Add a title.';
  else if (title.length > TITLE_MAX) errors.title = `Title must be ${TITLE_MAX} characters or fewer.`;

  if (!form.categoryKey) errors.category = 'Pick a category.';

  const { startsAt, endsAt } = resolveTimes(form.date, form.startMin, form.endMin);
  if (!options.skipStartCheck && !form.liveNow && startsAt.getTime() <= now.getTime()) {
    errors.startsAt = 'The start time must be in the future.';
  }
  if (form.endMin === form.startMin) errors.endsAt = 'End time must be different from the start time.';
  else if (endsAt.getTime() - startsAt.getTime() > MAX_DURATION_MS) errors.endsAt = 'Events can last at most 24 hours.';

  if (!findLandmark(form.landmarkId)) errors.location = 'Pick a location from the list.';
  if (form.locationDetails.trim().length > DETAILS_MAX) errors.locationDetails = `Keep this under ${DETAILS_MAX} characters.`;

  if (parseCapacity(form) === undefined) errors.capacity = `Enter a whole number from 1 to ${CAPACITY_MAX}, or choose unlimited.`;

  if (form.visibility === 'invite_only' && form.invites.length === 0) errors.invites = 'Add at least one person to invite.';

  if (form.description.trim().length > DESCRIPTION_MAX) errors.description = `Keep this under ${DESCRIPTION_MAX} characters.`;

  return errors;
}

// ---- Request payload for POST /events (the host is NOT part of it: the server decides who the host is) ----
export interface EventPayload {
  id: string;
  title: string;
  description: string | null;
  category: DbCategory;
  tags: string[];
  startsAt: string;
  endsAt: string;
  locationName: string;
  locationDetails: string | null;
  latitude: number;
  longitude: number;
  capacity: number | null;
  visibility: Visibility;
  invites: string[];
}

// Only call this after validateForm() returned no errors
export function buildPayload(form: FormState, id: string): EventPayload {
  const category = CATEGORIES.find((option) => option.key === form.categoryKey);
  const landmark = findLandmark(form.landmarkId);
  const capacity = parseCapacity(form);
  if (!category || !landmark || capacity === undefined) throw new Error('buildPayload called with an invalid form');

  const { startsAt, endsAt } = resolveTimes(form.date, form.startMin, form.endMin);
  return {
    id,
    title: form.title.trim(),
    description: form.description.trim() || null,
    category: category.category,
    tags: [
      ...new Set([
        ...category.tags,
        ...BRING_OPTIONS.filter((option) => form.bring.includes(option.key)).map((option) => `bring-${option.key}`),
        ...form.extraTags,
      ]),
    ].slice(0, 10),
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    locationName: landmark.label,
    locationDetails: form.locationDetails.trim() || null,
    latitude: landmark.latitude,
    longitude: landmark.longitude,
    capacity,
    visibility: form.visibility,
    invites: form.visibility === 'invite_only' ? form.invites : [],
  };
}

// ---- Request id (idempotency key). One id per distinct form content; reused when the same content is retried ----
export function makeRequestId(): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  // Fallback for runtimes without crypto.randomUUID (RFC 4122 version 4 layout)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    return (char === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
}
