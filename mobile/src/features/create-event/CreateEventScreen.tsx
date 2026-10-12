import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors } from '@/constants/colors';

import { createEvent, type SavedEvent } from './api';
import {
  CATEGORIES,
  CAPACITY_MAX,
  DESCRIPTION_MAX,
  DETAILS_MAX,
  MAX_INVITES,
  TIME_STEP,
  TITLE_MAX,
  addDays,
  buildPayload,
  clampMinutes,
  formatDate,
  formatDuration,
  formatTime,
  initialForm,
  isSameDay,
  isValidInvite,
  makeRequestId,
  nextWeekend,
  normalizeInvite,
  resolveTimes,
  startOfDay,
  validateForm,
  type CategoryKey,
  type DateChip,
  type FormState,
} from './form';
import { GROUP_LABELS, LANDMARKS, findLandmark, type LandmarkGroup } from './landmarks';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

// Design tokens from the Stitch DESIGN.md (the shared colors file covers maroon/orange/text)
const ui = {
  surfaceMuted: '#F8F9FA',
  surfaceSubtle: '#F1F3F5',
  border: '#E9ECEF',
  text: '#1E293B',
  textMuted: '#475569',
  primaryFixed: '#ffd9df',
  secondaryFixed: '#ffdbc8',
  warnBackground: '#FFF4E5',
};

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
  { key: 'weekend', label: 'Weekend' },
  { key: 'custom', label: 'Custom', icon: 'event' },
];

type Banner = { tone: 'error' | 'warn'; text: string };
type Phase = 'editing' | 'submitting' | 'published';
interface Published {
  event: SavedEvent;
  invitedCount: number;
  // True when an earlier attempt of this same request had already gone through (we had shown an uncertain result)
  recovered: boolean;
}

// ---- Small building blocks ----
function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

function CardTitle({ icon, color, children, right, required }: { icon: IconName; color: string; children: string; right?: ReactNode; required?: boolean }) {
  return (
    <View style={styles.rowBetween}>
      <View style={styles.iconLabel}>
        <MaterialIcons name={icon} size={18} color={color} />
        <Text style={styles.cardTitle}>
          {children}
          {required ? <Text style={styles.star}> *</Text> : null}
        </Text>
      </View>
      {right}
    </View>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <Text style={styles.errorText} accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

function Chip({ label, selected, onPress, icon }: { label: string; selected: boolean; onPress: () => void; icon?: IconName }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}>
      {icon && <MaterialIcons name={icon} size={16} color={selected ? colors.white : ui.textMuted} />}
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function RoundButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={[styles.roundButton, disabled && styles.disabled]}>
      <MaterialIcons name={icon} size={18} color={ui.text} />
    </Pressable>
  );
}

function TimeBox({ label, icon, minutes, onChange, note }: { label: string; icon: IconName; minutes: number; onChange: (minutes: number) => void; note?: string }) {
  return (
    <View style={styles.timeColumn}>
      <Text style={styles.smallLabel}>{label}</Text>
      <View style={styles.timeBox}>
        <RoundButton icon="remove" label={`${label} 15 minutes earlier`} onPress={() => onChange(clampMinutes(minutes - TIME_STEP))} />
        <View style={styles.timeValue}>
          <MaterialIcons name={icon} size={16} color={ui.textMuted} />
          <Text style={styles.timeText}>{formatTime(minutes)}</Text>
        </View>
        <RoundButton icon="add" label={`${label} 15 minutes later`} onPress={() => onChange(clampMinutes(minutes + TIME_STEP))} />
      </View>
      {note ? <Text style={styles.noteText}>{note}</Text> : null}
    </View>
  );
}

