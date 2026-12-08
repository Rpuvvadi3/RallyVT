import { MaterialIcons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/events/avatar';
import { Dialog } from '@/components/events/dialog';
import { TopBar } from '@/components/events/top-bar';
import { PillButton } from '@/components/friends/person-row';
import { GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { INTERESTS } from '@/constants/interests';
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
import { blockUser, unblockUser } from '@/lib/safety/api';
import type { IconName } from '@/lib/events/format';

// Icon for an interest chip, from the same list Edit Profile uses (a star if it's not in the list)
function interestIcon(label: string): IconName {
  return INTERESTS.find((item) => item.label === label)?.icon ?? 'star';
}

// One small card with an icon, a label like "YEAR", and its value
function InfoTile({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View style={[styles.card, styles.tile]}>
      <View style={styles.inline}>
        <MaterialIcons name={icon} size={16} color={rally.primaryContainer} />
        <Text style={styles.tileLabel}>{label}</Text>
      </View>
      <Text style={styles.tileValue}>{value}</Text>
    </View>
  );
}

// Someone's read-only profile with one friend button (Add, Requested, Accept/Decline, Friends, or Edit Profile)
export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { showToast } = useEvents();
  const [data, setData] = useState<PersonProfile | null>(null);
  const [status, setStatus] = useState<FriendStatus>('none');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmUnfriend, setConfirmUnfriend] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);

  // Load this person's profile and how you're connected
  useEffect(() => {
    let active = true;
    getPerson(id)
      .then((p) => {
        if (!active) return;
        setData(p);
        setStatus(p.friendStatus);
        setBlocked(!!p.blockedByMe);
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

  // Short names for the profile, the mutual friends line, and whether they host events
  const p = data.profile;
  const firstName = p.fullName.split(' ')[0];
  const mutuals = mutualsLine(data.mutuals);
  const isHost = p.hostedCount > 0;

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

  // Block or unblock, then show the result
  async function toggleBlock(block: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      if (block) {
        const reply = await blockUser(id);
        setStatus(reply.friendStatus);
        showToast(`Blocked ${firstName}`);
      } else {
        await unblockUser(id);
        showToast(`Unblocked ${firstName}`);
      }
      setBlocked(block);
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
        {/* Header card: maroon-to-orange banner, photo, name, host badge, pronouns, mutual friends, friend button */}
        <View style={[styles.card, styles.header]}>
          <LinearGradient
            colors={[rally.primary, rally.primaryContainer, rally.secondary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.banner}
          />
          <View style={styles.photo}>
            <Avatar name={p.fullName} photoUrl={p.photoUrl} size={96} ring={rally.white} />
          </View>

          <View style={styles.inline}>
            <Text style={styles.name}>{p.fullName}</Text>
            {isHost && <MaterialIcons name="verified" size={20} color={rally.primary} accessibilityLabel="Verified host" />}
          </View>
          {isHost && (
            <View style={styles.inline}>
              <MaterialIcons name="emoji-events" size={14} color={rally.secondary} />
              <Text style={styles.labelMuted}>
                Hosted {p.hostedCount} {p.hostedCount === 1 ? 'rally' : 'rallies'}
              </Text>
            </View>
          )}
          {p.pronouns !== '' && <Text style={styles.pronouns}>{p.pronouns}</Text>}
          {mutuals !== '' && <Text style={styles.mutuals}>{mutuals}</Text>}

          {blocked && (
            <View style={styles.buttonRow}>
              <PillButton big icon="block" label="Unblock" onPress={() => toggleBlock(false)} />
            </View>
          )}
          <View style={[styles.buttonRow, blocked && styles.hidden]}>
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
          {status !== 'self' && !blocked && (
            <Pressable onPress={() => setConfirmBlock(true)} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.blockLink}>Block {firstName}</Text>
            </Pressable>
          )}
        </View>

        {/* Year and major side by side; a tile is left out when that field is empty */}
        {(p.year !== '' || p.major !== '') && (
          <View style={styles.tileRow}>
            {p.year !== '' && <InfoTile icon="school" label="YEAR" value={p.year} />}
            {p.major !== '' && <InfoTile icon="menu-book" label="MAJOR" value={p.major} />}
          </View>
        )}

        {/* Bio card, only shown when they wrote one */}
        {p.bio !== '' && (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>ABOUT</Text>
            <Text style={styles.body}>{p.bio}</Text>
          </View>
        )}

        {/* Interest chips with their icons, only shown when they picked some */}
        {p.interests.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>INTERESTS</Text>
            <View style={styles.chips}>
              {p.interests.map((item) => (
                <View key={item} style={styles.chip}>
                  <MaterialIcons name={interestIcon(item)} size={14} color={rally.primaryContainer} />
                  <Text style={styles.chipText}>{item}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>

      {/* "Are you sure?" popup before blocking */}
      {confirmBlock && (
        <Dialog
          icon="block"
          title={`Block ${firstName}?`}
          message="Neither of you will be able to message the other or send friend requests, and you won't see their messages in event or group chats. They won't be told."
          confirmLabel="Block"
          cancelLabel="Cancel"
          destructive
          onClose={(ok) => {
            setConfirmBlock(false);
            if (ok) toggleBlock(true);
          }}
        />
      )}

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
  // Header card: no top padding so the banner sits flush; the photo overlaps the banner's bottom edge
  header: { alignItems: 'center', paddingTop: 0, overflow: 'hidden' },
  banner: { alignSelf: 'stretch', height: 72, marginHorizontal: -16 },
  photo: { marginTop: -48 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { ...type.headlineLg, color: rally.onSurface, textAlign: 'center' },
  labelMuted: { ...type.labelMd, color: rally.onSurfaceVariant },
  pronouns: {
    ...type.labelMd,
    color: rally.primary,
    backgroundColor: rally.primaryFixed,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  mutuals: { ...type.labelMd, color: rally.secondary, textAlign: 'center' },
  buttonRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignSelf: 'stretch' },
  hidden: { display: 'none' },
  blockLink: { ...type.labelMd, color: rally.onSurfaceVariant, marginTop: 4, textDecorationLine: 'underline' },
  tileRow: { flexDirection: 'row', gap: 12 },
  tile: { flex: 1, gap: 4 },
  tileLabel: { ...type.labelSm, color: rally.onSurfaceVariant },
  tileValue: { ...type.titleMd, color: rally.onSurface },
  sectionLabel: { ...type.labelSm, color: rally.onSurfaceVariant },
  body: { ...type.bodyMd, color: rally.onSurface },
  muted: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: rally.surfaceContainer,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  chipText: { ...type.labelMd, color: rally.onSurface },
});
