import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TopBar } from '@/components/events/top-bar';
import { colors } from '@/constants/colors';
import { ApiError, apiJson } from '@/lib/api';
import { isPast } from '@/lib/events/format';
import { canManageGroup, describeLinkError, getGroup, linkGroupEvent, setGroupFlash } from '@/lib/groups/api';
import type { RallyEvent } from '@/lib/events/types';

import { createEvent, linkGroupEvents, updateEvent, type SavedEvent, type SavedSeries } from './api';
import { DateCalendar } from './DateCalendar';
import { deleteDraft, fetchDraft, saveDraft } from './draft';
import {
  BRING_ITEM_MAX,
  BRING_MAX,
  BRING_OPTIONS,
  bringLabel,
  CANCEL_OPTIONS,
  CAPACITY_MAX,
  CATEGORIES,
  DESCRIPTION_MAX,
  DETAILS_MAX,
  MAX_INVITES,
  TIME_STEP,
  TITLE_MAX,
  addBringItem,
  addDays,
  buildPayload,
  canSelectBring,
  clampMinutes,
  formatDate,
  formatDuration,
  formatTime,
  formFromEvent,
  initialForm,
  isBlank,
  isSameDay,
  isValidInvite,
  makeRequestId,
  normalizeInvite,
  parseCapacity,
  refreshLiveNow,
  REMINDER_OPTIONS,
  RSVP_OPTIONS,
  resolveTimes,
  startLiveNow,
  startOfDay,
  stopLiveNow,
  validateForm,
  type CategoryKey,
  type DateChip,
  type FormState,
} from './form';
import { LocationPicker } from './LocationPicker';
import { RecurrenceSettings } from './RecurrenceSettings';
import { RECURRENCE_HORIZON_DAYS, RECURRENCE_MAX_OCCURRENCES, expandOccurrences, timeZoneLabel } from './recurrence';
import { Card, CardTitle, Chip, FieldError, RoundButton, Star, partStyles, type IconName } from './parts';
import { MAX_PAGE_WIDTH, shadow, ui } from './theme';

const CATEGORY_ICONS: Record<CategoryKey, IconName> = {
  sports: 'sports-volleyball',
  study: 'menu-book',
  social: 'celebration',
  tailgate: 'sports-football',
  outdoors: 'forest',
  club: 'groups',
  gaming: 'sports-esports',
  food: 'restaurant',
  arts: 'palette',
};

const DATE_CHIPS: { key: DateChip; label: string; icon?: IconName }[] = [
  { key: 'today', label: 'Today' },
  { key: 'tomorrow', label: 'Tomorrow' },
  { key: 'custom', label: 'Custom', icon: 'event' },
];

type Banner = { tone: 'error' | 'warn'; text: string; action?: { label: string; onPress: () => void } };
type Phase = 'editing' | 'submitting' | 'published';
interface Published {
  event: SavedEvent;
  events: SavedEvent[]; // every date that was created (just the one for an ordinary event)
  series: SavedSeries | null; // set for a repeating event
  invitedCount: number;
  // True when an earlier attempt of this same request had already gone through (we had shown an uncertain result)
  recovered: boolean;
}

