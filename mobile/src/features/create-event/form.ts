// Form state, validation and the request payload for Event Creation.
// The server (server/src/events/validate.js) re-checks everything here and is the source of truth.

import type { ReminderChoice } from '@/lib/events/types';

import type { Landmark } from './landmarks';
import { expandOccurrences, formatIsoDate, validateRecurrence, type RecurrenceEnd, type RecurrenceFrequency, type RecurrenceRule } from './recurrence';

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

// ---- Recommended to bring: the suggested items below plus anything typed under "Other". Saved with the event as `bringItems`
// (events.bring_items text[], exactly as typed). Events made before that column kept the suggested items as tags like
// "bring-water-bottle"; the server still reads those, and editing such an event moves them into the list. ----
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

// "Other": items the organizer types ("Yoga Mat", "Snacks"). They keep their exact text; they are NOT encoded as tags.
// Up to BRING_MAX items in all (suggested + custom), each up to BRING_ITEM_MAX characters.
export const BRING_MAX = 10;
export const BRING_ITEM_MAX = 30;

// What the host typed, cleaned up: control characters removed, runs of spaces squeezed, trimmed, and cut to BRING_ITEM_MAX
export function cleanBringItem(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, BRING_ITEM_MAX).trim();
}

// How a custom item is SHOWN: first letter capitalized ("yoga mat" -> "Yoga mat"). The stored text is never changed.
export function bringLabel(item: string): string {
  const [first, ...rest] = Array.from(item);
  return first ? first.toUpperCase() + rest.join('') : item;
}

// Two items are the same if they only differ in capitals, spacing or punctuation ("Yoga Mat", "yoga  mat", "Yoga-mat")
export function bringKey(item: string): string {
  const letters = item.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '');
  return letters || item.trim().toLowerCase(); // an item with no letters or digits (an emoji) is compared as typed
}

export type AddBringResult =
  | { kind: 'added'; custom: string[]; bring: string[] } // a new custom chip
  | { kind: 'selected'; custom: string[]; bring: string[] } // matched a suggested item, which is now selected instead
  | { kind: 'error'; message: string };

// Adds what the host typed. A repeat (ignoring capitals/spacing/punctuation) is refused, and so is an 11th item.
// Typing the name of a suggested item ("water bottle") just selects that suggestion, so there is never a custom twin of it.
export function addBringItem(current: { bring: string[]; custom: string[] }, raw: string): AddBringResult {
  const item = cleanBringItem(raw);
  if (!item) return { kind: 'error', message: 'Type an item first.' };
  const key = bringKey(item);
  const preset = BRING_OPTIONS.find((option) => bringKey(option.label) === key);
  if (preset ? current.bring.includes(preset.key) : current.custom.some((existing) => bringKey(existing) === key)) {
    return { kind: 'error', message: `"${preset?.label ?? item}" is already on the list.` };
  }
  if (current.bring.length + current.custom.length >= BRING_MAX) {
    return { kind: 'error', message: `You can list up to ${BRING_MAX} items.` };
  }
  if (preset) return { kind: 'selected', custom: current.custom, bring: [...current.bring, preset.key] };
  return { kind: 'added', custom: [...current.custom, item], bring: current.bring };
}

// The list that is saved with the event: the selected suggestions (by their names), then the custom items
export function bringItemsOf(form: Pick<FormState, 'bring' | 'bringCustom'>): string[] {
  const suggested = form.bring.map((key) => BRING_OPTIONS.find((option) => option.key === key)?.label).filter((label): label is string => !!label);
  return [...suggested, ...form.bringCustom];
}

