import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { rally, type } from '@/constants/event-theme';
import { dateKey } from '@/lib/events/filters';

import { IconButton } from './icon-button';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// Month calendar for picking a day (today or later). value/onChange use 'YYYY-MM-DD'.
export function Calendar({ value, onChange }: { value: string | null; onChange: (key: string) => void }) {
  const today = new Date();
  const todayKey = dateKey(today);
  const start = value ? new Date(`${value}T00:00:00`) : today;
  const [month, setMonth] = useState({ y: start.getFullYear(), m: start.getMonth() });

  const first = new Date(month.y, month.m, 1);
  const daysInMonth = new Date(month.y, month.m + 1, 0).getDate();
  const cells: (Date | null)[] = [
    ...Array.from({ length: first.getDay() }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(month.y, month.m, i + 1)),
  ];
  const isCurrentMonth = month.y === today.getFullYear() && month.m === today.getMonth();

  function shift(delta: number) {
    const d = new Date(month.y, month.m + delta, 1);
    setMonth({ y: d.getFullYear(), m: d.getMonth() });
  }

  return (
    <View style={styles.box}>
      <View style={styles.header}>
        <IconButton
          icon="chevron-left"
          label="Previous month"
          onPress={() => !isCurrentMonth && shift(-1)}
          color={isCurrentMonth ? rally.surfaceDim : rally.primary}
          style={styles.navBtn}
        />
        <Text style={styles.monthLabel}>
          {first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </Text>
        <IconButton icon="chevron-right" label="Next month" onPress={() => shift(1)} color={rally.primary} style={styles.navBtn} />
      </View>
      <View style={styles.grid}>
        {WEEKDAYS.map((w, i) => (
          <Text key={i} style={[styles.cell, styles.weekday]}>
            {w}
          </Text>
        ))}
        {cells.map((d, i) => {
          if (!d) return <View key={`blank-${i}`} style={styles.cell} />;
          const key = dateKey(d);
          const past = key < todayKey;
          const selected = key === value;
          return (
            <Pressable
              key={key}
              disabled={past}
              onPress={() => onChange(key)}
              style={styles.cell}
              accessibilityRole="button"
              accessibilityLabel={d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
              accessibilityState={{ selected, disabled: past }}>
              <View style={[styles.day, selected && styles.daySelected, key === todayKey && !selected && styles.dayToday]}>
                <Text style={[styles.dayText, past && { color: rally.surfaceDim }, selected && { color: rally.white }]}>
                  {d.getDate()}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: rally.surfaceContainerLowest, borderRadius: 12, padding: 8 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navBtn: { width: 36, height: 36 },
  monthLabel: { ...type.titleMd, color: rally.onSurface },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 36, alignItems: 'center', justifyContent: 'center' },
  weekday: { ...type.labelSm, color: rally.onSurfaceVariant, textAlign: 'center', lineHeight: 36 },
  day: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  daySelected: { backgroundColor: rally.primaryContainer },
  dayToday: { borderWidth: 1.5, borderColor: rally.primaryContainer },
  dayText: { ...type.labelMd, color: rally.onSurface },
});
