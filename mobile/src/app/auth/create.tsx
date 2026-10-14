import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AuthButton } from '@/components/auth/auth-button';
import { AuthScreen } from '@/components/auth/auth-screen';
import { FieldHint, FieldLabel, inputText, InputShell } from '@/components/auth/field';
import { LegalModal } from '@/components/auth/legal-modal';
import { StepProgress } from '@/components/auth/step-progress';
import { Sheet } from '@/components/events/sheet';
import { ac, alpha, at, elevation, radius } from '@/constants/auth-theme';
import { AuthError, createAccount, isValidPassword, toVtEmail, type ClassYear } from '@/lib/auth/auth-api';
import { PRIVACY_POLICY, TERMS_OF_SERVICE, type LegalDoc } from '@/lib/auth/legal-content';
import { useSignup } from '@/lib/auth/signup-store';

const CLASS_YEARS: { value: ClassYear; label: string }[] = [
  { value: '2027', label: 'Class of 2027 (Senior)' },
  { value: '2028', label: 'Class of 2028 (Junior)' },
  { value: '2029', label: 'Class of 2029 (Sophomore)' },
  { value: '2030', label: 'Class of 2030 (Freshman)' },
  { value: 'grad', label: 'Graduate Student' },
];

type FieldName = 'first' | 'last' | 'password';

