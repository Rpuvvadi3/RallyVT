import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors } from '@/constants/colors';

import { DateCalendar } from './DateCalendar';
import { formatTime } from './form';
import { RoundButton, partStyles } from './parts';
import {
  DEFAULT_COUNTS,
  EVENT_TIMEZONE_DEFAULT,
  MONTH_SHORT,
  RECURRENCE_HORIZON_DAYS,
  RECURRENCE_MAX_OCCURRENCES,
  RECURRENCE_MIN_OCCURRENCES,
  WEEKDAY_LONG,
  WEEKDAY_SHORT,
  addCivilDays,
  defaultRule,
  describeRule,
  deviceTimeZone,
  expandOccurrences,
  formatIsoDate,
  parseIsoDate,
  timeZoneLabel,
  validateRecurrence,
  weekdayOf,
  type Civil,
  type Occurrence,
  type RecurrenceFrequency,
  type RecurrenceRule,
  type RecurrenceStart,
} from './recurrence';
import { ui } from './theme';

const FREQUENCY_CHOICES: { key: RecurrenceFrequency | null; label: string }[] = [
  { key: null, label: 'Does not repeat' },
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
];
const PREVIEW_ROWS = 5;

interface Props {
  date: Date; // the first date (the calendar day picked above)
  startMin: number;
  endMin: number;
  rule: RecurrenceRule | null;
  onChange: (rule: RecurrenceRule | null) => void;
  today: Date;
  now: Date;
  disabledReason?: string; // when set, repeating is shown but switched off
}

const civilOf = (d: Date): Civil => ({ year: d.getFullYear(), month: d.getMonth(), day: d.getDate() });

function dateLabel(c: Civil, withYear: boolean): string {
  return `${WEEKDAY_SHORT[weekdayOf(c)]}, ${MONTH_SHORT[c.month]} ${c.day}${withYear ? `, ${c.year}` : ''}`;
}

function occurrenceTimes(o: Occurrence): string {
  const next = o.endDate.day !== o.date.day || o.endDate.month !== o.date.month ? ' (next day)' : '';
  return `${formatTime(o.startMin)} – ${formatTime(o.endMin)}${next}`;
}

