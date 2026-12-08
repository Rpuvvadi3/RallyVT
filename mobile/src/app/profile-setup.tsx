import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Dialog } from '@/components/events/dialog';
import { FriendsPanel } from '@/components/friends/friends-panel';
import { API_URL, colors } from '@/constants/colors';
import { INTERESTS } from '@/constants/interests';
import { ApiError, apiJson, authHeaders, photoFile, resolveImageUrl } from '@/lib/api';
import { signOutEverywhere, signOutThisDevice } from '@/lib/auth/logout';
import { getSessionUser } from '@/lib/auth/session';

// What GET /profiles/me returns
type ProfileData = {
  fullName: string;
  photoUrl: string | null;
  pronouns: string;
  year: string;
  major: string;
  bio: string;
  interests: string[];
};

const PRONOUNS = ['they/them', 'she/her', 'he/him', 'Custom'];
const YEARS = ['Freshman', 'Sophomore', 'Junior', 'Senior', 'Graduate'];
const BIO_LIMIT = 160;

// Goes to the previous page, or to Events if this page was opened directly
function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/events');
}

// Closes every open screen (so the next person doesn't see this account's events) and goes to Sign up / Log in
function leaveToAuth() {
  if (router.canDismiss()) router.dismissAll();
  router.replace('/auth');
}

// Forgets the login on this device and closes the live chat connection
async function logOut() {
  await signOutThisDevice();
  leaveToAuth();
}

// Which tab of the profile page is showing
type Tab = 'profile' | 'friends';

