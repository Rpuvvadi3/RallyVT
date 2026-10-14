import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { GUTTER, rally, type } from '@/constants/event-theme';
import {
  dateKey,
  DEFAULT_FILTERS,
  nextHalfHour,
  SIZE_OPTIONS,
  slotLabel,
  WALK_OPTIONS,
  type DayFilter,
  type EventFilters,
} from '@/lib/events/filters';
import type { IconName } from '@/lib/events/format';

import { Sheet } from './sheet';
import { Wheel } from './wheel-picker';

const DAY_OPTIONS: { value: DayFilter; label: string }[] = [
  { value: 'any', label: 'Any day' },
  { value: 'today', label: 'Today' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'week', label: 'This week' },
];

type FilterSheetProps = {
  visible: boolean;
  initial: EventFilters;
  onApply: (f: EventFilters) => void;
  onClose: () => void;
  countFor: (f: EventFilters) => number; // live result count for the apply button
  originLabel: string; // "you" or "the Drillfield"
  showHideLive?: boolean;
};

// Filter options for the Events list and the Campus Map
export function FilterSheet({ visible, initial, onApply, onClose, countFor, originLabel, showHideLive = true }: FilterSheetProps) {
  const [draft, setDraft] = useState(initial);
  const [lastInitial, setLastInitial] = useState(initial);
  // Start from the applied filters each time the sheet opens
  if (initial !== lastInitial) {
    setLastInitial(initial);
    setDraft(initial);
  }
  const set = (patch: Partial<EventFilters>) => setDraft((d) => ({ ...d, ...patch }));
  const count = countFor(draft);
  const pickedDate = draft.day === 'date' && draft.date
    ? new Date(`${draft.date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
    : null;

  return (
    <Sheet
      visible={visible}
      title="Filters"
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          <Pressable style={[styles.footerBtn, styles.resetBtn]} onPress={() => setDraft({ ...DEFAULT_FILTERS })}>
            <Text style={[styles.footerText, { color: rally.onSurface }]}>Reset</Text>
          </Pressable>
          <Pressable style={[styles.footerBtn, styles.applyBtn]} onPress={() => onApply(draft)}>
            <Text style={[styles.footerText, { color: rally.white }]}>
              Show {count} {count === 1 ? 'rally' : 'rallies'}
            </Text>
          </Pressable>
        </View>
      }>
      <ScrollView contentContainerStyle={styles.body}>
        <Section title="Day">
          <View style={styles.wrapRow}>
            {DAY_OPTIONS.map((o) => (
              <Chip key={o.value} label={o.label} active={draft.day === o.value} onPress={() => set({ day: o.value, date: null })} />
            ))}
            <Chip
              icon="calendar-month"
              label={pickedDate ?? 'Pick a date'}
              active={draft.day === 'date'}
              onPress={() => set({ day: 'date', date: draft.date ?? dateKey(new Date()) })}
            />
          </View>
          {draft.day === 'date' && <DateWheels value={draft.date ?? dateKey(new Date())} onChange={(key) => set({ date: key })} />}
        </Section>

        <Section title="Happening at" hint="Events going on at that time, even if they started earlier">
          <View style={styles.wrapRow}>
            <Chip label="Any time" active={draft.time == null} onPress={() => set({ time: null })} />
            <Chip
              icon="schedule"
              label={draft.time ? slotLabel(draft.time) : 'Pick a time'}
              active={draft.time != null}
              onPress={() => draft.time == null && set({ time: nextHalfHour() })}
            />
          </View>
          {draft.time != null && <TimeWheels value={draft.time} onChange={(time) => set({ time })} />}
        </Section>

        <Section title="Distance" hint={`Walking time from ${originLabel}`}>
          <View style={styles.wrapRow}>
            <Chip label="Any" active={draft.maxWalk == null} onPress={() => set({ maxWalk: null })} />
            {WALK_OPTIONS.map((m) => (
              <Chip key={m} label={`≤ ${m} min`} active={draft.maxWalk === m} onPress={() => set({ maxWalk: m })} />
            ))}
          </View>
        </Section>

        <Section title="Group size">
          <View style={styles.wrapRow}>
            {SIZE_OPTIONS.map((o) => (
              <Chip key={o.value} label={o.label} active={draft.size === o.value} onPress={() => set({ size: o.value })} />
            ))}
          </View>
        </Section>

        <ToggleRow label="Only rallies with open spots" value={draft.openSpots} onChange={(v) => set({ openSpots: v })} />
        {showHideLive && <ToggleRow label="Hide Happening Now" value={draft.hideLive} onChange={(v) => set({ hideLive: v })} />}
      </ScrollView>
    </Sheet>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

// Next 12 months for the month wheel, as 'YYYY-MM'
const MONTH_ITEMS = Array.from({ length: 12 }, (_, i) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + i);
  return { value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, label: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) };
});

// Days 1..last for that month (28/29 in February, 30 or 31 otherwise). Every month starts at 1 so a
// day stays on the same row when the month changes. Days already past this month are greyed out.
function daysIn(monthKey: string) {
  const [y, m] = monthKey.split('-').map(Number);
  const count = new Date(y, m, 0).getDate();
  const now = new Date();
  const firstOpen = y === now.getFullYear() && m === now.getMonth() + 1 ? now.getDate() : 1;
  return Array.from({ length: count }, (_, i) => {
    const day = i + 1;
    const weekday = new Date(y, m - 1, day).toLocaleDateString('en-US', { weekday: 'short' });
    return { value: day, label: `${weekday} ${day}`, disabled: day < firstOpen };
  });
}

// Month + day wheels side by side. value/onChange use 'YYYY-MM-DD'.
function DateWheels({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [y, m, d] = value.split('-').map(Number);
  const monthKey = `${y}-${pad(m)}`;
  const days = daysIn(monthKey);
  // Keep the day inside that month and not before today
  const clamp = (day: number, list: { value: number; disabled?: boolean }[]) => {
    const open = list.filter((x) => !x.disabled);
    return Math.min(Math.max(day, open[0].value), open[open.length - 1].value);
  };
  const day = clamp(d, days);
  // Switching to a shorter month moves e.g. the 31st to that month's last day
  const emit = (mk: string, dd: number) => onChange(`${mk}-${pad(clamp(dd, daysIn(mk)))}`);
  return (
    <View style={[styles.wheelBox, styles.timeRow]}>
      <Wheel inRow label="Month" items={MONTH_ITEMS} value={monthKey} onChange={(mk) => emit(mk, day)} />
      <Wheel inRow label="Day" items={days} value={day} onChange={(dd) => emit(monthKey, dd)} />
    </View>
  );
}
const HOUR_ITEMS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
const MINUTE_ITEMS = Array.from({ length: 12 }, (_, i) => ({ value: i * 5, label: String(i * 5).padStart(2, '0') }));
const PERIOD_ITEMS = [
  { value: 'AM', label: 'AM' },
  { value: 'PM', label: 'PM' },
];

// Hour / minute / AM-PM wheels side by side. value/onChange use 24h 'HH:MM'.
function TimeWheels({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h24, minute] = value.split(':').map(Number);
  const period = h24 >= 12 ? 'PM' : 'AM';
  const hour12 = h24 % 12 || 12;
  const emit = (hour: number, min: number, p: string) =>
    onChange(`${pad((hour % 12) + (p === 'PM' ? 12 : 0))}:${pad(min)}`);
  return (
    <View style={[styles.wheelBox, styles.timeRow]}>
      <Wheel inRow label="Hour" items={HOUR_ITEMS} value={hour12} onChange={(h) => emit(h, minute - (minute % 5), period)} />
      <Text style={styles.colon}>:</Text>
      <Wheel inRow label="Minute" items={MINUTE_ITEMS} value={minute - (minute % 5)} onChange={(m) => emit(hour12, m, period)} />
      <Wheel inRow label="AM or PM" items={PERIOD_ITEMS} value={period} onChange={(p) => emit(hour12, minute - (minute % 5), p)} />
    </View>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View>
        <Text style={styles.sectionTitle}>{title}</Text>
        {hint && <Text style={styles.hint}>{hint}</Text>}
      </View>
      {children}
    </View>
  );
}

function Chip({ label, icon, active, onPress }: { label: string; icon?: IconName; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}>
      {icon && <MaterialIcons name={icon} size={14} color={active ? rally.white : rally.primary} />}
      <Text style={[styles.chipText, active && { color: rally.white }]}>{label}</Text>
    </Pressable>
  );
}

function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.toggleRow}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: rally.secondary, false: rally.surfaceContainerHighest }}
        thumbColor={rally.white}
        accessibilityLabel={label}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: GUTTER, paddingBottom: 12, gap: 14 },
  section: { gap: 8 },
  sectionTitle: { ...type.titleMd, color: rally.onSurface },
  hint: { ...type.labelSm, color: rally.onSurfaceVariant },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: rally.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: rally.surfaceContainerHighest,
  },
  chipActive: { backgroundColor: rally.primaryContainer, borderColor: rally.primaryContainer },
  chipText: { ...type.labelMd, color: rally.onSurface },
  wheelBox: { backgroundColor: rally.surfaceContainerLowest, borderRadius: 12, paddingHorizontal: 8 },
  timeRow: { flexDirection: 'row', alignItems: 'center' },
  colon: { ...type.headlineSm, color: rally.primary },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  toggleLabel: { ...type.bodyMd, color: rally.onSurface, flex: 1 },
  footer: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: GUTTER,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: rally.surfaceContainerHighest,
  },
  footerBtn: { height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  resetBtn: { paddingHorizontal: 20, backgroundColor: rally.surfaceContainer },
  applyBtn: { flex: 1, backgroundColor: rally.primaryContainer },
  footerText: { ...type.titleMd },
});
