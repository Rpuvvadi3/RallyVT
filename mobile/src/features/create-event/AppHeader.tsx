import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/colors';

import { MAX_PAGE_WIDTH, ui } from './theme';

const LOGO = require('./assets/rally-logo.png');

// Top bar from the Stitch design: logo, "Rally VT" with the campus line, bell, avatar.
// The bell and avatar are decorative: notifications and profile photos belong to other features, so nothing here
// pretends to open them, and the avatar is a neutral placeholder rather than a real person's photo.
export function AppHeader() {
  return (
    <View style={styles.bar}>
      <View style={styles.inner}>
        <View style={styles.brand}>
          <Image source={LOGO} style={styles.logo} contentFit="contain" accessibilityLabel="Rally VT logo" />
          <View style={styles.brandText}>
            <Text style={styles.title} numberOfLines={1}>
              Rally VT
            </Text>
            <View style={styles.subtitleRow}>
              <MaterialIcons name="location-on" size={13} color={colors.orange} />
              <Text style={styles.subtitle} numberOfLines={1}>
                Blacksburg, VA / Campus
              </Text>
            </View>
          </View>
        </View>
        <View style={styles.actions} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={styles.bell}>
            <MaterialIcons name="notifications-none" size={24} color="#564245" />
          </View>
          <View style={styles.avatar}>
            <MaterialIcons name="person" size={20} color={colors.maroon} />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: 'rgba(249, 249, 255, 0.95)',
    borderBottomWidth: 1,
    borderBottomColor: ui.border,
    boxShadow: '0px 1px 8px rgba(0, 0, 0, 0.04)',
  },
  inner: {
    width: '100%',
    maxWidth: MAX_PAGE_WIDTH,
    alignSelf: 'center',
    height: 56,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 },
  logo: { width: 102, height: 32 },
  brandText: { flexShrink: 1, minWidth: 0 },
  title: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 16, lineHeight: 20, color: colors.maroonDark },
  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  subtitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, color: ui.textMuted, flexShrink: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  bell: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.maroonTint,
    borderWidth: 2,
    borderColor: 'rgba(103, 2, 43, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
