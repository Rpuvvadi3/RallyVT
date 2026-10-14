import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { AuthButton } from '@/components/auth/auth-button';
import { AuthScreen } from '@/components/auth/auth-screen';
import { LiveDot } from '@/components/events/live-dot';
import { ac, at, elevation, radius } from '@/constants/auth-theme';

const HERO_IMAGE = 'https://i.etsystatic.com/28657120/r/il/8badbb/5553707131/il_fullxfull.5553707131_sqy4.jpg';

// 1. Welcome: logo, campus hero card, and the sign up / log in buttons
export default function WelcomeScreen() {
  return (
    <AuthScreen
      footer={
        <View style={styles.actions}>
          <AuthButton
            label="Sign up with your VT email"
            leadingIcon="mail"
            trailingIcon={undefined}
            onPress={() => router.push('/auth/email')}
          />
          <AuthButton
            label="I already have an account"
            variant="secondary"
            trailingIcon="arrow-forward"
            onPress={() => router.push('/auth/login')}
            style={{ marginTop: 12 }}
          />
          <View style={styles.disclaimer}>
            <MaterialIcons name="lock" size={15} color={ac.hokieStone} />
            <Text style={styles.disclaimerText}>
              Only <Text style={styles.strong}>@vt.edu</Text> addresses can create an account.
            </Text>
          </View>
        </View>
      }>
      {/* Brand lockup */}
      <View style={styles.brand}>
        <View style={styles.logo}>
          <MaterialIcons name="shield" size={34} color={ac.primaryContainer} />
          <View style={styles.logoDot} />
        </View>
        <Text style={styles.wordmark} accessibilityRole="header">
          RallyVT
        </Text>
        <Text style={styles.tagline}>The campus hub for Virginia Tech Hokies</Text>
        <View style={styles.statusPill}>
          <LiveDot color={ac.secondary} />
          <Text style={styles.statusText}>Virginia Tech • Blacksburg, VA</Text>
        </View>
      </View>

      {/* Hero image */}
      <Image
        source={{ uri: HERO_IMAGE }}
        style={styles.hero}
        contentFit="cover"
        transition={200}
        accessibilityLabel="Virginia Tech campus"
      />
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  brand: { alignItems: 'center', paddingTop: 16 },
  logo: {
    width: 80,
    height: 80,
    borderRadius: radius.lg,
    backgroundColor: ac.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  logoDot: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: ac.secondary,
  },
  wordmark: { ...at.display, color: ac.primaryContainer, marginTop: 16 },
  tagline: { ...at.bodySm, color: ac.foregroundMuted, marginTop: 4, textAlign: 'center', maxWidth: 260 },
  statusPill: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: ac.surfaceContainer,
  },
  statusText: { ...at.labelSm, color: ac.onSurface },
  hero: {
    marginTop: 24,
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.lg,
    backgroundColor: ac.surfaceSubtle,
  },
  actions: { width: '100%' },
  disclaimer: { marginTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  disclaimerText: { ...at.bodySm, color: ac.foregroundMuted, textAlign: 'center', flexShrink: 1 },
  strong: { fontFamily: at.titleSm.fontFamily, color: ac.foreground },
});
