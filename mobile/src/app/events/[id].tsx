import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AttendeesSheet } from '@/components/events/attendees-sheet';
import { Avatar, AvatarStack } from '@/components/events/avatar';
import { EventCover } from '@/components/events/event-cover';
import { MiniMap } from '@/components/events/event-map';
import { IconButton } from '@/components/events/icon-button';
import { LiveDot } from '@/components/events/live-dot';
import { useRefreshOnFocus } from '@/components/events/load-state';
import { ProgressBar } from '@/components/events/progress-bar';
import { TopBar } from '@/components/events/top-bar';
import { fonts, GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { bringLabel } from '@/features/create-event/form';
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
  timeLeft,
  timeRange,
  walkMinutes,
} from '@/lib/events/format';
import { openDirections, shareEvent } from '@/lib/events/links';
import { useHostActions } from '@/lib/events/host-actions';
import { isMine } from '@/lib/events/is-mine';
import { repeatLabel, upcomingDates } from '@/lib/events/series';
import type { RallyEvent } from '@/lib/events/types';
import { useNow } from '@/lib/events/use-now';
import { waitlistState } from '@/lib/events/waitlist';

const DATES_SHOWN = 6; // dates listed before "Show all"

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/events');
}

// Event details + RSVP. Switches to a read-only "ended" view once the event is over.
export default function EventDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const { status, ensureEvent } = useEvents();
  useRefreshOnFocus(); // e.g. coming back after editing this event
  const tried = useRef<string | null>(null);
  const [lookedUp, setLookedUp] = useState<string | null>(null);

  // Not in the list (e.g. just created, or opened from a link): ask the server for this one event
  useEffect(() => {
    if (event || status !== 'ready' || tried.current === id) return;
    tried.current = id;
    let active = true;
    ensureEvent(id).finally(() => {
      if (active) setLookedUp(id);
    });
    return () => {
      active = false;
    };
  }, [event, status, id, ensureEvent]);

  if (!event) {
    const searching = status === 'loading' || (status === 'ready' && lookedUp !== id);
    return (
      <View style={styles.screen}>
        <TopBar title="Event Details" showLocation={false} onBack={goBack} />
        <View style={styles.notFound}>
          {searching ? (
            <ActivityIndicator color={rally.primaryContainer} />
          ) : (
            <>
              <MaterialIcons name="event-busy" size={40} color={rally.onSurfaceVariant} />
              <Text style={styles.bodyMuted}>We couldn&apos;t find that event.</Text>
            </>
          )}
        </View>
      </View>
    );
  }
  return <EventDetails event={event} />;
}

