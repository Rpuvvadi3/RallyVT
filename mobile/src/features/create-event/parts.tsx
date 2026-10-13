// Small shared building blocks for the Event Creation screen.
import { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/colors';

import { shadow, ui } from './theme';

export type IconName = ComponentProps<typeof MaterialIcons>['name'];

export function Star() {
  return <Text style={styles.star}> *</Text>;
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function CardTitle({
  icon,
  color,
  children,
  right,
  required,
}: {
  icon: IconName;
  color: string;
  children: string;
  right?: ReactNode;
  required?: boolean;
}) {
  return (
    <View style={styles.rowBetween}>
      <View style={styles.iconLabel}>
        <MaterialIcons name={icon} size={18} color={color} />
        <Text style={styles.cardTitle}>
          {children}
          {required ? <Star /> : null}
        </Text>
      </View>
      {right}
    </View>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <Text style={styles.errorText} accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

export function Chip({ label, selected, onPress, icon }: { label: string; selected: boolean; onPress: () => void; icon?: IconName }) {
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

export function RoundButton({
  icon,
  label,
  onPress,
  disabled,
  size = 36,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  size?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={[styles.roundButton, { width: size, height: size }, disabled && styles.disabled]}>
      <MaterialIcons name={icon} size={18} color={ui.text} />
    </Pressable>
  );
}

export const partStyles = StyleSheet.create({
  flex: { flex: 1 },
  shrinkable: { minWidth: 0 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  disabled: { opacity: 0.4 },
  noteText: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12, lineHeight: 16, color: ui.textMuted },
  noteStrong: { fontFamily: 'PlusJakartaSans_700Bold', color: ui.text },
  smallLabel: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11, color: ui.textMuted },
  sectionLabel: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.textMuted },
  iconLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});

const styles = StyleSheet.create({
  star: { color: colors.red },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 12, gap: 12, borderWidth: 1, borderColor: ui.border, boxShadow: shadow },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  iconLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: ui.text },
  errorText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: colors.red },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: ui.surfaceSubtle },
  chipSelected: { backgroundColor: colors.maroon },
  chipText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.textMuted },
  chipTextSelected: { color: colors.white, fontFamily: 'PlusJakartaSans_700Bold' },
  roundButton: { borderRadius: 10, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', boxShadow: shadow },
  disabled: { opacity: 0.4 },
});
