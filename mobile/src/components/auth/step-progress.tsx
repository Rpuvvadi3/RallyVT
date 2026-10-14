import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ac, at } from '@/constants/auth-theme';

// Sign up has 4 steps: 1 email, 2 code, 3 about you, 4 you're set up
export const SIGNUP_STEPS = 4;

// Segmented progress bar with the "Step N of 4" label underneath
export function StepProgress({ step, label, right }: { step: 1 | 2 | 3 | 4; label: string; right?: ReactNode }) {
  return (
    <View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={`Step ${step} of ${SIGNUP_STEPS}`}
        accessibilityValue={{ min: 1, max: SIGNUP_STEPS, now: step }}>
        {Array.from({ length: SIGNUP_STEPS }, (_, i) => i + 1).map((i) => (
          <View
            key={i}
            style={[styles.segment, { backgroundColor: i <= step ? ac.primaryContainer : ac.surfaceContainerHigh }]}
          />
        ))}
      </View>
      <View style={styles.row}>
        <Text style={styles.label}>
          Step {step} of {SIGNUP_STEPS}: {label}
        </Text>
        {right}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', gap: 6, paddingTop: 4 },
  segment: { flex: 1, height: 6, borderRadius: 3 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 8 },
  label: { ...at.labelSm, color: ac.primary, textTransform: 'uppercase', letterSpacing: 0.66, flexShrink: 1 },
});
