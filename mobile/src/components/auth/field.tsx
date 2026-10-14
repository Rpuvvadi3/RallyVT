import { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';

import { ac, alpha, at, elevation, radius } from '@/constants/auth-theme';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

// Label above a field, with an optional "*" and something on the right (link, status)
export function FieldLabel({ label, required, right }: { label: string; required?: boolean; right?: ReactNode }) {
  return (
    <View style={styles.labelRow}>
      <Text style={styles.label}>
        {label}
        {required && <Text style={{ color: ac.primaryContainer }}> *</Text>}
      </Text>
      {right}
    </View>
  );
}

// Rounded input container. Brightens on focus, tints maroon on error
export function InputShell({
  focused,
  error,
  compact,
  muted,
  children,
  style,
}: {
  focused?: boolean;
  error?: boolean;
  compact?: boolean;
  muted?: boolean;
  children: ReactNode;
  style?: ViewStyle;
}) {
  const backgroundColor = error
    ? alpha(ac.primaryFixed, 0.25)
    : muted
      ? ac.surfaceContainer
      : focused
        ? ac.surfaceBase
        : compact
          ? ac.surfaceContainerLow
          : ac.surfaceSubtle;
  return (
    <View
      style={[
        styles.shell,
        { height: compact ? 44 : 48, backgroundColor },
        !muted && (focused ? elevation.md : elevation.sm),
        style,
      ]}>
      {children}
    </View>
  );
}

// "@vt.edu" block on the right side of an email input
export function DomainAffix({ error, inset }: { error?: boolean; inset?: boolean }) {
  return (
    <View
      style={[
        styles.affix,
        error && { backgroundColor: alpha(ac.primaryFixed, 0.6) },
        inset && styles.affixInset,
      ]}>
      <Text style={[inset ? at.labelSm : styles.affixText, error && { color: ac.primary }, inset && { color: ac.foregroundMuted }]}>
        @vt.edu
      </Text>
    </View>
  );
}

// Small line of help text under a field
export function FieldHint({ icon, iconColor = ac.foregroundMuted, text }: { icon?: IconName; iconColor?: string; text: string }) {
  return (
    <View style={styles.hint}>
      {icon && <MaterialIcons name={icon} size={15} color={iconColor} />}
      <Text style={styles.hintText}>{text}</Text>
    </View>
  );
}

// Text style for TextInputs inside an InputShell
export const inputText: TextStyle = {
  ...at.bodyMd,
  flex: 1,
  minWidth: 0, // let the text box shrink so icons / "@vt.edu" on the same row stay on screen
  height: '100%',
  paddingHorizontal: 10,
  color: ac.foreground,
  outlineWidth: 0,
};

const styles = StyleSheet.create({
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 8 },
  label: { ...at.labelMd, color: ac.foreground, fontFamily: at.labelLg.fontFamily },
  shell: { borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center', overflow: 'hidden', width: '100%' },
  affix: {
    alignSelf: 'stretch',
    flexShrink: 0, // "@vt.edu" never gets squeezed or pushed off the edge
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ac.surfaceContainer,
  },
  affixInset: { alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm, marginRight: 12 },
  affixText: { ...at.labelMd, fontFamily: at.labelLg.fontFamily, color: ac.foregroundMuted },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  hintText: { ...at.labelSm, color: ac.foregroundMuted, flexShrink: 1 },
});
