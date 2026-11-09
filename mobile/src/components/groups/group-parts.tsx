import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { fonts, rally, shadow, type } from '@/constants/event-theme';
import { TYPE_META, type Group, type GroupFailure, type GroupType } from '@/lib/groups/api';

// Back arrow target for the Groups screens: go back if there's history, otherwise to the Events home
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/events');
}

export function TypeChip({ type: t }: { type: GroupType }) {
  const meta = TYPE_META[t];
  return (
    <View style={styles.chip}>
      <MaterialIcons name={meta.icon} size={13} color={rally.secondary} />
      <Text style={styles.chipText}>{meta.label}</Text>
    </View>
  );
}

export function GroupCard({ group }: { group: Group }) {
  return (
    <Pressable
      style={styles.card}
      onPress={() => router.push({ pathname: '/groups/[id]', params: { id: group.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${group.name}, ${TYPE_META[group.type].label}, ${group.memberCount} members`}>
      <View style={styles.icon}>
        <MaterialIcons name={TYPE_META[group.type].icon} size={24} color={rally.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={styles.name} numberOfLines={1}>
          {group.name}
        </Text>
        {!!group.description && (
          <Text style={styles.desc} numberOfLines={2}>
            {group.description}
          </Text>
        )}
        <View style={styles.meta}>
          <TypeChip type={group.type} />
          <MaterialIcons name="people" size={14} color={rally.onSurfaceVariant} />
          <Text style={styles.count}>
            {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
          </Text>
          {group.isMember && (
            <View style={styles.joined}>
              <Text style={styles.joinedText}>{group.myRole === 'owner' ? 'Owner' : 'Joined'}</Text>
            </View>
          )}
        </View>
      </View>
      <MaterialIcons name="chevron-right" size={22} color={rally.onSurfaceVariant} />
    </Pressable>
  );
}

// Spinner / error with Retry / "not set up yet" notice. Renders nothing once loaded.
export function LoadBox({ loading, error, onRetry, label = 'Loading groups…' }: { loading: boolean; error: GroupFailure | null; onRetry: () => void; label?: string }) {
  if (loading) {
    return (
      <View style={styles.box}>
        <ActivityIndicator color={rally.primaryContainer} />
        <Text style={styles.boxText}>{label}</Text>
      </View>
    );
  }
  if (!error) return null;
  return (
    <View style={styles.box} accessibilityRole="alert">
      <MaterialIcons name={error.setup ? 'construction' : 'cloud-off'} size={32} color={rally.onSurfaceVariant} />
      <Text style={styles.boxText}>{error.message}</Text>
      {!error.setup && (
        <Pressable style={styles.retry} onPress={onRetry} accessibilityRole="button">
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      )}
    </View>
  );
}

export function EmptyBox({ icon, text, action }: { icon: keyof typeof MaterialIcons.glyphMap; text: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={styles.box}>
      <MaterialIcons name={icon} size={32} color={rally.onSurfaceVariant} />
      <Text style={styles.boxText}>{text}</Text>
      {action && (
        <Pressable style={styles.retry} onPress={action.onPress} accessibilityRole="button">
          <Text style={styles.retryText}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: rally.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: rally.cardBorder,
    ...shadow.sm,
  },
  icon: { width: 46, height: 46, borderRadius: 12, backgroundColor: rally.primaryFixed, alignItems: 'center', justifyContent: 'center' },
  name: { ...type.titleMd, color: rally.onSurface },
  desc: { ...type.bodyMd, color: rally.onSurfaceVariant },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  count: { ...type.labelMd, color: rally.onSurfaceVariant },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: rally.burntOrangeTint },
  chipText: { ...type.labelSm, color: rally.secondary },
  joined: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: rally.tertiaryFixed },
  joinedText: { fontFamily: fonts.bold, fontSize: 10, color: rally.onTertiaryFixed },
  box: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 48, paddingHorizontal: 24 },
  boxText: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  retry: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 10, backgroundColor: rally.primaryContainer },
  retryText: { ...type.labelMd, color: rally.white },
});
