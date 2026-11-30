import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/events/avatar';
import { BottomNav } from '@/components/events/bottom-nav';
import { TopBar } from '@/components/events/top-bar';
import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import { resolveImageUrl } from '@/lib/api';
import { useChats } from '@/lib/chat/chats-store';
import { listTime, previewText } from '@/lib/chat/format';
import type { ChatSummary } from '@/lib/chat/types';
import { openDm } from '@/lib/dms/api';
import { useDms } from '@/lib/dms/dms-store';
import type { DmSummary } from '@/lib/dms/types';
import { CATEGORY_META } from '@/lib/events/format';

// One row in the list: a direct message conversation or a rally's group chat
type Row =
  | { kind: 'dm'; key: string; at: number; dm: DmSummary }
  | { kind: 'event'; key: string; at: number; chat: ChatSummary };

// Messages tab: direct messages with friends and one group chat per rally you're going to or hosting,
// mixed together with the newest activity first. Ended rallies' chats are read-only.
export default function MessagesScreen() {
  const chats = useChats();
  const dms = useDms();
  const myId = chats.myId ?? dms.myId;
  const [refreshing, setRefreshing] = useState(false);
  const refreshChats = chats.refresh;
  const refreshDms = dms.refresh;
  const refresh = useCallback(
    () => Promise.all([refreshChats(), refreshDms()]).then(() => {}),
    [refreshChats, refreshDms],
  );

  // Catch up whenever the tab comes back into view (e.g. after RSVPing to something new)
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  // Show whatever loaded; it's only an error when both lists failed
  const status =
    chats.status === 'loading' || dms.status === 'loading'
      ? 'loading'
      : chats.status === 'error' && dms.status === 'error'
        ? 'error'
        : 'ready';
  const error = chats.error ?? dms.error;
  const rows: Row[] = [
    ...dms.conversations.map(
      (dm): Row => ({ kind: 'dm', key: `dm:${dm.person.id}`, at: Date.parse(dm.lastMessage.createdAt), dm }),
    ),
    ...chats.chats.map(
      (chat): Row => ({
        kind: 'event',
        key: `event:${chat.eventId}`,
        at: Date.parse(chat.lastMessage?.createdAt ?? chat.startsAt),
        chat,
      }),
    ),
  ].sort((a, b) => b.at - a.at);

  const pullToRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  return (
    <View style={styles.screen}>
      <TopBar title="Messages" />
      {status === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator color={rally.primaryContainer} />
        </View>
      ) : status === 'error' ? (
        <View style={styles.center}>
          <MaterialIcons name="cloud-off" size={32} color={rally.onSurfaceVariant} />
          <Text style={styles.emptyText}>{error}</Text>
          <Pressable style={styles.retry} onPress={() => refresh()} accessibilityRole="button">
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.key}
          renderItem={({ item }) =>
            item.kind === 'dm' ? <DmRow dm={item.dm} myId={myId} /> : <ChatRow chat={item.chat} myId={myId} />
          }
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} tintColor={rally.primaryContainer} />}
          contentContainerStyle={rows.length === 0 ? styles.flexGrow : { paddingBottom: 8 }}
          ListHeaderComponent={
            <View style={styles.listHeader}>
              {/* Groups (teams and clubs) live in their own section with a back arrow, so this opens on top instead of replacing */}
              <Pressable
                style={({ pressed }) => [styles.groupsButton, pressed && { opacity: 0.85 }]}
                onPress={() => router.push('/groups')}
                accessibilityRole="button">
                <MaterialIcons name="groups" size={18} color={rally.primary} />
                <Text style={styles.groupsButtonText}>Groups</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.newButton, pressed && { opacity: 0.85 }]}
                onPress={() => router.push('/events/new-message')}
                accessibilityRole="button">
                <MaterialIcons name="edit" size={16} color={rally.white} />
                <Text style={styles.newButtonText}>New message</Text>
              </Pressable>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <View style={styles.emptyIcon}>
                <MaterialIcons name="forum" size={30} color={rally.primary} />
              </View>
              <Text style={styles.emptyTitle}>No chats yet</Text>
              <Text style={styles.emptyText}>
                Message a friend, or RSVP to a rally or host one, and its group chat shows up here.
              </Text>
              <Pressable style={styles.retry} onPress={() => router.replace('/events')} accessibilityRole="button">
                <Text style={styles.retryText}>Browse rallies</Text>
              </Pressable>
            </View>
          }
        />
      )}
      <BottomNav active="messages" />
    </View>
  );
}

