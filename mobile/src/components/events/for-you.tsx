import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { dayAndClock, type IconName } from '@/lib/events/format';
import type { Recommendation, RecommendationReason } from '@/lib/events/recommendations';

import { EventCover } from './event-cover';

const CARD_WIDTH = 220;
const COVER_HEIGHT = 92;

const REASON_ICONS: Record<RecommendationReason['type'], IconName> = {
  friends: 'group',
  group: 'groups',
  category: 'history',
  host: 'person',
  interest: 'favorite-border',
  similar: 'bookmark-border',
};

// "For You" row on the Events tab: recommended rallies, each saying why it was picked. Renders nothing when empty.
export function ForYouRow({ items }: { items: Recommendation[] }) {
  if (items.length === 0) return null;
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <MaterialIcons name="auto-awesome" size={18} color={rally.secondary} />
        <Text style={styles.headerText}>For You</Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -GUTTER }}
        contentContainerStyle={styles.row}
        snapToInterval={CARD_WIDTH + 12}
        decelerationRate="fast">
        {items.map((item) => (
          <ForYouCard key={item.event.id} item={item} />
        ))}
      </ScrollView>
    </View>
  );
}

function ForYouCard({ item: { event, reason } }: { item: Recommendation }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
      onPress={() => router.push({ pathname: '/events/[id]', params: { id: event.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${dayAndClock(event.startsAt)}. ${reason.text}`}>
      <EventCover event={event} style={styles.cover} iconSize={36}>
        <View style={styles.when}>
          <Text style={styles.whenText}>{dayAndClock(event.startsAt)}</Text>
        </View>
      </EventCover>
      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={2}>
          {event.title}
        </Text>
        <Text style={styles.place} numberOfLines={1}>
          {event.locationName}
        </Text>
        <View style={styles.reason}>
          <MaterialIcons name={REASON_ICONS[reason.type] ?? 'auto-awesome'} size={14} color={rally.primary} />
          <Text style={styles.reasonText} numberOfLines={1}>
            {reason.text}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  headerText: { ...type.headlineSm, color: rally.onSurface },
  row: { paddingHorizontal: GUTTER, gap: 12, paddingBottom: 4 },
  card: {
    width: CARD_WIDTH,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainerLowest,
    ...shadow.sm,
  },
  cover: { height: COVER_HEIGHT, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  when: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  whenText: { ...type.labelSm, color: rally.white },
  body: { padding: 10, gap: 2 },
  // Two lines' worth of room for every title, so cards in the row stay the same height
  title: { ...type.titleMd, color: rally.onSurface, minHeight: 40 },
  place: { ...type.labelSm, color: rally.onSurfaceVariant },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    backgroundColor: rally.primaryFixed,
  },
  reasonText: { ...type.labelSm, color: rally.primary, flexShrink: 1 },
});
