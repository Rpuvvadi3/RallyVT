import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, rally, type } from '@/constants/event-theme';
import { useChats } from '@/lib/chat/chats-store';
import { useDms } from '@/lib/dms/dms-store';
import { useEvents } from '@/lib/events/events-store';
import { useHostActions } from '@/lib/events/host-actions';
import { isPast, type IconName } from '@/lib/events/format';

type Tab = 'events' | 'map' | 'mine' | 'messages';

const INACTIVE = '#8a8486';

// Bottom tab bar from the wireframes. The Messages badge counts unread direct and event chat messages.
// TODO: replace with the app-wide tab navigator once the home page ties everything together
export function BottomNav({ active }: { active: Tab }) {
  const insets = useSafeAreaInsets();
  const { events } = useEvents();
  const unreadTotal = useChats().unreadTotal + useDms().unreadTotal;
  const { openCreate } = useHostActions();
  // RSVPs plus invitations waiting for an answer
  const upcomingCount = events.filter(
    (e) => !isPast(e) && e.status === 'active' && (e.isGoing || (e.visibility === 'invite_only' && e.isInvited)),
  ).length;

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      <NavItem icon="calendar-today" label="Events" active={active === 'events'} onPress={() => router.replace('/events')} />
      <NavItem icon="map" label="Map" active={active === 'map'} onPress={() => router.replace('/events/map')} />
      <View style={styles.item}>
        <Pressable
          style={styles.create}
          accessibilityRole="button"
          accessibilityLabel="Create Event"
          onPress={openCreate}>
          <MaterialIcons name="add" size={26} color={rally.white} />
        </Pressable>
      </View>
      <NavItem
        icon="confirmation-number"
        label="My Events"
        active={active === 'mine'}
        badge={upcomingCount}
        onPress={() => router.replace('/events/mine')}
      />
      <NavItem
        icon="chat-bubble-outline"
        label="Messages"
        active={active === 'messages'}
        badge={unreadTotal}
        onPress={() => router.replace('/events/messages')}
      />
      {/* Groups (teams and clubs) live in their own section with a back arrow, so this opens on top instead of replacing */}
      <NavItem icon="groups" label="Groups" onPress={() => router.push('/groups')} />
    </View>
  );
}

function NavItem({
  icon,
  label,
  active = false,
  badge = 0,
  onPress,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  badge?: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={styles.item}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}>
      <View style={[styles.iconPill, active && styles.iconPillActive]}>
        <MaterialIcons name={icon} size={22} color={active ? rally.primary : INACTIVE} />
        {badge > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        )}
      </View>
      <Text style={[styles.label, active ? styles.labelActive : { color: INACTIVE }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    paddingHorizontal: 8,
    backgroundColor: rally.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: rally.surfaceContainerHigh,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52 },
  iconPill: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  iconPillActive: { backgroundColor: rally.primaryFixed },
  label: { ...type.labelSm, fontSize: 10, marginTop: 2 },
  labelActive: { color: rally.primary, fontFamily: fonts.extraBold },
  create: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: rally.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: rally.primaryContainer,
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: 6,
    minWidth: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: rally.secondary,
    alignItems: 'center',
  },
  badgeText: { ...type.labelSm, fontSize: 10, color: rally.white },
});
