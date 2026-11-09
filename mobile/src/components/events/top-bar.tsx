import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import { useUnreadCount } from '@/lib/notifications/api';

import { IconButton } from './icon-button';

type TopBarProps = {
  title: string;
  showLocation?: boolean; // "Blacksburg • VT Campus" line above the title
  showBell?: boolean; // off on the Notifications screen itself
  onBack?: () => void;
};

// App header from the wireframes: wordmark, page title, notifications, profile
export function TopBar({ title, showLocation = true, showBell = true, onBack }: TopBarProps) {
  const insets = useSafeAreaInsets();
  const unread = useUnreadCount();

  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        <View style={styles.left}>
          {onBack && <IconButton icon="arrow-back" label="Go back" onPress={onBack} size={24} style={styles.iconBtn} />}
          <Text style={styles.wordmark} accessibilityRole="header">
            Rally<Text style={{ color: rally.secondary }}>VT</Text>
          </Text>
          <View style={styles.titleBox}>
            {showLocation && (
              <View style={styles.locationRow}>
                <MaterialIcons name="location-on" size={13} color={rally.secondary} />
                <Text style={styles.location} numberOfLines={1}>
                  Blacksburg • VT Campus
                </Text>
              </View>
            )}
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
          </View>
        </View>
        <View style={styles.right}>
          {showBell && (
            <IconButton
              icon={unread > 0 ? 'notifications' : 'notifications-none'}
              label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
              onPress={() => router.push('/events/notifications')}
              style={styles.iconBtn}>
              {unread > 0 && <View style={styles.badgeDot} />}
            </IconButton>
          )}
          <IconButton
            icon="person"
            label="Profile"
            onPress={() => router.push('/profile-setup')}
            size={18}
            color={rally.white}
            style={[styles.iconBtn, styles.profile]}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: rally.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: rally.surfaceContainerHigh,
    zIndex: 10,
  },
  row: {
    height: 60,
    paddingHorizontal: GUTTER,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  wordmark: { fontFamily: fonts.extraBold, fontSize: 20, color: rally.primaryContainer, letterSpacing: -0.5 },
  titleBox: { flex: 1, minWidth: 0 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  location: { ...type.labelSm, color: rally.onSurfaceVariant },
  title: { ...type.titleMd, color: rally.onSurface },
  iconBtn: { width: 40, height: 40 },
  badgeDot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: rally.secondary,
    borderWidth: 1.5,
    borderColor: rally.surface,
  },
  profile: { width: 32, height: 32, borderRadius: 16, backgroundColor: rally.primary, marginLeft: 4 },
});
