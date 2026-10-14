import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AuthButton } from '@/components/auth/auth-button';
import { AuthScreen } from '@/components/auth/auth-screen';
import { DomainAffix, FieldHint, FieldLabel, inputText, InputShell } from '@/components/auth/field';
import { ac, alpha, at, elevation, radius } from '@/constants/auth-theme';
import { AuthError, logIn, toPid } from '@/lib/auth/auth-api';

const REMEMBER_KEY = 'rallyvt.rememberedPid';
// SecureStore has no web implementation
const canRemember = Platform.OS !== 'web';

// Log in with VT PID/email + password
export default function LoginScreen() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [focused, setFocused] = useState<'id' | 'password' | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Prefill the PID saved on the last log in
  useEffect(() => {
    if (!canRemember) return;
    SecureStore.getItemAsync(REMEMBER_KEY)
      .then((pid) => pid && setIdentifier((current) => current || pid))
      .catch(() => {});
  }, []);

  async function submit() {
    if (!identifier.trim() || !password) return;
    setLoading(true);
    setError('');
    try {
      await logIn(identifier, password);
      if (canRemember) {
        if (remember) await SecureStore.setItemAsync(REMEMBER_KEY, toPid(identifier));
        else await SecureStore.deleteItemAsync(REMEMBER_KEY);
      }
      router.replace('/events');
    } catch (e) {
      setError(e instanceof AuthError ? e.message : 'Could not log in. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  // TODO: forgot password, biometrics, and VT SSO need server support
  function comingSoon(feature: string) {
    Alert.alert(feature, 'This is not available yet.');
  }

  return (
    <AuthScreen title="Log In">
      {/* Welcome banner */}
      <View style={styles.banner}>
        <View style={styles.bannerCircle} />
        <View style={styles.bannerRow}>
          <View style={{ flex: 1, maxWidth: 240 }}>
            <View style={styles.portalTag}>
              <MaterialIcons name="verified" size={13} color={ac.secondary} />
              <Text style={styles.portalText}>Official VT Portal</Text>
            </View>
            <Text style={styles.bannerTitle} accessibilityRole="header">
              Log in to RallyVT
            </Text>
            <Text style={styles.bannerBody}>Enter your Virginia Tech credentials to access your campus hub.</Text>
          </View>
          <View style={styles.vtTile}>
            <Text style={[at.headlineSm, { color: ac.primary, fontFamily: 'Inter_700Bold' }]}>VT</Text>
          </View>
        </View>
      </View>

      {/* Form */}
      <View style={{ gap: 12 }}>
        <View>
          <FieldLabel label="Virginia Tech Email or PID" required />
          <InputShell focused={focused === 'id'}>
            <MaterialIcons name="alternate-email" size={20} color={ac.foregroundMuted} style={{ marginLeft: 14 }} />
            <TextInput
              value={identifier}
              onChangeText={(v) => {
                setIdentifier(v);
                setError('');
              }}
              onFocus={() => setFocused('id')}
              onBlur={() => setFocused(null)}
              placeholder="hokiebird"
              placeholderTextColor={ac.foregroundMuted}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
              accessibilityLabel="Virginia Tech email or PID"
              style={inputText}
            />
            {!identifier.includes('@') && <DomainAffix inset />}
          </InputShell>
          <FieldHint text="Use your student PID or full Hokies email address." />
        </View>

        <View style={{ paddingTop: 4 }}>
          <FieldLabel
            label="Password"
            required
            right={
              <Text style={styles.forgot} accessibilityRole="button" onPress={() => comingSoon('Forgot password')}>
                Forgot password?
              </Text>
            }
          />
          <InputShell focused={focused === 'password'}>
            <MaterialIcons name="lock" size={20} color={ac.foregroundMuted} style={{ marginLeft: 14 }} />
            <TextInput
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setError('');
              }}
              onFocus={() => setFocused('password')}
              onBlur={() => setFocused(null)}
              onSubmitEditing={submit}
              placeholder="••••••••••••"
              placeholderTextColor={ac.foregroundMuted}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              accessibilityLabel="Password"
              style={inputText}
            />
            <Pressable
              onPress={() => setShowPassword((s) => !s)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              style={styles.eye}>
              <MaterialIcons name={showPassword ? 'visibility-off' : 'visibility'} size={20} color={ac.foregroundMuted} />
            </Pressable>
          </InputShell>
        </View>

        <View style={styles.optionsRow}>
          <Pressable
            onPress={() => setRemember((r) => !r)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: remember }}
            style={styles.remember}>
            <View style={[styles.checkbox, remember && { backgroundColor: ac.primaryContainer }]}>
              {remember && <MaterialIcons name="check" size={16} color={ac.onPrimary} />}
            </View>
            <Text style={[at.bodySm, { color: ac.foreground }]}>Remember my VT PID</Text>
          </Pressable>
          <Pressable
            onPress={() => comingSoon('Biometric log in')}
            accessibilityRole="button"
            accessibilityLabel="Log in with passkey or biometrics"
            style={({ pressed }) => [styles.biometric, pressed && { backgroundColor: ac.surfaceContainer }]}>
            <MaterialIcons name="fingerprint" size={18} color={ac.foregroundMuted} />
            <Text style={[at.labelSm, { color: ac.foregroundMuted }]}>Biometric</Text>
          </Pressable>
        </View>

        {!!error && (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        )}

        <AuthButton
          label="Log In"
          onPress={submit}
          disabled={!identifier.trim() || !password}
          loading={loading}
          loadingLabel="Authenticating VT PID..."
          style={{ marginTop: 8 }}
        />
      </View>

      {/* Divider */}
      <View style={styles.divider}>
        <View style={styles.dividerLine} />
        <Text style={styles.dividerText}>or</Text>
        <View style={styles.dividerLine} />
      </View>

      <View style={{ gap: 8 }}>
        <Pressable
          onPress={() => comingSoon('VT Hokies SSO')}
          accessibilityRole="button"
          style={({ pressed }) => [styles.sso, pressed && { backgroundColor: ac.surfaceContainer }]}>
          <View style={styles.inline}>
            <View style={styles.ssoTile}>
              <Text style={{ fontFamily: 'Inter_700Bold', fontSize: 12, color: ac.onPrimary }}>VT</Text>
            </View>
            <Text style={[at.titleSm, { color: ac.foreground }]}>Log in with VT Hokies SSO</Text>
          </View>
          <MaterialIcons name="open-in-new" size={20} color={ac.foregroundMuted} />
        </Pressable>

        <View style={styles.duo}>
          <View style={styles.duoIcon}>
            <MaterialIcons name="shield" size={20} color={ac.secondary} />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.duoTitleRow}>
              <Text style={[at.titleSm, { color: ac.foreground }]}>Duo 2-Factor Push</Text>
              <View style={styles.helpActive}>
                <View style={styles.helpDot} />
                <Text style={[at.labelSm, { color: ac.tertiary }]}>4Help Active</Text>
              </View>
            </View>
            <Text style={[at.bodySm, { color: ac.foregroundMuted, marginTop: 2 }]}>
              You will be prompted on your registered Duo Mobile device following credential check.
            </Text>
          </View>
        </View>
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        <View style={[styles.inline, { justifyContent: 'center' }]}>
          <Text style={[at.bodyMd, { color: ac.foregroundMuted }]}>Don&apos;t have an account yet?</Text>
          <Pressable
            onPress={() => router.replace('/auth/email')}
            accessibilityRole="link"
            style={[styles.inline, { gap: 0, minHeight: 44 }]}>
            <Text style={[at.labelLg, { color: ac.primaryContainer }]}>Sign up</Text>
            <MaterialIcons name="navigate-next" size={16} color={ac.primaryContainer} />
          </Pressable>
        </View>
        <Text style={[at.labelSm, { color: ac.foregroundMuted, marginTop: 8 }]}>
          Virginia Tech Hokies • <Text style={{ fontStyle: 'italic', fontFamily: 'Inter_500Medium' }}>Ut Prosim</Text>
        </Text>
        <Text style={[at.labelSm, { color: alpha(ac.foregroundMuted, 0.7), marginTop: 4 }]}>
          Need help logging in? Call 540-231-HELP (4357)
        </Text>
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  banner: {
    overflow: 'hidden',
    borderRadius: radius.xl,
    backgroundColor: ac.surfaceSubtle,
    padding: 16,
    marginTop: 8,
    marginBottom: 16,
  },
  bannerCircle: {
    position: 'absolute',
    right: -16,
    bottom: -24,
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: alpha(ac.primary, 0.05),
  },
  bannerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  portalTag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: alpha(ac.secondaryContainer, 0.15),
    marginBottom: 8,
  },
  portalText: { ...at.labelSm, color: ac.secondary, textTransform: 'uppercase', letterSpacing: 0.66 },
  bannerTitle: { ...at.headlineMd, color: ac.primary },
  bannerBody: { ...at.bodySm, color: ac.foregroundMuted, marginTop: 4 },
  vtTile: {
    width: 48,
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: ac.surfaceBase,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  forgot: { ...at.labelMd, color: ac.primaryContainer, paddingVertical: 4 },
  eye: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
  optionsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 },
  remember: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: radius.sm,
    backgroundColor: ac.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  biometric: {
    height: 36,
    paddingHorizontal: 10,
    borderRadius: radius.lg,
    backgroundColor: ac.surfaceSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  error: { ...at.bodySm, color: ac.error },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 16 },
  dividerLine: { flex: 1, height: 1, backgroundColor: ac.surfaceContainerHighest },
  dividerText: { ...at.labelMd, color: ac.foregroundMuted, textTransform: 'uppercase', letterSpacing: 0.6 },
  sso: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.lg,
    backgroundColor: ac.surfaceSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...elevation.sm,
  },
  ssoTile: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: ac.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duo: {
    borderRadius: radius.xl,
    backgroundColor: ac.surfaceSubtle,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    ...elevation.sm,
  },
  duoIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.lg,
    backgroundColor: alpha(ac.secondaryContainer, 0.15),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  duoTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  helpActive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: alpha(ac.tertiaryContainer, 0.1),
  },
  helpDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: ac.tertiary },
  footer: { marginTop: 16, alignItems: 'center' },
});