// The other direction (editing an event): a saved list -> which suggestions are selected, and which items are custom.
// Items are matched to suggestions by name (ignoring capitals/spacing/punctuation); repeats and over-long text are tidied.
export function splitBringItems(items: unknown): { bring: string[]; custom: string[] } {
  const bring: string[] = [];
  const custom: string[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(items) ? items : []) {
    if (typeof entry !== 'string') continue;
    const item = cleanBringItem(entry);
    const key = item ? bringKey(item) : '';
    if (!item || seen.has(key) || bring.length + custom.length >= BRING_MAX) continue;
    seen.add(key);
    const preset = BRING_OPTIONS.find((option) => bringKey(option.label) === key);
    if (preset) bring.push(preset.key);
    else custom.push(item);
  }
  return { bring, custom };
}

// Whether one more suggested item can be selected (the 10-item limit counts suggested and custom items together)
export function canSelectBring(current: { bring: string[]; custom: string[] }): boolean {
  return current.bring.length + current.custom.length < BRING_MAX;
}

// ---- Form state ----
export type DateChip = 'today' | 'tomorrow' | 'custom';
export type Visibility = 'public' | 'invite_only';

// ---- Where the event happens. Comes from Google Places search, a campus quick-pick, or the saved event (edit mode). ----
export interface PlaceChoice {
  name: string;
  latitude: number;
  longitude: number;
  source: 'google' | 'campus' | 'saved';
  placeId?: string;
  address?: string | null;
}

export function placeFromLandmark(landmark: Landmark): PlaceChoice {
  return { name: landmark.label, latitude: landmark.latitude, longitude: landmark.longitude, source: 'campus' };
}

// ---- Sign-up and cancellation deadlines, as presets measured back from the start time ----
// RSVPs: null = open until the event ends. Cancellation: null = guests can cancel until it starts.
export type RsvpOption = 'default' | 'start' | '1h' | '1d' | 'keep';
export type CancelOption = 'default' | '1h' | '24h' | '48h' | 'keep';

export const RSVP_OPTIONS: { key: Exclude<RsvpOption, 'keep'>; label: string; minutesBefore: number | null }[] = [
  { key: 'default', label: 'When it ends', minutesBefore: null },
  { key: 'start', label: 'When it starts', minutesBefore: 0 },
  { key: '1h', label: '1 hour before', minutesBefore: 60 },
  { key: '1d', label: '1 day before', minutesBefore: 1440 },
];
export const CANCEL_OPTIONS: { key: Exclude<CancelOption, 'keep'>; label: string; minutesBefore: number | null }[] = [
  { key: 'default', label: 'Until it starts', minutesBefore: null },
  { key: '1h', label: '1 hour before', minutesBefore: 60 },
  { key: '24h', label: '24 hours before', minutesBefore: 1440 },
  { key: '48h', label: '48 hours before', minutesBefore: 2880 },
];

// ---- When the host and everyone going get a reminder (events.reminders) ----
export const REMINDER_OPTIONS: { key: ReminderChoice; label: string }[] = [
  { key: '1h', label: '1 hour before' },
  { key: '1d', label: '1 day before' },
  { key: 'both', label: 'Both' },
];

// Which preset a saved deadline corresponds to (within a minute), or 'keep' when it matches none of them
function matchPreset<K extends string>(
  startIso: string,
  deadlineIso: string | null,
  options: { key: K; minutesBefore: number | null }[],
): K | 'keep' {
  if (!deadlineIso) return options[0].key;
  const minutes = (new Date(startIso).getTime() - new Date(deadlineIso).getTime()) / 60000;
  const hit = options.find((option) => option.minutesBefore !== null && Math.abs(option.minutesBefore - minutes) <= 1);
  return hit ? hit.key : 'keep';
}

