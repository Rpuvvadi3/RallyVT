// Turns the Create Event form into JSON for the server's event_drafts table and back. Pure functions (no network),
// so they are easy to test. Everything restored is validated, because a draft can be days old and was written by an
// older version of the app: a bad or outdated draft must never crash the screen or put nonsense in the form.
import {
  BRING_MAX,
  BRING_OPTIONS,
  CANCEL_OPTIONS,
  CATEGORIES,
  REMINDER_OPTIONS,
  RSVP_OPTIONS,
  bringKey,
  cleanBringItem,
  initialForm,
  isValidInvite,
  normalizeInvite,
  resolveTimes,
  startLiveNow,
  type DateChip,
  type FormState,
  type PlaceChoice,
} from './form';
import { restoreRecurrence, serializeRecurrence } from './recurrence';

export const DRAFT_VERSION = 1;

const DATE_CHIPS: DateChip[] = ['today', 'tomorrow', 'custom'];

export function serializeForm(form: FormState): Record<string, unknown> {
  // A draft saved while "Happening Right Now" was on keeps the schedule the host had before turning it on,
  // because "now" will be stale by the time the draft is opened.
  const schedule =
    form.liveNow && form.savedSchedule
      ? form.savedSchedule
      : { dateChip: form.dateChip, date: form.date, startMin: form.startMin, endMin: form.endMin };
  return {
    v: DRAFT_VERSION,
    title: form.title,
    categoryKey: form.categoryKey,
    schedule: { dateChip: schedule.dateChip, date: schedule.date.toISOString(), startMin: schedule.startMin, endMin: schedule.endMin },
    liveNow: form.liveNow,
    place: form.place,
    locationDetails: form.locationDetails,
    unlimited: form.unlimited,
    capacityText: form.capacityText,
    waitlist: form.waitlist,
    reminders: form.reminders,
    visibility: form.visibility,
    invites: form.invites,
    description: form.description,
    bring: form.bring,
    bringCustom: form.bringCustom,
    recurrence: serializeRecurrence(form.recurrence),
    rsvpOption: form.rsvpOption === 'keep' ? 'default' : form.rsvpOption,
    cancelOption: form.cancelOption === 'keep' ? 'default' : form.cancelOption,
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown, max: number): string | null => (typeof value === 'string' ? value.slice(0, max) : null);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function restorePlace(value: unknown): PlaceChoice | null {
  if (!isObject(value)) return null;
  const name = str(value.name, 100);
  if (!name || name.trim() === '' || !finite(value.latitude) || !finite(value.longitude)) return null;
  if (value.latitude < -90 || value.latitude > 90 || value.longitude < -180 || value.longitude > 180) return null;
  const source = value.source === 'google' || value.source === 'campus' || value.source === 'saved' ? value.source : 'saved';
  return {
    name,
    latitude: value.latitude,
    longitude: value.longitude,
    source,
    ...(typeof value.placeId === 'string' ? { placeId: value.placeId.slice(0, 300) } : {}),
    address: typeof value.address === 'string' ? value.address.slice(0, 300) : null,
  };
}

function restoreBringCustom(value: unknown, selectedPresets: string[]): string[] {
  if (!Array.isArray(value)) return [];
  const taken = new Set(BRING_OPTIONS.filter((option) => selectedPresets.includes(option.key)).map((option) => bringKey(option.label)));
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const item = cleanBringItem(entry);
    const key = item ? bringKey(item) : '';
    if (!item || taken.has(key)) continue;
    taken.add(key);
    items.push(item);
    if (selectedPresets.length + items.length >= BRING_MAX) break;
  }
  return items;
}

