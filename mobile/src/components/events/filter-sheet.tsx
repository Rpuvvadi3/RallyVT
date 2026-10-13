import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { GUTTER, rally, type } from '@/constants/event-theme';
import {
  DEFAULT_FILTERS,
  nextHalfHour,
  SIZE_OPTIONS,
  slotLabel,
  WALK_OPTIONS,
  type DayFilter,
  type EventFilters,
} from '@/lib/events/filters';
import type { IconName } from '@/lib/events/format';

import { Calendar } from './calendar';
import { Sheet } from './sheet';
import { TimePicker } from './time-picker';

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
              onPress={() => set({ day: 'date', date: draft.date })}
            />
          </View>
          {draft.day === 'date' && <Calendar value={draft.date} onChange={(key) => set({ date: key })} />}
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
          {draft.time != null && <TimePicker value={draft.time} onChange={(time) => set({ time })} />}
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
