import { MaterialIcons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BottomNav } from '@/components/events/bottom-nav';
import { byStartDesc, EventRow, HostRow, StatsCard } from '@/components/events/my-event-rows';
import { LoadState, useRefreshOnFocus } from '@/components/events/load-state';
import { TopBar } from '@/components/events/top-bar';
import { GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import { isPast } from '@/lib/events/format';
import { isMine } from '@/lib/events/is-mine';
import { useNow } from '@/lib/events/use-now';
import type { RallyEvent } from '@/lib/events/types';

type Filter = 'all' | 'attended' | 'hosted';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'attended', label: 'Attended' },
  { value: 'hosted', label: 'Hosted' },
];

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/events/mine');
}

// History: everything that's over — events attended, rallies hosted, and cancellations.
// Saved events you didn't go to aren't shown (they stay in event_saves for the host's count).
export default function HistoryScreen() {
  const { events, refreshing, refresh } = useEvents();
  useRefreshOnFocus();
  const params = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<Filter>(
    FILTERS.some((f) => f.value === params.filter) ? (params.filter as Filter) : 'all',
  );

  const now = useNow();
  const over = (e: RallyEvent) => isPast(e, now);
  const attended = events.filter((e) => !isMine(e) && e.isGoing && e.status === 'active' && over(e));
  const hosted = events.filter((e) => isMine(e) && (over(e) || e.status === 'cancelled'));
  // Events you RSVP'd to that the host cancelled, once their date has passed
  const cancelledGoing = events.filter((e) => !isMine(e) && e.isGoing && e.status === 'cancelled' && over(e));

  const lists: Record<Filter, RallyEvent[]> = {
    all: [...attended, ...hosted, ...cancelledGoing],
    attended,
    hosted,
  };
  const shown = [...lists[filter]].sort(byStartDesc);
  const hostedCount = hosted.filter((e) => e.status === 'active').length;

  // Group by month: "October 2026"
  const groups: { month: string; items: RallyEvent[] }[] = [];
  for (const e of shown) {
    const month = new Date(e.startsAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const last = groups[groups.length - 1];
    if (last?.month === month) last.items.push(e);
    else groups.push({ month, items: [e] });
  }

  return (
    <View style={styles.screen}>
      <TopBar title="History" showLocation={false} onBack={goBack} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh()} tintColor={rally.primaryContainer} />}>
        <LoadState />
        <StatsCard attended={attended} hostedCount={hostedCount} />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chips}>
          {FILTERS.map((f) => (
            <Pressable
              key={f.value}
              onPress={() => setFilter(f.value)}
              style={[styles.chip, filter === f.value && styles.chipActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: filter === f.value }}>
              <Text style={[styles.chipText, filter === f.value && { color: rally.white }]}>
                {f.label} ({lists[f.value].length})
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {groups.length ? (
          groups.map((g) => (
            <View key={g.month} style={{ gap: 10 }}>
              <Text style={styles.month}>{g.month}</Text>
              {g.items.map((e) => (isMine(e) ? <HostRow key={e.id} event={e} /> : <EventRow key={e.id} event={e} />))}
            </View>
          ))
        ) : (
          <View style={styles.empty}>
            <MaterialIcons name="history" size={32} color={rally.onSurfaceVariant} />
            <Text style={styles.emptyText}>Nothing here yet. Past events will show up after they end.</Text>
          </View>
        )}
      </ScrollView>
      <BottomNav active="mine" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  scroll: { paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: 32, gap: 12 },
  chipScroll: { marginHorizontal: -GUTTER },
  chips: { gap: 6, paddingHorizontal: GUTTER },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: rally.surfaceContainerLowest,
    ...shadow.sm,
  },
  chipActive: { backgroundColor: rally.primary },
  chipText: { ...type.labelMd, color: rally.onSurface },
  month: { ...type.labelSm, color: rally.onSurfaceVariant, textTransform: 'uppercase', letterSpacing: 1, marginTop: 4 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
  emptyText: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
});