// ---- The screen ----
export default function CreateEventScreen() {
  const router = useRouter();
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  const [form, setForm] = useState<FormState>(() => initialForm());
  const [phase, setPhase] = useState<Phase>('editing');
  const [showErrors, setShowErrors] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const [unknownInvites, setUnknownInvites] = useState<string[]>([]);
  const [inviteError, setInviteError] = useState('');
  const [published, setPublished] = useState<Published | null>(null);
  const [needsRetry, setNeedsRetry] = useState(false);

  // One request at a time, and one request id per distinct form content (reused when the same content is retried)
  const inFlight = useRef(false);
  const attempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const uncertainId = useRef<string | null>(null); // request id whose outcome we could not confirm

  if (!fontsLoaded && !fontError) {
    return null;
  }

  function update(patch: Partial<FormState>) {
    setForm((current) => ({ ...current, ...patch }));
    setServerFields({});
    setUnknownInvites([]);
    setBanner(null);
    setNeedsRetry(false);
  }

  function chooseDate(chip: DateChip) {
    const today = startOfDay(new Date());
    if (chip === 'today') update({ dateChip: chip, date: today });
    else if (chip === 'tomorrow') update({ dateChip: chip, date: addDays(today, 1) });
    else if (chip === 'weekend') update({ dateChip: chip, date: nextWeekend(today) });
    else update({ dateChip: 'custom' });
  }

  function stepDate(days: number) {
    const today = startOfDay(new Date());
    const next = addDays(form.date, days);
    if (next.getTime() < today.getTime() || next.getTime() > addDays(today, 365).getTime()) return;
    update({ date: next, dateChip: 'custom' });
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
    else router.replace('/');
  }

  function startOver() {
    attempt.current = null;
    uncertainId.current = null;
    setForm(initialForm());
    setPhase('editing');
    setPublished(null);
    setShowErrors(false);
    setBanner(null);
    setServerFields({});
    setUnknownInvites([]);
    setNeedsRetry(false);
  }

  async function publish() {
    if (inFlight.current) return;

    const found = validateForm(form, new Date());
    if (Object.keys(found).length > 0) {
      setShowErrors(true);
      setBanner({ tone: 'error', text: 'Fix the highlighted fields to publish.' });
      return;
    }

    inFlight.current = true;
    setPhase('submitting');
    setBanner(null);
    try {
      // Same content -> same request id, so retrying after a lost response cannot create a second event
      const fingerprint = JSON.stringify(buildPayload(form, ''));
      if (!attempt.current || attempt.current.fingerprint !== fingerprint) {
        attempt.current = { fingerprint, id: makeRequestId() };
      }
      const requestId = attempt.current.id;
      const result = await createEvent(buildPayload(form, requestId));

      switch (result.kind) {
        case 'created':
          setPublished({ event: result.event, invitedCount: result.invitedCount, recovered: result.replay && uncertainId.current === requestId });
          setPhase('published');
          return;
        case 'invalid':
          setServerFields(result.fields);
          setUnknownInvites(result.unknownInvites);
          setShowErrors(true);
          setBanner({ tone: 'error', text: result.message });
          break;
        case 'unauthorized':
          setBanner({ tone: 'error', text: "Couldn't verify who you are. The development sign-in isn't enabled on this server." });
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
      }
      setPhase('editing');
    } finally {
      inFlight.current = false;
    }
  }

  // ---- Derived values for rendering ----
  const clientErrors = validateForm(form, new Date());
  const errors = showErrors ? { ...clientErrors, ...serverFields } : serverFields;
  const times = resolveTimes(form.date, form.startMin, form.endMin);
  const duration = form.endMin === form.startMin ? null : times.endsAt.getTime() - times.startsAt.getTime();
  const landmark = findLandmark(form.landmarkId);
  const query = form.locationQuery.trim().toLowerCase();
  const submitting = phase === 'submitting';
  const groups: LandmarkGroup[] = ['campus', 'blacksburg'];
  const today = startOfDay(new Date());

  // ---- Published ----
  if (phase === 'published' && published) {
    const { event, invitedCount, recovered } = published;
    return (
      <SafeAreaView style={styles.screen}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.page}>
            <View style={[styles.card, styles.successCard]}>
              <MaterialIcons name="check-circle" size={48} color={colors.green} />
              <Text style={styles.successTitle}>Event published!</Text>
              {recovered && <Text style={styles.mutedCenter}>Your earlier attempt had already gone through, so nothing was duplicated.</Text>}
              <Text style={styles.successEvent}>{event.title}</Text>
              <Text style={styles.mutedCenter}>
                {new Date(event.starts_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                {' · '}
                {event.location_name}
              </Text>
              <Text style={styles.mutedCenter}>
                {event.visibility === 'public' ? 'Public event' : `Invite-only · ${invitedCount} ${invitedCount === 1 ? 'person' : 'people'} invited`}
              </Text>
              <Text style={styles.idText}>Event id: {event.id}</Text>
              <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={startOver}>
                <Text style={styles.primaryButtonText}>Create another event</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={styles.linkButton} onPress={leave}>
                <Text style={styles.linkText}>Done</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.flex} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.page}>
            {/* Top strip */}
            <View style={styles.rowBetween}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={leave} style={styles.cancelButton}>
                <MaterialIcons name="close" size={20} color={ui.textMuted} />
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
            </View>

            {/* Header */}
            <View style={styles.headerRow}>
              <View style={styles.headerIcon}>
                <MaterialIcons name="campaign" size={20} color={colors.white} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.title} accessibilityRole="header">
                  Create Campus Event
                </Text>
                <Text style={styles.subtitle}>Spontaneous pickup game, study group, or campus rally? Get the word out to Hokies in seconds.</Text>
              </View>
            </View>

            {/* Title + category */}
            <Card>
              <CardTitle
                icon="edit-note"
                required
                color={colors.maroon}
                right={<Text style={styles.counter}>{form.title.length}/{TITLE_MAX}</Text>}>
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

              <View style={styles.iconLabel}>
                <MaterialIcons name="category" size={16} color={colors.orange} />
                <Text style={styles.sectionLabel}>
                  Category / Vibe<Text style={styles.star}> *</Text>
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
              <View style={styles.iconLabel}>
                <MaterialIcons name="calendar-month" size={16} color={colors.maroon} />
                <Text style={styles.sectionLabel}>
                  When is it?<Text style={styles.star}> *</Text>
                </Text>
              </View>
              <View style={styles.dateChipRow}>
                {DATE_CHIPS.map((chip) => (
                  <Pressable
                    key={chip.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: form.dateChip === chip.key }}
                    onPress={() => chooseDate(chip.key)}
                    style={[styles.dateChip, form.dateChip === chip.key && styles.dateChipSelected]}>
                    {chip.icon && <MaterialIcons name={chip.icon} size={14} color={form.dateChip === chip.key ? colors.white : ui.text} />}
                    <Text style={[styles.dateChipText, form.dateChip === chip.key && styles.chipTextSelected]}>{chip.label}</Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.dateStepper}>
                <RoundButton icon="chevron-left" label="Previous day" onPress={() => stepDate(-1)} disabled={form.date.getTime() <= today.getTime()} />
                <Text style={styles.dateText} accessibilityLiveRegion="polite">
                  {formatDate(form.date)}
                  {isSameDay(form.date, today) ? ' (today)' : ''}
                </Text>
                <RoundButton icon="chevron-right" label="Next day" onPress={() => stepDate(1)} />
              </View>

              <View style={styles.timeRow}>
                <TimeBox label="Start Time" icon="schedule" minutes={form.startMin} onChange={changeStart} />
                <TimeBox
                  label="End Time"
                  icon="update"
                  minutes={form.endMin}
                  onChange={(endMin) => update({ endMin })}
                  note={times.overnight && form.endMin !== form.startMin ? 'ends next day' : undefined}
                />
              </View>
              <View style={styles.durationRow}>
                <View style={styles.greenDot} />
                <Text style={styles.noteText}>
                  Total Duration: <Text style={styles.noteStrong}>{duration === null ? '—' : formatDuration(duration)}</Text>
                </Text>
              </View>
              <Text style={styles.noteText}>Times use this device&apos;s timezone.</Text>
              <FieldError message={errors.startsAt} />
              <FieldError message={errors.endsAt} />
            </Card>

            {/* Location */}
            <Card>
              <CardTitle icon="fmd-good" required color={colors.orange} right={<Text style={styles.maroonSmall}>VT Blacksburg</Text>}>
                Campus Location
              </CardTitle>
              <View style={styles.searchRow}>
                <MaterialIcons name="search" size={20} color={ui.textMuted} />
                <TextInput
                  style={styles.searchInput}
                  accessibilityLabel="Filter locations"
                  placeholder="Search campus & Blacksburg spots"
                  placeholderTextColor={ui.textMuted}
                  value={form.locationQuery}
                  onChangeText={(locationQuery) => setForm((current) => ({ ...current, locationQuery }))}
                />
              </View>
              <Text style={styles.noteText}>Supported locations: VT campus and select Blacksburg spots. Pick one below, then add exact details.</Text>

              {groups.map((group) => {
                const items = LANDMARKS.filter(
                  (item) => item.group === group && (query === '' || item.label.toLowerCase().includes(query)),
                );
                if (items.length === 0) return null;
                return (
                  <View key={group} style={styles.landmarkGroup}>
                    <Text style={styles.groupLabel}>{GROUP_LABELS[group]}</Text>
                    <View style={styles.wrapRow}>
                      {items.map((item) => {
                        const selected = form.landmarkId === item.id;
                        return (
                          <Pressable
                            key={item.id}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            onPress={() => update({ landmarkId: item.id })}
                            style={[styles.landmarkPill, selected && styles.landmarkPillSelected]}>
                            {selected && <MaterialIcons name="check" size={14} color={colors.maroonDark} />}
                            <Text style={[styles.landmarkText, selected && styles.landmarkTextSelected]}>{item.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
              {query !== '' && !LANDMARKS.some((item) => item.label.toLowerCase().includes(query)) && (
                <Text style={styles.noteText}>No supported location matches &quot;{form.locationQuery.trim()}&quot;.</Text>
              )}

              {landmark && (
                <View style={styles.locationConfirm}>
                  <MaterialIcons name="location-on" size={22} color={colors.maroon} />
                  <View style={styles.flex}>
                    <Text style={styles.locationConfirmTitle}>{landmark.label}</Text>
                    <Text style={styles.noteText}>
                      Pin: {landmark.latitude.toFixed(4)}, {landmark.longitude.toFixed(4)}
                    </Text>
                  </View>
                </View>
              )}
              <FieldError message={errors.location} />

              <Text style={styles.smallLabel}>Exact Meeting Spot Note</Text>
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
                <View style={[styles.flex, styles.shrinkable]}>
                  <View style={styles.iconLabel}>
                    <MaterialIcons name="group-add" size={18} color={colors.maroon} />
                    <Text style={styles.cardTitle}>Capacity & Limit</Text>
                  </View>
                  <Text style={styles.noteText}>Keep it intimate or open the gate</Text>
                </View>
                <View style={styles.capacityStepper}>
                  <RoundButton icon="remove" label="Decrease capacity" onPress={() => stepCapacity(-1)} disabled={form.unlimited} />
                  <TextInput
                    style={[styles.capacityInput, form.unlimited && styles.disabled]}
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
              <View style={styles.wrapRow}>
                <Chip label="Unlimited spots" selected={form.unlimited} onPress={() => update({ unlimited: !form.unlimited })} />
              </View>
              <FieldError message={errors.capacity} />
            </Card>

            {/* Privacy */}
            <Card>
              <CardTitle icon="lock-open" color={colors.orange}>
                Privacy & Campus Visibility
              </CardTitle>
              <Text style={styles.noteText}>Choose whether this event is open to everyone or only to people you invite.</Text>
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
                  <MaterialIcons name="travel-explore" size={20} color={colors.maroon} />
                  <Text style={styles.infoText}>Public events can be seen by all Rally VT users.</Text>
                </View>
              ) : (
                <View style={styles.inviteSection}>
                  <Text style={styles.smallLabel}>Invite Hokies via @vt.edu email or PID</Text>
                  <View style={styles.inviteInputRow}>
                    <TextInput
                      style={[styles.input, styles.smallInput, styles.flex]}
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
                  <Text style={styles.noteText}>Everyone you invite needs a Rally VT account. Invite-only events are saved with this guest list.</Text>

                  {form.invites.length > 0 && (
                    <View style={styles.inviteList}>
                      <Text style={styles.smallLabel}>Invited Hokies ({form.invites.length} added)</Text>
                      <View style={styles.wrapRow}>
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
            </Card>

            {/* Description */}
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
            </Card>

            <View style={styles.utProsim}>
              <MaterialIcons name="favorite" size={20} color={colors.maroon} />
              <Text style={styles.utProsimText}>
                Organized under <Text style={styles.noteStrong}>Ut Prosim</Text> (That I May Serve). Please keep campus public gatherings welcoming and respectful.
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
                <Text style={styles.bannerText}>{banner.text}</Text>
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={needsRetry ? 'Retry publishing event' : 'Publish event to campus'}
              accessibilityState={{ disabled: submitting, busy: submitting }}
              disabled={submitting}
              onPress={publish}
              style={[styles.publishButton, submitting && styles.publishButtonBusy]}>
              {submitting ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <MaterialIcons name={needsRetry ? 'refresh' : 'rocket-launch'} size={20} color={colors.white} />
                  <Text style={styles.publishText}>{needsRetry ? 'Retry publish' : 'Publish Event to Campus'}</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const shadow = '0px 1px 3px rgba(30, 41, 59, 0.08)';

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrinkable: { minWidth: 0 },
  screen: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: 16, paddingBottom: 24 },
  // Phone-sized column, centered on wide (web) screens
  page: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  iconLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  disabled: { opacity: 0.4 },

  cancelButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingRight: 12 },
  cancelText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, color: ui.textMuted },

  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  headerIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.maroon, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 20, lineHeight: 26, color: ui.text },
  subtitle: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12, lineHeight: 16, color: ui.textMuted, marginTop: 2 },

  card: { backgroundColor: colors.card, borderRadius: 12, padding: 12, gap: 12, borderWidth: 1, borderColor: ui.border, boxShadow: shadow },
  cardTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: ui.text },
  sectionLabel: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.textMuted },
  smallLabel: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11, color: ui.textMuted },
  counter: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, color: ui.textMuted },
  noteText: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12, lineHeight: 16, color: ui.textMuted },
  noteStrong: { fontFamily: 'PlusJakartaSans_700Bold', color: ui.text },
  star: { color: colors.red },
  durationRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  greenDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#005424' },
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
  inputError: { borderColor: colors.red },
  smallInput: { fontSize: 12 },
  multiline: { minHeight: 96, textAlignVertical: 'top', lineHeight: 16 },

  chipScroller: { gap: 6, paddingVertical: 2, paddingRight: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: ui.surfaceSubtle },
  chipSelected: { backgroundColor: colors.maroon },
  chipText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.textMuted },
  chipTextSelected: { color: colors.white, fontFamily: 'PlusJakartaSans_700Bold' },

  dateChipRow: { flexDirection: 'row', gap: 6 },
  dateChip: { flex: 1, minHeight: 40, flexDirection: 'row', gap: 3, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: ui.surfaceSubtle },
  dateChipSelected: { backgroundColor: colors.maroon },
  dateChipText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.text },
  dateStepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: ui.surfaceMuted, borderRadius: 12, padding: 4 },
  dateText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: ui.text },
  roundButton: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', boxShadow: shadow },
  timeRow: { flexDirection: 'row', gap: 8 },
  timeColumn: { flex: 1, gap: 4 },
  timeBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: ui.surfaceMuted, borderRadius: 12, padding: 4 },
  timeValue: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  timeText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, color: ui.text },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: ui.surfaceMuted },
  searchInput: { flex: 1, minHeight: 44, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 14, color: ui.text },
  landmarkGroup: { gap: 6 },
  groupLabel: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, letterSpacing: 1, color: ui.textMuted, textTransform: 'uppercase' },
  landmarkPill: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 10, borderRadius: 8, backgroundColor: ui.surfaceSubtle },
  landmarkPillSelected: { backgroundColor: ui.primaryFixed },
  landmarkText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.textMuted },
  landmarkTextSelected: { fontFamily: 'PlusJakartaSans_700Bold', color: colors.maroonDark },
  locationConfirm: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, backgroundColor: colors.maroonTint, borderWidth: 1, borderColor: ui.primaryFixed },
  locationConfirmTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 13, color: colors.maroonDark },

  capacityStepper: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: ui.surfaceSubtle, borderRadius: 12, padding: 4 },
  capacityInput: { width: 40, height: 36, padding: 0, textAlign: 'center', fontFamily: 'PlusJakartaSans_700Bold', fontSize: 16, color: colors.maroon },

  segment: { flexDirection: 'row', backgroundColor: ui.surfaceSubtle, borderRadius: 12, padding: 4, gap: 4 },
  segmentButton: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6, borderRadius: 8 },
  segmentSelected: { backgroundColor: colors.card, boxShadow: shadow },
  segmentText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: ui.textMuted, textAlign: 'center', flexShrink: 1 },
  infoBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, backgroundColor: colors.maroonTint },
  infoText: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.text },
  inviteSection: { gap: 8 },
  inviteInputRow: { flexDirection: 'row', gap: 8 },
  addButton: { minWidth: 72, minHeight: 48, borderRadius: 12, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  addButtonText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.white },
  inviteList: { gap: 6 },
  inviteChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: ui.secondaryFixed },
  inviteChipUnknown: { backgroundColor: '#FDECEA', borderWidth: 1, borderColor: colors.red },
  inviteChipText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 11, color: colors.maroonDark },

  utProsim: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, backgroundColor: colors.maroonTint },
  utProsimText: { flex: 1, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12, lineHeight: 16, color: ui.text },

  bottomBar: { backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: ui.border, paddingHorizontal: 16, paddingVertical: 8 },
  bottomInner: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 8 },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 12 },
  bannerError: { backgroundColor: '#FDECEA' },
  bannerWarn: { backgroundColor: ui.warnBackground },
  bannerText: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, lineHeight: 16, color: ui.text },
  publishButton: { minHeight: 48, borderRadius: 12, backgroundColor: colors.maroonDark, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0px 4px 12px rgba(103, 2, 43, 0.25)' },
  publishButtonBusy: { opacity: 0.8 },
  publishText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: colors.white },

  successCard: { alignItems: 'center', paddingVertical: 24 },
  successTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 22, color: ui.text },
  successEvent: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 16, color: colors.maroon, textAlign: 'center' },
  mutedCenter: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 13, color: ui.textMuted, textAlign: 'center' },
  idText: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 10, color: ui.textMuted, textAlign: 'center' },
  primaryButton: { alignSelf: 'stretch', minHeight: 48, borderRadius: 12, backgroundColor: colors.maroonDark, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: colors.white },
  linkButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, color: ui.textMuted },
});