// "Repeat" settings for Create Event: how often, which weekdays, when it ends, the timezone, and a preview of the dates.
// It plans and previews the dates (recurrence.ts); the server creates the same dates when the event is published.
export function RecurrenceSettings({ date, startMin, endMin, rule, onChange, today, now, disabledReason }: Props) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [countDraft, setCountDraft] = useState<string | null>(null); // what is being typed in the count box (null = not typing)

  const disabled = !!disabledReason;
  const first: RecurrenceStart = { ...civilOf(date), startMin, endMin };
  const expansion = rule ? expandOccurrences(first, rule, now) : null;
  const problem = rule ? validateRecurrence(first, rule, now) : null;
  const deviceZone = deviceTimeZone();

  function chooseFrequency(key: RecurrenceFrequency | null) {
    if (disabled) return;
    setCalendarOpen(false);
    setShowAll(false);
    if (key === null) return onChange(null);
    if (rule?.frequency === key) return;
    const base = defaultRule(key, first, rule?.timezone ?? EVENT_TIMEZONE_DEFAULT);
    // keep how it ends if the host already chose that; a new count starts at that frequency's usual length
    onChange({ ...base, end: rule && !(rule.end.kind === 'count') ? rule.end : base.end });
  }

  function toggleWeekday(day: number) {
    if (!rule || disabled) return;
    const has = rule.weekdays.includes(day);
    onChange({ ...rule, weekdays: (has ? rule.weekdays.filter((d) => d !== day) : [...rule.weekdays, day]).sort((a, b) => a - b) });
  }

  function chooseEnd(kind: 'count' | 'until') {
    if (!rule || disabled || rule.end.kind === kind) return;
    setCalendarOpen(false);
    if (kind === 'count') return onChange({ ...rule, end: { kind: 'count', count: DEFAULT_COUNTS[rule.frequency] } });
    const last = expansion?.occurrences[expansion.occurrences.length - 1]?.date ?? addCivilDays(first, 56);
    onChange({ ...rule, end: { kind: 'until', until: formatIsoDate(last) } });
  }

  function setCount(count: number) {
    if (!rule) return;
    onChange({ ...rule, end: { kind: 'count', count: Math.min(RECURRENCE_MAX_OCCURRENCES, Math.max(RECURRENCE_MIN_OCCURRENCES, count)) } });
  }

  const count = rule?.end.kind === 'count' ? rule.end.count : 0;
  const until = rule?.end.kind === 'until' ? parseIsoDate(rule.end.until) : null;
  const occurrences = expansion?.occurrences ?? [];
  const lastDate = occurrences[occurrences.length - 1]?.date;
  const year = now.getFullYear();
  const showYear = (c: Civil) => c.year !== year;
  const visible = showAll ? occurrences : occurrences.slice(0, PREVIEW_ROWS);
  const adjusted = occurrences.filter((o) => o.adjusted);
  const startDay = first.day;

  return (
    <View style={styles.box}>
      <View style={partStyles.iconLabel}>
        <MaterialIcons name="repeat" size={16} color={colors.maroon} />
        <Text style={partStyles.sectionLabel}>Repeat</Text>
      </View>

      <View style={[partStyles.wrapRow, disabled && partStyles.disabled]}>
        {FREQUENCY_CHOICES.map((choice) => {
          const selected = (rule?.frequency ?? null) === choice.key;
          return (
            <Pressable
              key={choice.label}
              accessibilityRole="button"
              accessibilityLabel={choice.key === null ? 'Does not repeat' : `Repeat ${choice.label.toLowerCase()}`}
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              onPress={() => chooseFrequency(choice.key)}
              style={[styles.chip, selected && styles.chipSelected]}>
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{choice.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {disabled && (
        <View style={styles.note}>
          <MaterialIcons name="info-outline" size={16} color={colors.orange} />
          <Text style={styles.noteText}>{disabledReason}</Text>
        </View>
      )}

      {rule && !disabled && (
        <>
          {rule.frequency === 'weekly' && (
            <View style={styles.block}>
              <Text style={partStyles.smallLabel}>Repeat on</Text>
              <View style={styles.weekdayRow}>
                {WEEKDAY_SHORT.map((short, day) => {
                  const selected = rule.weekdays.includes(day);
                  return (
                    <Pressable
                      key={short}
                      accessibilityRole="button"
                      accessibilityLabel={WEEKDAY_LONG[day]}
                      accessibilityState={{ selected }}
                      onPress={() => toggleWeekday(day)}
                      style={[styles.weekday, selected && styles.weekdaySelected]}>
                      <Text style={[styles.weekdayText, selected && styles.weekdayTextSelected]}>{short[0]}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          <View style={styles.block}>
            <Text style={partStyles.smallLabel}>Ends</Text>
            <View style={partStyles.wrapRow}>
              {([
                ['count', 'After a number of dates'],
                ['until', 'On a date'],
              ] as const).map(([kind, label]) => {
                const selected = rule.end.kind === kind;
                return (
                  <Pressable key={kind} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => chooseEnd(kind)} style={[styles.chip, selected && styles.chipSelected]}>
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {rule.end.kind === 'count' ? (
              <View style={styles.countRow}>
                <RoundButton icon="remove" label="One fewer date" disabled={count <= RECURRENCE_MIN_OCCURRENCES} onPress={() => setCount(count - 1)} />
                <TextInput
                  style={styles.countInput}
                  accessibilityLabel={`Number of dates, between ${RECURRENCE_MIN_OCCURRENCES} and ${RECURRENCE_MAX_OCCURRENCES}`}
                  keyboardType="number-pad"
                  maxLength={2}
                  value={countDraft ?? String(count)}
                  onFocus={() => setCountDraft(String(count))}
                  onChangeText={(text) => {
                    const digits = text.replace(/\D/g, '');
                    setCountDraft(digits);
                    const n = parseInt(digits, 10);
                    if (n >= RECURRENCE_MIN_OCCURRENCES && n <= RECURRENCE_MAX_OCCURRENCES) setCount(n);
                  }}
                  onBlur={() => {
                    const n = parseInt(countDraft ?? '', 10);
                    if (countDraft !== null && !Number.isNaN(n)) setCount(n); // too small or large: moved to the nearest allowed number
                    setCountDraft(null);
                  }}
                />
                <RoundButton icon="add" label="One more date" disabled={count >= RECURRENCE_MAX_OCCURRENCES} onPress={() => setCount(count + 1)} />
                <Text style={partStyles.noteText}>dates (up to {RECURRENCE_MAX_OCCURRENCES})</Text>
              </View>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={until ? `Ends ${dateLabel(until, true)}. Change the end date` : 'Pick the end date'}
                  accessibilityState={{ expanded: calendarOpen }}
                  onPress={() => setCalendarOpen((open) => !open)}
                  style={styles.dateButton}>
                  <MaterialIcons name="event" size={16} color={ui.textMuted} />
                  <Text style={styles.dateButtonText}>{until ? dateLabel(until, showYear(until)) : 'Pick a date'}</Text>
                  <MaterialIcons name={calendarOpen ? 'expand-less' : 'expand-more'} size={18} color={colors.maroon} />
                </Pressable>
                {calendarOpen && (
                  <DateCalendar
                    value={until ? new Date(until.year, until.month, until.day) : date}
                    today={today}
                    onSelect={(picked) => {
                      onChange({ ...rule, end: { kind: 'until', until: formatIsoDate(civilOf(picked)) } });
                      setCalendarOpen(false);
                    }}
                  />
                )}
              </>
            )}
          </View>

          <View style={styles.block}>
            <View style={styles.zoneRow}>
              <MaterialIcons name="public" size={16} color={ui.textMuted} />
              <Text style={[partStyles.noteText, partStyles.flex]}>
                Event timezone: <Text style={partStyles.noteStrong}>{timeZoneLabel(rule.timezone)}</Text>. The dates and times above are in this timezone.
              </Text>
            </View>
            {deviceZone !== EVENT_TIMEZONE_DEFAULT && (
              <View style={partStyles.wrapRow}>
                {([
                  [EVENT_TIMEZONE_DEFAULT, 'Virginia Tech time'],
                  [deviceZone, `This device (${deviceZone.replace(/_/g, ' ')})`],
                ] as const).map(([zone, label]) => {
                  const selected = rule.timezone === zone;
                  return (
                    <Pressable key={zone} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onChange({ ...rule, timezone: zone })} style={[styles.chip, selected && styles.chipSelected]}>
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>

          {problem ? (
            <View style={[styles.note, styles.noteError]} accessibilityLiveRegion="polite">
              <MaterialIcons name="error-outline" size={16} color={colors.red} />
              <Text style={styles.noteText}>{problem}</Text>
            </View>
          ) : (
            <View style={styles.preview} accessibilityLiveRegion="polite">
              <View style={styles.previewHeader}>
                <Text style={styles.previewTitle}>Upcoming dates</Text>
                <Text style={partStyles.noteText}>
                  {describeRule(rule, first)} · {occurrences.length} {occurrences.length === 1 ? 'date' : 'dates'}
                </Text>
              </View>
              {visible.map((o) => (
                <View key={o.index} style={styles.previewRow}>
                  <Text style={styles.previewIndex}>{o.index + 1}</Text>
                  <Text style={styles.previewDate}>{dateLabel(o.date, showYear(o.date))}</Text>
                  <Text style={[partStyles.noteText, partStyles.flex]} numberOfLines={1}>
                    {occurrenceTimes(o)}
                    {o.adjusted ? '  (time adjusted)' : ''}
                  </Text>
                </View>
              ))}
              {occurrences.length > PREVIEW_ROWS && (
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAll }} onPress={() => setShowAll((value) => !value)} style={styles.moreButton}>
                  <Text style={styles.moreText}>{showAll ? 'Show fewer dates' : `Show all ${occurrences.length} dates`}</Text>
                  <MaterialIcons name={showAll ? 'expand-less' : 'expand-more'} size={18} color={colors.maroon} />
                </Pressable>
              )}

              {expansion?.stoppedBy === 'horizon' && lastDate && (
                <Text style={styles.footnote}>
                  Only dates in the next {RECURRENCE_HORIZON_DAYS} days can be scheduled, so this repeat stops on {dateLabel(lastDate, showYear(lastDate))}.
                </Text>
              )}
              {expansion?.stoppedBy === 'max' && lastDate && (
                <Text style={styles.footnote}>
                  A repeat can have at most {RECURRENCE_MAX_OCCURRENCES} dates, so it stops on {dateLabel(lastDate, showYear(lastDate))}.
                </Text>
              )}
              {occurrences[0] && (occurrences[0].date.day !== first.day || occurrences[0].date.month !== first.month || occurrences[0].date.year !== first.year) && (
                <Text style={styles.footnote}>
                  The first date is {dateLabel(occurrences[0].date, showYear(occurrences[0].date))}: the first selected day on or after {dateLabel(first, showYear(first))}.
                </Text>
              )}
              {rule.frequency === 'monthly' && startDay > 28 && (
                <Text style={styles.footnote}>In months with fewer than {startDay} days, the event is on the last day of the month.</Text>
              )}
              {expansion?.crossesDst && (
                <Text style={styles.footnote}>Clocks change during this repeat. The event stays at {formatTime(startMin)} local time on every date.</Text>
              )}
              {adjusted.length > 0 && (
                <Text style={styles.footnote}>
                  {formatTime(startMin)} doesn&apos;t exist on {adjusted.map((o) => dateLabel(o.date, false)).join(', ')} (clocks jump forward), so the event starts at the first valid time after it.
                </Text>
              )}
            </View>
          )}

          {!problem && (
            <View style={styles.note}>
              <MaterialIcons name="info-outline" size={16} color={colors.maroon} />
              <Text style={styles.noteText}>
                Publishing creates a separate event for every date above. Each has its own sign-ups, capacity and waitlist, and you can edit or cancel one date at a time.
              </Text>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 10 },
  block: { gap: 6 },
  chip: { minHeight: 36, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: ui.surfaceSubtle },
  chipSelected: { backgroundColor: colors.maroon },
  chipText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.text },
  chipTextSelected: { color: colors.white, fontFamily: 'PlusJakartaSans_700Bold' },
  weekdayRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  weekday: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: ui.surfaceSubtle },
  weekdaySelected: { backgroundColor: colors.maroon },
  weekdayText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: ui.text },
  weekdayTextSelected: { color: colors.white },
  countRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  countInput: { width: 52, minHeight: 40, borderRadius: 10, textAlign: 'center', backgroundColor: ui.surfaceMuted, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: ui.text },
  dateButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 12, alignSelf: 'flex-start', backgroundColor: ui.surfaceMuted },
  dateButtonText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 13, color: ui.text },
  zoneRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 12, backgroundColor: ui.surfaceLow },
  noteWarn: { backgroundColor: ui.warnBackground },
  noteError: { backgroundColor: ui.errorBackground },
  noteText: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11, lineHeight: 15, color: ui.text },
  preview: { gap: 6, padding: 10, borderRadius: 12, backgroundColor: ui.surfaceMuted },
  previewHeader: { gap: 2 },
  previewTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 13, color: ui.text },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 26 },
  previewIndex: { width: 22, textAlign: 'right', fontFamily: 'PlusJakartaSans_700Bold', fontSize: 11, color: ui.textMuted },
  previewDate: { minWidth: 96, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroonDark },
  moreButton: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 32, alignSelf: 'flex-start' },
  moreText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroon },
  footnote: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 11, lineHeight: 15, color: ui.textMuted },
});
