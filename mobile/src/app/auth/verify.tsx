import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AuthButton } from '@/components/auth/auth-button';
import { AuthScreen } from '@/components/auth/auth-screen';
import { InfoCard } from '@/components/auth/info-card';
import { StepProgress } from '@/components/auth/step-progress';
import { ac, alpha, at, elevation, radius } from '@/constants/auth-theme';
import { AuthError, sendVerificationCode, toVtEmail, verifyCode } from '@/lib/auth/auth-api';
import { useSignup } from '@/lib/auth/signup-store';

const CODE_LENGTH = 6;
const RESEND_SECONDS = 42;

// 4. Sign up step 2: enter the 6-digit code sent to the VT inbox
export default function VerifyScreen() {
  const { pid, setSignupToken } = useSignup();
  const [code, setCode] = useState('');
  const [focused, setFocused] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [secondsLeft]);

  // Someone landed here without doing step 1
  if (!pid) return <Redirect href="/auth/email" />;

  const email = toVtEmail(pid);

  function onChangeCode(value: string) {
    setCode(value.replace(/\D/g, '').slice(0, CODE_LENGTH));
    setError('');
  }

  async function pasteCode() {
    const text = await Clipboard.getStringAsync();
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
    if (digits.length === CODE_LENGTH) {
      setCode(digits);
      setError('');
    } else {
      setError('No 6-digit code found on your clipboard.');
    }
  }

  async function resend() {
    setResending(true);
    try {
      await sendVerificationCode(pid);
      setSecondsLeft(RESEND_SECONDS);
      setCode('');
    } catch (e) {
      setError(e instanceof AuthError ? e.message : 'Could not resend the code. Try again in a moment.');
    } finally {
      setResending(false);
    }
  }

  async function verify() {
    setVerifying(true);
    setError('');
    try {
      setSignupToken(await verifyCode(pid, code));
      router.push('/auth/create');
    } catch (e) {
      setError(e instanceof AuthError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setVerifying(false);
    }
  }

  return (
    <AuthScreen
      title="Verify Code"
      footer={
        <AuthButton
          label="Verify"
          onPress={verify}
          disabled={code.length !== CODE_LENGTH}
          loading={verifying}
          loadingLabel="Verifying..."
        />
      }>
      <StepProgress
        step={2}
        label="Verification Code"
        right={
          <View style={styles.inline}>
            <MaterialIcons name="verified-user" size={14} color={ac.secondary} />
            <Text style={styles.smallMuted}>VT Auth</Text>
          </View>
        }
      />

      <InfoCard
        icon="mark-email-unread"
        title="Hokie Passport Security"
        description="Two-step check for your Blacksburg campus rally pass"
        style={{ marginTop: 16 }}
      />

      <Text style={styles.heading} accessibilityRole="header">
        Check your VT inbox
      </Text>
      <Text style={styles.body}>
        Enter the 6-digit code we sent to <Text style={styles.strong}>{email}</Text>
      </Text>
      <View style={[styles.inline, { marginTop: 8, gap: 8 }]}>
        <Pressable onPress={() => router.back()} style={[styles.inline, { paddingVertical: 4 }]} hitSlop={8}>
          <MaterialIcons name="edit" size={16} color={ac.primary} />
          <Text style={styles.changeEmail}>Change email</Text>
        </Pressable>
        <Text style={{ color: ac.surfaceContainerHighest }}>•</Text>
        <View style={styles.inline}>
          <MaterialIcons name="check-circle" size={14} color={ac.tertiary} />
          <Text style={styles.smallMuted}>Domain verified</Text>
        </View>
      </View>

      {/* Code cells. A hidden TextInput sits on top so the keyboard and SMS autofill work normally */}
      <View style={{ marginTop: 24 }}>
        <View style={styles.cells}>
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <CodeCell key={i} digit={code[i]} active={focused && i === Math.min(code.length, CODE_LENGTH - 1) && !code[i]} />
          ))}
          <TextInput
            value={code}
            onChangeText={onChangeCode}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSubmitEditing={() => code.length === CODE_LENGTH && verify()}
            autoFocus
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
            maxLength={CODE_LENGTH}
            caretHidden
            accessibilityLabel="6-digit verification code"
            style={styles.hiddenInput}
          />
        </View>
        {!!error && (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        )}

        <View style={styles.pasteRow}>
          <View style={[styles.inline, { gap: 8, flexShrink: 1 }]}>
            <MaterialIcons name="content-paste" size={18} color={ac.secondary} />
            <Text style={[at.labelSm, { color: ac.foreground, flexShrink: 1 }]}>Paste code from SMS or VT Mail</Text>
          </View>
          <Pressable
            onPress={pasteCode}
            accessibilityRole="button"
            style={({ pressed }) => [styles.pasteButton, pressed && { transform: [{ scale: 0.95 }] }]}>
            <Text style={[at.labelSm, { color: ac.primary }]}>Autofill</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.resendBlock}>
        <View style={styles.expiryPill}>
          <MaterialIcons name="schedule" size={15} color={ac.foregroundMuted} />
          <Text style={[at.labelSm, { color: ac.foregroundMuted, fontFamily: 'Inter_500Medium' }]}>
            Code expires in 10 minutes
          </Text>
        </View>
        <View style={[styles.inline, { gap: 6 }]}>
          <Text style={[at.bodySm, { color: ac.foregroundMuted }]}>Didn&apos;t get it?</Text>
          {secondsLeft > 0 ? (
            <Text style={[at.labelMd, { color: ac.hokieStone }]}>
              Resend code in{' '}
              <Text style={{ color: ac.primary, fontFamily: 'Inter_600SemiBold' }}>
                0:{String(secondsLeft).padStart(2, '0')}
              </Text>
            </Text>
          ) : (
            <Text
              style={[at.labelMd, { color: ac.primary, fontFamily: 'Inter_600SemiBold', paddingVertical: 8 }]}
              accessibilityRole="button"
              onPress={resending ? undefined : resend}>
              {resending ? 'Sending...' : 'Resend code now'}
            </Text>
          )}
        </View>
        <Text style={[at.bodySm, { color: ac.foregroundMuted, fontStyle: 'italic' }]}>
          Check your spam or junk folder too.
        </Text>
      </View>
    </AuthScreen>
  );
}

