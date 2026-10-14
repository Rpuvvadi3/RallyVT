import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { AuthButton } from '@/components/auth/auth-button';
import { AuthScreen } from '@/components/auth/auth-screen';
import { DomainAffix, FieldHint, FieldLabel, inputText, InputShell } from '@/components/auth/field';
import { InfoCard } from '@/components/auth/info-card';
import { StepProgress } from '@/components/auth/step-progress';
import { ac, alpha, at, elevation, radius } from '@/constants/auth-theme';
import { AuthError, sendVerificationCode, toPid, toVtEmail } from '@/lib/auth/auth-api';
import { useSignup } from '@/lib/auth/signup-store';

// 2./3. Sign up step 1: enter a VT PID. Shows the "account exists" error state inline
export default function EmailScreen() {
  const signup = useSignup();
  const [pid, setPid] = useState(signup.pid);
  const [focused, setFocused] = useState(false);
  const [sending, setSending] = useState(false);
  // The PID that came back as already registered; cleared as soon as the user edits it
  const [takenPid, setTakenPid] = useState('');
  const [error, setError] = useState('');

  const accountExists = takenPid !== '' && takenPid === pid;

  // Keeps only the PID if someone types or pastes a full address
  function onChangeText(value: string) {
    setPid(value.replace(/@.*$/, '').replace(/\s/g, ''));
    setError('');
  }

  async function sendCode() {
    const clean = toPid(pid);
    if (!clean) return;
    setSending(true);
    setError('');
    try {
      await sendVerificationCode(clean);
      signup.setPid(clean);
      router.push('/auth/verify');
    } catch (e) {
      if (e instanceof AuthError && e.code === 'account-exists') {
        setTakenPid(pid);
      } else {
        setError(e instanceof AuthError ? e.message : 'Could not send the code. Try again.');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <AuthScreen
      title="Enter Email"
      footer={
        <View>
          <AuthButton
            label="Send code"
            trailingIcon={accountExists ? 'send' : 'arrow-forward'}
            onPress={sendCode}
            disabled={!pid || accountExists}
            loading={sending}
            loadingLabel="Sending code..."
          />
          <View style={styles.loginRow}>
            <Text style={styles.muted}>Already have an account?</Text>
            <Text style={styles.link} accessibilityRole="link" onPress={() => router.replace('/auth/login')}>
              Log in
            </Text>
          </View>
          {accountExists ? (
            <View style={styles.footNote}>
              <MaterialIcons name="lock" size={14} color={alpha(ac.foregroundMuted, 0.7)} />
              <Text style={[styles.footNoteText, { opacity: 0.7, textTransform: 'none', letterSpacing: 0.33 }]}>
                Secured by VT 2-Factor Duo Authentication
              </Text>
            </View>
          ) : (
            <View style={[styles.footNote, { opacity: 0.6 }]}>
              <Text style={styles.footNoteText}>RallyVT • Ut Prosim in Action</Text>
            </View>
          )}
        </View>
      }>
      <StepProgress
        step={1}
        label="Verification"
        right={
          <View style={styles.badge}>
            <MaterialIcons name="verified-user" size={13} color={ac.secondary} />
            <Text style={styles.badgeText}>Official VT Access</Text>
          </View>
        }
      />

      <Text style={styles.heading} accessibilityRole="header">
        What&apos;s your VT email?
      </Text>
      <Text style={styles.body}>
        We&apos;ll send a 6-digit code to confirm you&apos;re an active Virginia Tech student or faculty member.
      </Text>

      <View style={{ marginTop: 32 }}>
        <FieldLabel
          label="Virginia Tech Email"
          right={
            accountExists && (
              <View style={styles.badge}>
                <MaterialIcons name="error" size={14} color={ac.error} />
                <Text style={[styles.badgeText, { color: ac.error }]}>Account exists</Text>
              </View>
            )
          }
        />
        <InputShell focused={focused} error={accountExists}>
          <MaterialIcons name="alternate-email" size={20} color={ac.primary} style={{ marginLeft: 14 }} />
          <TextInput
            value={pid}
            onChangeText={onChangeText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSubmitEditing={sendCode}
            placeholder="hokiebird"
            placeholderTextColor={alpha(ac.foregroundMuted, 0.6)}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="send"
            accessibilityLabel="Virginia Tech email PID"
            style={[inputText, at.bodyLg, { fontFamily: 'Inter_500Medium' }]}
          />
          <DomainAffix error={accountExists} />
        </InputShell>

        {accountExists ? (
          <>
            <View style={styles.alert} accessibilityRole="alert">
              <MaterialIcons name="error" size={18} color={ac.primary} style={{ marginTop: 1 }} />
              <Text style={styles.alertText}>
                This email already has a RallyVT account.{' '}
                <Text style={styles.alertLink} onPress={() => router.replace('/auth/login')}>
                  Log in instead
                </Text>
              </Text>
            </View>
            <InfoCard
              round
              icon="verified-user"
              iconColor={ac.secondary}
              iconBackground={alpha(ac.secondaryContainer, 0.2)}
              style={{ marginTop: 16 }}
              description={
                <Text style={styles.cardText}>
                  Forgot your password or lost device 2FA?{' '}
                  <Text style={{ color: ac.secondary, fontFamily: 'Inter_600SemiBold' }}>Reset access</Text> in 2 mins.
                </Text>
              }
            />
          </>
        ) : (
          <>
            <FieldHint icon="info" iconColor={ac.secondary} text='Enter your Hokie PID only. Do not type "@vt.edu".' />
            {!!error && <Text style={styles.error}>{error}</Text>}

            {/* Live preview of the full address */}
            <View style={styles.preview}>
              <View style={styles.previewIcon}>
                <MaterialIcons name="mark-email-read" size={20} color={ac.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.previewLabel}>Destination inbox</Text>
                <Text style={styles.previewEmail} numberOfLines={1}>
                  {toVtEmail(pid || 'yourPID')}
                </Text>
                <View style={styles.previewNote}>
                  <MaterialIcons name="lock" size={13} color={ac.secondary} />
                  <Text style={[at.bodySm, { color: ac.secondary }]}>2-Factor Virginia Tech 4Help Compatible</Text>
                </View>
              </View>
            </View>
          </>
        )}
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badgeText: { ...at.labelSm, color: ac.foregroundMuted },
  heading: { ...at.headlineLg, color: ac.primary, marginTop: 24 },
  body: { ...at.bodyMd, color: ac.foregroundMuted, marginTop: 8, lineHeight: 22 },
  error: { ...at.bodySm, color: ac.error, marginTop: 8 },
  alert: {
    marginTop: 12,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: alpha(ac.primaryFixed, 0.4),
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    ...elevation.sm,
  },
  alertText: { ...at.bodySm, color: ac.foreground, flex: 1 },
  alertLink: { fontFamily: 'Inter_600SemiBold', color: ac.primary, textDecorationLine: 'underline' },
  cardText: { ...at.bodySm, color: ac.foregroundMuted },
  preview: {
    marginTop: 24,
    padding: 16,
    borderRadius: radius.xl,
    backgroundColor: ac.surfaceContainerLow,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    ...elevation.sm,
  },
  previewIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.lg,
    backgroundColor: ac.surfaceBase,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  previewLabel: { ...at.labelSm, color: ac.foregroundMuted },
  previewEmail: { ...at.titleSm, color: ac.foreground },
  previewNote: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  loginRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, minHeight: 44, marginTop: 4 },
  muted: { ...at.bodyMd, fontFamily: 'Inter_500Medium', color: ac.foregroundMuted },
  link: { ...at.labelLg, color: ac.primary, textDecorationLine: 'underline', paddingVertical: 12 },
  footNote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 4 },
  footNoteText: { ...at.labelSm, color: ac.foregroundMuted, textTransform: 'uppercase', letterSpacing: 1.1 },
});
