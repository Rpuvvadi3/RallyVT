import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AttendeesSheet } from '@/components/events/attendees-sheet';
import { Avatar, AvatarStack } from '@/components/events/avatar';
import { EventCover } from '@/components/events/event-cover';
import { MiniMap } from '@/components/events/event-map';
import { IconButton } from '@/components/events/icon-button';
import { LiveDot } from '@/components/events/live-dot';
import { ProgressBar } from '@/components/events/progress-bar';
import { TopBar } from '@/components/events/top-bar';
import { fonts, GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { useEvent, useEvents } from '@/lib/events/events-store';
import {
  cancelDeadline,
  cancelWindowOpen,
  CATEGORY_META,
  clock,
  whenPhrase,
  dayLabel,
  distanceLabel,
  fullDate,
  hostSubtitle,
  isLive,
  isPast,
  rsvpClosed,
  spotsLeft,
  timeRange,
  walkMinutes,
} from '@/lib/events/format';
import { openDirections, shareEvent } from '@/lib/events/links';
import type { RallyEvent } from '@/lib/events/types';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/events');
}

// Event details + RSVP. Switches to a read-only "ended" view once the event is over.
export default function EventDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);

  if (!event) {
    return (
      <View style={styles.screen}>
        <TopBar title="Event Details" showLocation={false} onBack={goBack} />
        <View style={styles.notFound}>
          <MaterialIcons name="event-busy" size={40} color={rally.onSurfaceVariant} />
          <Text style={styles.bodyMuted}>We couldn&apos;t find that event.</Text>
        </View>
      </View>
    );
  }
  return <EventDetails event={event} />;
}

