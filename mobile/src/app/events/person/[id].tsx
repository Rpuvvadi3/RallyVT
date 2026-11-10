import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/events/avatar';
import { Dialog } from '@/components/events/dialog';
import { TopBar } from '@/components/events/top-bar';
import { PillButton } from '@/components/friends/person-row';
import { GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { openDm } from '@/lib/dms/api';
import { useEvents } from '@/lib/events/events-store';
import {
  acceptRequest,
  cancelRequest,
  declineRequest,
  type FriendStatus,
  getPerson,
  mutualsLine,
  type PersonProfile,
  sendRequest,
  unfriend,
} from '@/lib/friends/api';
import { goBack } from '@/lib/navigation';

// Someone's read-only profile with one friend button (Add, Requested, Accept/Decline, Friends, or Edit Profile)
export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { showToast } = useEvents();
  const [data, setData] = useState<PersonProfile | null>(null);
  const [status, setStatus] = useState<FriendStatus>('none');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmUnfriend, setConfirmUnfriend] = useState(false);

  // Load this person's profile and how you're connected
  useEffect(() => {
    let active = true;
    getPerson(id)
      .then((p) => {
        if (!active) return;
        setData(p);
        setStatus(p.friendStatus);
      })
      .catch((err) => {
        if (active) setError(err.status === 404 ? "We couldn't find that person." : err.message);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (!data) {
    return (
      <View style={styles.screen}>
        <TopBar title="Profile" showLocation={false} onBack={() => goBack()} />
        <View style={styles.center}>
          {error === '' ? <ActivityIndicator color={rally.primaryContainer} /> : <Text style={styles.muted}>{error}</Text>}
        </View>
      </View>
    );
  }

  // Short names for the profile and the text lines shown under the name
  const p = data.profile;
  const firstName = p.fullName.split(' ')[0];
  const mutuals = mutualsLine(data.mutuals);
  const details = [p.pronouns, p.year, p.major].filter(Boolean).join(' • ');

  // Runs one friend action, shows the new button, and toasts the message if it ended as expected
  async function run(
    action: (id: string) => Promise<{ friendStatus: FriendStatus }>,
    expected: FriendStatus,
    message: string
  ) {
    if (busy) return;
    setBusy(true);
    try {
      const reply = await action(id);
      setStatus(reply.friendStatus);
      if (reply.friendStatus === expected) showToast(message);
    } catch (err: any) {
      showToast(err.message ?? 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.screen}>
      <TopBar title="Profile" showLocation={false} onBack={() => goBack()} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Photo, name, mutual friends, and the friend button */}
        <View style={[styles.card, { alignItems: 'center' }]}>
          <Avatar name={p.fullName} photoUrl={p.photoUrl} size={96} />
          <Text style={styles.name}>{p.fullName}</Text>
          {details !== '' && <Text style={styles.muted}>{details}</Text>}
          {mutuals !== '' && <Text style={styles.mutuals}>{mutuals}</Text>}

          <View style={styles.buttonRow}>
            {status === 'self' && (
              <PillButton big icon="edit" label="Edit Profile" filled onPress={() => router.push('/profile-setup')} />
            )}
            {status === 'none' && (
              <PillButton big icon="person-add" label="Add Friend" filled onPress={() => run(sendRequest, 'requested', 'Friend request sent')} />
            )}
            {status === 'requested' && (
              <PillButton big icon="schedule" label="Requested" onPress={() => run(cancelRequest, 'none', 'Friend request cancelled')} />
            )}
            {status === 'incoming' && (
              <>
                <PillButton big icon="check" label="Accept" filled onPress={() => run(acceptRequest, 'friends', `You and ${firstName} are now friends`)} />
                <PillButton big icon="close" label="Decline" onPress={() => run(declineRequest, 'none', 'Request declined')} />
              </>
            )}
            {status === 'friends' && (
              <>
                <PillButton big icon="chat-bubble-outline" label="Message" filled onPress={() => openDm(id)} />
                <PillButton big icon="person-remove" label="Unfriend" onPress={() => setConfirmUnfriend(true)} />
              </>
            )}
          </View>
        </View>

        {/* Bio and interests, only shown when filled in */}
        {(p.bio !== '' || p.interests.length > 0) && (
          <View style={styles.card}>
            <Text style={styles.title}>About</Text>
            {p.bio !== '' && <Text style={styles.body}>{p.bio}</Text>}
            {p.interests.length > 0 && (
              <View style={styles.chips}>
                {p.interests.map((item) => (
                  <Text key={item} style={styles.chip}>
                    {item}
                  </Text>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* "Are you sure?" popup before unfriending */}
      {confirmUnfriend && (
        <Dialog
          icon="person-remove"
          title={`Unfriend ${firstName}?`}
          message="They won't be told. You can send a new friend request later."
          confirmLabel="Unfriend"
          cancelLabel="Keep"
          destructive
          onClose={(ok) => {
            setConfirmUnfriend(false);
            if (ok) run(unfriend, 'none', `Removed ${firstName} from your friends`);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  scroll: { paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: 32, gap: 12 },
  card: { padding: 16, borderRadius: 12, backgroundColor: rally.surfaceContainerLowest, gap: 8, ...shadow.sm },
  name: { ...type.headlineLg, color: rally.onSurface, textAlign: 'center', marginTop: 4 },
  title: { ...type.titleMd, color: rally.onSurface },
  body: { ...type.bodyMd, color: rally.onSurface },
  muted: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  mutuals: { ...type.labelMd, color: rally.secondary, textAlign: 'center' },
  buttonRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignSelf: 'stretch' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    ...type.labelMd,
    color: rally.onSurface,
    backgroundColor: rally.surfaceContainer,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
});
