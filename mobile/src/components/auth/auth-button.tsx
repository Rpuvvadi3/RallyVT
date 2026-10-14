import { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, type ViewStyle } from 'react-native';

import { ac, alpha, at, elevation, radius } from '@/constants/auth-theme';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

// 48px button. "primary" is filled maroon, "secondary" is the gray fill from the welcome screen
export function AuthButton({
  label,
  onPress,
  variant = 'primary',
  leadingIcon,
  trailingIcon = variant === 'primary' ? 'arrow-forward' : undefined,
  disabled,
  loading,
  loadingLabel,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  leadingIcon?: IconName;
  trailingIcon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  style?: ViewStyle;
}) {
  const inactive = disabled || loading;
  const textColor = disabled
    ? alpha(ac.foregroundMuted, 0.5)
    : variant === 'primary'
      ? ac.onPrimary
      : ac.foreground;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        variant === 'primary' ? styles.primary : styles.secondary,
        pressed && (variant === 'primary' ? styles.primaryPressed : styles.secondaryPressed),
        pressed && { transform: [{ scale: 0.99 }] },
        disabled && styles.disabled,
        style,
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        leadingIcon && <MaterialIcons name={leadingIcon} size={20} color={textColor} />
      )}
      <Text style={[styles.label, { color: textColor }]}>{loading && loadingLabel ? loadingLabel : label}</Text>
      {!loading && trailingIcon && (
        <MaterialIcons
          name={trailingIcon}
          size={18}
          color={variant === 'secondary' && !disabled ? ac.foregroundMuted : textColor}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    borderRadius: radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    ...elevation.sm,
  },
  primary: { backgroundColor: ac.primaryContainer },
  primaryPressed: { backgroundColor: ac.primary },
  secondary: { backgroundColor: ac.surfaceContainerHigh },
  secondaryPressed: { backgroundColor: ac.surfaceContainerHighest },
  disabled: { backgroundColor: ac.surfaceContainerHigh, shadowOpacity: 0, elevation: 0 },
  label: { ...at.labelLg },
});