function EventDetails({ event }: { event: RallyEvent }) {
  const insets = useSafeAreaInsets();
  const { join, cancel, toggleSave, toggleCheckIn, showToast, origin, originIsUser } = useEvents();
  const [showAttendees, setShowAttendees] = useState(false);
  const meta = CATEGORY_META[event.category];
  const live = isLive(event);
  const ended = isPast(event);
  const left = spotsLeft(event);
  const going = event.isGoing;
  const full = left === 0 && !going;
  const closed = rsvpClosed(event) && !going;
  const deadline = event.rsvpDeadline ?? event.startsAt;
  const cancelBy = whenPhrase(cancelDeadline(event));
  const friendNames = event.friendsGoing.slice(0, 2).map((f) => f.fullName);
  const others = Math.max(event.goingCount - friendNames.length, 0);
  const fromLabel = originIsUser ? 'From you' : 'From Drillfield';

  const helper = going
    ? cancelWindowOpen(event)
      ? `You're going! Free to cancel until ${cancelBy}`
      : `You're going! The cancel window closed ${cancelBy}`
    : closed
      ? `RSVPs closed at ${clock(deadline)}`
      : full
        ? 'All spots are taken right now'
        : cancelWindowOpen(event)
          ? `Free to attend • Cancel anytime before ${cancelBy}`
          : 'Free to attend • The cancel window has closed';

  return (
    <View style={styles.screen}>
      <TopBar title="Event Details" showLocation={false} onBack={goBack} />
      <ScrollView contentContainerStyle={{ paddingBottom: 120 + insets.bottom }} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <EventCover event={event} style={styles.hero} iconSize={96}>
          <LinearGradient
            colors={['transparent', 'rgba(103,2,43,0.3)', 'rgba(103,2,43,0.95)']}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.heroTop}>
            <View style={styles.glassPill}>
              {live && <LiveDot />}
              <Text style={styles.glassPillText}>{live ? 'Happening Now' : ended ? 'Ended' : dayLabel(event.startsAt)}</Text>
              {!ended && <Text style={styles.glassPillSub}>• {clock(event.startsAt)}</Text>}
            </View>
            {!ended && (
              <View style={styles.heroBtns}>
                <IconButton
                  icon={event.isSaved ? 'bookmark' : 'bookmark-border'}
                  label={event.isSaved ? 'Remove from saved' : 'Save rally'}
                  onPress={() => toggleSave(event.id)}
                  size={20}
                  color={event.isSaved ? rally.primary : rally.onSurface}
                  style={styles.glassBtn}
                />
                <IconButton icon="ios-share" label="Share" onPress={() => shareEvent(event)} size={20} style={styles.glassBtn} />
              </View>
            )}
          </View>
          <View style={styles.heroBottom}>
            <Text style={styles.categoryTag}>{meta.label}</Text>
            <Text style={styles.heroTitle}>{event.title}</Text>
            <View style={styles.inline}>
              <MaterialIcons name={ended ? 'event' : 'schedule'} size={16} color={rally.tertiaryFixed} />
              <Text style={styles.heroTime}>
                {fullDate(event.startsAt)} • {ended ? `Ended • ${clock(event.startsAt)}` : timeRange(event)}
              </Text>
            </View>
          </View>
        </EventCover>

        {/* Live check-in ticker */}
        {live && (
          <View style={styles.ticker}>
            <View style={[styles.inline, { flex: 1 }]}>
              <LiveDot color={rally.secondary} size={10} />
              <Text style={styles.tickerText}>{event.checkedInCount} Hokies checked in right now</Text>
            </View>
            {/* Only people who RSVP'd can check in */}
            {going && (
              <Pressable
                onPress={() => toggleCheckIn(event.id)}
                accessibilityRole="button"
                style={[styles.checkInBtn, event.myCheckedIn && { backgroundColor: rally.liveEmerald }]}>
                <MaterialIcons name="pin-drop" size={14} color={event.myCheckedIn ? rally.white : rally.secondary} />
                <Text style={[styles.checkInText, event.myCheckedIn && { color: rally.white }]}>
                  {event.myCheckedIn ? 'Checked In ✓' : "I'm Here"}
                </Text>
              </Pressable>
            )}
          </View>
        )}

        <View style={styles.content}>
          {/* Host */}
          <View style={[styles.card, styles.hostCard]}>
            <View>
              <Avatar name={event.host.fullName} photoUrl={event.host.photoUrl} size={44} />
              {!ended && <View style={styles.onlineDot} />}
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={styles.titleText}>{event.host.fullName}</Text>
              {hostSubtitle(event) !== '' && <Text style={styles.hostDetail}>{hostSubtitle(event)}</Text>}
              <View style={[styles.inline, { gap: 3 }]}>
                <MaterialIcons name="verified" size={13} color={rally.primary} />
                <Text style={styles.labelMuted}>Verified VT student</Text>
              </View>
              <View style={[styles.inline, { gap: 3 }]}>
                <MaterialIcons name="emoji-events" size={13} color={rally.secondary} />
                <Text style={styles.labelMuted}>
                  Hosted {event.host.hostedCount} {event.host.hostedCount === 1 ? 'rally' : 'rallies'}
                </Text>
              </View>
            </View>
            <IconButton
              icon="chat-bubble-outline"
              label={`Message ${event.host.fullName.split(' ')[0]}`}
              onPress={() => showToast(`Messaging ${event.host.fullName.split(' ')[0]} is coming soon`)}
              size={18}
              color={rally.primary}
              style={styles.messageBtn}
            />
          </View>

          {/* Capacity / attendance */}
          <View style={styles.card}>
            {ended ? (
              <View>
                <Text style={styles.overline}>Attendance</Text>
                <View style={styles.baselineRow}>
                  <Text style={styles.bigNumber}>{event.goingCount}</Text>
                  <Text style={styles.ofText}>Hokies went</Text>
                </View>
                {event.checkedInCount > 0 && (
                  <Text style={styles.labelMuted}>{event.checkedInCount} checked in at the event</Text>
                )}
              </View>
            ) : (
              <>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.overline}>Session Capacity</Text>
                    <View style={styles.baselineRow}>
                      <Text style={styles.bigNumber}>{event.goingCount}</Text>
                      <Text style={styles.ofText}>
                        {event.capacity != null ? `/ ${event.capacity} Spots Filled` : 'Hokies going'}
                      </Text>
                    </View>
                  </View>
                  <Text
                    style={[styles.urgencyPill, going && { backgroundColor: rally.tertiaryFixed, color: rally.onTertiaryFixed }]}>
                    {going
                      ? "🎉 You're in!"
                      : left == null
                        ? '✨ Open to all'
                        : left === 0
                          ? 'Full'
                          : `🔥 ${left} ${left === 1 ? 'spot' : 'spots'} left!`}
                  </Text>
                </View>
                {event.capacity != null && (
                  <>
                    <ProgressBar value={event.goingCount / event.capacity} height={12} />
                    <View style={styles.rowBetween}>
                      <View style={[styles.inline, { flex: 1 }]}>
                        <MaterialIcons name="lock-clock" size={14} color={rally.onSurfaceVariant} />
                        <Text style={styles.labelMuted}>
                          RSVP closes {dayLabel(deadline).toLowerCase()} at {clock(deadline)}
                        </Text>
                      </View>
                      <Text style={[styles.labelMuted, { color: rally.secondary }]}>
                        {Math.round((event.goingCount / event.capacity) * 100)}% Booked
                      </Text>
                    </View>
                  </>
                )}
                <View style={styles.inline}>
                  <MaterialIcons name="event-busy" size={14} color={rally.onSurfaceVariant} />
                  <Text style={styles.labelMuted}>
                    {cancelWindowOpen(event) ? `Free cancellation until ${cancelBy}` : `Cancel window closed ${cancelBy}`}
                  </Text>
                </View>
              </>
            )}
            <Pressable
              style={styles.friendsRow}
              onPress={() => setShowAttendees(true)}
              accessibilityRole="button"
              accessibilityLabel={`See everyone who ${ended ? 'went' : 'is going'}`}>
              {event.friendsGoing.length > 0 ? (
                <>
                  <AvatarStack people={event.friendsGoing.slice(0, 3)} extra={Math.min(others, 99)} size={32} />
                  <Text style={[styles.body, { flex: 1 }]}>
                    <Text style={{ fontFamily: fonts.semiBold }}>{friendNames.join(', ')}</Text>
                    {others > 0 ? `, and ${others} others ${ended ? 'went' : 'going'}` : ended ? ' went' : ' going'}
                  </Text>
                </>
              ) : (
                <>
                  <View style={styles.iconCircle}>
                    <MaterialIcons name="groups" size={20} color={rally.primary} />
                  </View>
                  <Text style={[styles.body, { flex: 1 }]}>{ended ? 'See who went' : "See who's going"}</Text>
                </>
              )}
              <MaterialIcons name="chevron-right" size={20} color={rally.onSurfaceVariant} />
            </Pressable>
          </View>

          {/* Location */}
          {ended ? (
            <View style={[styles.card, { flexDirection: 'row', alignItems: 'flex-start', gap: 10 }]}>
              <View style={styles.iconCircle}>
                <MaterialIcons name="location-on" size={20} color={rally.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.labelMuted}>This event took place at:</Text>
                <Text style={styles.titleText}>{event.locationName}</Text>
                {event.locationDetails && <Text style={styles.bodyMuted}>{event.locationDetails}</Text>}
              </View>
            </View>
          ) : (
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={[styles.inline, { alignItems: 'flex-start', gap: 10, flex: 1 }]}>
                  <View style={styles.iconCircle}>
                    <MaterialIcons name="location-on" size={20} color={rally.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.titleText}>{event.locationName}</Text>
                    {event.locationDetails && <Text style={styles.bodyMuted}>{event.locationDetails}</Text>}
                  </View>
                </View>
                <Text style={styles.walkPill}>{walkMinutes(event, origin)} min walk</Text>
              </View>
              <View style={styles.mapBox}>
                <MiniMap event={event} />
                <View style={styles.mapOverlay} pointerEvents="box-none">
                  <View style={styles.mapChip}>
                    <MaterialIcons name="directions-walk" size={14} color={rally.primary} />
                    <Text style={styles.mapChipText}>
                      {fromLabel}: {distanceLabel(event, origin)}
                    </Text>
                  </View>
                  <Pressable style={styles.routeBtn} onPress={() => openDirections(event)} accessibilityRole="button">
                    <Text style={[styles.labelStrong, { color: rally.white }]}>Route</Text>
                    <MaterialIcons name="navigation" size={14} color={rally.white} />
                  </Pressable>
                </View>
              </View>
              <View style={styles.twoCol}>
                <Pressable style={styles.mapsBtn} onPress={() => openDirections(event, 'apple')} accessibilityRole="button">
                  <MaterialIcons name="map" size={16} color={rally.secondary} />
                  <Text style={styles.labelStrong}>Apple Maps</Text>
                </Pressable>
                <Pressable style={styles.mapsBtn} onPress={() => openDirections(event, 'google')} accessibilityRole="button">
                  <MaterialIcons name="near-me" size={16} color={rally.primary} />
                  <Text style={styles.labelStrong}>Google Maps</Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* About */}
          {(event.description || event.tags.length > 0) && (
            <View style={styles.card}>
              <Text style={styles.titleText}>About this Rally</Text>
              {event.description && <Text style={[styles.bodyMuted, { lineHeight: 22 }]}>{event.description}</Text>}
              {event.tags.length > 0 && (
                <View style={styles.tags}>
                  {event.tags.map((t) => (
                    <Text key={t} style={styles.tag}>
                      #{t}
                    </Text>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Event chat — closed and read-only after the event */}
          <View style={[styles.card, styles.rowBetween, { flexDirection: 'row' }]}>
            <View style={[styles.inline, { gap: 12, flex: 1 }]}>
              <View style={[styles.iconCircle, { width: 40, height: 40, backgroundColor: ended ? rally.surfaceContainer : rally.secondaryFixed }]}>
                <MaterialIcons name={ended ? 'lock' : 'forum'} size={20} color={ended ? rally.onSurfaceVariant : rally.onSecondaryFixed} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.titleText}>{ended ? 'Chat History' : 'Event Chat'}</Text>
                <Text style={styles.labelMuted}>{ended ? 'Chat closed • Read-only' : 'Coordinate with everyone going'}</Text>
              </View>
            </View>
            <Pressable
              style={styles.chatBtn}
              accessibilityRole="button"
              onPress={() => showToast(ended ? 'Chat history is coming soon' : 'Event chat is coming soon')}>
              <Text style={styles.labelStrong}>{ended ? 'View History' : 'View Chat'}</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      {/* Bottom bar */}
      <View style={[styles.actionBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {ended ? (
          <View style={[styles.endedBar, going && { backgroundColor: rally.tertiaryFixed }]} accessibilityRole="text">
            <MaterialIcons
              name={going ? 'check-circle' : 'event-busy'}
              size={20}
              color={going ? rally.onTertiaryFixed : rally.onSurfaceVariant}
            />
            <Text style={[styles.endedBarText, going && { color: rally.onTertiaryFixed }]}>
              {going ? 'You attended this rally' : 'This rally has ended'}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.actionRow}>
              <IconButton
                icon="person-add"
                label="Invite a friend"
                onPress={() => shareEvent(event)}
                color={rally.primary}
                style={styles.inviteBtn}
                tooltipBelow={false}
              />
              <Pressable
                disabled={!going && (closed || full)}
                onPress={() => (going ? cancel(event.id) : join(event.id))}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.rsvpBtn,
                  going && styles.rsvpBtnCancel,
                  !going && (closed || full) && { backgroundColor: rally.surfaceDim },
                  pressed && { transform: [{ scale: 0.98 }] },
                ]}>
                <MaterialIcons
                  name={going ? 'event-busy' : closed || full ? 'block' : 'add-circle'}
                  size={20}
                  color={going ? rally.primary : rally.white}
                />
                <Text style={[styles.rsvpText, going && { color: rally.primary }]}>
                  {going ? 'Cancel RSVP' : closed ? 'RSVPs Closed' : full ? 'Event Full' : 'Join Event (RSVP)'}
                </Text>
              </Pressable>
            </View>
            <Text style={[styles.helper, going && { color: rally.liveEmerald }]}>{helper}</Text>
          </>
        )}
      </View>

      <AttendeesSheet event={event} visible={showAttendees} onClose={() => setShowAttendees(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  notFound: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  hero: { height: 210 },
  heroTop: {
    position: 'absolute',
    top: 12,
    left: GUTTER,
    right: GUTTER,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  glassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  glassPillText: { ...type.labelMd, color: rally.onSurface },
  glassPillSub: { ...type.labelSm, color: rally.onSurfaceVariant },
  heroBtns: { flexDirection: 'row', gap: 6 },
  glassBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.9)' },
  heroBottom: { position: 'absolute', left: GUTTER, right: GUTTER, bottom: 12 },
  categoryTag: {
    alignSelf: 'flex-start',
    ...type.labelSm,
    textTransform: 'uppercase',
    letterSpacing: 1,
    color: rally.onSecondaryContainer,
    backgroundColor: rally.secondaryContainer,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
    marginBottom: 6,
  },
  heroTitle: { ...type.headlineLg, color: rally.white },
  heroTime: { ...type.bodyMd, color: 'rgba(255,255,255,0.9)', marginTop: 2, flexShrink: 1 },
  ticker: {
    marginHorizontal: GUTTER,
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: rally.burntOrangeTint,
    ...shadow.sm,
  },
  tickerText: { ...type.labelMd, color: rally.onSecondaryContainer, flexShrink: 1 },
  checkInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: rally.surfaceContainerLowest,
  },
  checkInText: { ...type.labelSm, color: rally.secondary },
  content: { paddingHorizontal: GUTTER, paddingTop: 12, gap: 12 },
  card: { padding: 12, borderRadius: 12, backgroundColor: rally.surfaceContainerLowest, gap: 10, ...shadow.sm },
  hostCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  hostDetail: { ...type.labelMd, color: rally.onSurface },
  messageBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: rally.surfaceContainerLow },
  onlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: rally.liveEmerald,
    borderWidth: 2,
    borderColor: rally.white,
  },
  titleText: { ...type.titleMd, color: rally.onSurface, flexShrink: 1 },
  body: { ...type.bodyMd, color: rally.onSurface },
  bodyMuted: { ...type.bodyMd, color: rally.onSurfaceVariant },
  labelMuted: { ...type.labelSm, color: rally.onSurfaceVariant, flexShrink: 1 },
  labelStrong: { ...type.labelMd, color: rally.onSurface },
  overline: { ...type.labelSm, textTransform: 'uppercase', letterSpacing: 1, color: rally.onSurfaceVariant },
  baselineRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  bigNumber: { ...type.headlineLg, color: rally.primary },
  ofText: { ...type.titleMd, color: rally.onSurfaceVariant },
  urgencyPill: {
    ...type.labelMd,
    color: rally.secondary,
    backgroundColor: rally.burntOrangeTint,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  friendsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainerLow,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: rally.primaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  walkPill: {
    ...type.labelSm,
    color: rally.onTertiaryFixed,
    backgroundColor: rally.tertiaryFixed,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  mapBox: { height: 110, borderRadius: 12, overflow: 'hidden', backgroundColor: rally.surfaceContainerHigh },
  mapOverlay: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mapChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.92)',
    ...shadow.sm,
  },
  mapChipText: { ...type.labelSm, color: rally.onSurface },
  routeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: rally.secondary,
    ...shadow.sm,
  },
  twoCol: { flexDirection: 'row', gap: 8 },
  mapsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: rally.surfaceContainerLow,
  },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 4 },
  tag: {
    ...type.labelSm,
    color: rally.onSurfaceVariant,
    backgroundColor: rally.surfaceContainer,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  chatBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: rally.surfaceContainerHigh },
  actionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 12,
    paddingHorizontal: GUTTER,
    backgroundColor: 'rgba(255,255,255,0.96)',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 8,
  },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  inviteBtn: { width: 48, height: 48, borderRadius: 12, backgroundColor: rally.surfaceContainerLow },
  rsvpBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: rally.primaryContainer,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    ...shadow.md,
  },
  rsvpBtnCancel: { backgroundColor: rally.surfaceContainerLowest, borderWidth: 1.5, borderColor: rally.primary },
  rsvpText: { ...type.headlineSm, color: rally.white },
  helper: { ...type.labelSm, color: rally.onSurfaceVariant, textAlign: 'center', paddingBottom: 2 },
  endedBar: {
    height: 48,
    marginBottom: 6,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: rally.surfaceContainer,
  },
  endedBarText: { ...type.titleMd, color: rally.onSurfaceVariant },
});
