import { MaterialIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { IconButton } from '@/components/events/icon-button';
import { TopBar } from '@/components/events/top-bar';
import { NotificationCard } from '@/components/notifications/notification-card';
import { PreferencesSheet } from '@/components/notifications/preferences-sheet';
import { GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { ApiError } from '@/lib/api';
import { useEvents } from '@/lib/events/events-store';
import { startOfDay, type IconName } from '@/lib/events/format';
import { useNow } from '@/lib/events/use-now';
import {
  dismissNotification,
  fetchNotifications,
  markAllRead,
  markRead,
  POLL_MS,
  type AppNotification,
  type NotificationCategory,
} from '@/lib/notifications/api';

type Filter = 'all' | NotificationCategory;

const FILTERS: { key: Filter; label: string; icon?: IconName }[] = [
  { key: 'all', label: 'All' },
  { key: 'events', label: 'Events & Updates', icon: 'local-activity' },
  { key: 'reminders', label: 'Reminders', icon: 'alarm' },
];

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/events');
}

// The inbox: everything the app needs to tell the user, newest first, with Claim / Pass right on waitlist offers
export default function NotificationsScreen() {
  const { claimSpot, leaveWaitlist, showToast, requestRefresh } = useEvents();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [showPreferences, setShowPreferences] = useState(false);
  const now = useNow(10_000); // keeps "12m left" and "5m ago" moving

  const load = useCallback(async () => {
    try {
      const result = await fetchNotifications();
      setItems(result.notifications);
      setUnread(result.unreadCount);
      setFailed(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return requestRefresh((n) => n + 1); // the store sends them to log in
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [requestRefresh]);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, POLL_MS);
      return () => clearInterval(timer);
    }, [load]),
  );

  async function pullToRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function setRead(item: AppNotification) {
    if (item.read) return;
    setItems((list) => list.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    setUnread((n) => Math.max(n - 1, 0));
    markRead(item.id).catch(() => {}); // the next load shows the true state
  }

  function open(item: AppNotification) {
    setRead(item);
    if (item.eventId) router.push({ pathname: '/events/[id]', params: { id: item.eventId } });
  }

  async function dismiss(item: AppNotification) {
    setItems((list) => list.filter((n) => n.id !== item.id));
    if (!item.read) setUnread((n) => Math.max(n - 1, 0));
    try {
      await dismissNotification(item.id);
    } catch {
      showToast("Couldn't remove that. Please try again.");
      load();
    }
  }

  async function readAll() {
    setItems((list) => list.map((n) => ({ ...n, read: true })));
    setUnread(0);
    try {
      await markAllRead();
    } catch {
      showToast("Couldn't update your notifications.");
      load();
    }
  }

  async function claim(item: AppNotification) {
    if (item.eventId) await claimSpot(item.eventId);
    load(); // claimed or gone, either way this card has changed
  }

  async function pass(item: AppNotification) {
    if (item.eventId && (await leaveWaitlist(item.eventId))) load();
  }

  const countFor = (key: Filter) => (key === 'all' ? items.length : items.filter((n) => n.category === key).length);
  const shown = filter === 'all' ? items : items.filter((n) => n.category === filter);
  const todayStart = startOfDay(new Date(now)).getTime();
  const today = shown.filter((n) => new Date(n.createdAt).getTime() >= todayStart);
  const earlier = shown.filter((n) => new Date(n.createdAt).getTime() < todayStart);

  const card = (item: AppNotification) => (
    <NotificationCard
      key={item.id}
      item={item}
      now={now}
      onOpen={() => open(item)}
      onDismiss={() => dismiss(item)}
      onClaim={() => claim(item)}
      onPass={() => pass(item)}
    />
  );

  return (
    <View style={styles.screen}>
      <TopBar title="Notifications" showLocation={false} showBell={false} onBack={goBack} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} tintColor={rally.primaryContainer} />}>
        <View style={styles.header}>
          <Text style={[styles.unreadPill, unread === 0 && styles.unreadPillNone]}>{unread} unread</Text>
          <View style={styles.headerBtns}>
            <Pressable style={styles.markAll} onPress={readAll} disabled={unread === 0} accessibilityRole="button" accessibilityState={{ disabled: unread === 0 }}>
              <MaterialIcons name="done-all" size={18} color={unread === 0 ? rally.surfaceDim : rally.primary} />
              <Text style={[styles.markAllText, unread === 0 && { color: rally.surfaceDim }]}>Mark all read</Text>
            </Pressable>
            <IconButton icon="tune" label="Notification preferences" onPress={() => setShowPreferences(true)} size={20} color={rally.onSurfaceVariant} style={styles.tune} />
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips} contentContainerStyle={styles.chipsRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[styles.chip, active && styles.chipActive]}>
                {f.icon && <MaterialIcons name={f.icon} size={15} color={active ? rally.white : rally.primary} />}
                <Text style={[styles.chipText, active && { color: rally.white }]}>{f.label}</Text>
                <Text style={[styles.chipCount, active && styles.chipCountActive]}>{countFor(f.key)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={rally.primaryContainer} />
          </View>
        ) : failed && items.length === 0 ? (
          <View style={styles.center}>
            <MaterialIcons name="cloud-off" size={32} color={rally.onSurfaceVariant} />
            <Text style={styles.emptyText}>Couldn&apos;t load your notifications.</Text>
            <Pressable style={styles.retry} onPress={load} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : shown.length === 0 ? (
          <View style={styles.center}>
            <MaterialIcons name="notifications-paused" size={36} color={rally.onSurfaceVariant} />
            <Text style={styles.emptyTitle}>All caught up, Hokie!</Text>
            <Text style={styles.emptyText}>{filter === 'all' ? 'Nothing new right now.' : 'Nothing here right now.'}</Text>
          </View>
        ) : (
          <>
            {today.length > 0 && <Text style={styles.section}>New (Today)</Text>}
            <View style={styles.list}>{today.map(card)}</View>
            {earlier.length > 0 && <Text style={styles.section}>Earlier</Text>}
            <View style={styles.list}>{earlier.map(card)}</View>
          </>
        )}
      </ScrollView>
      <PreferencesSheet visible={showPreferences} onClose={() => setShowPreferences(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  scroll: { paddingHorizontal: GUTTER, paddingBottom: 32 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 12, paddingBottom: 8 },
  headerBtns: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  unreadPill: { ...type.labelSm, color: rally.white, backgroundColor: rally.primaryContainer, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  unreadPillNone: { color: rally.onSurfaceVariant, backgroundColor: rally.surfaceContainerHighest },
  markAll: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 8 },
  markAllText: { ...type.labelMd, color: rally.primary },
  tune: { width: 36, height: 36 },
  chips: { marginHorizontal: -GUTTER, marginBottom: 4, flexGrow: 0 },
  chipsRow: { paddingHorizontal: GUTTER, gap: 6, paddingVertical: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: rally.surfaceContainer },
  chipActive: { backgroundColor: rally.primaryContainer, ...shadow.sm },
  chipText: { ...type.labelMd, color: rally.onSurface },
  chipCount: { ...type.labelSm, fontSize: 10, color: rally.onSurfaceVariant, backgroundColor: rally.surfaceContainerHighest, paddingHorizontal: 6, borderRadius: 999, overflow: 'hidden' },
  chipCountActive: { color: rally.white, backgroundColor: 'rgba(255,255,255,0.2)' },
  section: { ...type.headlineSm, color: rally.onSurface, marginTop: 14, marginBottom: 8 },
  list: { gap: 10 },
  center: { alignItems: 'center', gap: 8, paddingVertical: 48, paddingHorizontal: 24 },
  emptyTitle: { ...type.titleMd, color: rally.onSurface },
  emptyText: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  retry: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 10, backgroundColor: rally.primaryContainer },
  retryText: { ...type.labelMd, color: rally.white },
});