// One box of the code. The active box gets a maroon tint and a blinking caret
function CodeCell({ digit, active }: { digit?: string; active: boolean }) {
  const [blink] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0, duration: 500, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(blink, { toValue: 1, duration: 500, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, blink]);

  const backgroundColor = digit ? ac.surfaceBase : active ? alpha(ac.primaryFixed, 0.4) : ac.surfaceContainerLow;

  return (
    <View style={[styles.cell, { backgroundColor }]}>
      {digit ? (
        <Text style={styles.digit}>{digit}</Text>
      ) : active ? (
        <Animated.View style={[styles.caret, { opacity: blink }]} />
      ) : (
        <Text style={{ color: ac.surfaceContainerHighest, fontSize: 18 }}>•</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  smallMuted: { ...at.labelSm, color: ac.foregroundMuted },
  heading: { ...at.headlineLg, color: ac.primary, marginTop: 20 },
  body: { ...at.bodySm, color: ac.foregroundMuted, marginTop: 6, lineHeight: 20 },
  strong: { fontFamily: 'Inter_600SemiBold', color: ac.foreground },
  changeEmail: { ...at.labelMd, fontFamily: 'Inter_600SemiBold', color: ac.primary },
  cells: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  cell: {
    flex: 1,
    maxWidth: 52,
    height: 56,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  digit: { ...at.headlineMd, fontFamily: 'Inter_700Bold', color: ac.foreground },
  caret: { width: 2, height: 24, borderRadius: 1, backgroundColor: ac.primary },
  hiddenInput: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.011, color: 'transparent' },
  error: { ...at.bodySm, color: ac.error, marginTop: 10 },
  pasteRow: {
    marginTop: 16,
    padding: 10,
    borderRadius: radius.xl,
    backgroundColor: ac.surfaceContainer,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pasteButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: ac.surfaceBase,
    ...elevation.sm,
  },
  resendBlock: { marginTop: 24, alignItems: 'center', gap: 8 },
  expiryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: ac.surfaceContainerLow,
  },
});