// Returns the restored form plus an optional note for the host, or null if the saved data is unusable.
export function restoreForm(data: unknown, now: Date = new Date()): { form: FormState; note: string | null } | null {
  if (!isObject(data) || data.v !== DRAFT_VERSION) return null;
  const base = initialForm(now);
  let note: string | null = null;

  const next: FormState = { ...base };
  next.title = str(data.title, 60) ?? '';
  next.categoryKey = CATEGORIES.some((option) => option.key === data.categoryKey) ? (data.categoryKey as FormState['categoryKey']) : null;
  next.place = restorePlace(data.place);
  next.locationDetails = str(data.locationDetails, 200) ?? '';
  next.description = str(data.description, 1000) ?? '';
  next.unlimited = data.unlimited === true;
  next.capacityText = (str(data.capacityText, 3) ?? '24').replace(/[^0-9]/g, '') || '24';
  next.waitlist = data.waitlist !== false; // drafts from before this setting existed get the default (on)
  next.reminders = REMINDER_OPTIONS.some((option) => option.key === data.reminders) ? (data.reminders as FormState['reminders']) : '1h';
  next.visibility = data.visibility === 'invite_only' ? 'invite_only' : 'public';
  next.invites = Array.isArray(data.invites)
    ? [...new Set(data.invites.filter((item): item is string => typeof item === 'string').map(normalizeInvite).filter(isValidInvite))].slice(0, 50)
    : [];
  next.bring = Array.isArray(data.bring) ? BRING_OPTIONS.filter((option) => (data.bring as unknown[]).includes(option.key)).map((option) => option.key) : [];
  // Custom "Other" items (absent in drafts saved before this existed): cleaned again, repeats and look-alikes of a selected
  // suggestion dropped, and no more than BRING_MAX items in total
  next.bringCustom = restoreBringCustom(data.bringCustom, next.bring);
  next.rsvpOption = RSVP_OPTIONS.some((option) => option.key === data.rsvpOption) ? (data.rsvpOption as FormState['rsvpOption']) : 'default';
  next.cancelOption = CANCEL_OPTIONS.some((option) => option.key === data.cancelOption) ? (data.cancelOption as FormState['cancelOption']) : 'default';

  // Schedule: a saved date that has already passed is replaced by the default (about an hour from now)
  const schedule = isObject(data.schedule) ? data.schedule : null;
  const savedDate = schedule && typeof schedule.date === 'string' ? new Date(schedule.date) : null;
  const startMin = schedule && finite(schedule.startMin) && schedule.startMin >= 0 && schedule.startMin < 1440 ? Math.floor(schedule.startMin) : null;
  const endMin = schedule && finite(schedule.endMin) && schedule.endMin >= 0 && schedule.endMin < 1440 ? Math.floor(schedule.endMin) : null;
  const usable = savedDate !== null && !Number.isNaN(savedDate.getTime()) && startMin !== null && endMin !== null;
  if (usable) {
    const chip = DATE_CHIPS.includes(schedule!.dateChip as DateChip) ? (schedule!.dateChip as DateChip) : 'custom';
    const candidate = { ...next, dateChip: chip, date: new Date(savedDate!.getFullYear(), savedDate!.getMonth(), savedDate!.getDate()), startMin: startMin!, endMin: endMin! };
    const startsAt = resolveTimes(candidate.date, candidate.startMin, candidate.endMin).startsAt;
    if (startsAt.getTime() > now.getTime()) {
      Object.assign(next, { dateChip: candidate.dateChip, date: candidate.date, startMin: candidate.startMin, endMin: candidate.endMin });
    } else {
      note = 'The date and time in your draft had already passed, so they were reset. Pick a new time before publishing.';
    }
  }

  // Repeat setting (absent in drafts saved before this existed). Read after the schedule so a weekly repeat can default to the
  // restored start day. Anything unusable is replaced by a safe value.
  next.recurrence = restoreRecurrence(data.recurrence, { year: next.date.getFullYear(), month: next.date.getMonth(), day: next.date.getDate() });

  // "Happening Right Now" starts again from the current minute (its saved time would be stale); it never repeats
  if (data.liveNow === true) Object.assign(next, startLiveNow(next, now));
  return { form: next, note };
}
