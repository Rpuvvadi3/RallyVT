import { MaterialIcons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Dialog, type DialogOptions } from '@/components/events/dialog';
import { TopBar } from '@/components/events/top-bar';
import { GroupEventsSection } from '@/components/groups/group-events';
import { EmptyBox, goBack, LoadBox, TypeChip } from '@/components/groups/group-parts';
import { fonts, GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { getSessionUser } from '@/lib/auth/session';
import { describeError, getGroup, getMembers, joinGroup, leaveGroup, memberName, takeGroupFlash, TYPE_META, type Group, type GroupFailure, type GroupMember } from '@/lib/groups/api';

const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', member: 'Member' } as const;

// Group details: info, Join / Leave, and (for members only) who is in the group
export default function GroupDetailsScreen() {
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<GroupMember[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [me, setMe] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<GroupFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(created ? 'Group created! You are its owner.' : null);
  const [dialog, setDialog] = useState<(DialogOptions & { run: () => void }) | null>(null);
  const latest = useRef(0);

  const load = useCallback(
    async (pull = false) => {
      const req = ++latest.current;
      if (pull) setRefreshing(true);
      else if (!group) setLoading(true);
      setError(null);
      try {
        const [g, user] = await Promise.all([getGroup(id), getSessionUser()]);
        if (req !== latest.current) return;
        setGroup(g);
        setMe(user?.id ?? null);
        setLoading(false);
        // Members are only visible to members; the owner's name is shown to everyone
        const list = g.isMember ? await getMembers(id) : null;
        if (req !== latest.current) return;
        setMembers(list);
        // The member list carries names, so only look up the ones it didn't (e.g. the owner for non-members)
        const given = Object.fromEntries((list ?? []).filter((m) => m.name).map((m) => [m.userId, m.name as string]));
        setNames((prev) => ({ ...prev, ...given }));
        const wanted = [...new Set([g.ownerId, ...(list ?? []).map((m) => m.userId)])].filter((uid) => !given[uid]);
        const found = await Promise.all(wanted.map(async (uid) => [uid, await memberName(uid)] as const));
        if (req === latest.current) setNames((prev) => ({ ...prev, ...Object.fromEntries(found) }));
      } catch (err) {
        if (req === latest.current) setError(describeError(err));
      } finally {
        if (req === latest.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [id, group],
  );

  // Also reloads when returning to this screen
  useFocusEffect(
    useCallback(() => {
      const flash = takeGroupFlash(); // e.g. "Event created and added to the group" after Create Group Event
      if (flash) setNotice(flash);
      load();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]),
  );

  async function join() {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      await joinGroup(id);
      setNotice("You've joined this group.");
      await load();
    } catch (err) {
      setActionError(describeError(err).message);
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    setDialog(null);
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await leaveGroup(id);
      if (result.groupDeleted) {
        router.replace('/groups');
        return;
      }
      setNotice(result.newOwnerId ? "You've left. Ownership passed to another member." : "You've left this group.");
      await load();
    } catch (err) {
      setActionError(describeError(err).message);
    } finally {
      setBusy(false);
    }
  }

  function confirmLeave() {
    if (!group) return;
    const owner = group.myRole === 'owner';
    const onlyMember = group.memberCount <= 1;
    setDialog({
      title: owner && onlyMember ? 'Delete this group?' : `Leave ${group.name}?`,
      message:
        owner && onlyMember
          ? "You're the only member, so leaving will permanently delete this group."
          : owner
            ? 'You are the owner. If you leave, ownership passes to another member (an admin first, otherwise whoever joined earliest).'
            : "You'll stop seeing the member list. You can rejoin any time.",
      icon: owner && onlyMember ? 'delete-outline' : 'logout',
      confirmLabel: owner && onlyMember ? 'Delete group' : 'Leave group',
      cancelLabel: 'Stay',
      destructive: true,
      run: leave,
    });
  }

  const ownerName = group ? (group.myRole === 'owner' ? 'You' : names[group.ownerId] ?? '…') : '';

  return (
    <View style={styles.screen}>
      <TopBar title={group?.name ?? 'Group'} showLocation={false} onBack={goBack} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={rally.primaryContainer} />}>
        <LoadBox loading={loading && !group} error={group ? null : error} onRetry={() => load()} label="Loading group…" />
        {error && group && (
          <Pressable style={styles.banner} onPress={() => load()} accessibilityRole="button">
            <MaterialIcons name="cloud-off" size={18} color={rally.error} />
            <Text style={[styles.bannerText, { color: rally.error }]}>{error.message} Tap to retry.</Text>
          </Pressable>
        )}
        {!group && error?.notFound && <EmptyBox icon="search-off" text="This group doesn't exist anymore." action={{ label: 'Back to Groups', onPress: () => router.replace('/groups') }} />}

        {group && (
          <>
            <View style={styles.hero}>
              <View style={styles.heroIcon}>
                <MaterialIcons name={TYPE_META[group.type].icon} size={32} color={rally.primary} />
              </View>
              <Text style={styles.title}>{group.name}</Text>
              <View style={styles.heroMeta}>
                <TypeChip type={group.type} />
                <MaterialIcons name="people" size={14} color={rally.onSurfaceVariant} />
                <Text style={styles.muted}>
                  {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                </Text>
              </View>
              <Text style={[styles.body, !group.description && { fontStyle: 'italic' }]}>{group.description || 'No description yet.'}</Text>
              <View style={styles.ownerRow}>
                <MaterialIcons name="star" size={15} color={rally.secondary} />
                <Text style={styles.muted}>
                  Owner: <Text style={styles.strong}>{ownerName}</Text>
                </Text>
              </View>
            </View>

            {!!notice && (
              <View style={[styles.banner, { backgroundColor: rally.tertiaryFixed }]} accessibilityRole="alert">
                <MaterialIcons name="check-circle" size={18} color={rally.onTertiaryFixed} />
                <Text style={[styles.bannerText, { color: rally.onTertiaryFixed }]}>{notice}</Text>
              </View>
            )}
            {!!actionError && (
              <View style={styles.banner} accessibilityRole="alert">
                <MaterialIcons name="error-outline" size={18} color={rally.error} />
                <Text style={[styles.bannerText, { color: rally.error }]}>{actionError}</Text>
              </View>
            )}

            {group.isMember && (
              <Pressable
                style={styles.chat}
                onPress={() => router.push({ pathname: '/groups/[id]/chat', params: { id: group.id, name: group.name } })}
                accessibilityRole="button">
                <MaterialIcons name="forum" size={20} color={rally.white} />
                <Text style={styles.chatText}>Open Group Chat</Text>
              </Pressable>
            )}

            {group.isMember ? (
              <Pressable style={[styles.leave, busy && { opacity: 0.6 }]} onPress={confirmLeave} disabled={busy} accessibilityRole="button">
                {busy ? <ActivityIndicator color={rally.secondary} /> : <MaterialIcons name="logout" size={18} color={rally.secondary} />}
                <Text style={styles.leaveText}>Leave group</Text>
              </Pressable>
            ) : (
              <Pressable style={[styles.join, busy && { opacity: 0.7 }]} onPress={join} disabled={busy} accessibilityRole="button">
                {busy ? <ActivityIndicator color={rally.white} /> : <MaterialIcons name="group-add" size={20} color={rally.white} />}
                <Text style={styles.joinText}>{busy ? 'Joining…' : 'Join group'}</Text>
              </Pressable>
            )}

            {group.isMember && <GroupEventsSection group={group} />}

            <Text style={styles.section}>Members</Text>
            {group.isMember && members ? (
              <View style={styles.members}>
                {members.map((m) => (
                  <View key={m.userId} style={styles.memberRow}>
                    <View style={styles.avatar}>
                      <MaterialIcons name="person" size={18} color={rally.primary} />
                    </View>
                    <Text style={styles.memberName} numberOfLines={1}>
                      {m.userId === me ? 'You' : (names[m.userId] ?? '…')}
                    </Text>
                    <View style={[styles.role, m.role !== 'member' && styles.roleStrong]}>
                      <Text style={[styles.roleText, m.role !== 'member' && { color: rally.white }]}>{ROLE_LABEL[m.role]}</Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : group.isMember ? (
              <ActivityIndicator color={rally.primaryContainer} style={{ marginTop: 12 }} />
            ) : (
              <View style={styles.locked}>
                <MaterialIcons name="lock-outline" size={20} color={rally.onSurfaceVariant} />
                <Text style={styles.muted}>Join this group to chat and see who&apos;s in it.</Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
      {dialog && <Dialog {...dialog} onClose={(ok) => (ok ? dialog.run() : setDialog(null))} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  scroll: { paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: 40 },
  hero: { alignItems: 'center', gap: 8, padding: 18, borderRadius: 16, backgroundColor: rally.surfaceContainerLowest, borderWidth: 1, borderColor: rally.cardBorder, ...shadow.sm },
  heroIcon: { width: 64, height: 64, borderRadius: 18, backgroundColor: rally.primaryFixed, alignItems: 'center', justifyContent: 'center' },
  title: { ...type.headlineLg, color: rally.onSurface, textAlign: 'center' },
  heroMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  body: { ...type.bodyMd, color: rally.onSurface, textAlign: 'center' },
  ownerRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  muted: { ...type.bodyMd, color: rally.onSurfaceVariant },
  strong: { fontFamily: fonts.bold, color: rally.onSurface },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, backgroundColor: rally.errorContainer, marginTop: 12 },
  bannerText: { ...type.labelMd, flex: 1 },
  join: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 14, backgroundColor: rally.primaryContainer, marginTop: 14, ...shadow.md },
  joinText: { ...type.titleMd, color: rally.white, fontFamily: fonts.bold },
  chat: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 14, backgroundColor: rally.secondary, marginTop: 14, ...shadow.md },
  chatText: { ...type.titleMd, color: rally.white, fontFamily: fonts.bold },
  leave: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 46, borderRadius: 14, backgroundColor: rally.burntOrangeTint, marginTop: 14 },
  leaveText: { ...type.titleMd, color: rally.secondary },
  section: { ...type.headlineSm, color: rally.onSurface, marginTop: 22, marginBottom: 8 },
  members: { gap: 8 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, backgroundColor: rally.surfaceContainerLowest, borderWidth: 1, borderColor: rally.cardBorder },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: rally.primaryFixed, alignItems: 'center', justifyContent: 'center' },
  memberName: { ...type.titleMd, color: rally.onSurface, flex: 1 },
  role: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: rally.surfaceContainer },
  roleStrong: { backgroundColor: rally.primaryContainer },
  roleText: { ...type.labelSm, color: rally.onSurfaceVariant },
  locked: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, borderRadius: 12, backgroundColor: rally.surfaceContainerLow },
});