// Back button plus the "Profile | Friends" tabs, shown at the top of both tabs
function PageTop({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <>
      <Pressable
        style={styles.backButton}
        onPress={goBack}
        accessibilityRole="button"
        accessibilityLabel="Go back">
        <MaterialIcons name="arrow-back" size={22} color={colors.textDark} />
      </Pressable>
      <View style={styles.tabs}>
        {(['profile', 'friends'] as const).map((item) => (
          <Pressable
            key={item}
            style={[styles.tab, tab === item && styles.tabActive]}
            onPress={() => onChange(item)}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === item }}>
            <Text style={[styles.tabText, tab === item && styles.selectedText]}>
              {item === 'profile' ? 'Profile' : 'Friends'}
            </Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}

// Profile setup page: photo, name, pronouns, year, major, bio, interests (plus a Friends tab)
export default function ProfileSetupScreen() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [name, setName] = useState('');
  const [pronouns, setPronouns] = useState('');
  const [customPronouns, setCustomPronouns] = useState('');
  const [year, setYear] = useState('');
  const [major, setMajor] = useState('');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmEverywhere, setConfirmEverywhere] = useState(false);
  const [everywhereError, setEverywhereError] = useState('');
  const [saved, setSaved] = useState(false);
  // Photo already on the account (from sign up or an earlier save); a new pick replaces it
  const [existingPhotoUrl, setExistingPhotoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Opening /profile-setup?tab=friends starts on the Friends tab
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'friends' ? 'friends' : 'profile');

  // Fill the form with what's already saved (or what was entered at sign up)
  useEffect(() => {
    let active = true;
    apiJson<ProfileData>('/profiles/me')
      .then((p) => {
        if (!active) return;
        setName(p.fullName);
        setExistingPhotoUrl(p.photoUrl);
        if (PRONOUNS.includes(p.pronouns)) setPronouns(p.pronouns);
        else if (p.pronouns) {
          setPronouns('Custom');
          setCustomPronouns(p.pronouns);
        }
        setYear(p.year);
        setMajor(p.major);
        setBio(p.bio);
        setInterests(p.interests);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) setError('Please log in to edit your profile.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if ((!fontsLoaded && !fontError) || loading) {
    return (
      <SafeAreaView style={[styles.screen, styles.center, { flex: 1 }]}>
        <ActivityIndicator color={colors.maroon} />
      </SafeAreaView>
    );
  }

  // Friends tab: search, requests, and friends list instead of the form
  if (tab === 'friends') {
    return (
      <SafeAreaView style={styles.screen}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.page}>
            <PageTop tab={tab} onChange={setTab} />
            <FriendsPanel />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // Opens the photo library and saves the chosen photo
  async function pickPhoto() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      // iPhone: hand back a widely supported format (JPEG) instead of HEIC
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (!result.canceled) {
      setPhoto(result.assets[0]);
    }
  }

  // Adds or removes an interest
  function toggleInterest(label: string) {
    if (interests.includes(label)) {
      setInterests(interests.filter((item) => item !== label));
    } else {
      setInterests([...interests, label]);
    }
  }

  // Checks the form and sends the profile to the server
  async function submitProfile() {
    if ((!photo && !existingPhotoUrl) || name.trim() === '') {
      setError('Please add a profile photo and your full name.');
      return;
    }
    // The server knows who you are from your login token, so you have to be logged in
    if (!(await getSessionUser())) {
      setError('Please log in first, then come back to set up your profile.');
      return;
    }
    setError('');
    setSaved(false);
    setSaving(true);

    const form = new FormData();
    form.append('fullName', name.trim());
    form.append('pronouns', pronouns === 'Custom' ? customPronouns.trim() : pronouns);
    form.append('year', year);
    form.append('major', major.trim());
    form.append('bio', bio.trim());
    form.append('interests', JSON.stringify(interests));

    // Only send a photo if a new one was picked (otherwise the server keeps the current one).
    // Web and phone attach files differently.
    if (photo && Platform.OS === 'web') {
      form.append('photo', photo.file as File);
    } else if (photo) {
      form.append('photo', photoFile(photo.uri));
    }

    try {
      const response = await fetch(`${API_URL}/profiles`, { method: 'POST', headers: await authHeaders(), body: form });
      if (response.status === 401) {
        setError('Your session expired. Please log in again.');
        return;
      }
      if (!response.ok) {
        throw new Error(`Server error ${response.status}`);
      }
      setSaved(true);
    } catch (err) {
      console.error(err);
      setError('Could not save your profile. Is the server running?');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.page}>
          <PageTop tab={tab} onChange={setTab} />

          {/* Header */}
          <View style={styles.headerRow}>
            <Text style={styles.title}>Edit Profile</Text>
            <View style={styles.verifiedBadge}>
              <MaterialIcons name="verified-user" size={14} color={colors.green} />
              <Text style={styles.verifiedText}>@vt.edu Verified</Text>
            </View>
          </View>

          {/* Profile photo */}
          <View style={[styles.card, styles.center]}>
            <Pressable onPress={pickPhoto}>
              <View style={styles.avatar}>
                {photo || existingPhotoUrl ? (
                  <Image source={{ uri: photo ? photo.uri : resolveImageUrl(existingPhotoUrl)! }} style={styles.avatarImage} />
                ) : (
                  <MaterialIcons name="person" size={56} color={colors.maroon} />
                )}
              </View>
              <View style={styles.cameraButton}>
                <MaterialIcons name="photo-camera" size={18} color={colors.white} />
              </View>
            </Pressable>
            <Text style={styles.photoLabel}>
              Profile Photo <Text style={styles.required}>*</Text>
            </Text>
            <Text style={styles.photoHint}>
              Helps fellow Hokies recognize you at events around campus.
            </Text>
            <Pressable style={styles.uploadButton} onPress={pickPhoto}>
              <MaterialIcons name="upload" size={16} color={colors.orange} />
              <Text style={styles.uploadText}>{photo || existingPhotoUrl ? 'Change Photo' : 'Upload File'}</Text>
            </Pressable>
          </View>

          {/* Basic info */}
          <View style={styles.card}>
            <Text style={styles.label}>
              Full Name <Text style={styles.required}>*</Text>
            </Text>
            <View style={styles.inputRow}>
              <MaterialIcons name="badge" size={20} color={colors.textMuted} />
              <TextInput
                style={styles.input}
                placeholder="e.g. Alex Rivera"
                placeholderTextColor={colors.textMuted}
                value={name}
                onChangeText={setName}
              />
            </View>

            <Text style={[styles.label, styles.spaceAbove]}>Pronouns</Text>
            <View style={styles.chipRow}>
              {PRONOUNS.map((item) => (
                <Pressable
                  key={item}
                  style={[styles.chip, pronouns === item && styles.selectedMaroon]}
                  onPress={() => setPronouns(item)}>
                  <Text style={[styles.chipText, pronouns === item && styles.selectedText]}>
                    {item === 'Custom' ? 'Custom...' : item}
                  </Text>
                </Pressable>
              ))}
            </View>
            {pronouns === 'Custom' && (
              <TextInput
                style={[styles.textBox, styles.smallSpaceAbove]}
                placeholder="Your pronouns"
                placeholderTextColor={colors.textMuted}
                value={customPronouns}
                onChangeText={setCustomPronouns}
              />
            )}

            <Text style={[styles.label, styles.spaceAbove]}>Class Standing</Text>
            <View style={styles.chipRow}>
              {YEARS.map((item) => (
                <Pressable
                  key={item}
                  style={[styles.yearButton, year === item && styles.selectedMaroon]}
                  onPress={() => setYear(item)}>
                  <Text style={[styles.yearText, year === item && styles.selectedText]}>
                    {item}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.label, styles.spaceAbove]}>College & Major</Text>
            <View style={styles.inputRow}>
              <MaterialIcons name="school" size={20} color={colors.textMuted} />
              <TextInput
                style={styles.input}
                placeholder="e.g. Computer Science"
                placeholderTextColor={colors.textMuted}
                value={major}
                onChangeText={setMajor}
              />
            </View>
          </View>

          {/* Bio and interests */}
          <View style={styles.card}>
            <View style={styles.headerRow}>
              <View style={styles.iconLabel}>
                <MaterialIcons name="edit-note" size={20} color={colors.maroonDark} />
                <Text style={styles.label}>Campus Bio</Text>
              </View>
              <Text style={styles.counter}>
                {bio.length}/{BIO_LIMIT}
              </Text>
            </View>
            <TextInput
              style={[styles.textBox, styles.bioInput]}
              placeholder="Love Spikeball on the Drillfield, intramural soccer, and late night D2 runs!"
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={BIO_LIMIT}
              value={bio}
              onChangeText={setBio}
            />

            <Text style={[styles.smallHeading, styles.spaceAbove]}>CAMPUS INTERESTS</Text>
            <View style={styles.chipRow}>
              {INTERESTS.map((item) => {
                const selected = interests.includes(item.label);
                return (
                  <Pressable
                    key={item.label}
                    style={[styles.chip, selected && styles.selectedOrange]}
                    onPress={() => toggleInterest(item.label)}>
                    <MaterialIcons
                      name={item.icon}
                      size={14}
                      color={selected ? colors.white : colors.textMuted}
                    />
                    <Text style={[styles.chipText, selected && styles.selectedText]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Submit */}
          {error !== '' && <Text style={styles.errorText}>{error}</Text>}
          {saved && <Text style={styles.savedText}>Profile saved!</Text>}
          <Pressable style={styles.submitButton} onPress={submitProfile} disabled={saving}>
            {saving ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Text style={styles.submitText}>Save Changes</Text>
                <MaterialIcons name="check" size={22} color={colors.white} />
              </>
            )}
          </Pressable>
          <View style={styles.privacyRow}>
            <MaterialIcons name="lock" size={14} color={colors.textMuted} />
            <Text style={styles.privacyText}>
              You can change privacy and display options anytime in Settings.
            </Text>
          </View>

          {/* Log out */}
          <Pressable style={styles.logoutButton} onPress={logOut} accessibilityRole="button">
            <MaterialIcons name="logout" size={20} color={colors.red} />
            <Text style={styles.logoutText}>Log Out</Text>
          </Pressable>
          <Pressable
            style={styles.logoutEverywhere}
            onPress={() => setConfirmEverywhere(true)}
            accessibilityRole="button">
            <MaterialIcons name="devices" size={18} color={colors.textMuted} />
            <Text style={styles.logoutEverywhereText}>Log out of all devices</Text>
          </Pressable>
          {everywhereError !== '' && <Text style={styles.logoutError}>{everywhereError}</Text>}
        </View>
      </ScrollView>

      {/* "Are you sure?" before signing out every phone and browser */}
      {confirmEverywhere && (
        <Dialog
          icon="devices"
          title="Log out of all devices?"
          message="Every phone and browser signed in to this account, including this one, will need to log in again. Use this if you lost a phone or think someone else is signed in."
          confirmLabel="Log out everywhere"
          cancelLabel="Cancel"
          destructive
          onClose={(ok) => {
            setConfirmEverywhere(false);
            if (!ok) return;
            setEverywhereError('');
            signOutEverywhere()
              .then(leaveToAuth)
              .catch((err) => setEverywhereError(err?.message ?? "Couldn't reach the server. Try again."));
          }}
        />
      )}
    </SafeAreaView>
  );
}

const shadow = '0px 1px 3px rgba(0, 0, 0, 0.08)';

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  // Keeps the page phone-sized and centered on laptop screens
  page: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    gap: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  tabs: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 999,
    backgroundColor: colors.chip,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 999,
  },
  tabActive: {
    backgroundColor: colors.maroon,
  },
  tabText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 14,
    color: colors.textDark,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
    letterSpacing: 1,
    color: colors.orange,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.chip,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  verifiedText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 10,
    color: colors.textDark,
  },
  title: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 24,
    color: colors.textDark,
  },
  percentText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 12,
    color: colors.textMuted,
  },
  progressBar: {
    flexDirection: 'row',
    gap: 4,
    height: 6,
    marginBottom: 12,
  },
  progressHalf: {
    flex: 1,
    borderRadius: 999,
  },
  maroonFill: {
    backgroundColor: colors.maroon,
  },
  orangeFill: {
    backgroundColor: colors.orange,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 16,
    boxShadow: shadow,
  },
  center: {
    alignItems: 'center',
  },
  avatar: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: colors.maroonTint,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  cameraButton: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoLabel: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    color: colors.textDark,
    marginTop: 8,
  },
  photoHint: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    maxWidth: 240,
  },
  uploadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.chip,
  },
  uploadText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.textDark,
  },
  label: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 12,
    color: colors.textDark,
    marginBottom: 6,
  },
  required: {
    color: colors.orange,
  },
  spaceAbove: {
    marginTop: 16,
  },
  smallSpaceAbove: {
    marginTop: 8,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: colors.input,
  },
  input: {
    flex: 1,
    height: '100%',
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 14,
    color: colors.textDark,
  },
  textBox: {
    height: 48,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: colors.input,
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 14,
    color: colors.textDark,
  },
  bioInput: {
    height: 80,
    paddingTop: 12,
    textAlignVertical: 'top',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.chip,
  },
  chipText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.textDark,
  },
  yearButton: {
    flexGrow: 1,
    flexBasis: '30%',
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.chip,
  },
  yearText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 11,
    color: colors.textDark,
  },
  selectedMaroon: {
    backgroundColor: colors.maroon,
  },
  selectedOrange: {
    backgroundColor: colors.orange,
  },
  selectedText: {
    color: colors.white,
  },
  iconLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  counter: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
    color: colors.textMuted,
  },
  smallHeading: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
    letterSpacing: 1,
    color: colors.textDark,
    marginBottom: 8,
  },
  errorText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.red,
    textAlign: 'center',
  },
  savedText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 16,
    color: colors.green,
    textAlign: 'center',
    paddingVertical: 12,
  },
  submitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 999,
    backgroundColor: colors.maroon,
    boxShadow: shadow,
  },
  submitText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 18,
    color: colors.white,
  },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
  },
  privacyText: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 24,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.red,
    backgroundColor: colors.white,
  },
  logoutText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 16,
    color: colors.red,
  },
  logoutEverywhere: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
    paddingVertical: 12,
  },
  logoutEverywhereText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 14,
    color: colors.textMuted,
  },
  logoutError: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 13,
    color: colors.red,
    textAlign: 'center',
  },
});
