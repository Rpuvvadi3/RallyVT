import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fonts, rally, shadow, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import { useHostActions } from '@/lib/events/host-actions';
import {
  CATEGORY_META,
  clockParts,
  dayLabel,
  hostSubtitle,
  isLive,
  isPast,
  rsvpClosed,
  shortName,
  spotsLeft,
  timeRange,
} from '@/lib/events/format';
import { shareEvent } from '@/lib/events/links';
import { isMine } from '@/lib/events/is-mine';
import { moreDatesCount, repeatLabel } from '@/lib/events/series';
import type { RallyEvent } from '@/lib/events/types';
import { useWaitlistAction } from '@/lib/events/waitlist';

import { AvatarStack } from './avatar';
import { EventCover } from './event-cover';
import { IconButton } from './icon-button';
import { LiveDot } from './live-dot';
import { ProgressBar } from './progress-bar';

// Fields shown on this card, used by the Events search
export function cardSearchFields(e: RallyEvent) {
  return [
    e.title,
    e.locationName,
    CATEGORY_META[e.category].label,
    e.host.fullName,
    e.host.year,
    e.host.major,
    e.description,
    e.tags[0],
    ...e.friendsGoing.map((f) => f.fullName),
  ];
}

// Feed card on the browse screen: cover photo, host, friends going, capacity, RSVP toggle
export function EventCard({ event }: { event: RallyEvent }) {
  const { join, cancel, events } = useEvents();
  // A repeating event is one card (its next date): say how it repeats, and how many more dates there are to see on its page
  const repeats = repeatLabel(event.seriesFrequency);
  const moreDates = moreDatesCount(events, event, (e) => isPast(e));
  const meta = CATEGORY_META[event.category];
  const live = isLive(event);
  const left = spotsLeft(event);
  const going = event.isGoing;
  const full = left === 0 && !going;
  const closed = rsvpClosed(event) && !going;
  const { time, period } = clockParts(event.startsAt);
  const urgent = left != null && left > 0 && left <= 5;
  const waitlist = useWaitlistAction(event);

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.96 }]}
      onPress={() => router.push({ pathname: '/events/[id]', params: { id: event.id } })}>
      <EventCover event={event} style={styles.cover}>
        <LinearGradient
          colors={['transparent', 'rgba(30,35,42,0.2)', 'rgba(30,35,42,0.8)']}
          style={StyleSheet.absoluteFill}
        />
        {/* Date chip */}
        <View style={styles.dateChip}>
          <Text style={[styles.dateDay, live && { backgroundColor: rally.liveEmerald }]}>
            {live ? 'Live' : dayLabel(event.startsAt, { compact: true })}
          </Text>
          <Text style={styles.dateTime}>{time}</Text>
          <Text style={styles.datePeriod}>{period}</Text>
        </View>
        {/* Top-right badges: spots left and first hashtag */}
        <View style={styles.topRight}>
          {urgent && (
            <View style={[styles.badge, { backgroundColor: rally.secondaryFixed }]}>
              <MaterialIcons name="local-fire-department" size={14} color={rally.onSecondaryFixed} />
              <Text style={[styles.badgeText, { color: rally.onSecondaryFixed }]}>
                {left} {left === 1 ? 'spot' : 'spots'} left
              </Text>
            </View>
          )}
          {event.tags[0] && (
            <View style={[styles.badge, { backgroundColor: 'rgba(255,255,255,0.92)' }]}>
              <Text style={[styles.badgeText, { color: rally.onSurface }]}>#{event.tags[0]}</Text>
            </View>
          )}
        </View>
        {/* Location overlay */}
        <View style={styles.coverBottom}>
          <View style={styles.coverLocation}>
            <MaterialIcons name={meta.icon} size={16} color={rally.secondaryContainer} />
            <Text style={styles.coverLocationText} numberOfLines={2}>
              {event.locationName}
            </Text>
          </View>
          <Text style={styles.categoryChip}>{meta.label}</Text>
        </View>
      </EventCover>

      <View style={styles.body}>
        <View>
          <View style={styles.titleRow}>
            <Text style={styles.title}>{event.title}</Text>
            <IconButton
              icon="share"
              label="Share event"
              onPress={() => shareEvent(event)}
              size={20}
              color={rally.onSurfaceVariant}
            />
          </View>
          <View style={styles.hostRow}>
            <Text style={styles.hostLabel}>Host:</Text>
            <Text style={styles.hostName}>
              {shortName(event.host.fullName)}
              {hostSubtitle(event) ? ` (${hostSubtitle(event)})` : ''}
            </Text>
            <MaterialIcons name="verified" size={15} color={rally.primary} accessibilityLabel="Verified VT student" />
          </View>
          {repeats && (
            <View style={styles.repeatRow} accessibilityLabel={`${repeats}${moreDates > 0 ? `, ${moreDates} more ${moreDates === 1 ? 'date' : 'dates'}` : ''}`}>
              <MaterialIcons name="event-repeat" size={15} color={rally.secondary} />
              <Text style={styles.repeatText}>
                {repeats}
                {moreDates > 0 ? ` · ${moreDates} more ${moreDates === 1 ? 'date' : 'dates'}` : ''}
              </Text>
            </View>
          )}
        </View>

        {event.description && (
          <Text style={styles.description} numberOfLines={2}>
            {event.description}
          </Text>
        )}

        {event.friendsGoing.length > 0 && (
          <View style={styles.infoBox}>
            <AvatarStack people={event.friendsGoing.slice(0, 3)} size={24} />
            <Text style={styles.infoText}>
              <Text style={{ fontFamily: fonts.semiBold, color: rally.secondary }}>
                {event.friendsGoing.length} {event.friendsGoing.length === 1 ? 'friend' : 'friends'} going
              </Text>{' '}
              ({event.friendsGoing.map((f) => f.fullName.split(' ')[0]).join(', ')})
            </Text>
          </View>
        )}

        {event.capacity != null ? (
          <View style={{ gap: 6 }}>
            <View style={styles.capacityRow}>
              <Text style={styles.mutedLabel}>Capacity filled</Text>
              <Text style={styles.strongLabel}>
                {event.goingCount} of {event.capacity} filled
              </Text>
            </View>
            <ProgressBar value={event.goingCount / event.capacity} />
          </View>
        ) : (
          <View style={[styles.infoBox, { justifyContent: 'space-between' }]}>
            <View style={styles.inline}>
              <View style={styles.countBubble}>
                <Text style={styles.countBubbleText}>{event.goingCount}</Text>
              </View>
              <View>
                <Text style={styles.strongLabel}>{event.goingCount} Hokies attending</Text>
                <Text style={[styles.mutedLabel, { fontSize: 10 }]}>No cap on spots</Text>
              </View>
            </View>
            <View style={styles.dropIn}>
              {live && <LiveDot size={6} />}
              <Text style={[styles.badgeText, { color: rally.liveEmerald }]}>Open Drop-in</Text>
            </View>
          </View>
        )}

        <View style={styles.footer}>
          {isMine(event) ? (
            <View style={[styles.inline, { flex: 1 }]}>
              <MaterialIcons name="star" size={16} color={rally.secondary} />
              <Text style={[styles.strongLabel, { color: rally.secondary }]}>You&apos;re hosting • {event.savedCount} saved</Text>
            </View>
          ) : going ? (
            <View style={[styles.inline, { flex: 1 }]}>
              <MaterialIcons name="check-circle" size={16} color={rally.liveEmerald} />
              <Text style={[styles.strongLabel, { color: rally.liveEmerald }]}>You&apos;re going</Text>
            </View>
          ) : (
            <View style={[styles.inline, { flex: 1 }]}>
              <MaterialIcons name="schedule" size={16} color={rally.secondary} />
              <Text style={styles.mutedLabel}>
                {timeRange(event)}
              </Text>
            </View>
          )}
          {isMine(event) ? (
            <EditButton id={event.id} />
          ) : waitlist ? (
            <WaitlistButton action={waitlist} />
          ) : (
            <RsvpButton
              going={going}
              disabledLabel={full ? 'Full' : closed ? 'Closed' : null}
              onJoin={() => join(event.id)}
              onCancel={() => cancel(event.id)}
            />
          )}
        </View>
      </View>
    </Pressable>
  );
}

