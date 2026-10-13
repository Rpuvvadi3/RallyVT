import { Pressable, StyleSheet, Text, View } from 'react-native';

import { rally, type } from '@/constants/event-theme';

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

// Hour / minute / AM-PM picker. value/onChange use 24h 'HH:MM'.
export function TimePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h24, minute] = value.split(':').map(Number);
  const pm = h24 >= 12;
  const hour12 = h24 % 12 || 12;

  function set(hour: number, min: number, isPm: boolean) {
    const h = (hour % 12) + (isPm ? 12 : 0);
    onChange(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
  }

  return (
    <View style={styles.box}>
      <Text style={styles.readout}>
        {hour12}:{String(minute).padStart(2, '0')} {pm ? 'PM' : 'AM'}
      </Text>
      <View style={styles.ampm}>
        {[false, true].map((isPm) => (
          <Pressable
            key={String(isPm)}
            onPress={() => set(hour12, minute, isPm)}
            style={[styles.ampmBtn, pm === isPm && styles.active]}
            accessibilityRole="button"
            accessibilityState={{ selected: pm === isPm }}>
            <Text style={[styles.cellText, pm === isPm && { color: rally.white }]}>{isPm ? 'PM' : 'AM'}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>Hour</Text>
      <View style={styles.grid}>
        {HOURS.map((h) => (
          <Pressable
            key={h}
            onPress={() => set(h, minute, pm)}
            style={[styles.cell, h === hour12 && styles.active]}
            accessibilityRole="button"
            accessibilityLabel={`${h} o'clock`}
            accessibilityState={{ selected: h === hour12 }}>
            <Text style={[styles.cellText, h === hour12 && { color: rally.white }]}>{h}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>Minute</Text>
      <View style={styles.grid}>
        {MINUTES.map((m) => (
          <Pressable
            key={m}
            onPress={() => set(hour12, m, pm)}
            style={[styles.cell, m === minute && styles.active]}
            accessibilityRole="button"
            accessibilityLabel={`${m} minutes`}
            accessibilityState={{ selected: m === minute }}>
            <Text style={[styles.cellText, m === minute && { color: rally.white }]}>:{String(m).padStart(2, '0')}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: rally.surfaceContainerLowest, borderRadius: 12, padding: 10, gap: 6 },
  readout: { ...type.headlineSm, color: rally.primary, textAlign: 'center' },
  ampm: { flexDirection: 'row', alignSelf: 'center', backgroundColor: rally.surfaceContainer, borderRadius: 999, padding: 3 },
  ampmBtn: { paddingHorizontal: 18, paddingVertical: 5, borderRadius: 999 },
  label: { ...type.labelSm, color: rally.onSurfaceVariant },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: {
    width: '14.8%',
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.surfaceContainer,
  },
  active: { backgroundColor: rally.primaryContainer },
  cellText: { ...type.labelMd, color: rally.onSurface },
});