function DmRow({ dm, myId }: { dm: DmSummary; myId: string | null }) {
  const unread = dm.unreadCount > 0;
  const last = dm.lastMessage;
  const preview = last.deleted ? 'Message deleted' : `${last.senderId === myId ? 'You: ' : ''}${last.body ?? ''}`;

  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: rally.surfaceContainerLow }]}
      onPress={() => openDm(dm.person.id)}
      accessibilityRole="button"
      accessibilityLabel={`Message with ${dm.person.fullName}${unread ? `, ${dm.unreadCount} unread` : ''}`}>
      <Avatar name={dm.person.fullName} photoUrl={dm.person.photoUrl} size={48} />
      <View style={styles.rowText}>
        <View style={styles.rowTop}>
          <Text style={[styles.title, unread && styles.titleUnread]} numberOfLines={1}>
            {dm.person.fullName}
          </Text>
          <Text style={[styles.time, unread && { color: rally.primary }]}>{listTime(last.createdAt)}</Text>
        </View>
        <View style={styles.rowTop}>
          <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>
            {preview}
          </Text>
          {unread && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{dm.unreadCount > 99 ? '99+' : dm.unreadCount}</Text>
            </View>
          )}
        </View>
        <Text style={styles.meta} numberOfLines={1}>
          {dm.canPost ? 'Direct message' : 'Direct message • Read-only'}
        </Text>
      </View>
    </Pressable>
  );
}

function ChatRow({ chat, myId }: { chat: ChatSummary; myId: string | null }) {
  const meta = CATEGORY_META[chat.category] ?? CATEGORY_META.other;
  const cover = resolveImageUrl(chat.coverImageUrl);
  const unread = chat.unreadCount > 0;
  const preview = chat.lastMessage
    ? previewText(chat.lastMessage, myId)
    : chat.closed
      ? 'No messages'
      : 'No messages yet. Say hi!';

  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: rally.surfaceContainerLow }]}
      onPress={() => router.push({ pathname: '/events/chat/[id]', params: { id: chat.eventId } })}
      accessibilityRole="button"
      accessibilityLabel={`${chat.title}${unread ? `, ${chat.unreadCount} unread` : ''}`}>
      <View style={[styles.thumb, { backgroundColor: meta.tint }]}>
        {cover ? (
          <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <MaterialIcons name={meta.icon} size={22} color={meta.color} />
        )}
        {chat.closed && (
          <View style={styles.lockBadge}>
            <MaterialIcons name="lock" size={10} color={rally.white} />
          </View>
        )}
      </View>
      <View style={styles.rowText}>
        <View style={styles.rowTop}>
          <Text style={[styles.title, unread && styles.titleUnread]} numberOfLines={1}>
            {chat.title}
          </Text>
          {chat.lastMessage && (
            <Text style={[styles.time, unread && { color: rally.primary }]}>{listTime(chat.lastMessage.createdAt)}</Text>
          )}
        </View>
        <View style={styles.rowTop}>
          <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>
            {preview}
          </Text>
          {unread && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{chat.unreadCount > 99 ? '99+' : chat.unreadCount}</Text>
            </View>
          )}
        </View>
        <Text style={styles.meta} numberOfLines={1}>
          {chat.isHost ? 'Hosting' : 'Going'} • {chat.memberCount} {chat.memberCount === 1 ? 'member' : 'members'}
          {chat.cancelled ? ' • Cancelled' : chat.closed ? ' • Ended' : ''}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  flexGrow: { flexGrow: 1 },
  listHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingVertical: 10 },
  groupsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: rally.primaryFixed,
  },
  groupsButtonText: { ...type.labelMd, color: rally.primary },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: rally.primaryContainer,
  },
  newButtonText: { ...type.labelMd, color: rally.white },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.primaryFixed,
  },
  emptyTitle: { ...type.headlineSm, color: rally.onSurface },
  emptyText: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  retry: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 10, backgroundColor: rally.primaryContainer },
  retryText: { ...type.labelMd, color: rally.white },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: rally.surfaceContainerHigh, marginLeft: GUTTER + 60 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: GUTTER, paddingVertical: 12 },
  thumb: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  lockBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.inverseSurface,
  },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { ...type.titleMd, color: rally.onSurface, flex: 1 },
  titleUnread: { fontFamily: fonts.bold },
  time: { ...type.labelSm, fontFamily: fonts.semiBold, color: rally.onSurfaceVariant },
  preview: { ...type.bodyMd, color: rally.onSurfaceVariant, flex: 1 },
  previewUnread: { color: rally.onSurface, fontFamily: fonts.semiBold },
  badge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.primaryContainer,
  },
  badgeText: { ...type.labelSm, color: rally.white },
  meta: { ...type.labelSm, fontFamily: fonts.semiBold, color: rally.onSurfaceVariant },
});
