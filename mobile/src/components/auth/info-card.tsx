import { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { ac, alpha, at, radius } from '@/constants/auth-theme';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

// Gray card with an icon tile on the left and a title + description
export function InfoCard({
  icon,
  title,
  description,
  iconColor = ac.primaryContainer,
  iconBackground = alpha(ac.primaryContainer, 0.1),
  round,
  style,
}: {
  icon: IconName;
  title?: string;
  description: ReactNode;
  iconColor?: string;
  iconBackground?: string;
  round?: boolean;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.card, style]}>
      <View style={[styles.tile, { backgroundColor: iconBackground }, round && { borderRadius: 18 }]}>
        <MaterialIcons name={icon} size={20} color={iconColor} />
      </View>
      <View style={styles.text}>
        {title && <Text style={styles.title}>{title}</Text>}
        {typeof description === 'string' ? <Text style={styles.description}>{description}</Text> : description}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.xl,
    backgroundColor: ac.surfaceContainerLow,
  },
  tile: { width: 36, height: 36, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  title: { ...at.titleSm, color: ac.foreground },
  description: { ...at.bodySm, color: ac.foregroundMuted },
});