// 5. Sign up step 3: photo, name, password, class year, terms
export default function CreateAccountScreen() {
  const signup = useSignup();
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [classYear, setClassYear] = useState<ClassYear | null>(null);
  const [yearSheetOpen, setYearSheetOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(null);
  const [focused, setFocused] = useState<FieldName | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!signup.pid || !signup.signupToken) return <Redirect href="/auth/email" />;

  const passwordOk = isValidPassword(password);
  const showPasswordError = passwordTouched && !!password && !passwordOk;
  // Photo, name, and class year are all required (they fill in the profile the rest of the app shows)
  const canSubmit = !!photoUri && !!firstName.trim() && !!lastName.trim() && passwordOk && !!classYear && agreed;

  async function pickPhoto() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      // iPhone: hand back a widely supported format (JPEG) instead of HEIC
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (!result.canceled) setPhotoUri(result.assets[0].uri);
  }

  async function submit() {
    if (!canSubmit || !classYear) return;
    setSaving(true);
    setError('');
    try {
      const user = await createAccount({
        signupToken: signup.signupToken,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        password,
        classYear,
        photoUri: photoUri ?? undefined,
      });
      signup.setUser(user);
      router.replace('/auth/success');
    } catch (e) {
      setError(e instanceof AuthError ? e.message : 'Could not create your account. Try again.');
    } finally {
      setSaving(false);
    }
  }

  // Shared props for the plain text inputs
  const fieldProps = (name: FieldName) => ({
    onFocus: () => setFocused(name),
    onBlur: () => {
      setFocused((f) => (f === name ? null : f));
      if (name === 'password') setPasswordTouched(true);
    },
    placeholderTextColor: alpha(ac.foregroundMuted, 0.5),
    style: inputText,
  });

  return (
    <AuthScreen
      title="Create Account"
      footer={
        <View style={{ gap: 8 }}>
          {!!error && <Text style={styles.error}>{error}</Text>}
          <AuthButton
            label="Create account"
            onPress={submit}
            disabled={!canSubmit}
            loading={saving}
            loadingLabel="Creating account..."
            style={{ borderRadius: radius.xl }}
          />
          <Text style={styles.motto}>Ut Prosim • That I May Serve</Text>
        </View>
      }>
      <StepProgress step={3} label="About You" right={<Text style={styles.finalStep}>Almost done!</Text>} />

      <Text style={styles.heading} accessibilityRole="header">
        Set up your account
      </Text>
      <Text style={styles.body}>
        Complete your profile to connect with the Virginia Tech student community on RallyVT.
      </Text>

      {/* Photo */}
      <View style={styles.photoBlock}>
        <Pressable onPress={pickPhoto} accessibilityRole="button" accessibilityLabel="Add profile photo">
          {({ pressed }) => (
            <>
              <View style={[styles.avatar, pressed && { backgroundColor: ac.surfaceContainer }]}>
                {photoUri ? (
                  <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <>
                    <MaterialIcons name="add-a-photo" size={26} color={pressed ? ac.primary : ac.foregroundMuted} />
                    <Text style={styles.addPhoto}>+ Add photo</Text>
                  </>
                )}
              </View>
              <View style={styles.editBadge}>
                <MaterialIcons name="edit" size={14} color={ac.onPrimary} />
              </View>
            </>
          )}
        </Pressable>
        {photoUri ? (
          <Pressable
            onPress={() => setPhotoUri(null)}
            accessibilityRole="button"
            accessibilityLabel="Remove profile photo"
            hitSlop={8}
            style={styles.removePhoto}>
            <MaterialIcons name="delete-outline" size={14} color={ac.error} />
            <Text style={[at.labelSm, { color: ac.error }]}>Remove photo</Text>
          </Pressable>
        ) : (
          <Text style={styles.photoCaption}>
            Profile photo <Text style={{ color: ac.primaryContainer }}>*</Text>
          </Text>
        )}
      </View>

      <View style={{ gap: 12, marginTop: 16 }}>
        {/* Names */}
        <View style={styles.nameRow}>
          <View style={{ flex: 1 }}>
            <FieldLabel label="First name" />
            <InputShell compact focused={focused === 'first'}>
              <TextInput
                value={firstName}
                onChangeText={setFirstName}
                placeholder="Jordan"
                autoComplete="given-name"
                textContentType="givenName"
                accessibilityLabel="First name"
                {...fieldProps('first')}
              />
            </InputShell>
          </View>
          <View style={{ flex: 1 }}>
            <FieldLabel label="Last name" />
            <InputShell compact focused={focused === 'last'}>
              <TextInput
                value={lastName}
                onChangeText={setLastName}
                placeholder="Hokie"
                autoComplete="family-name"
                textContentType="familyName"
                accessibilityLabel="Last name"
                {...fieldProps('last')}
              />
            </InputShell>
          </View>
        </View>

        {/* Verified email (read only) */}
        <View>
          <FieldLabel label="VT Email" />
          <InputShell compact muted>
            <MaterialIcons name="mail" size={18} color={ac.foregroundMuted} style={{ marginLeft: 14 }} />
            <Text style={styles.email} numberOfLines={1}>
              {toVtEmail(signup.pid)}
            </Text>
            <View style={styles.verifiedPill}>
              <MaterialIcons name="verified" size={14} color={ac.onSecondaryFixed} />
              <Text style={[at.labelSm, { color: ac.onSecondaryFixed }]}>Verified</Text>
            </View>
          </InputShell>
        </View>

        {/* Password */}
        <View>
          <FieldLabel label="Create password" />
          <InputShell compact focused={focused === 'password'} error={showPasswordError}>
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              accessibilityLabel="Create password"
              {...fieldProps('password')}
            />
            <Pressable
              onPress={() => setShowPassword((s) => !s)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              style={styles.eye}>
              <MaterialIcons name={showPassword ? 'visibility-off' : 'visibility'} size={20} color={ac.foregroundMuted} />
            </Pressable>
          </InputShell>
          {showPasswordError ? (
            <FieldHint
              icon="error"
              iconColor={ac.error}
              text="Password must be at least 8 characters and include an uppercase letter, a number, and a special character."
            />
          ) : (
            <FieldHint icon="info" text="At least 8 characters with an uppercase letter, a number & a symbol" />
          )}
        </View>

        {/* Class year */}
        <View>
          <FieldLabel label="Class year" />
          <Pressable onPress={() => setYearSheetOpen(true)} accessibilityRole="button" accessibilityLabel="Class year">
            <InputShell compact focused={yearSheetOpen}>
              <Text style={[styles.select, !classYear && { color: alpha(ac.foregroundMuted, 0.7) }]}>
                {CLASS_YEARS.find((y) => y.value === classYear)?.label ?? 'Select class year'}
              </Text>
              <MaterialIcons name="expand-more" size={20} color={ac.foregroundMuted} style={{ marginRight: 12 }} />
            </InputShell>
          </Pressable>
        </View>

        {/* Terms */}
        <Pressable
          onPress={() => setAgreed((a) => !a)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agreed }}
          style={styles.terms}>
          <View style={[styles.checkbox, agreed && styles.checkboxOn]}>
            {agreed && <MaterialIcons name="check" size={14} color={ac.onPrimary} />}
          </View>
          <Text style={styles.termsText}>
            I agree to the{' '}
            <Text style={styles.termsLink} accessibilityRole="link" onPress={() => setLegalDoc(TERMS_OF_SERVICE)}>
              Terms of Service
            </Text>{' '}
            and{' '}
            <Text style={styles.termsLink} accessibilityRole="link" onPress={() => setLegalDoc(PRIVACY_POLICY)}>
              Privacy Policy
            </Text>
            .
          </Text>
        </Pressable>
      </View>

      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />

      <Sheet visible={yearSheetOpen} title="Class year" onClose={() => setYearSheetOpen(false)}>
        {CLASS_YEARS.map((y) => (
          <Pressable
            key={y.value}
            onPress={() => {
              setClassYear(y.value);
              setYearSheetOpen(false);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: classYear === y.value }}
            style={({ pressed }) => [styles.yearOption, pressed && { backgroundColor: ac.surfaceSubtle }]}>
            <Text style={[at.bodyLg, { color: ac.foreground, flex: 1 }]}>{y.label}</Text>
            {classYear === y.value && <MaterialIcons name="check" size={20} color={ac.primaryContainer} />}
          </Pressable>
        ))}
      </Sheet>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  finalStep: { ...at.labelSm, color: ac.foregroundMuted },
  heading: { ...at.headlineLg, color: ac.primary, marginTop: 16 },
  body: { ...at.bodySm, color: ac.foregroundMuted, marginTop: 4 },
  photoBlock: { alignItems: 'center', marginTop: 16 },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    overflow: 'hidden',
    backgroundColor: ac.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  addPhoto: { ...at.labelSm, fontSize: 10, color: ac.primaryContainer, marginTop: 2 },
  editBadge: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: ac.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevation.sm,
  },
  removePhoto: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, paddingVertical: 2 },
  photoCaption: { ...at.labelSm, color: ac.foregroundMuted, marginTop: 6 },
  nameRow: { flexDirection: 'row', gap: 12 },
  email: { ...at.bodyMd, fontFamily: 'Inter_500Medium', color: ac.foreground, flex: 1, marginLeft: 8 },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 2,
    marginRight: 12,
    borderRadius: radius.full,
    backgroundColor: ac.secondaryFixed,
  },
  eye: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginRight: 2 },
  select: { ...at.bodyMd, fontFamily: 'Inter_500Medium', color: ac.foreground, flex: 1, paddingHorizontal: 12 },
  terms: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingTop: 4, minHeight: 44 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: ac.hokieStone,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: ac.primaryContainer, borderColor: ac.primaryContainer },
  termsText: { ...at.bodySm, color: ac.foregroundMuted, flex: 1 },
  termsLink: { fontFamily: 'Inter_600SemiBold', color: ac.primaryContainer, textDecorationLine: 'underline' },
  error: { ...at.bodySm, color: ac.error, textAlign: 'center' },
  motto: { ...at.labelSm, color: ac.foregroundMuted, textAlign: 'center' },
  yearOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
});
