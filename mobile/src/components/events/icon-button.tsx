import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { rally, type } from '@/constants/event-theme';
import type { IconName } from '@/lib/events/format';

type IconButtonProps = {
  icon: IconName;
  label: string; // read by screen readers, and shown as a hover tooltip on web
  onPress: () => void;
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode; // extra overlay content, e.g. a badge dot
  tooltipBelow?: boolean;
};

// Icon-only button with an accessibility label and a web hover tooltip
export function IconButton({
  icon,
  label,
  onPress,
  size = 22,
  color = rally.onSurface,
  style,
  children,
  tooltipBelow = true,
}: IconButtonProps) {
  const [hovered, setHovered] = useState(false);
  const isWeb = Platform.OS === 'web';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onHoverIn={isWeb ? () => setHovered(true) : undefined}
      onHoverOut={isWeb ? () => setHovered(false) : undefined}
      style={[styles.btn, style]}>
      <MaterialIcons name={icon} size={size} color={color} />
      {children}
      {isWeb && hovered && (
        <View pointerEvents="none" style={[styles.tooltip, tooltipBelow ? { top: '100%' } : { bottom: '100%' }]}>
          <Text style={styles.tooltipText} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { alignItems: 'center', justifyContent: 'center' },
  tooltip: {
    position: 'absolute',
    marginVertical: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: rally.inverseSurface,
    zIndex: 100,
  },
  tooltipText: { ...type.labelSm, color: rally.inverseOnSurface },
});
