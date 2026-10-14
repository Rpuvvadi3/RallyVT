import { MaterialIcons } from '@expo/vector-icons';
import { Redirect, router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { AuthButton } from '@/components/auth/auth-button';
import { AuthScreen } from '@/components/auth/auth-screen';
import { StepProgress } from '@/components/auth/step-progress';
import { ac, alpha, at, elevation, radius } from '@/constants/auth-theme';
import { useSignup } from '@/lib/auth/signup-store';

// Sign up step 4: account created and set up. Goes straight into the app; more profile details can be
// added any time from the profile icon (Edit Profile).
export default function SuccessScreen() {
  const { user } = useSignup();
  if (!user) return <Redirect href="/auth" />;

  const fullName = `${user.firstName} ${user.lastName}`.trim();

  return (
    <AuthScreen
      footer={
        <View style={{ gap: 12 }}>
          <AuthButton label="Enter RallyVT" onPress={() => router.replace('/events')} />
          <View style={styles.chant}>
            <View style={[styles.dot, { width: 6, height: 6 }]} />
            <Text style={[at.labelMd, { color: ac.foregroundMuted }]}>Virginia Tech Hokies</Text>
            <Text style={[at.labelMd, { color: alpha(ac.foregroundMuted, 0.4) }]}>•</Text>
            <Text style={[at.labelMd, { color: ac.secondary, fontFamily: 'Inter_600SemiBold' }]}>Let&apos;s Go!</Text>
          </View>
        </View>
      }>
      <StepProgress step={4} label="You're Set Up" />
      <View style={styles.top}>
        {/* Check badge with little accents around it */}
        <View style={styles.badgeWrap}>
          <View style={styles.badgeOuter}>
            <View style={styles.badgeInner}>
              <View style={styles.badgeCore}>
                <MaterialIcons name="check-circle" size={44} color={ac.secondary} />
              </View>
            </View>
          </View>
          <View style={[styles.accent, { top: -12, right: -8, width: 24, height: 24, backgroundColor: ac.secondaryFixed }]}>
            <MaterialIcons name="auto-awesome" size={14} color={ac.secondary} />
          </View>
          <View style={[styles.accent, { bottom: -4, left: -8, width: 20, height: 20, backgroundColor: ac.primaryFixed }]}>
            <MaterialIcons name="star" size={12} color={ac.primary} />
          </View>
          <View style={[styles.dot, { position: 'absolute', top: 44, left: -16 }]} />
          <View style={[styles.dot, { position: 'absolute', top: 8, right: -20, backgroundColor: ac.primaryContainer }]} />
        </View>

        <Text style={styles.heading} accessibilityRole="header">
          You&apos;re in, {user.firstName}!
        </Text>
        <Text style={styles.body}>Your RallyVT account is verified and ready. Welcome home to campus life.</Text>
        <View style={styles.editHint}>
          <MaterialIcons name="person" size={16} color={ac.primary} />
          <Text style={styles.editHintText}>
            Want to add your major, bio, or interests? Tap your profile icon anytime to edit your profile.
          </Text>
        </View>

        <View style={styles.profileCard}>
          <View style={styles.profileLeft}>
            <View style={styles.initial}>
              <Text style={[at.headlineSm, { color: ac.onPrimary }]}>{user.firstName.charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text style={[at.titleSm, { color: ac.foreground }]} numberOfLines={1}>
                {fullName}
              </Text>
              <Text style={[at.labelSm, { color: ac.foregroundMuted }]} numberOfLines={1}>
                {user.email}
              </Text>
            </View>
          </View>
          <View style={styles.vtVerified}>
            <MaterialIcons name="verified" size={13} color={ac.onSecondary} />
            <Text style={[at.labelSm, { color: ac.onSecondary }]}>VT Verified</Text>
          </View>
        </View>
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', paddingTop: 16 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeWrap: { marginTop: 8, marginBottom: 16 },
  badgeOuter: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: ac.secondaryFixed,
    padding: 4,
    ...elevation.md,
  },
  badgeInner: { flex: 1, borderRadius: 44, backgroundColor: ac.surfaceBase, alignItems: 'center', justifyContent: 'center' },
  badgeCore: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: alpha(ac.secondaryFixed, 0.4),
    alignItems: 'center',
    justifyContent: 'center',
  },
  accent: { position: 'absolute', borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: ac.secondary },
  heading: { ...at.headlineLg, color: ac.primaryContainer, textAlign: 'center' },
  body: { ...at.bodyMd, color: ac.foregroundMuted, textAlign: 'center', marginTop: 8, maxWidth: 270 },
  profileCard: {
    width: '100%',
    maxWidth: 320,
    marginTop: 16,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: ac.surfaceSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    ...elevation.sm,
  },
  profileLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  initial: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: ac.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vtVerified: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: ac.secondary,
  },
  chant: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  editHint: {
    width: '100%',
    maxWidth: 320,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: alpha(ac.primaryFixed, 0.35),
  },
  editHintText: { ...at.labelMd, color: ac.foreground, flex: 1 },
});