// Shown in place of the RSVP button on events the user is hosting
export function EditButton({ id }: { id: string }) {
  const { openEdit } = useHostActions();
  return (
    <Pressable
      onPress={() => openEdit(id)}
      accessibilityRole="button"
      style={({ pressed }) => [styles.rsvpBtn, styles.rsvpBtnCancel, pressed && { transform: [{ scale: 0.96 }] }]}>
      <MaterialIcons name="edit" size={15} color={rally.primary} />
      <Text style={[styles.rsvpText, { color: rally.primary }]}>Edit</Text>
    </Pressable>
  );
}

// "Join Waitlist" / "#3 on Waitlist" / "Claim Spot", shown in place of the RSVP button on cards and list rows
export function WaitlistButton({ action }: { action: NonNullable<ReturnType<typeof useWaitlistAction>> }) {
  const waiting = action.state === 'waiting';
  return (
    <Pressable
      onPress={action.onPress}
      accessibilityRole="button"
      accessibilityHint={waiting ? 'Leave the waitlist' : undefined}
      style={({ pressed }) => [
        styles.rsvpBtn,
        waiting ? styles.rsvpBtnCancel : action.state === 'offer' ? styles.rsvpBtnClaim : styles.rsvpBtnJoin,
        pressed && { transform: [{ scale: 0.96 }] },
      ]}>
      <MaterialIcons
        name={waiting ? 'hourglass-top' : action.state === 'offer' ? 'bolt' : 'playlist-add'}
        size={16}
        color={waiting ? rally.primary : rally.white}
      />
      <Text style={[styles.rsvpText, { color: waiting ? rally.primary : rally.white }]}>{action.label}</Text>
    </Pressable>
  );
}

