import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fonts, rally, shadow, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import { CATEGORY_META, rsvpClosed, spotsLeft } from '@/lib/events/format';
import { isMine } from '@/lib/events/is-mine';
import { repeatLabel } from '@/lib/events/series';
import type { RallyEvent } from '@/lib/events/types';
import { useWaitlistAction } from '@/lib/events/waitlist';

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
  return Number(closed(a)) - Number(closed(b)) || b.goingCount - a.goingCount;
}

// Maroon "Happening Now" card in the carousel at the top of the Events tab
export function LiveCard({ event, width }: { event: RallyEvent; width: number }) {
  const { join } = useEvents();
  const closed = rsvpClosed(event);
  const full = spotsLeft(event) === 0;
  const waitlist = useWaitlistAction(event);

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
              {repeatLabel(event.seriesFrequency) ? ` · ${repeatLabel(event.seriesFrequency)}` : ''}
            </Text>
          </View>
          <View style={styles.thereChip}>
            <MaterialIcons name="group" size={13} color={rally.tertiaryFixed} />
            <Text style={styles.thereText}>{event.goingCount} going</Text>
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
          {isMine(event) ? (
            <View style={styles.closedChip}>
              <MaterialIcons name="star" size={14} color={rally.primaryFixed} />
              <Text style={styles.closedText}>You&apos;re hosting</Text>
            </View>
          ) : event.isGoing ? (
            <View style={styles.closedChip}>
              <MaterialIcons name="check-circle" size={14} color={rally.tertiaryFixed} />
              <Text style={[styles.closedText, { color: rally.tertiaryFixed }]}>You&apos;re going</Text>
            </View>
          ) : waitlist ? (
            <Pressable onPress={waitlist.onPress} style={styles.joinBtn} accessibilityRole="button">
              <MaterialIcons
                name={waitlist.state === 'waiting' ? 'hourglass-top' : waitlist.state === 'offer' ? 'bolt' : 'playlist-add'}
                size={15}
                color={rally.onSecondaryContainer}
              />
              <Text style={styles.joinText}>{waitlist.label}</Text>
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
