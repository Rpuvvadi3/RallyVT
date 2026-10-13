import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/colors';

import { addDays, isSameDay, monthGrid } from './form';
import { RoundButton } from './parts';
import { ui } from './theme';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// A plain month grid (no date-picker package). Past days and days more than a year out are not selectable.
export function DateCalendar({ value, today, onSelect }: { value: Date; today: Date; onSelect: (date: Date) => void }) {
  const [view, setView] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));

  const firstMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastMonth = new Date(today.getFullYear(), today.getMonth() + 12, 1);
  const lastDay = addDays(today, 365);
  const weeks = monthGrid(view.getFullYear(), view.getMonth());

  return (
    <View style={styles.box}>
      <View style={styles.header}>
        <RoundButton
          icon="chevron-left"
          label="Previous month"
          disabled={view.getTime() <= firstMonth.getTime()}
          onPress={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
        />
        <Text style={styles.month} accessibilityRole="header" accessibilityLiveRegion="polite">
          {view.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </Text>
        <RoundButton
          icon="chevron-right"
          label="Next month"
          disabled={view.getTime() >= lastMonth.getTime()}
          onPress={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
        />
      </View>

      <View style={styles.week}>
        {WEEKDAYS.map((day, index) => (
          <Text key={index} style={styles.weekday}>
            {day}
          </Text>
        ))}
      </View>

      {weeks.map((week, row) => (
        <View key={row} style={styles.week}>
          {week.map((date, column) => {
            if (!date) return <View key={column} style={styles.cell} />;
            const disabled = date.getTime() < today.getTime() || date.getTime() > lastDay.getTime();
            const selected = isSameDay(date, value);
            const isToday = isSameDay(date, today);
            return (
              <Pressable
                key={column}
                accessibilityRole="button"
                accessibilityLabel={date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                onPress={() => onSelect(date)}
                style={styles.cell}>
                <View style={[styles.day, isToday && styles.today, selected && styles.selected]}>
                  <Text style={[styles.dayText, disabled && styles.dayDisabled, selected && styles.daySelected]}>{date.getDate()}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: ui.surfaceMuted, borderRadius: 12, padding: 8, gap: 4 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  month: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: ui.text },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, color: ui.textMuted, paddingVertical: 4 },
  cell: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1.5, borderColor: colors.maroon },
  selected: { backgroundColor: colors.maroon },
  dayText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, color: ui.text },
  dayDisabled: { color: '#B6BDC6' },
  daySelected: { color: colors.white, fontFamily: 'PlusJakartaSans_700Bold' },
});