// The deadlines the form currently means, as dates (null = the default). "Happening Right Now" has none.
export function computeDeadlines(form: FormState, startsAt: Date): { rsvpDeadline: Date | null; cancelDeadline: Date | null } {
  if (form.liveNow) return { rsvpDeadline: null, cancelDeadline: null };
  const before = (minutes: number) => new Date(startsAt.getTime() - minutes * 60000);
  const rsvpPreset = RSVP_OPTIONS.find((option) => option.key === form.rsvpOption);
  const cancelPreset = CANCEL_OPTIONS.find((option) => option.key === form.cancelOption);
  return {
    rsvpDeadline: form.rsvpOption === 'keep' ? (form.keptRsvpDeadline ? new Date(form.keptRsvpDeadline) : null) : rsvpPreset?.minutesBefore == null ? null : before(rsvpPreset.minutesBefore),
    cancelDeadline: form.cancelOption === 'keep' ? (form.keptCancelDeadline ? new Date(form.keptCancelDeadline) : null) : cancelPreset?.minutesBefore == null ? null : before(cancelPreset.minutesBefore),
  };
}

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
  place: PlaceChoice | null;
  locationQuery: string; // what the host typed in the location search box
  locationDetails: string;
  unlimited: boolean;
  capacityText: string;
  waitlist: boolean; // a full event lets people line up for a spot (only shown when there's a capacity)
  reminders: ReminderChoice;
  visibility: Visibility;
  inviteInput: string;
  invites: string[];
  description: string;
  bring: string[]; // BringOption keys
  bringCustom: string[]; // items typed under "Other", exactly as typed (not saved with the event yet: see buildPayload)
  liveNow: boolean; // "Happening Right Now": start = the moment of publishing
  recurrence: RecurrenceRule | null; // null = does not repeat. Planned and previewed here; saving a repeating event is not built yet
  savedSchedule: Schedule | null;
  extraTags: string[]; // tags this form has no control for (kept as-is when editing an existing event)
  rsvpOption: RsvpOption;
  cancelOption: CancelOption;
  keptRsvpDeadline: string | null; // edit mode: the saved deadline when it matches no preset
  keptCancelDeadline: string | null;
}

export type FormErrors = Partial<Record<'title' | 'category' | 'startsAt' | 'endsAt' | 'location' | 'locationDetails' | 'capacity' | 'invites' | 'description' | 'bringItems' | 'recurrence' | 'rsvpDeadline' | 'cancelDeadline', string>>;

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

// When the event happens. An ordinary event: the date and times as read on THIS device's clock. A repeating event: its first date,
// read in the repeat's own timezone (the same dates the server will create, see recurrence.ts).
export function eventTimes(form: Pick<FormState, 'date' | 'startMin' | 'endMin' | 'recurrence'>, now: Date = new Date()) {
  if (form.recurrence) {
    const start = { year: form.date.getFullYear(), month: form.date.getMonth(), day: form.date.getDate(), startMin: form.startMin, endMin: form.endMin };
    const first = expandOccurrences(start, form.recurrence, now).occurrences[0];
    if (first) return { startsAt: first.startsAt, endsAt: first.endsAt, overnight: form.endMin <= form.startMin };
  }
  return resolveTimes(form.date, form.startMin, form.endMin);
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
    place: null,
    locationQuery: '',
    locationDetails: '',
    unlimited: false,
    capacityText: '24',
    waitlist: true,
    reminders: '1h',
    visibility: 'public',
    inviteInput: '',
    invites: [],
    description: '',
    bring: [],
    bringCustom: [],
    liveNow: false,
    recurrence: null,
    savedSchedule: null,
    extraTags: [],
    rsvpOption: 'default',
    cancelOption: 'default',
    keptRsvpDeadline: null,
    keptCancelDeadline: null,
  };
}

