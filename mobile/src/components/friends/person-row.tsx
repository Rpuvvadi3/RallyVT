import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/events/avatar';
import { rally, type } from '@/constants/event-theme';
import type { IconName } from '@/lib/events/format';
import type { Person } from '@/lib/events/types';

// Opens someone's read-only profile page, where you can add or remove them as a friend
export function openPerson(id: string) {
  router.push({ pathname: '/events/person/[id]', params: { id } });
}

// What a PersonRow needs: the person, an optional line under the name, and an optional tap action
type PersonRowProps = {
  person: Person;
  subtitle?: string; // defaults to "Junior • Computer Science"
  colorIndex?: number;
  onPress?: () => void;
  children?: React.ReactNode; // buttons or tags shown on the right
};

// One person in a list: photo, name, a small line under the name, and optional buttons on the right
export function PersonRow({ person, subtitle, colorIndex = 0, onPress, children }: PersonRowProps) {
  const sub = subtitle ?? [person.year, person.major].filter(Boolean).join(' • ');
  return (
    <Pressable style={styles.row} onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}>
      <Avatar name={person.fullName} photoUrl={person.photoUrl} size={40} colorIndex={colorIndex} />
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {person.fullName}
        </Text>
        {sub !== '' && (
          <Text style={styles.sub} numberOfLines={1}>
            {sub}
          </Text>
        )}
      </View>
      {children}
    </Pressable>
  );
}

// Rounded button like Accept or Cancel; "filled" is maroon, "big" is the wide profile-page size, no onPress is a label
export function PillButton({
  label,
  onPress,
  filled = false,
  big = false,
  icon,
}: {
  label: string;
  onPress?: () => void;
  filled?: boolean;
  big?: boolean;
  icon?: IconName;
}) {
  return (
    <Pressable
      style={[styles.pill, big && styles.pillBig, filled && styles.pillFilled]}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}>
      {icon && <MaterialIcons name={icon} size={18} color={filled ? rally.white : rally.onSurface} />}
      <Text style={[big ? styles.pillTextBig : styles.pillText, filled && { color: rally.white }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  name: { ...type.titleMd, color: rally.onSurface },
  sub: { ...type.labelSm, color: rally.onSurfaceVariant },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: rally.surfaceContainer,
  },
  pillBig: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    paddingVertical: 0,
  },
  pillFilled: { backgroundColor: rally.primaryContainer },
  pillText: { ...type.labelMd, color: rally.onSurface },
  pillTextBig: { ...type.titleMd, color: rally.onSurface },
});
