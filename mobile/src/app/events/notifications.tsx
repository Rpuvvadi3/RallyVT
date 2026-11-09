import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { openPerson, PersonRow } from '@/components/friends/person-row';
import { TopBar } from '@/components/events/top-bar';
import { GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { type FriendNotifications, getNotifications, markNotificationsSeen } from '@/lib/friends/api';
import { goBack } from '@/lib/navigation';

// "Raaga sent you a friend request" or "Raaga and 2 others sent you friend requests"
function requestsText(count: number, names: string[]) {
  const first = names[0] ?? 'Someone';
  if (count === 1) return `${first} sent you a friend request`;
  const others = count - 1;
  return `${first} and ${others} ${others === 1 ? 'other' : 'others'} sent you friend requests`;
}

// Notifications page: one row for pending friend requests, then "accepted your request" rows
export default function NotificationsScreen() {
  const [data, setData] = useState<FriendNotifications | null>(null);
  const [error, setError] = useState('');

  // Load notifications once, then mark the "accepted" ones as seen so the bell badge clears
  useEffect(() => {
    let active = true;
    getNotifications()
      .then((n) => {
        if (!active) return;
        setData(n);
        markNotificationsSeen().catch(() => {});
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  // True once loaded with no requests and no accepted notices, to show the empty state
  const empty = data != null && data.requests.count === 0 && data.accepted.length === 0;

  return (
    <View style={styles.screen}>
      <TopBar title="Notifications" showLocation={false} onBack={() => goBack()} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {data == null && error === '' && <ActivityIndicator style={{ padding: 32 }} color={rally.primaryContainer} />}
        {error !== '' && <Text style={styles.muted}>{error}</Text>}

        {/* Empty state */}
        {empty && (
          <View style={styles.empty}>
            <MaterialIcons name="notifications-none" size={32} color={rally.onSurfaceVariant} />
            <Text style={styles.muted}>You&apos;re all caught up. Friend requests will show up here.</Text>
          </View>
        )}

        {/* All pending friend requests stacked into one row */}
        {data != null && data.requests.count > 0 && (
          <Pressable
            style={[styles.card, styles.requestRow]}
            onPress={() => router.push({ pathname: '/profile-setup', params: { tab: 'friends' } })}
            accessibilityRole="button">
            <View style={styles.iconCircle}>
              <MaterialIcons name="person-add" size={20} color={rally.primary} />
            </View>
            <Text style={[styles.body, { flex: 1 }]}>{requestsText(data.requests.count, data.requests.names)}</Text>
            <MaterialIcons name="chevron-right" size={20} color={rally.onSurfaceVariant} />
          </Pressable>
        )}

        {/* People who accepted my friend requests */}
        {data != null && data.accepted.length > 0 && (
          <View style={styles.card}>
            {data.accepted.map((a, i) => (
              <PersonRow
                key={a.person.id}
                person={a.person}
                subtitle="Accepted your friend request"
                colorIndex={i}
                onPress={() => openPerson(a.person.id)}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  scroll: { paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: 32, gap: 12 },
  card: { paddingHorizontal: 12, paddingVertical: 2, borderRadius: 12, backgroundColor: rally.surfaceContainerLowest, ...shadow.sm },
  requestRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.primaryFixed,
  },
  body: { ...type.bodyMd, color: rally.onSurface },
  muted: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
});