// ---- Editing: an existing event (as GET /events/:id sends it) -> form state ----
export interface EditableEvent {
  title: string;
  description: string | null;
  category: DbCategory;
  tags: string[];
  bringItems?: string[];
  startsAt: string;
  endsAt: string | null;
  locationName: string;
  locationDetails: string | null;
  latitude: number;
  longitude: number;
  capacity: number | null;
  waitlistEnabled?: boolean;
  reminders?: ReminderChoice;
  visibility: Visibility;
  rsvpDeadline: string | null;
  cancelDeadline: string | null;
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
  // The saved list (the server also fills it from legacy bring- tags). If it is missing, read the suggested ones from the tags.
  const savedBring =
    event.bringItems ?? BRING_OPTIONS.filter((option) => event.tags.includes(`bring-${option.key}`)).map((option) => option.label);
  const { bring, custom: bringCustom } = splitBringItems(savedBring);
  const today = startOfDay(now);
  const rsvpOption = matchPreset(event.startsAt, event.rsvpDeadline, RSVP_OPTIONS);
  const cancelOption = matchPreset(event.startsAt, event.cancelDeadline, CANCEL_OPTIONS);
  return {
    ...initialForm(now),
    title: event.title,
    categoryKey: category?.key ?? null,
    dateChip: isSameDay(date, today) ? 'today' : isSameDay(date, addDays(today, 1)) ? 'tomorrow' : 'custom',
    date,
    startMin,
    endMin: end.getHours() * 60 + end.getMinutes(),
    place: { name: event.locationName, latitude: event.latitude, longitude: event.longitude, source: 'saved' },
    locationDetails: event.locationDetails ?? '',
    unlimited: event.capacity == null,
    capacityText: event.capacity == null ? '24' : String(event.capacity),
    waitlist: event.waitlistEnabled ?? true,
    reminders: event.reminders ?? '1h',
    visibility: event.visibility,
    description: event.description ?? '',
    bring,
    bringCustom,
    // bring- tags are now part of the bring list above (saving moves them into it), so they are not kept as extra tags
    extraTags: event.tags.filter((tag) => !used.has(tag) && !tag.startsWith('bring-')),
    rsvpOption,
    cancelOption,
    keptRsvpDeadline: rsvpOption === 'keep' ? event.rsvpDeadline : null,
    keptCancelDeadline: cancelOption === 'keep' ? event.cancelDeadline : null,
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
    recurrence: null, // a drop-in that starts the moment you publish does not repeat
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
    form.place === null &&
    form.locationDetails.trim() === '' &&
    form.description.trim() === '' &&
    form.invites.length === 0 &&
    form.bring.length === 0 &&
    form.bringCustom.length === 0 &&
    form.recurrence === null &&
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

  const { startsAt, endsAt } = eventTimes(form, now);
  if (!options.skipStartCheck && !form.liveNow && startsAt.getTime() <= now.getTime()) {
    errors.startsAt = 'The start time must be in the future.';
  }
  if (form.endMin === form.startMin) errors.endsAt = 'End time must be different from the start time.';
  else if (endsAt.getTime() - startsAt.getTime() > MAX_DURATION_MS) errors.endsAt = 'Events can last at most 24 hours.';

  if (!form.place) errors.location = 'Pick a location.';
  else if (form.place.name.trim() === '') errors.location = 'That place has no name. Pick another.';

  // Deadlines: a preset must still be in the future for this start time, and any deadline must sit inside the event
  if (!form.liveNow) {
    const { rsvpDeadline, cancelDeadline } = computeDeadlines(form, startsAt);
    if (form.rsvpOption !== 'default' && form.rsvpOption !== 'keep' && rsvpDeadline && rsvpDeadline.getTime() <= now.getTime()) {
      errors.rsvpDeadline = 'That cutoff has already passed for this start time. Pick a later one.';
    } else if (rsvpDeadline && rsvpDeadline.getTime() > endsAt.getTime()) {
      errors.rsvpDeadline = 'RSVPs must close before the event ends.';
    }
    if (form.cancelOption !== 'default' && form.cancelOption !== 'keep' && cancelDeadline && cancelDeadline.getTime() <= now.getTime()) {
      errors.cancelDeadline = 'That cutoff has already passed for this start time. Pick a later one.';
    } else if (cancelDeadline && cancelDeadline.getTime() > startsAt.getTime()) {
      errors.cancelDeadline = 'The saved cancellation deadline would be after the new start time. Pick a new one.';
    }
  }
  if (form.locationDetails.trim().length > DETAILS_MAX) errors.locationDetails = `Keep this under ${DETAILS_MAX} characters.`;

  if (parseCapacity(form) === undefined) errors.capacity = `Enter a whole number from 1 to ${CAPACITY_MAX}, or choose unlimited.`;

  if (form.visibility === 'invite_only' && form.invites.length === 0) errors.invites = 'Add at least one person to invite.';

  if (form.description.trim().length > DESCRIPTION_MAX) errors.description = `Keep this under ${DESCRIPTION_MAX} characters.`;

  // Repeat: the rule must make at least two real dates in the event's timezone (a separate, stricter check than the single start above)
  if (form.recurrence) {
    if (form.liveNow) {
      errors.recurrence = "Repeating isn't available for Happening Right Now events.";
    } else {
      const start = { year: form.date.getFullYear(), month: form.date.getMonth(), day: form.date.getDate(), startMin: form.startMin, endMin: form.endMin };
      const problem = validateRecurrence(start, form.recurrence, now);
      if (problem) errors.recurrence = problem;
    }
  }

  return errors;
}

// ---- Request payload for POST /events (the host is NOT part of it: the server decides who the host is) ----
export interface EventPayload {
  id: string;
  title: string;
  description: string | null;
  category: DbCategory;
  tags: string[];
  bringItems: string[]; // Recommended to Bring: suggested + custom items, as typed (events.bring_items)
  startsAt: string;
  endsAt: string;
  rsvpDeadline: string | null;
  cancelDeadline: string | null;
  locationName: string;
  locationDetails: string | null;
  latitude: number;
  longitude: number;
  capacity: number | null;
  waitlistEnabled: boolean;
  reminders: ReminderChoice;
  visibility: Visibility;
  invites: string[];
  // Present only for a repeating event. The app sends the RULE and the first date and times, never a list of dates: the server
  // works out every date itself (server/src/events/recurrence.js) and creates them all together.
  recurrence?: {
    frequency: RecurrenceFrequency;
    weekdays: number[];
    end: RecurrenceEnd;
    timezone: string; // IANA name; the date and times below are read in it
    start: { date: string; startMin: number; endMin: number };
  };
}

// Only call this after validateForm() returned no errors
export function buildPayload(form: FormState, id: string): EventPayload {
  const category = CATEGORIES.find((option) => option.key === form.categoryKey);
  const place = form.place;
  const capacity = parseCapacity(form);
  if (!category || !place || capacity === undefined) throw new Error('buildPayload called with an invalid form');

  const { startsAt, endsAt } = eventTimes(form);
  const { rsvpDeadline, cancelDeadline } = computeDeadlines(form, startsAt);
  const recurrence = form.recurrence
    ? {
        frequency: form.recurrence.frequency,
        weekdays: form.recurrence.frequency === 'weekly' ? [...form.recurrence.weekdays] : [],
        end: { ...form.recurrence.end },
        timezone: form.recurrence.timezone,
        start: { date: formatIsoDate({ year: form.date.getFullYear(), month: form.date.getMonth(), day: form.date.getDate() }), startMin: form.startMin, endMin: form.endMin },
      }
    : undefined;
  return {
    id,
    title: form.title.trim(),
    description: form.description.trim() || null,
    category: category.category,
    tags: [
      ...new Set([...category.tags, ...form.extraTags]),
    ].slice(0, 10),
    bringItems: bringItemsOf(form),
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    rsvpDeadline: rsvpDeadline ? rsvpDeadline.toISOString() : null,
    cancelDeadline: cancelDeadline ? cancelDeadline.toISOString() : null,
    locationName: place.name.trim().slice(0, 100),
    locationDetails: form.locationDetails.trim() || null,
    latitude: place.latitude,
    longitude: place.longitude,
    capacity,
    waitlistEnabled: form.waitlist,
    reminders: form.reminders,
    visibility: form.visibility,
    invites: form.visibility === 'invite_only' ? form.invites : [],
    ...(recurrence ? { recurrence } : {}),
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