function EventDetails({ event }: { event: RallyEvent }) {
  const insets = useSafeAreaInsets();
  const { events, join, cancel, joinWaitlist, leaveWaitlist, claimSpot, toggleSave, acceptInvite, declineInvite, deleteEvent, showToast, origin, originIsUser } = useEvents();
  const [showAllDates, setShowAllDates] = useState(false);
  const { openEdit } = useHostActions();
  const now = useNow(10_000); // keeps the reserved-spot countdown moving
  const line = waitlistState(event, now);
  const offerLeft = line === 'offer' && event.waitlistOfferExpiresAt ? timeLeft(event.waitlistOfferExpiresAt, now) : '';
  const inLineLabel =
    event.waitlistCount > 0 ? `${event.waitlistCount} ${event.waitlistCount === 1 ? 'person' : 'people'} in line` : 'Be first in line';
  const [showAttendees, setShowAttendees] = useState(false);
  const meta = CATEGORY_META[event.category];
  const live = isLive(event);
  const cancelled = event.status === 'cancelled';
  const hosting = isMine(event);
  const invite = event.visibility === 'invite_only';
  const pendingInvite = invite && event.isInvited && !event.isGoing && !hosting;
  // Only the host can share an invite-only rally; guests can't save or pass it on
  // Cancelled events are read-only, like ended ones
  const ended = isPast(event) || cancelled;
  const left = spotsLeft(event);
  const going = event.isGoing;
  // A repeating event: every date that hasn't finished (cancelled ones included, marked), each its own event with its own sign-ups
  const repeats = repeatLabel(event.seriesFrequency);
  const dates = upcomingDates(events, event.seriesId, (e) => isPast(e, now));
  const shownDates = showAllDates ? dates : dates.slice(0, DATES_SHOWN);
  // Hashtags exclude the old "bring-..." tags: those items are shown in the Recommended to Bring card instead
  const shownTags = event.tags.filter((t) => !t.startsWith('bring-'));
  const bringItems = event.bringItems ?? [];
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
    : line === 'offer'
      ? `Reserved just for you • ${offerLeft} to claim`
    : line === 'waiting'
      ? `You're #${event.waitlistPosition} in line • We'll notify you if a spot opens`
    : line === 'joinable'
      ? `All spots are taken • ${inLineLabel}`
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
              <Text style={styles.glassPillText}>{live && !cancelled ? 'Happening Now' : cancelled ? 'Cancelled' : ended ? 'Ended' : dayLabel(event.startsAt)}</Text>
              {!ended && <Text style={styles.glassPillSub}>• {clock(event.startsAt)}</Text>}
            </View>
            {!ended && (
              <View style={styles.heroBtns}>
                {!hosting && !invite && (
                <IconButton
                  icon={event.isSaved ? 'bookmark' : 'bookmark-border'}
                  label={event.isSaved ? 'Remove from saved' : 'Save rally'}
                  onPress={() => toggleSave(event.id)}
                  size={20}
                  color={event.isSaved ? rally.primary : rally.onSurface}
                  style={styles.glassBtn}
                />
                )}
                {(!invite || hosting) && (
                  <IconButton icon="ios-share" label="Share" onPress={() => shareEvent(event)} size={20} style={styles.glassBtn} />
                )}
              </View>
            )}
          </View>
          <View style={styles.heroBottom}>
            <View style={styles.tagRow}>
              <Text style={styles.categoryTag}>{meta.label}</Text>
              {invite && (
                <View style={styles.inviteTag}>
                  <MaterialIcons name="lock" size={12} color={rally.white} />
                  <Text style={styles.inviteTagText}>Invite only</Text>
                </View>
              )}
            </View>
            <Text style={styles.heroTitle}>{event.title}</Text>
            <View style={styles.inline}>
              <MaterialIcons name={ended ? 'event' : 'schedule'} size={16} color={rally.tertiaryFixed} />
              <Text style={styles.heroTime}>
                {fullDate(event.startsAt)} • {ended ? `${cancelled ? 'Cancelled' : 'Ended'} • ${clock(event.startsAt)}` : timeRange(event)}
              </Text>
            </View>
          </View>
        </EventCover>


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
            {!hosting && (
            <IconButton
              icon="chat-bubble-outline"
              label={`Message ${event.host.fullName.split(' ')[0]}`}
              onPress={() => showToast(`Messaging ${event.host.fullName.split(' ')[0]} is coming soon`)}
              size={18}
              color={rally.primary}
              style={styles.messageBtn}
            />
            )}
          </View>

          {/* Capacity / attendance */}
          <View style={styles.card}>
            {ended ? (
              <View>
                <Text style={styles.overline}>Attendance</Text>
                <View style={styles.baselineRow}>
                  <Text style={styles.bigNumber}>{event.goingCount}</Text>
                  <Text style={styles.ofText}>{cancelled ? 'Hokies were going' : 'Hokies went'}</Text>
                </View>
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
                    style={[styles.urgencyPill, (going || hosting) && { backgroundColor: rally.tertiaryFixed, color: rally.onTertiaryFixed }]}>
                    {hosting
                      ? "⭐ You're hosting"
                      : going
                      ? "🎉 You're in!"
                      : line === 'offer'
                        ? `⚡ Spot reserved • ${offerLeft}`
                      : line === 'waiting'
                        ? `#${event.waitlistPosition} on waitlist`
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
                          RSVP closes {whenPhrase(deadline)}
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
                <Text style={styles.labelMuted}>{cancelled ? 'This event was planned at:' : 'This event took place at:'}</Text>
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
          {(event.description || shownTags.length > 0) && (
            <View style={styles.card}>
              <Text style={styles.titleText}>About this Rally</Text>
              {event.description && <Text style={[styles.bodyMuted, { lineHeight: 22 }]}>{event.description}</Text>}
              {shownTags.length > 0 && (
                <View style={styles.tags}>
                  {shownTags.map((t) => (
                    <Text key={t} style={styles.tag}>
                      #{t}
                    </Text>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Repeating event: all the upcoming dates, each one opens its own page */}
          {repeats && (
            <View style={styles.card}>
              <View style={styles.inline}>
                <MaterialIcons name="event-repeat" size={18} color={rally.secondary} />
                <Text style={styles.titleText}>{repeats}</Text>
              </View>
              <Text style={styles.bodyMuted}>
                {dates.length > 0
                  ? `${dates.length} upcoming ${dates.length === 1 ? 'date' : 'dates'}. Each date has its own sign-ups, spots and waitlist.`
                  : 'There are no more upcoming dates.'}
                {hosting ? ' You can edit or cancel one date at a time.' : ''}
              </Text>
              {shownDates.map((d) => {
                const here = d.id === event.id;
                const left = spotsLeft(d);
                const note = d.status === 'cancelled' ? 'Cancelled' : d.isHost ? "You're hosting" : d.isGoing ? "You're going" : left === 0 ? 'Full' : left != null ? `${left} ${left === 1 ? 'spot' : 'spots'} left` : `${d.goingCount} going`;
                return (
                  <Pressable
                    key={d.id}
                    disabled={here}
                    onPress={() => router.push({ pathname: '/events/[id]', params: { id: d.id } })}
                    accessibilityRole="button"
                    accessibilityLabel={`${dayLabel(d.startsAt)}, ${timeRange(d)}. ${here ? 'This date' : note}`}
                    accessibilityHint={here ? undefined : 'Opens this date'}
                    style={[styles.dateRow, here && styles.dateRowHere, d.status === 'cancelled' && styles.dateRowCancelled]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.dateRowTitle, d.status === 'cancelled' && styles.dateRowStrike]}>{dayLabel(d.startsAt)}</Text>
                      <Text style={styles.dateRowMeta}>{timeRange(d)}</Text>
                    </View>
                    <Text style={[styles.dateRowNote, d.status === 'cancelled' && { color: rally.error }]}>{here ? 'This date' : note}</Text>
                    {!here && <MaterialIcons name="chevron-right" size={18} color={rally.onSurfaceVariant} />}
                  </Pressable>
                );
              })}
              {dates.length > DATES_SHOWN && (
                <Pressable onPress={() => setShowAllDates((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showAllDates }} style={styles.inline}>
                  <Text style={styles.datesMore}>{showAllDates ? 'Show fewer dates' : `Show all ${dates.length} dates`}</Text>
                  <MaterialIcons name={showAllDates ? 'expand-less' : 'expand-more'} size={18} color={rally.primary} />
                </Pressable>
              )}
            </View>
          )}

          {/* Recommended to Bring: what the host listed (suggested items and their own) */}
          {bringItems.length > 0 && (
            <View style={styles.card} accessibilityLabel={`Recommended to bring: ${bringItems.map(bringLabel).join(', ')}`}>
              <View style={styles.inline}>
                <MaterialIcons name="backpack" size={18} color={rally.secondary} />
                <Text style={styles.titleText}>Recommended to Bring</Text>
              </View>
              <View style={styles.bringList}>
                {bringItems.map((item) => (
                  <View key={item} style={styles.bringChip}>
                    <MaterialIcons name="check-circle" size={14} color={rally.secondary} />
                    <Text style={styles.bringChipText}>{bringLabel(item)}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Event chat — for the host and everyone going; closed and read-only after the event */}
          {(going || hosting || !ended) && (
            <View style={[styles.card, styles.rowBetween, { flexDirection: 'row' }]}>
              <View style={[styles.inline, { gap: 12, flex: 1 }]}>
                <View style={[styles.iconCircle, { width: 40, height: 40, backgroundColor: ended ? rally.surfaceContainer : rally.secondaryFixed }]}>
                  <MaterialIcons name={ended ? 'lock' : 'forum'} size={20} color={ended ? rally.onSurfaceVariant : rally.onSecondaryFixed} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.titleText}>{ended ? 'Chat History' : 'Event Chat'}</Text>
                  <Text style={styles.labelMuted}>
                    {ended ? 'Chat closed • Read-only' : going || hosting ? 'Coordinate with everyone going' : 'RSVP to join the conversation'}
                  </Text>
                </View>
              </View>
              {(going || hosting) && (
                <Pressable
                  style={styles.chatBtn}
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/events/chat/[id]', params: { id: event.id } })}>
                  <Text style={styles.labelStrong}>{ended ? 'View History' : 'View Chat'}</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Bottom bar */}
      <View style={[styles.actionBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {ended ? (
          <View style={[styles.endedBar, going && !cancelled && { backgroundColor: rally.tertiaryFixed }, cancelled && { backgroundColor: rally.errorContainer }]} accessibilityRole="text">
            <MaterialIcons
              name={cancelled ? 'event-busy' : going || hosting ? 'check-circle' : 'event-busy'}
              size={20}
              color={cancelled ? rally.error : going ? rally.onTertiaryFixed : rally.onSurfaceVariant}
            />
            <Text style={[styles.endedBarText, going && !cancelled && { color: rally.onTertiaryFixed }, cancelled && { color: rally.error }]}>
              {cancelled
                ? 'This rally was cancelled'
                : hosting
                  ? 'You hosted this rally'
                  : going
                    ? 'You attended this rally'
                    : 'This rally has ended'}
            </Text>
          </View>
        ) : hosting ? (
          <>
            <View style={styles.actionRow}>
              <IconButton icon="ios-share" label="Share" onPress={() => shareEvent(event)} color={rally.primary} style={styles.inviteBtn} tooltipBelow={false} />
              <IconButton
                icon="delete-outline"
                label="Delete event"
                onPress={() => deleteEvent(event.id)}
                color={rally.error}
                style={[styles.inviteBtn, { backgroundColor: rally.errorContainer }]}
                tooltipBelow={false}
              />
              <Pressable
                onPress={() => openEdit(event.id)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.rsvpBtn, pressed && { transform: [{ scale: 0.98 }] }]}>
                <MaterialIcons name="edit" size={20} color={rally.white} />
                <Text style={styles.rsvpText}>Edit Event</Text>
              </Pressable>
            </View>
            <Text style={styles.helper}>
              You&apos;re hosting • {event.goingCount} going • {event.savedCount} saved
              {event.waitlistCount > 0 ? ` • ${event.waitlistCount} on waitlist` : ''}
            </Text>
          </>
        ) : line === 'offer' ? (
          <>
            <View style={styles.actionRow}>
              <Pressable style={[styles.rsvpBtn, styles.declineBtn]} onPress={() => leaveWaitlist(event.id)} accessibilityRole="button">
                <Text style={[styles.rsvpText, { color: rally.onSurfaceVariant }]}>Pass</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.rsvpBtn, { flex: 2, backgroundColor: rally.secondary }, pressed && { transform: [{ scale: 0.98 }] }]}
                onPress={() => claimSpot(event.id)}
                accessibilityRole="button">
                <MaterialIcons name="bolt" size={20} color={rally.white} />
                <Text style={styles.rsvpText}>Claim Spot</Text>
              </Pressable>
            </View>
            <Text style={[styles.helper, { color: rally.secondary }]}>{helper}</Text>
          </>
        ) : line === 'waiting' ? (
          <>
            <View style={styles.actionRow}>
              <Pressable
                onPress={() => leaveWaitlist(event.id)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.rsvpBtn, styles.rsvpBtnCancel, pressed && { transform: [{ scale: 0.98 }] }]}>
                <MaterialIcons name="hourglass-top" size={20} color={rally.primary} />
                <Text style={[styles.rsvpText, { color: rally.primary }]}>Leave Waitlist</Text>
              </Pressable>
            </View>
            <Text style={styles.helper}>{helper}</Text>
          </>
        ) : line === 'joinable' ? (
          <>
            <View style={styles.actionRow}>
              {pendingInvite && (
                <Pressable style={[styles.rsvpBtn, styles.declineBtn]} onPress={() => declineInvite(event.id)} accessibilityRole="button">
                  <Text style={[styles.rsvpText, { color: rally.onSurfaceVariant }]}>Decline</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => joinWaitlist(event.id)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.rsvpBtn, pendingInvite && { flex: 2 }, pressed && { transform: [{ scale: 0.98 }] }]}>
                <MaterialIcons name="playlist-add" size={20} color={rally.white} />
                <Text style={styles.rsvpText}>Join Waitlist</Text>
              </Pressable>
            </View>
            <Text style={styles.helper}>{helper}</Text>
          </>
        ) : pendingInvite ? (
          <>
            <View style={styles.actionRow}>
              <Pressable style={[styles.rsvpBtn, styles.declineBtn]} onPress={() => declineInvite(event.id)} accessibilityRole="button">
                <Text style={[styles.rsvpText, { color: rally.onSurfaceVariant }]}>Decline</Text>
              </Pressable>
              <Pressable
                style={[styles.rsvpBtn, { flex: 2, backgroundColor: closed || full ? rally.surfaceDim : rally.invite }]}
                disabled={closed || full}
                onPress={() => acceptInvite(event.id)}
                accessibilityRole="button">
                <MaterialIcons name="mail-outline" size={20} color={rally.white} />
                <Text style={styles.rsvpText}>{full ? 'Event Full' : closed ? 'RSVPs Closed' : 'Accept Invite'}</Text>
              </Pressable>
            </View>
            <Text style={[styles.helper, { color: rally.invite }]}>{event.host.fullName} invited you • {helper}</Text>
          </>
        ) : invite && !event.isInvited ? (
          <View style={[styles.endedBar, { backgroundColor: rally.inviteTint }]}>
            <MaterialIcons name="lock" size={20} color={rally.invite} />
            <Text style={[styles.endedBarText, { color: rally.invite }]}>This rally is invite only</Text>
          </View>
        ) : (
          <>
            <View style={styles.actionRow}>
              {!invite && (
              <IconButton
                icon="person-add"
                label="Invite a friend"
                onPress={() => shareEvent(event)}
                color={rally.primary}
                style={styles.inviteBtn}
                tooltipBelow={false}
              />
              )}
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
  },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  inviteTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: rally.invite,
  },
  inviteTagText: { ...type.labelSm, color: rally.white, textTransform: 'uppercase', letterSpacing: 1 },
  declineBtn: { backgroundColor: rally.surfaceContainer, shadowOpacity: 0, elevation: 0 },
  heroTitle: { ...type.headlineLg, color: rally.white },
  heroTime: { ...type.bodyMd, color: 'rgba(255,255,255,0.9)', marginTop: 2, flexShrink: 1 },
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
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: rally.surfaceContainerLow },
  dateRowHere: { backgroundColor: rally.primaryFixed },
  dateRowCancelled: { opacity: 0.7 },
  dateRowTitle: { ...type.titleMd, color: rally.onSurface },
  dateRowStrike: { textDecorationLine: 'line-through' },
  dateRowMeta: { ...type.labelMd, color: rally.onSurfaceVariant },
  dateRowNote: { ...type.labelMd, fontFamily: fonts.semiBold, color: rally.secondary },
  datesMore: { ...type.labelMd, color: rally.primary },
  bringList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  bringChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: rally.surfaceContainer,
  },
  bringChipText: { ...type.labelMd, color: rally.onSurface, flexShrink: 1 },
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