// "+ RSVP" / "Cancel RSVP" button used on cards and list rows
export function RsvpButton({
  going,
  disabledLabel,
  onJoin,
  onCancel,
}: {
  going: boolean;
  disabledLabel?: string | null;
  onJoin: () => void;
  onCancel: () => void;
}) {
  const disabled = !going && !!disabledLabel;
  return (
    <Pressable
      disabled={disabled}
      onPress={going ? onCancel : onJoin}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.rsvpBtn,
        going ? styles.rsvpBtnCancel : disabled ? styles.rsvpBtnDisabled : styles.rsvpBtnJoin,
        pressed && { transform: [{ scale: 0.96 }] },
      ]}>
      {!going && !disabled && <MaterialIcons name="add" size={16} color={rally.white} />}
      <Text style={[styles.rsvpText, { color: going ? rally.primary : rally.white }]}>
        {going ? 'Cancel RSVP' : (disabledLabel ?? 'RSVP')}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Border + shadow so white cards stand out from the light gray page. No overflow: 'hidden' here: on iOS it hides
  // the shadow, so the cover rounds its own top corners instead.
  card: { backgroundColor: rally.surfaceContainerLowest, borderRadius: 12, borderWidth: 1, borderColor: rally.cardBorder, ...shadow.md },
  cover: { height: 124, borderTopLeftRadius: 11, borderTopRightRadius: 11 },
  dateChip: {
    position: 'absolute',
    top: 10,
    left: 10,
    width: 50,
    borderRadius: 8,
    overflow: 'hidden',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.95)',
  },
  dateDay: {
    ...type.labelSm,
    fontSize: 10,
    fontFamily: fonts.extraBold,
    textTransform: 'uppercase',
    color: rally.white,
    backgroundColor: rally.primary,
    width: '100%',
    textAlign: 'center',
    paddingVertical: 2,
  },
  dateTime: { ...type.headlineSm, lineHeight: 18, color: rally.onSurface, paddingTop: 1 },
  datePeriod: { ...type.labelSm, fontSize: 10, color: rally.onSurfaceVariant, paddingBottom: 4 },
  topRight: { position: 'absolute', top: 10, right: 10, alignItems: 'flex-end', gap: 4 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: { ...type.labelSm },
  coverBottom: {
    position: 'absolute',
    bottom: 10,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  coverLocation: { flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1 },
  coverLocationText: { ...type.labelMd, color: rally.white, flexShrink: 1 },
  categoryChip: {
    ...type.labelSm,
    color: 'rgba(255,255,255,0.92)',
    backgroundColor: 'rgba(0,0,0,0.4)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  body: { padding: 12, gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  title: { ...type.headlineSm, color: rally.onSurface, flex: 1 },
  repeatRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  repeatText: { ...type.labelMd, color: rally.secondary },
  hostRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginTop: 2 },
  hostLabel: { ...type.labelMd, color: rally.onSurfaceVariant },
  hostName: { ...type.labelMd, color: rally.onSurface, flexShrink: 1 },
  description: { ...type.bodyMd, color: rally.onSurfaceVariant },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: rally.surfaceContainerLow,
    padding: 8,
    borderRadius: 8,
  },
  infoText: { ...type.bodyMd, fontSize: 13, color: rally.onSurface, flex: 1 },
  capacityRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mutedLabel: { ...type.labelSm, color: rally.onSurfaceVariant },
  strongLabel: { ...type.labelSm, color: rally.onSurface },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  countBubble: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: rally.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBubbleText: { ...type.labelSm, color: rally.white },
  dropIn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(16,185,129,0.1)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rsvpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 8,
  },
  rsvpBtnJoin: { backgroundColor: rally.primaryContainer, ...shadow.sm },
  rsvpBtnClaim: { backgroundColor: rally.secondary, ...shadow.sm },
  rsvpBtnCancel: { backgroundColor: rally.surfaceContainerLowest, borderWidth: 1.5, borderColor: rally.primary },
  rsvpBtnDisabled: { backgroundColor: rally.surfaceDim },
  rsvpText: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 16 },
});
