import { MaterialIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import { getNotifications } from '@/lib/friends/api';

import { IconButton } from './icon-button';

type TopBarProps = {
  title: string;
  showLocation?: boolean; // "Blacksburg • VT Campus" line above the title
  onBack?: () => void;
};

// App header from the wireframes: wordmark, page title, notifications, profile
export function TopBar({ title, showLocation = true, onBack }: TopBarProps) {
  const insets = useSafeAreaInsets();
  const [unread, setUnread] = useState(0);

  // Load the bell's unread count each time this page comes into view (no polling)
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getNotifications()
        .then((n) => {
          if (active) setUnread(n.unreadCount);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [])
  );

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
          <IconButton
            icon="notifications-none"
            label={unread > 0 ? `Notifications, ${unread} new` : 'Notifications'}
            onPress={() => router.push('/events/notifications')}
            style={styles.iconBtn}>
            {unread > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
              </View>
            )}
          </IconButton>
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
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.secondary,
    borderWidth: 1.5,
    borderColor: rally.surface,
  },
  badgeText: { fontFamily: fonts.bold, fontSize: 9, lineHeight: 11, color: rally.white },
  profile: { width: 32, height: 32, borderRadius: 16, backgroundColor: rally.primary, marginLeft: 4 },
});
