import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fonts, rally, shadow, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import { CATEGORY_META, rsvpClosed, spotsLeft } from '@/lib/events/format';
import type { RallyEvent } from '@/lib/events/types';

import { LiveDot } from './live-dot';

// Every card in the carousel is the same height so they line up side by side
export const LIVE_CARD_HEIGHT = 146;

// Fields shown on this card, used by the Events search
export function liveSearchFields(e: RallyEvent) {
  return [e.title, e.locationName, e.description, CATEGORY_META[e.category].label];
}

// Joinable events first, then ones that stopped taking RSVPs
export function liveOrder(a: RallyEvent, b: RallyEvent) {
  const closed = (e: RallyEvent) => !e.isGoing && (rsvpClosed(e) || spotsLeft(e) === 0);
  return Number(closed(a)) - Number(closed(b)) || b.checkedInCount - a.checkedInCount;
}

// Maroon "Happening Now" card in the carousel at the top of the Events tab
export function LiveCard({ event, width }: { event: RallyEvent; width: number }) {
  const { toggleCheckIn, join } = useEvents();
  const closed = rsvpClosed(event);
  const full = spotsLeft(event) === 0;

  return (
    <Pressable
      style={[styles.wrap, { width }]}
      onPress={() => router.push({ pathname: '/events/[id]', params: { id: event.id } })}>
      <LinearGradient
        colors={[rally.primaryContainer, rally.primary, rally.primary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.card}>
        <View style={styles.top}>
          <View style={styles.inline}>
            <MaterialIcons name={CATEGORY_META[event.category].icon} size={14} color="#ff99b0" />
            <Text style={styles.location} numberOfLines={1}>
              {event.locationName}
            </Text>
          </View>
          <View style={styles.thereChip}>
            <MaterialIcons name="group" size={13} color={rally.tertiaryFixed} />
            <Text style={styles.thereText}>{event.checkedInCount} there</Text>
          </View>
        </View>
        <Text style={styles.title} numberOfLines={2}>
          {event.title}
        </Text>
        {event.description && (
          <Text style={styles.desc} numberOfLines={1}>
            {event.description}
          </Text>
        )}
        <View style={styles.actions}>
          {event.isGoing ? (
            // Only people who RSVP'd can check in
            <Pressable
              onPress={() => toggleCheckIn(event.id)}
              accessibilityRole="button"
              style={[styles.hereBtn, event.myCheckedIn && { backgroundColor: rally.liveEmerald }]}>
              <MaterialIcons name="pin-drop" size={15} color={rally.white} />
              <Text style={styles.hereText}>{event.myCheckedIn ? 'Checked In ✓' : "I'm Here"}</Text>
            </Pressable>
          ) : closed || full ? (
            <View style={styles.closedChip}>
              <MaterialIcons name="lock-clock" size={14} color={rally.primaryFixed} />
              <Text style={styles.closedText}>{full ? 'Full' : 'RSVPs closed'}</Text>
            </View>
          ) : (
            <Pressable onPress={() => join(event.id)} style={styles.joinBtn} accessibilityRole="button">
              <MaterialIcons name="celebration" size={15} color={rally.onSecondaryContainer} />
              <Text style={styles.joinText}>Join In</Text>
            </Pressable>
          )}
        </View>
      </LinearGradient>
    </Pressable>
  );
}

// "Happening Now" section label with the pulsing dot
export function LiveHeader({ count }: { count: number }) {
  return (
    <View style={styles.header}>
      <LiveDot />
      <Text style={styles.headerText}>Happening Now</Text>
      <Text style={styles.headerCount}>{count}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 12, ...shadow.md },
  card: { borderRadius: 12, padding: 12, gap: 2, height: LIVE_CARD_HEIGHT },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 2 },
  location: { ...type.labelSm, color: '#ff99b0', flexShrink: 1 },
  thereChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  thereText: { ...type.labelSm, color: rally.white },
  title: { ...type.headlineSm, color: rally.white },
  desc: { ...type.bodyMd, fontSize: 13, color: rally.primaryFixed },
  actions: { flexDirection: 'row', gap: 8, marginTop: 'auto' },
  hereBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  hereText: { ...type.labelMd, color: rally.white },
  joinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: rally.secondaryContainer,
  },
  joinText: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 16, color: rally.onSecondaryContainer },
  closedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6 },
  closedText: { ...type.labelMd, color: rally.primaryFixed },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  headerText: { ...type.headlineSm, color: rally.onSurface },
  headerCount: {
    ...type.labelSm,
    color: rally.white,
    backgroundColor: rally.liveEmerald,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
});