// One "Recommended to Bring" chip. Suggested and custom items both use it, so selected chips look identical (same text size,
// weight, colors, height, padding and corners); a custom chip only adds the remove (X) button at its end.
function BringChip({ label, selected, onToggle, onRemove }: { label: string; selected: boolean; onToggle?: () => void; onRemove?: () => void }) {
  const content = (
    <>
      <MaterialIcons name={selected ? 'check-box' : 'check-box-outline-blank'} size={16} color={selected ? colors.maroon : ui.textMuted} />
      <Text style={[styles.bringText, selected && styles.bringTextSelected, styles.bringLabel]}>{label}</Text>
    </>
  );
  if (onRemove) {
    return (
      <View style={[styles.bringItem, selected && styles.bringItemSelected]}>
        {content}
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${label}`} hitSlop={8} onPress={onRemove} style={styles.bringRemove}>
          <MaterialIcons name="highlight-off" size={16} color={colors.maroon} />
        </Pressable>
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={onToggle} style={[styles.bringItem, selected && styles.bringItemSelected]}>
      {content}
    </Pressable>
  );
}

function TimeBox({
  label,
  icon,
  minutes,
  onChange,
  note,
  disabled,
}: {
  label: string;
  icon: IconName;
  minutes: number;
  onChange: (minutes: number) => void;
  note?: string;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.timeColumn, disabled && partStyles.disabled]}>
      <Text style={partStyles.smallLabel}>{label}</Text>
      <View style={styles.timeBox}>
        <RoundButton icon="remove" label={`${label} 15 minutes earlier`} disabled={disabled} onPress={() => onChange(clampMinutes(minutes - TIME_STEP))} />
        <View style={styles.timeValue}>
          <MaterialIcons name={icon} size={16} color={ui.textMuted} />
          <Text style={styles.timeText}>{formatTime(minutes)}</Text>
        </View>
        <RoundButton icon="add" label={`${label} 15 minutes later`} disabled={disabled} onPress={() => onChange(clampMinutes(minutes + TIME_STEP))} />
      </View>
      {note ? <Text style={partStyles.noteText}>{note}</Text> : null}
    </View>
  );
}

export default function CreateEventScreen() {
  const router = useRouter();
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold, // the shared header's "RallyVT" wordmark
  });

  // /create-event?edit=<id> edits that event instead (host only; see useHostActions().openEdit)
  const { edit, groupId, groupName } = useLocalSearchParams<{ edit?: string; groupId?: string; groupName?: string }>();
  const editId = typeof edit === 'string' && edit !== '' ? edit : null;
  const editing = editId !== null;

  // /create-event?groupId=<id>: "Create Group Event". It is this same form and publish flow; once the event is saved it is linked to that group.
  // Opening /create-event without groupId behaves exactly as before.
  const forGroup = !editing && typeof groupId === 'string' && groupId !== '' ? groupId : null;
  const [groupGate, setGroupGate] = useState<{ state: 'checking' | 'ok' | 'denied' | 'error'; name: string; message?: string }>({
    state: forGroup ? 'checking' : 'ok',
    name: typeof groupName === 'string' && groupName ? groupName : 'your group',
  });
  // After publishing: linking the saved event to the group. A failure here never re-submits the event (see linkToGroup).
  const [groupLink, setGroupLink] = useState<{ state: 'linking' | 'linked' | 'failed'; message?: string; retryable?: boolean } | null>(null);
  const [original, setOriginal] = useState<RallyEvent | null>(null);
  const [editLoad, setEditLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [editLoadError, setEditLoadError] = useState('');
  const [savedEdit, setSavedEdit] = useState<{ changes: string[]; notifiedCount: number } | null>(null);

  // Drafts are only for new events; an edit always starts from the saved event. A saved draft is loaded from the
  // server right after the screen opens, so it survives closing or restarting the app.
  const [form, setForm] = useState<FormState>(() => initialForm());
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftNote, setDraftNote] = useState<string | null>(null); // e.g. "the date had passed, so it was reset"
  const [draftStatus, setDraftStatus] = useState<'loading' | 'ready' | 'unavailable'>(editing ? 'ready' : 'loading');
  const [savingDraft, setSavingDraft] = useState(false);

  // Look for a saved draft once (new events only). The form is held back until this answers, so a restored draft can't
  // overwrite what the host has already typed. A network error just opens a blank form.
  useEffect(() => {
    if (editing) return;
    let cancelled = false;
    fetchDraft().then((result) => {
      if (cancelled) return;
      if (result.kind === 'found') {
        setForm(result.form);
        setDraftRestored(true);
        setDraftNote(result.note);
      }
      setDraftStatus(result.kind === 'unavailable' ? 'unavailable' : 'ready');
    });
    return () => {
      cancelled = true;
    };
  }, [editing]);
  const [phase, setPhase] = useState<Phase>('editing');
  const [showErrors, setShowErrors] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const [unknownInvites, setUnknownInvites] = useState<string[]>([]);
  const [inviteError, setInviteError] = useState('');
  const [published, setPublished] = useState<Published | null>(null);
  const [needsRetry, setNeedsRetry] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  // "Recommended to Bring" > Other: the open text box, what is typed in it, and its message (the items themselves live in the form)
  // Set when a repeating publish came back incomplete (only some dates were created). Publishing the repeat again would pile duplicates
  // on top of what exists, so it stays blocked until the host turns Repeat off or leaves this screen.
  const [partialLock, setPartialLock] = useState(false);
  const [bringOtherOpen, setBringOtherOpen] = useState(false);
  const [bringInput, setBringInput] = useState('');
  const [bringMessage, setBringMessage] = useState('');

  // Group Event only: confirm the user can still manage the group before showing the form (the server enforces it again when linking)
  useEffect(() => {
    if (!forGroup) return;
    let active = true;
    getGroup(forGroup)
      .then((group) => {
        if (!active) return;
        if (!group.isMember || !canManageGroup(group)) {
          setGroupGate({ state: 'denied', name: group.name, message: 'Only a group owner or admin can create events for this group.' });
        } else setGroupGate({ state: 'ok', name: group.name });
      })
      .catch(() => {
        if (active) setGroupGate((g) => ({ ...g, state: 'error', message: "Couldn't check your permission for this group. Check your connection and try again." }));
      });
    return () => {
      active = false;
    };
  }, [forGroup]);

  // One request at a time, and one request id per distinct form content (reused when the same content is retried)
  const inFlight = useRef(false);
  const attempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const uncertainId = useRef<string | null>(null); // request id whose outcome we could not confirm

  // Editing: load the event and fill the form with it
  useEffect(() => {
    if (!editId) return;
    let active = true;
    apiJson<{ event: RallyEvent }>(`/events/${editId}`)
      .then(({ event }) => {
        if (!active) return;
        setOriginal(event);
        setForm(formFromEvent(event));
        setEditLoad('ready');
      })
      .catch((err) => {
        if (!active) return;
        setEditLoadError(err instanceof ApiError ? (err.status === 404 ? "We couldn't find that event." : err.message) : "Couldn't load this event.");
        setEditLoad('error');
      });
    return () => {
      active = false;
    };
  }, [editId]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  function update(patch: Partial<FormState>) {
    if ('recurrence' in patch && patch.recurrence === null) setPartialLock(false); // no longer a repeat: nothing left to duplicate
    setForm((current) => ({ ...current, ...patch }));
    setServerFields({});
    setUnknownInvites([]);
    setBanner(null);
    setNeedsRetry(false);
  }

  function chooseDate(chip: DateChip) {
    const today = startOfDay(new Date());
    if (chip === 'custom') {
      update({ dateChip: 'custom' });
      setCalendarOpen((open) => !open);
      return;
    }
    setCalendarOpen(false);
    if (chip === 'today') update({ dateChip: chip, date: today });
    else update({ dateChip: chip, date: addDays(today, 1) });
  }

  function toggleLive(on: boolean) {
    setCalendarOpen(false);
    update(on ? startLiveNow(form, new Date()) : stopLiveNow(form));
  }

  function changeStart(minutes: number) {
    // Keep the event's length when the start moves
    const length = (form.endMin - form.startMin + 1440) % 1440;
    update({ startMin: minutes, endMin: (minutes + length) % 1440 });
  }

  function stepCapacity(delta: number) {
    const current = Number(form.capacityText);
    const base = Number.isFinite(current) && form.capacityText.trim() !== '' ? current : 1;
    update({ unlimited: false, capacityText: String(Math.min(CAPACITY_MAX, Math.max(1, base + delta))) });
  }

  function toggleBring(key: string) {
    setBringMessage('');
    if (form.bring.includes(key)) {
      update({ bring: form.bring.filter((item) => item !== key) });
    } else if (canSelectBring({ bring: form.bring, custom: form.bringCustom })) {
      update({ bring: [...form.bring, key] });
    } else {
      setBringMessage(`You can list up to ${BRING_MAX} items. Remove one to add another.`);
    }
  }

  // Adds what was typed under "Other" as a chip (repeats and an 11th item are refused with a message)
  function addCustomBring() {
    const result = addBringItem({ bring: form.bring, custom: form.bringCustom }, bringInput);
    if (result.kind === 'error') {
      setBringMessage(result.message);
      return;
    }
    setBringMessage('');
    setBringInput('');
    update({ bring: result.bring, bringCustom: result.custom });
  }

  function removeCustomBring(item: string) {
    setBringMessage('');
    update({ bringCustom: form.bringCustom.filter((existing) => existing !== item) });
  }

  function toggleBringOther() {
    setBringMessage('');
    setBringOtherOpen((open) => !open);
  }

  function addInvite() {
    const raw = form.inviteInput.trim();
    if (!raw) return;
    const email = normalizeInvite(raw);
    if (!isValidInvite(email)) {
      setInviteError('Use a @vt.edu email or PID (letters, numbers, . _ -).');
      return;
    }
    if (form.invites.includes(email)) {
      setInviteError('Already added.');
      return;
    }
    if (form.invites.length >= MAX_INVITES) {
      setInviteError(`You can invite up to ${MAX_INVITES} people.`);
      return;
    }
    setInviteError('');
    update({ invites: [...form.invites, email], inviteInput: '' });
  }

  function leave() {
    if (router.canGoBack()) router.back();
    else if (forGroup) router.replace({ pathname: '/groups/[id]', params: { id: forGroup } });
    else router.replace('/events');
  }

  // Links the just-saved event to the group, using the event id the server returned. Retrying this only repeats the link
  // (POST /groups/:id/events, which is safe to repeat); it never calls createEvent again, so no duplicate event can result.
  // A repeating event has several dates: they are all linked in one step, all or none.
  async function linkToGroup(events: SavedEvent[], title: string) {
    if (!forGroup) return;
    setGroupLink({ state: 'linking' });
    try {
      if (events.length > 1) await linkGroupEvents(forGroup, events.map((e) => e.id));
      else await linkGroupEvent(forGroup, events[0].id);
      setGroupLink({ state: 'linked' });
      setGroupFlash(events.length > 1 ? `"${title}" (${events.length} dates) was created and added to ${groupGate.name}.` : `"${title}" was created and added to ${groupGate.name}.`);
      leave(); // back to the group, whose Events list reloads when it comes into view
    } catch (err) {
      const f = describeLinkError(err);
      setGroupLink({ state: 'failed', message: f.message, retryable: f.retryable });
    }
  }

  // Drafts live in memory only (see draft.ts). A blank form has nothing worth saving.
  // Saves the form to the user's account and only leaves once the server confirms; on any problem it stays here and says so
  async function saveDraftAndExit() {
    if (savingDraft || inFlight.current) return;
    if (isBlank(form)) {
      leave();
      return;
    }
    if (draftStatus === 'unavailable') {
      setBanner({ tone: 'error', text: "Drafts aren't set up on the server yet, so this form can't be saved. You can still publish it." });
      return;
    }
    setSavingDraft(true);
    setBanner(null);
    const result = await saveDraft(form);
    setSavingDraft(false);
    if (result.kind === 'saved') {
      leave();
      return;
    }
    if (result.kind === 'unavailable') setDraftStatus('unavailable');
    setBanner({
      tone: 'error',
      text: result.kind === 'unavailable' ? "Drafts aren't set up on the server yet, so this form can't be saved. You can still publish it." : `${result.message} Your form is still here.`,
    });
  }

  function discardDraft() {
    void deleteDraft();
    attempt.current = null;
    uncertainId.current = null;
    setForm(initialForm());
    setPartialLock(false);
    setBringOtherOpen(false);
    setBringInput('');
    setBringMessage('');
    setDraftRestored(false);
    setShowErrors(false);
    setBanner(null);
    setServerFields({});
    setUnknownInvites([]);
    setNeedsRetry(false);
  }

  function startOver() {
    discardDraft();
    setPhase('editing');
    setPublished(null);
    setCalendarOpen(false);
  }

  // What to tell the host when a repeating publish came back incomplete (created = what the server says it made)
  function partialBanner(created?: number, expected?: number | null): Banner {
    const made = created === undefined ? 'only some of the dates' : created === 1 ? 'only 1 date' : `${created} dates`;
    const wanted = expected ? ` instead of ${expected}` : '';
    return {
      tone: 'error',
      text: `Something went wrong: the server created ${made}${wanted}. Don't publish this repeat again yet, because that could create duplicates. Open My Events to see what was created and cancel any leftovers, then turn Repeat off to start over. Your form and draft are kept.`,
      action: { label: 'Open My Events', onPress: () => router.push('/events/mine') },
    };
  }

  async function publish() {
    if (inFlight.current) return;
    const now = new Date();

    // "Happening Right Now": move a stale "now" forward, but never while retrying an uncertain request,
    // because the retry must send exactly the same content so the server recognizes it.
    let working = form;
    const pending = attempt.current !== null && uncertainId.current === attempt.current.id;
    if (!pending) {
      const refresh = refreshLiveNow(form, now);
      if (refresh) {
        working = { ...form, ...refresh };
        setForm(working);
      }
    }

    // Everything except the start time first, so we can tell whether this is a retry of the pending request
    if (Object.keys(validateForm(working, now, { skipStartCheck: true })).length > 0) {
      setShowErrors(true);
      setBanner({ tone: 'error', text: 'Fix the highlighted fields to publish.' });
      return;
    }
    const fingerprint = JSON.stringify(buildPayload(working, ''));
    const retrying = pending && attempt.current?.fingerprint === fingerprint;
    if (!retrying && Object.keys(validateForm(working, now)).length > 0) {
      setShowErrors(true);
      setBanner({ tone: 'error', text: 'Fix the highlighted fields to publish.' });
      return;
    }

    // A repeat that already came back incomplete: sending it again could duplicate what was created. Make them look first.
    if (working.recurrence && partialLock) {
      setBanner(partialBanner());
      return;
    }

    inFlight.current = true;
    setPhase('submitting');
    setBanner(null);
    try {
      // Same content -> same request id, so retrying after a lost response cannot create a second event
      if (!attempt.current || attempt.current.fingerprint !== fingerprint) {
        attempt.current = { fingerprint, id: makeRequestId() };
      }
      const requestId = attempt.current.id;
      const result = await createEvent(buildPayload(working, requestId), { expectedDates: working.recurrence ? repeatCount : null });

      switch (result.kind) {
        case 'created':
          void deleteDraft(); // a published event no longer needs its draft
          setPublished({ event: result.event, events: result.events, series: result.series, invitedCount: result.invitedCount, recovered: result.replay && uncertainId.current === requestId });
          setPhase('published');
          if (forGroup) void linkToGroup(result.events, result.event.title);
          return;
        case 'invalid':
          setServerFields(result.fields);
          setUnknownInvites(result.unknownInvites);
          setShowErrors(true);
          setBanner({ tone: 'error', text: result.message });
          break;
        case 'unauthorized':
          setBanner({ tone: 'error', text: 'Your session expired. Log in again to publish this event.' });
          break;
        case 'conflict':
          attempt.current = null;
          setBanner({ tone: 'error', text: 'That request clashed with another event. Tap Publish to try again.' });
          break;
        case 'unavailable':
          setNeedsRetry(true);
          uncertainId.current = requestId;
          setBanner({ tone: 'error', text: `${result.message} Nothing was confirmed as saved; you can retry safely.` });
          break;
        case 'failed':
          setNeedsRetry(true);
          uncertainId.current = requestId;
          setBanner({ tone: 'error', text: 'The server reported an error while saving. Retrying is safe and will not create duplicates.' });
          break;
        case 'unknown':
          setNeedsRetry(true);
          uncertainId.current = requestId;
          setBanner({
            tone: 'warn',
            text: "We couldn't confirm whether your event was published (no response from the server). Tap Retry: it re-sends the same request, so it can't create a duplicate.",
          });
          break;
        // A repeating event, and nothing was sent: the form and any draft stay exactly as they are
        case 'unsupported':
          attempt.current = null;
          setBanner({
            tone: 'error',
            text: "This server can't publish repeating events yet (it hasn't been updated), so nothing was published. Your event is still here: turn Repeat off to publish a single event, save it as a draft, or try again once the server is updated.",
          });
          break;
        case 'unverified':
          attempt.current = null;
          setBanner({
            tone: 'warn',
            text: "We couldn't check whether the server can publish repeating events (no connection?), so nothing was published. Your event is still here. Check your connection and tap Publish again.",
          });
          break;
        // The server said "created" but not with the whole series: never call that success, and never retry it automatically
        case 'partial':
          attempt.current = null;
          uncertainId.current = null;
          setNeedsRetry(false);
          setPartialLock(true);
          setBanner(partialBanner(result.created, result.expected));
          break;
      }
      setPhase('editing');
    } finally {
      inFlight.current = false;
    }
  }

  // Editing: the start time only has to be in the future if the host moved it (a live rally can still be edited),
  // capacity can't drop below the people already going, and visibility / invites can't change (so aren't checked)
  function editErrors(now: Date) {
    const startMoved = original !== null && resolveTimes(form.date, form.startMin, form.endMin).startsAt.getTime() !== new Date(original.startsAt).getTime();
    const errs = validateForm({ ...form, visibility: 'public' }, now, { skipStartCheck: !startMoved });
    const capacity = parseCapacity(form);
    const going = original?.goingCount ?? 0;
    if (!errs.capacity && typeof capacity === 'number' && capacity < going) {
      errs.capacity = `${going} ${going === 1 ? 'person is' : 'people are'} already going, so capacity can't be lower than ${going}.`;
    }
    return errs;
  }

  async function saveChanges() {
    if (inFlight.current || !editId) return;
    if (Object.keys(editErrors(new Date())).length > 0) {
      setShowErrors(true);
      setBanner({ tone: 'error', text: 'Fix the highlighted fields to save.' });
      return;
    }
    inFlight.current = true;
    setPhase('submitting');
    setBanner(null);
    try {
      const result = await updateEvent(editId, buildPayload(form, editId));
      switch (result.kind) {
        case 'saved':
          if (result.changes.length === 0) {
            setBanner({ tone: 'warn', text: "You haven't changed anything yet." });
            break;
          }
          setSavedEdit(result);
          setPhase('published');
          return;
        case 'invalid':
          setServerFields(result.fields);
          setShowErrors(true);
          setBanner({ tone: 'error', text: result.message });
          break;
        case 'refused':
        case 'failed':
          setBanner({ tone: 'error', text: result.message });
          break;
        case 'unauthorized':
          setBanner({ tone: 'error', text: 'Your session expired. Log in again to save your changes.' });
          break;
      }
      setPhase('editing');
    } finally {
      inFlight.current = false;
    }
  }

  // ---- Derived values for rendering ----
  const clientErrors = editing ? editErrors(new Date()) : validateForm(form, new Date());
  const errors = showErrors ? { ...clientErrors, ...serverFields } : serverFields;
  const times = resolveTimes(form.date, form.startMin, form.endMin);
  // How many events Publish will create for a repeating event (the same dates the preview lists)
  const repeatCount = form.recurrence && !editing
    ? expandOccurrences({ year: form.date.getFullYear(), month: form.date.getMonth(), day: form.date.getDate(), startMin: form.startMin, endMin: form.endMin }, form.recurrence, new Date()).occurrences.length
    : 0;
  const duration = form.endMin === form.startMin ? null : times.endsAt.getTime() - times.startsAt.getTime();
  const submitting = phase === 'submitting';
  const today = startOfDay(new Date());
  const locked = form.liveNow; // "Happening Right Now" fixes the date and start time
  const screenTitle = editing ? 'Edit Event' : forGroup ? 'Create Group Event' : 'Create Event';

  // ---- Group Event: only owners/admins get the form ----
  if (forGroup && groupGate.state !== 'ok') {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <TopBar title={screenTitle} onBack={leave} />
        <View style={[styles.page, styles.centerBox]}>
          {groupGate.state === 'checking' ? (
            <>
              <ActivityIndicator color={colors.maroon} />
              <Text style={styles.mutedCenter}>Checking your permission for {groupGate.name}…</Text>
            </>
          ) : (
            <>
              <MaterialIcons name={groupGate.state === 'denied' ? 'lock-outline' : 'cloud-off'} size={36} color={ui.textMuted} />
              <Text style={styles.mutedCenter}>{groupGate.message}</Text>
              <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={leave}>
                <Text style={styles.primaryButtonText}>Back to group</Text>
              </Pressable>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  // ---- New event: hold the form for the (brief) saved-draft check ----
  if (!editing && draftStatus === 'loading') {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <TopBar title={screenTitle} onBack={leave} />
        <View style={[styles.page, styles.centerBox]}>
          <ActivityIndicator color={colors.maroon} />
          <Text style={styles.mutedCenter}>Checking for a saved draft…</Text>
        </View>
      </SafeAreaView>
    );
  }

  // ---- Editing: loading, or an event that can't be edited ----
  if (editing) {
    const blocked =
      editLoad === 'error'
        ? editLoadError
        : original && !original.isHost
          ? 'Only the host can edit this rally.'
          : original?.status === 'cancelled'
            ? 'This rally was cancelled, so it can no longer be edited.'
            : original && isPast(original) && phase !== 'published'
              ? 'This rally has ended, so it can no longer be edited.'
              : null;
    if (editLoad === 'loading' || blocked) {
      return (
        <SafeAreaView style={styles.screen} edges={['bottom']}>
          <TopBar title={screenTitle} onBack={leave} />
          <View style={[styles.page, styles.centerBox]}>
            {blocked ? (
              <>
                <MaterialIcons name="event-busy" size={40} color={ui.textMuted} />
                <Text style={styles.mutedCenter}>{blocked}</Text>
                <Pressable accessibilityRole="button" style={styles.linkButton} onPress={leave}>
                  <Text style={styles.linkText}>Go back</Text>
                </Pressable>
              </>
            ) : (
              <ActivityIndicator color={colors.maroon} />
            )}
          </View>
        </SafeAreaView>
      );
    }
  }

  // ---- Edit saved ----
  if (phase === 'published' && savedEdit) {
    const told = savedEdit.notifiedCount;
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <TopBar title={screenTitle} onBack={leave} />
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.page}>
            <View style={[styles.card, styles.successCard]}>
              <MaterialIcons name="check-circle" size={48} color={colors.green} />
              <Text style={styles.successTitle}>Changes saved!</Text>
              <Text style={styles.successEvent}>{form.title.trim()}</Text>
              <Text style={styles.mutedCenter}>Updated: {savedEdit.changes.join(', ')}</Text>
              <Text style={styles.mutedCenter}>
                {told > 0
                  ? `${told} ${told === 1 ? 'person who signed up was' : 'people who signed up were'} notified about the changes.`
                  : 'No one has signed up yet, so no one needed to be notified.'}
              </Text>
              <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={leave}>
                <Text style={styles.primaryButtonText}>Done</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ---- Published ----
  if (phase === 'published' && published) {
    const { event, events, series, invitedCount, recovered } = published;
    const repeating = series !== null && events.length > 1;
    const zone = series?.timezone;
    // Dates are shown in the repeat's own timezone, the same one they were planned in
    const dayText = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(zone ? { timeZone: zone } : {}) });
    const timeText = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) });
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <TopBar title="Create Event" onBack={leave} />
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.page}>
            <View style={[styles.card, styles.successCard]}>
              <MaterialIcons name="check-circle" size={48} color={colors.green} />
              <Text style={styles.successTitle}>{repeating ? `${events.length} events published!` : 'Event published!'}</Text>
              {recovered && <Text style={styles.mutedCenter}>Your earlier attempt had already gone through, so nothing was duplicated.</Text>}
              <Text style={styles.successEvent}>{event.title}</Text>
              {repeating ? (
                <>
                  <Text style={styles.mutedCenter}>
                    {dayText(events[0].starts_at)} to {dayText(events[events.length - 1].starts_at)} · {timeText(event.starts_at)} · {event.location_name}
                  </Text>
                  <Text style={styles.mutedCenter}>Each date is its own event with its own sign-ups, capacity and waitlist.</Text>
                  <View style={styles.dateList} accessibilityLabel="The dates that were created">
                    {events.slice(0, 6).map((e, i) => (
                      <Text key={e.id} style={styles.dateListItem}>
                        {i + 1}. {dayText(e.starts_at)} · {timeText(e.starts_at)}
                      </Text>
                    ))}
                    {events.length > 6 && <Text style={styles.dateListItem}>…and {events.length - 6} more</Text>}
                  </View>
                  {series?.stoppedBy === 'horizon' && <Text style={styles.mutedCenter}>Dates are limited to the next {RECURRENCE_HORIZON_DAYS} days, so the repeat stops here.</Text>}
                  {series?.stoppedBy === 'max' && <Text style={styles.mutedCenter}>A repeat is limited to {RECURRENCE_MAX_OCCURRENCES} dates, so it stops here.</Text>}
                </>
              ) : (
                <Text style={styles.mutedCenter}>
                  {new Date(event.starts_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  {' · '}
                  {event.location_name}
                </Text>
              )}
              <Text style={styles.mutedCenter}>
                {event.visibility === 'public' ? 'Public event' : `Invite-only · ${invitedCount} ${invitedCount === 1 ? 'person' : 'people'} invited${repeating ? ' to every date' : ''}`}
              </Text>
              <Text style={styles.idText}>{repeating ? `Series id: ${series?.id}` : `Event id: ${event.id}`}</Text>
              {forGroup && groupLink?.state === 'linking' && (
                <View style={styles.groupNotice}>
                  <ActivityIndicator color={colors.maroon} />
                  <Text style={styles.groupNoticeText}>{repeating ? `Adding all ${events.length} dates to ${groupGate.name}…` : `Adding it to ${groupGate.name}…`}</Text>
                </View>
              )}
              {forGroup && groupLink?.state === 'failed' && (
                <View style={[styles.groupNotice, { flexDirection: 'column', alignItems: 'stretch' }]} accessibilityRole="alert">
                  <Text style={styles.groupNoticeText}>
                    {repeating ? `Your ${events.length} events were saved and are published, but they aren't in ${groupGate.name} yet.` : `Your event was saved and is published, but it isn't in ${groupGate.name} yet.`} {groupLink.message}
                  </Text>
                  {groupLink.retryable && (
                    <Pressable accessibilityRole="button" accessibilityLabel="Retry linking to the group" style={styles.primaryButton} onPress={() => linkToGroup(events, event.title)}>
                      <Text style={styles.primaryButtonText}>Retry linking</Text>
                    </Pressable>
                  )}
                  <Text style={styles.mutedCenter}>{repeating ? "Retrying only adds these same events to the group. It won't create any more." : "Retrying only adds this same event to the group. It won't create another one."}</Text>
                </View>
              )}
              {!forGroup && (
                <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={startOver}>
                  <Text style={styles.primaryButtonText}>Create another event</Text>
                </Pressable>
              )}
              {(!forGroup || groupLink?.state === 'failed') && (
                <Pressable accessibilityRole="button" style={styles.linkButton} onPress={leave}>
                  <Text style={styles.linkText}>{forGroup ? 'Back to group' : 'Done'}</Text>
                </Pressable>
              )}
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <TopBar title={screenTitle} onBack={leave} />
      <KeyboardAvoidingView style={partStyles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={partStyles.flex} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.page}>
            {/* Cancel strip (Auto-saved / Preview from the mockup are left out: nothing auto-saves and there is no preview) */}
            <View style={styles.strip}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={leave} style={styles.cancelButton}>
                <MaterialIcons name="close" size={20} color={ui.textMuted} />
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
            </View>

            {forGroup && (
              <View style={styles.groupNotice} accessibilityRole="summary">
                <MaterialIcons name="groups" size={20} color={colors.maroon} />
                <Text style={styles.groupNoticeText}>
                  Creating an event for <Text style={{ fontFamily: 'PlusJakartaSans_700Bold' }}>{groupGate.name}</Text>. Once it&apos;s published, it&apos;s added to the group&apos;s events.
                </Text>
              </View>
            )}

            {draftRestored && (
              <View style={styles.draftBanner}>
                <MaterialIcons name="edit-note" size={18} color={colors.orange} />
                <Text style={styles.draftText}>Draft restored from your account.{draftNote ? ` ${draftNote}` : ''}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Discard draft" hitSlop={8} onPress={discardDraft}>
                  <Text style={styles.draftDiscard}>Discard</Text>
                </Pressable>
              </View>
            )}

            {/* Header */}
            <View style={styles.headerRow}>
              <View style={styles.headerIcon}>
                <MaterialIcons name={editing ? 'edit' : 'campaign'} size={20} color={colors.white} />
              </View>
              <View style={partStyles.flex}>
                <Text style={styles.title} accessibilityRole="header">
                  {editing ? 'Edit Your Rally' : 'Create Campus Event'}
                </Text>
                <Text style={styles.subtitle}>
                  {editing
                    ? 'Change what you need, then save. Everyone who signed up is notified about what changed.'
                    : 'Spontaneous pickup game, study group, or campus rally? Get the word out to Hokies in seconds.'}
                </Text>
              </View>
            </View>

            {/* Title + category */}
            <Card>
              <CardTitle icon="edit-note" required color={colors.maroon} right={<Text style={styles.counter}>{form.title.length}/{TITLE_MAX}</Text>}>
                Event Title
              </CardTitle>
              <TextInput
                style={[styles.input, errors.title ? styles.inputError : null]}
                accessibilityLabel="Event title"
                placeholder="e.g., Drillfield Spikeball Tournament & Chill"
                placeholderTextColor={ui.textMuted}
                maxLength={TITLE_MAX}
                value={form.title}
                onChangeText={(title) => update({ title })}
              />
              <FieldError message={errors.title} />

              <View style={partStyles.iconLabel}>
                <MaterialIcons name="category" size={16} color={colors.orange} />
                <Text style={partStyles.sectionLabel}>
                  Category / Vibe
                  <Star />
                </Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipScroller}>
                {CATEGORIES.map((option) => (
                  <Chip
                    key={option.key}
                    label={option.label}
                    icon={CATEGORY_ICONS[option.key]}
                    selected={form.categoryKey === option.key}
                    onPress={() => update({ categoryKey: option.key })}
                  />
                ))}
              </ScrollView>
              <FieldError message={errors.category} />
            </Card>

            {/* When */}
            <Card>
              {!editing && (
              <View style={styles.liveBox}>
                <View style={styles.liveIcon}>
                  <MaterialIcons name="bolt" size={18} color={colors.white} />
                </View>
                <View style={[partStyles.flex, partStyles.shrinkable]}>
                  <Text style={styles.liveTitle}>Happening Right Now!</Text>
                  <Text style={styles.liveSubtitle}>Spontaneous drop-in: starts the moment you publish.</Text>
                </View>
                <Switch
                  accessibilityLabel="Happening right now"
                  value={form.liveNow}
                  onValueChange={toggleLive}
                  trackColor={{ false: ui.surfaceHigh, true: colors.orange }}
                  thumbColor={colors.white}
                />
              </View>
              )}

              <View style={partStyles.iconLabel}>
                <MaterialIcons name="calendar-month" size={16} color={colors.maroon} />
                <Text style={partStyles.sectionLabel}>
                  When is it?
                  <Star />
                </Text>
              </View>
              <View style={[styles.dateChipRow, locked && partStyles.disabled]}>
                {DATE_CHIPS.map((chip) => (
                  <Pressable
                    key={chip.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: form.dateChip === chip.key, disabled: locked }}
                    disabled={locked}
                    onPress={() => chooseDate(chip.key)}
                    style={[styles.dateChip, form.dateChip === chip.key && styles.dateChipSelected]}>
                    {chip.icon && <MaterialIcons name={chip.icon} size={14} color={form.dateChip === chip.key ? colors.white : ui.text} />}
                    <Text style={[styles.dateChipText, form.dateChip === chip.key && styles.dateChipTextSelected]}>{chip.label}</Text>
                  </Pressable>
                ))}
              </View>

              <View style={[styles.dateSummary, locked && partStyles.disabled]}>
                <MaterialIcons name="event" size={16} color={ui.textMuted} />
                <Text style={styles.dateText} accessibilityLiveRegion="polite">
                  {formatDate(form.date)}
                  {isSameDay(form.date, today) ? ' (today)' : ''}
                </Text>
              </View>

              {calendarOpen && !locked && (
                <DateCalendar
                  value={form.date}
                  today={today}
                  onSelect={(date) => {
                    update({ date, dateChip: 'custom' });
                    setCalendarOpen(false);
                  }}
                />
              )}

              <View style={styles.timeRow}>
                <TimeBox label="Start Time" icon="schedule" minutes={form.startMin} onChange={changeStart} disabled={locked} />
                <TimeBox
                  label="End Time"
                  icon="update"
                  minutes={form.endMin}
                  onChange={(endMin) => update({ endMin })}
                  note={times.overnight && form.endMin !== form.startMin ? 'ends next day' : undefined}
                />
              </View>

              <View style={styles.durationRow}>
                <View style={styles.durationLeft}>
                  <View style={styles.greenDot} />
                  <Text style={partStyles.noteText}>
                    Total Duration: <Text style={partStyles.noteStrong}>{duration === null ? '—' : formatDuration(duration)}</Text>
                  </Text>
                </View>
              </View>
              <RecurrenceSettings
                date={form.date}
                startMin={form.startMin}
                endMin={form.endMin}
                rule={form.recurrence}
                onChange={(recurrence) => update({ recurrence })}
                today={today}
                now={new Date()}
                disabledReason={
                  editing
                    ? "Repeats can't be changed while editing. Edit each date on its own."
                    : form.liveNow
                      ? "Repeating isn't available for Happening Right Now events."
                      : undefined
                }
              />
              <FieldError message={serverFields.recurrence} />
              <Text style={partStyles.noteText}>
                {form.liveNow ? 'Starts the moment you publish; set when it ends. ' : ''}
                {form.recurrence ? `Times use ${timeZoneLabel(form.recurrence.timezone)}.` : "Times use this device's timezone."}
              </Text>
              <FieldError message={errors.startsAt} />
              <FieldError message={errors.endsAt} />
            </Card>

            {/* Location */}
            <Card>
              <CardTitle icon="fmd-good" required color={colors.orange} right={<Text style={styles.maroonSmall}>VT Blacksburg</Text>}>
                Location
              </CardTitle>
              <LocationPicker
                place={form.place}
                query={form.locationQuery}
                onQueryChange={(locationQuery) => setForm((current) => ({ ...current, locationQuery }))}
                onSelect={(place) => update({ place })}
                error={errors.location}
              />
              <Text style={partStyles.smallLabel}>Exact Meeting Spot Note</Text>
              <TextInput
                style={[styles.input, styles.smallInput, errors.locationDetails ? styles.inputError : null]}
                accessibilityLabel="Exact meeting spot note"
                placeholder="e.g., Near Burruss steps"
                placeholderTextColor={ui.textMuted}
                maxLength={DETAILS_MAX}
                value={form.locationDetails}
                onChangeText={(locationDetails) => update({ locationDetails })}
              />
              <FieldError message={errors.locationDetails} />
            </Card>

            {/* Capacity */}
            <Card>
              <View style={styles.rowBetween}>
                <View style={[partStyles.flex, partStyles.shrinkable]}>
                  <View style={partStyles.iconLabel}>
                    <MaterialIcons name="group-add" size={18} color={colors.maroon} />
                    <Text style={styles.cardTitle}>Capacity & Limit</Text>
                  </View>
                  <Text style={partStyles.noteText}>Keep it intimate or open the gate</Text>
                </View>
                <View style={styles.capacityStepper}>
                  <RoundButton icon="remove" label="Decrease capacity" onPress={() => stepCapacity(-1)} disabled={form.unlimited} />
                  <TextInput
                    style={[styles.capacityInput, form.unlimited && partStyles.disabled]}
                    accessibilityLabel="Capacity"
                    keyboardType="number-pad"
                    maxLength={3}
                    editable={!form.unlimited}
                    value={form.unlimited ? '∞' : form.capacityText}
                    onChangeText={(capacityText) => update({ capacityText: capacityText.replace(/[^0-9]/g, '') })}
                  />
                  <RoundButton icon="add" label="Increase capacity" onPress={() => stepCapacity(1)} disabled={form.unlimited} />
                </View>
              </View>
              <View style={partStyles.wrapRow}>
                <Chip label="Unlimited spots" selected={form.unlimited} onPress={() => update({ unlimited: !form.unlimited })} />
              </View>
              <FieldError message={errors.capacity} />
              {/* An unlimited event never fills, so the waitlist only matters with a capacity */}
              {!form.unlimited && (
                <View style={styles.waitlistRow}>
                  <MaterialIcons name="format-list-numbered" size={18} color={colors.maroon} />
                  <View style={[partStyles.flex, partStyles.shrinkable]}>
                    <Text style={styles.waitlistTitle}>Use a waitlist when full</Text>
                    <Text style={partStyles.noteText}>
                      {form.waitlist
                        ? 'People line up in order. When a spot opens, the next person gets 15 minutes to claim it.'
                        : 'Once every spot is taken, the event just shows as full.'}
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel="Use a waitlist when full"
                    value={form.waitlist}
                    onValueChange={(waitlist) => update({ waitlist })}
                    trackColor={{ false: ui.surfaceHigh, true: colors.maroon }}
                    thumbColor={colors.white}
                    {...WEB_ON_THUMB}
                  />
                </View>
              )}
            </Card>

            {/* Sign-up and cancellation cutoffs */}
            <Card>
              <CardTitle icon="event-available" color={colors.maroon}>
                Sign-ups & Cancellations
              </CardTitle>
              {form.liveNow ? (
                <Text style={partStyles.noteText}>Cutoffs aren&apos;t available for Happening Right Now events.</Text>
              ) : (
                <>
                  <Text style={partStyles.sectionLabel}>RSVPs should close</Text>
                  <View style={partStyles.wrapRow}>
                    {RSVP_OPTIONS.map((option) => (
                      <Chip key={option.key} label={option.label} selected={form.rsvpOption === option.key} onPress={() => update({ rsvpOption: option.key })} />
                    ))}
                    {form.keptRsvpDeadline !== null && (
                      <Chip label={`Keep current (${new Date(form.keptRsvpDeadline).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })})`} selected={form.rsvpOption === 'keep'} onPress={() => update({ rsvpOption: 'keep' })} />
                    )}
                  </View>
                  <FieldError message={errors.rsvpDeadline} />
                  <Text style={partStyles.sectionLabel}>Guests can cancel until</Text>
                  <View style={partStyles.wrapRow}>
                    {CANCEL_OPTIONS.map((option) => (
                      <Chip key={option.key} label={option.label} selected={form.cancelOption === option.key} onPress={() => update({ cancelOption: option.key })} />
                    ))}
                    {form.keptCancelDeadline !== null && (
                      <Chip label={`Keep current (${new Date(form.keptCancelDeadline).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })})`} selected={form.cancelOption === 'keep'} onPress={() => update({ cancelOption: 'keep' })} />
                    )}
                  </View>
                  <FieldError message={errors.cancelDeadline} />
                  <Text style={partStyles.noteText}>Without a cutoff, RSVPs stay open until the event ends and guests can cancel until it starts.</Text>
                </>
              )}
            </Card>

            {/* When the host and everyone going get a reminder */}
            <Card>
              <CardTitle icon="alarm" color={colors.maroon}>
                Reminders
              </CardTitle>
              {form.liveNow ? (
                <Text style={partStyles.noteText}>Happening Right Now events start right away, so there are no reminders.</Text>
              ) : (
                <>
                  <Text style={partStyles.sectionLabel}>Remind you and everyone going</Text>
                  <View style={partStyles.wrapRow}>
                    {REMINDER_OPTIONS.map((option) => (
                      <Chip key={option.key} label={option.label} selected={form.reminders === option.key} onPress={() => update({ reminders: option.key })} />
                    ))}
                  </View>
                  <Text style={partStyles.noteText}>Guests can turn reminders off for themselves in their notification settings.</Text>
                </>
              )}
            </Card>

            {/* Privacy */}
            <Card>
              <CardTitle icon="lock-open" color={colors.orange}>
                Privacy & Campus Visibility
              </CardTitle>
              {editing ? (
                <View style={styles.infoBox}>
                  <MaterialIcons name={form.visibility === 'public' ? 'public' : 'group'} size={20} color={colors.maroon} style={styles.infoIcon} />
                  <View style={partStyles.flex}>
                    <Text style={styles.infoTitle}>{form.visibility === 'public' ? 'Public (Campus-wide)' : 'Invite-Only'}</Text>
                    <Text style={partStyles.noteText}>
                      Who can see this rally{form.visibility === 'invite_only' ? ' and the guest list' : ''} can&apos;t be changed after it&apos;s published.
                    </Text>
                  </View>
                </View>
              ) : (
              <>
              <Text style={partStyles.noteText}>Control who can discover and RSVP to this event.</Text>
              <View style={styles.segment}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: form.visibility === 'public' }}
                  onPress={() => update({ visibility: 'public' })}
                  style={[styles.segmentButton, form.visibility === 'public' && styles.segmentSelected]}>
                  <MaterialIcons name="public" size={18} color={form.visibility === 'public' ? colors.maroon : ui.textMuted} />
                  <Text style={[styles.segmentText, form.visibility === 'public' && { color: colors.maroon }]}>Public (Campus-wide)</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: form.visibility === 'invite_only' }}
                  onPress={() => update({ visibility: 'invite_only' })}
                  style={[styles.segmentButton, form.visibility === 'invite_only' && styles.segmentSelected]}>
                  <MaterialIcons name="group" size={18} color={form.visibility === 'invite_only' ? colors.orange : ui.textMuted} />
                  <Text style={[styles.segmentText, form.visibility === 'invite_only' && { color: colors.orange }]}>Invite-Only</Text>
                </Pressable>
              </View>

              {form.visibility === 'public' ? (
                <View style={styles.infoBox}>
                  <MaterialIcons name="travel-explore" size={20} color={colors.maroon} style={styles.infoIcon} />
                  <View style={partStyles.flex}>
                    <Text style={styles.infoTitle}>Broad Campus Reach</Text>
                    <Text style={partStyles.noteText}>Shows up on the campus map and in the event list for every Hokie on Rally VT.</Text>
                  </View>
                </View>
              ) : (
                <View style={styles.inviteSection}>
                  <Text style={partStyles.smallLabel}>Invite Hokies via @vt.edu email or PID</Text>
                  <View style={styles.inviteInputRow}>
                    <TextInput
                      style={[styles.input, styles.smallInput, partStyles.flex]}
                      accessibilityLabel="Invitee email or PID"
                      placeholder="e.g., student@vt.edu"
                      placeholderTextColor={ui.textMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="email-address"
                      value={form.inviteInput}
                      onChangeText={(inviteInput) => {
                        setInviteError('');
                        setForm((current) => ({ ...current, inviteInput }));
                      }}
                      onSubmitEditing={addInvite}
                    />
                    <Pressable accessibilityRole="button" accessibilityLabel="Add invitee" style={styles.addButton} onPress={addInvite}>
                      <Text style={styles.addButtonText}>+ Add</Text>
                    </Pressable>
                  </View>
                  <FieldError message={inviteError} />
                  <Text style={partStyles.noteText}>Everyone you invite needs a Rally VT account. Invite-only events are saved with this guest list.</Text>

                  {form.invites.length > 0 && (
                    <View style={styles.inviteList}>
                      <Text style={partStyles.smallLabel}>Invited Hokies ({form.invites.length} added)</Text>
                      <View style={partStyles.wrapRow}>
                        {form.invites.map((email) => {
                          const unknown = unknownInvites.includes(email);
                          return (
                            <View key={email} style={[styles.inviteChip, unknown && styles.inviteChipUnknown]}>
                              <Text style={[styles.inviteChipText, unknown && { color: colors.red }]}>{email}</Text>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Remove ${email}`}
                                hitSlop={8}
                                onPress={() => update({ invites: form.invites.filter((item) => item !== email) })}>
                                <MaterialIcons name="highlight-off" size={16} color={unknown ? colors.red : colors.maroonDark} />
                              </Pressable>
                            </View>
                          );
                        })}
                      </View>
                      {unknownInvites.length > 0 && <Text style={styles.errorText}>Remove or fix the highlighted people: they don&apos;t have Rally VT accounts yet.</Text>}
                    </View>
                  )}
                  <FieldError message={errors.invites} />
                </View>
              )}
              </>
              )}
            </Card>

            {/* Description + what to bring */}
            <Card>
              <CardTitle icon="description" color={colors.maroon}>
                Description & Details
              </CardTitle>
              <TextInput
                style={[styles.input, styles.smallInput, styles.multiline, errors.description ? styles.inputError : null]}
                accessibilityLabel="Event description"
                placeholder="What should Hokies know? (e.g., Casual Spikeball sets provided, bring your own lawn chair, water bottle, or just come hang between classes!)"
                placeholderTextColor={ui.textMuted}
                multiline
                maxLength={DESCRIPTION_MAX}
                value={form.description}
                onChangeText={(description) => update({ description })}
              />
              <FieldError message={errors.description} />

              <View style={partStyles.iconLabel}>
                <MaterialIcons name="backpack" size={16} color={colors.orange} />
                <Text style={partStyles.sectionLabel}>Recommended to Bring:</Text>
              </View>
              <View style={styles.bringRow}>
                {BRING_OPTIONS.map((option) => (
                  <BringChip key={option.key} label={option.label} selected={form.bring.includes(option.key)} onToggle={() => toggleBring(option.key)} />
                ))}

                {/* Items typed under "Other": the same chip, plus a remove (X) button. The text is shown capitalized; the saved text is unchanged. */}
                {form.bringCustom.map((item) => (
                  <BringChip key={item} label={bringLabel(item)} selected onRemove={() => removeCustomBring(item)} />
                ))}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Other: add your own item"
                  accessibilityState={{ expanded: bringOtherOpen }}
                  onPress={toggleBringOther}
                  style={[styles.bringItem, styles.bringOther, bringOtherOpen && styles.bringItemSelected]}>
                  <MaterialIcons name={bringOtherOpen ? 'expand-less' : 'add'} size={16} color={colors.maroon} />
                  <Text style={[styles.bringText, styles.bringOtherText]}>Other</Text>
                </Pressable>
              </View>

              {bringOtherOpen && (
                <View style={styles.bringOtherBox}>
                  <View style={styles.inviteInputRow}>
                    <TextInput
                      style={[styles.input, styles.smallInput, partStyles.flex]}
                      accessibilityLabel="Add an item to bring"
                      placeholder="e.g., Yoga mat, Snacks, Soccer cleats"
                      placeholderTextColor={ui.textMuted}
                      maxLength={BRING_ITEM_MAX}
                      autoCorrect={false}
                      returnKeyType="done"
                      submitBehavior="submit"
                      value={bringInput}
                      onChangeText={(value) => {
                        setBringMessage('');
                        setBringInput(value);
                      }}
                      onSubmitEditing={addCustomBring}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Add item"
                      accessibilityState={{ disabled: bringInput.trim() === '' }}
                      disabled={bringInput.trim() === ''}
                      style={[styles.addButton, bringInput.trim() === '' && partStyles.disabled]}
                      onPress={addCustomBring}>
                      <Text style={styles.addButtonText}>+ Add</Text>
                    </Pressable>
                  </View>
                </View>
              )}
              <FieldError message={bringMessage} />
              <FieldError message={errors.bringItems} />
              <Text style={partStyles.noteText}>
                {form.bring.length + form.bringCustom.length} of {BRING_MAX} items. Tap a suggestion, or use Other to add your own.
              </Text>
            </Card>

            <View style={styles.utProsim}>
              <MaterialIcons name="favorite" size={20} color={colors.maroon} />
              <Text style={styles.utProsimText}>
                Organized under <Text style={partStyles.noteStrong}>Ut Prosim</Text> (That I May Serve). Please keep campus public gatherings welcoming and respectful.
              </Text>
            </View>
          </View>
        </ScrollView>

        {/* Sticky publish bar */}
        <View style={styles.bottomBar}>
          <View style={styles.bottomInner}>
            {banner && (
              <View style={[styles.banner, banner.tone === 'warn' ? styles.bannerWarn : styles.bannerError]} accessibilityLiveRegion="polite">
                <MaterialIcons name={banner.tone === 'warn' ? 'info-outline' : 'error-outline'} size={18} color={banner.tone === 'warn' ? colors.orange : colors.red} />
                <View style={partStyles.flex}>
                  <Text style={styles.bannerText}>{banner.text}</Text>
                  {banner.action && (
                    <Pressable accessibilityRole="button" onPress={banner.action.onPress} style={styles.bannerActionButton}>
                      <Text style={styles.bannerAction}>{banner.action.label}</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            )}
            {editing ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Save changes"
                  accessibilityState={{ disabled: submitting, busy: submitting }}
                  disabled={submitting}
                  onPress={saveChanges}
                  style={[styles.publishButton, submitting && styles.publishButtonBusy]}>
                  {submitting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <>
                      <MaterialIcons name="save" size={20} color={colors.white} />
                      <Text style={styles.publishText}>Save Changes</Text>
                    </>
                  )}
                </Pressable>
                <Text style={styles.draftCaption}>
                  {original && original.goingCount > 0
                    ? `${original.goingCount} ${original.goingCount === 1 ? 'person has' : 'people have'} signed up and will be notified about what you change.`
                    : 'No one has signed up yet.'}
                </Text>
              </>
            ) : (
            <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={needsRetry ? 'Retry publishing event' : repeatCount > 1 ? `Publish ${repeatCount} events to campus` : 'Publish event to campus'}
              accessibilityState={{ disabled: submitting, busy: submitting }}
              disabled={submitting}
              onPress={publish}
              style={[styles.publishButton, submitting && styles.publishButtonBusy]}>
              {submitting ? (
                <ActivityIndicator color={colors.white} />
              ) : repeatCount > 1 && !needsRetry ? (
                <>
                  <MaterialIcons name="event-repeat" size={20} color={colors.white} />
                  <Text style={styles.publishText}>{`Publish ${repeatCount} Events to Campus`}</Text>
                </>
              ) : (
                <>
                  <MaterialIcons name={needsRetry ? 'refresh' : 'rocket-launch'} size={20} color={colors.white} />
                  <Text style={styles.publishText}>{needsRetry ? 'Retry publish' : 'Publish Event to Campus'}</Text>
                </>
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save as draft and exit"
              accessibilityHint="Saves this form to your account so you can finish it later"
              accessibilityState={{ busy: savingDraft }}
              disabled={submitting || savingDraft}
              onPress={saveDraftAndExit}
              style={styles.draftButton}>
              <Text style={styles.draftButtonText}>{savingDraft ? 'Saving draft…' : 'Save as Draft & Exit'}</Text>
            </Pressable>
            <Text style={styles.draftCaption}>
              {draftStatus === 'unavailable' ? "Drafts aren't available yet (server setup pending)." : forGroup ? 'Drafts keep the form only. Open Create Group Event from the group again to finish and add it to the group.' : 'Drafts are saved to your account so you can finish them later.'}
            </Text>
            </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// On web, Switch takes the "on" knob color from a separate prop (default teal) that React Native's types don't list
const WEB_ON_THUMB = Platform.OS === 'web' ? { activeThumbColor: colors.white } : {};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: 16, paddingBottom: 24 },
  // Phone-sized column, centered on wide (web) screens
  page: { width: '100%', maxWidth: MAX_PAGE_WIDTH, alignSelf: 'center', gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },

  strip: { marginHorizontal: -16, marginTop: -16, paddingHorizontal: 16, backgroundColor: ui.surfaceLow, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cancelButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingRight: 12 },
  cancelText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, color: ui.textMuted },

  groupNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, backgroundColor: ui.warnBackground },
  dateList: { alignSelf: 'stretch', gap: 2, padding: 10, borderRadius: 12, backgroundColor: ui.surfaceMuted },
  dateListItem: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, lineHeight: 17, color: ui.text },
  groupNoticeText: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, lineHeight: 17, color: ui.text },
  draftBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, backgroundColor: ui.warnBackground },
  draftText: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11, lineHeight: 15, color: ui.text },
  draftDiscard: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroon },

  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  headerIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.maroon, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 20, lineHeight: 26, color: ui.text },
  subtitle: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12, lineHeight: 16, color: ui.textMuted, marginTop: 2 },

  cardTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: ui.text },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 12, gap: 12, borderWidth: 1, borderColor: ui.border, boxShadow: shadow },
  counter: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, color: ui.textMuted },
  errorText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: colors.red },
  maroonSmall: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, color: colors.maroon },

  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: ui.surfaceMuted,
    borderWidth: 1,
    borderColor: ui.border,
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 14,
    color: ui.text,
  },
  smallInput: { fontSize: 12 },
  inputError: { borderColor: colors.red },
  multiline: { minHeight: 96, textAlignVertical: 'top', lineHeight: 16 },
  chipScroller: { gap: 6, paddingVertical: 2, paddingRight: 16 },

  liveBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 12, backgroundColor: 'rgba(255, 219, 200, 0.3)' },
  liveIcon: { width: 32, height: 32, borderRadius: 8, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center' },
  liveTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: '#321300' },
  liveSubtitle: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 11, lineHeight: 15, color: '#743500' },

  dateChipRow: { flexDirection: 'row', gap: 6 },
  dateChip: { flex: 1, minHeight: 40, flexDirection: 'row', gap: 3, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: ui.surfaceSubtle },
  dateChipSelected: { backgroundColor: colors.maroon },
  dateChipText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.text },
  dateChipTextSelected: { color: colors.white, fontFamily: 'PlusJakartaSans_700Bold' },
  dateSummary: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: ui.surfaceMuted, borderRadius: 12, paddingHorizontal: 12, minHeight: 40 },
  dateText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 13, color: ui.text },
  timeRow: { flexDirection: 'row', gap: 8 },
  timeColumn: { flex: 1, gap: 4 },
  timeBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: ui.surfaceMuted, borderRadius: 12, padding: 4 },
  timeValue: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  timeText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, color: ui.text },
  durationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  durationLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  greenDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: ui.success },

  waitlistRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: ui.surfaceSubtle },
  waitlistTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: ui.text },
  capacityStepper: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: ui.surfaceSubtle, borderRadius: 12, padding: 4 },
  capacityInput: { width: 40, height: 36, padding: 0, textAlign: 'center', fontFamily: 'PlusJakartaSans_700Bold', fontSize: 16, color: colors.maroon },

  segment: { flexDirection: 'row', backgroundColor: ui.surfaceSubtle, borderRadius: 12, padding: 4, gap: 4 },
  segmentButton: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6, borderRadius: 8 },
  segmentSelected: { backgroundColor: colors.card, boxShadow: shadow },
  segmentText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: ui.textMuted, textAlign: 'center', flexShrink: 1 },
  infoBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 10, borderRadius: 12, backgroundColor: ui.surfaceLow },
  infoIcon: { marginTop: 2 },
  infoTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: ui.text },
  inviteSection: { gap: 8 },
  inviteInputRow: { flexDirection: 'row', gap: 8 },
  addButton: { minWidth: 72, minHeight: 48, borderRadius: 12, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  addButtonText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.white },
  inviteList: { gap: 6 },
  inviteChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: ui.secondaryFixed },
  inviteChipUnknown: { backgroundColor: ui.errorBackground, borderWidth: 1, borderColor: colors.red },
  inviteChipText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 11, color: colors.maroonDark },

  bringRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  bringItem: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, maxWidth: '100%', paddingHorizontal: 8, borderRadius: 8, backgroundColor: ui.surfaceSubtle },
  bringLabel: { flexShrink: 1 }, // a long name wraps inside its chip instead of running off a narrow screen
  bringRemove: { alignItems: 'center', justifyContent: 'center', marginLeft: 2 },
  bringItemSelected: { backgroundColor: ui.surfaceHigh },
  bringText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11, color: ui.textMuted },
  bringTextSelected: { fontFamily: 'PlusJakartaSans_700Bold', color: colors.maroon },
  bringOther: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.maroon, backgroundColor: 'transparent' },
  bringOtherText: { fontFamily: 'PlusJakartaSans_700Bold', color: colors.maroon },
  bringOtherBox: { gap: 6 },

  utProsim: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, backgroundColor: colors.maroonTint },
  utProsimText: { flex: 1, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12, lineHeight: 16, color: ui.text },

  bottomBar: { backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: ui.border, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  bottomInner: { width: '100%', maxWidth: MAX_PAGE_WIDTH, alignSelf: 'center', gap: 6 },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 12 },
  bannerError: { backgroundColor: ui.errorBackground },
  bannerWarn: { backgroundColor: ui.warnBackground },
  bannerActionButton: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  bannerAction: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroon, textDecorationLine: 'underline' },
  bannerText: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, lineHeight: 16, color: ui.text },
  publishButton: { minHeight: 48, borderRadius: 12, backgroundColor: colors.maroonDark, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0px 4px 12px rgba(103, 2, 43, 0.25)' },
  publishButtonBusy: { opacity: 0.8 },
  publishText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: colors.white },
  draftButton: { minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  draftButtonText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.textMuted },
  draftCaption: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 10, color: ui.textMuted, textAlign: 'center' },

  successCard: { alignItems: 'center', paddingVertical: 24 },
  successTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 22, color: ui.text },
  successEvent: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 16, color: colors.maroon, textAlign: 'center' },
  mutedCenter: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 13, color: ui.textMuted, textAlign: 'center' },
  idText: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 10, color: ui.textMuted, textAlign: 'center' },
  primaryButton: { alignSelf: 'stretch', minHeight: 48, borderRadius: 12, backgroundColor: colors.maroonDark, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: colors.white },
  linkButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, color: ui.textMuted },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
});
