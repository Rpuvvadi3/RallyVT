import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AttendeesSheet } from '@/components/events/attendees-sheet';
import { AvatarStack } from '@/components/events/avatar';
import { BottomNav } from '@/components/events/bottom-nav';
import { RsvpButton } from '@/components/events/event-card';
import { EventCover } from '@/components/events/event-cover';
import { IconButton } from '@/components/events/icon-button';
import { LiveDot } from '@/components/events/live-dot';
import { TopBar } from '@/components/events/top-bar';
import { fonts, GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import {
  CATEGORY_META,
  clock,
  clockParts,
  dayLabel,
  fullDate,
  isLive,
  isPast,
  rsvpClosed,
  semesterName,
  semesterStart,
  spotsLeft,
  startTime,
  timeUntil,
  walkMinutes,
} from '@/lib/events/format';
import { openDirections } from '@/lib/events/links';
import { CURRENT_USER_ID } from '@/lib/events/mock-data';
import type { RallyEvent } from '@/lib/events/types';

type Tab = 'upcoming' | 'attended' | 'saved';

const byStart = (a: RallyEvent, b: RallyEvent) => startTime(a) - startTime(b);

// Small label above the day number: "TODAY", "TMRW", "THU", or the month for later/past dates
function tileLabel(d: Date, past: boolean) {
  const today = new Date();
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(today).setHours(0, 0, 0, 0)) / 86400000);
  if (!past && days === 0) return 'Today';
  if (!past && days === 1) return 'Tmrw';
  if (!past && days > 1 && days < 7) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short' });
}

function openEvent(e: RallyEvent) {
  router.push({ pathname: '/events/[id]', params: { id: e.id } });
}

// My Events: upcoming (going + saved), attended history, and saved events
export default function MyEventsScreen() {
  const { events, showToast } = useEvents();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [showEnded, setShowEnded] = useState(false);
  const [attendeesFor, setAttendeesFor] = useState<RallyEvent | null>(null);

  const now = Date.now();
  const active = events.filter((e) => e.status === 'active');
  const upcoming = active.filter((e) => (e.isGoing || e.isSaved) && !isPast(e, now)).sort(byStart);
  const attended = active.filter((e) => e.isGoing && isPast(e, now)).sort((a, b) => byStart(b, a));
  const saved = active.filter((e) => e.isSaved && !isPast(e, now)).sort(byStart);
  // Saved events that ended without the user going (attended ones already live in Attended)
  const savedEnded = active.filter((e) => e.isSaved && !e.isGoing && isPast(e, now)).sort((a, b) => byStart(b, a));
  const hosted = active.filter((e) => e.host.id === CURRENT_USER_ID && isPast(e, now));
  const next = upcoming.find((e) => e.isGoing);
  const rest = upcoming.filter((e) => e.id !== next?.id);

  return (
    <View style={styles.screen}>
      <TopBar title="My Events" />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <Text style={styles.headline}>Registered Events</Text>
          <IconButton
            icon="calendar-month"
            label="Calendar sync"
            onPress={() => showToast('Calendar sync is coming soon')}
            size={20}
            color={rally.primary}
            style={styles.syncBtn}
          />
        </View>

        {/* Tabs */}
        <View style={styles.tabs}>
          <TabButton label="Upcoming" count={upcoming.length} active={tab === 'upcoming'} onPress={() => setTab('upcoming')} />
          <TabButton label="Attended" count={attended.length} active={tab === 'attended'} onPress={() => setTab('attended')} />
          <TabButton label="Saved" count={saved.length} active={tab === 'saved'} onPress={() => setTab('saved')} />
        </View>

        {tab === 'upcoming' &&
          (upcoming.length ? (
            <>
              {next && <NextEventCard event={next} onShowAttendees={() => setAttendeesFor(next)} />}
              {rest.length > 0 && <Text style={[styles.headline, styles.sectionTitle]}>{next ? 'Coming Up' : 'Saved & Going'}</Text>}
              <View style={styles.list}>
                {rest.map((e) => (
                  <EventRow key={e.id} event={e} />
                ))}
              </View>
            </>
          ) : (
            <EmptyState icon="event-available" text="No upcoming events yet. RSVP or save something on the Events tab!" />
          ))}

        {tab === 'attended' &&
          (attended.length ? (
            <>
              <MilestoneCard attended={attended} hostedCount={hosted.length} />
              <View style={[styles.list, { marginTop: 16 }]}>
                {attended.map((e) => (
                  <EventRow key={e.id} event={e} />
                ))}
              </View>
            </>
          ) : (
            <EmptyState icon="history" text="Events you attend will show up here." />
          ))}

        {tab === 'saved' && (
          <>
            {saved.length ? (
              <View style={styles.list}>
                {saved.map((e) => (
                  <EventRow key={e.id} event={e} />
                ))}
              </View>
            ) : (
              <EmptyState icon="bookmark-border" text="Tap the bookmark on any event to save it for later." />
            )}
            {savedEnded.length > 0 && (
              <View style={{ marginTop: 20 }}>
                <Pressable
                  style={styles.endedHeader}
                  onPress={() => setShowEnded(!showEnded)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showEnded }}>
                  <Text style={styles.endedTitle}>Ended ({savedEnded.length})</Text>
                  <MaterialIcons name={showEnded ? 'expand-less' : 'expand-more'} size={22} color={rally.onSurfaceVariant} />
                </Pressable>
                {showEnded && (
                  <View style={[styles.list, { marginTop: 10 }]}>
                    {savedEnded.map((e) => (
                      <EventRow key={e.id} event={e} />
                    ))}
                  </View>
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>
      <BottomNav active="mine" />
      {attendeesFor && (
        <AttendeesSheet event={attendeesFor} visible onClose={() => setAttendeesFor(null)} />
      )}
    </View>
  );
}

function TabButton({ label, count, active, onPress }: { label: string; count: number; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.tab, active && styles.tabActive]}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}>
      <Text style={[styles.tabText, { color: active ? rally.primary : rally.onSurfaceVariant }]}>{label}</Text>
      <Text style={[styles.tabCount, active && styles.tabCountActive]}>{count}</Text>
    </Pressable>
  );
}

function NextEventCard({ event, onShowAttendees }: { event: RallyEvent; onShowAttendees: () => void }) {
  const { showToast, cancel, origin, originIsUser } = useEvents();
  const live = isLive(event);
  const meta = CATEGORY_META[event.category];
  const { time } = clockParts(event.startsAt);
  const shownFriends = event.friendsGoing.slice(0, 2);

  return (
    <Pressable style={styles.nextCard} onPress={() => openEvent(event)}>
      <LinearGradient
        colors={[rally.primary, rally.primaryContainer, rally.secondary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.nextBanner}>
        <View style={[styles.inline, { flex: 1 }]}>
          <LiveDot />
          <Text style={styles.nextBannerText}>
            {live ? 'Happening now • Go check in!' : `Next event ${timeUntil(event.startsAt)} • Ready to Rally!`}
          </Text>
        </View>
        <MaterialIcons name="bolt" size={18} color={rally.tertiaryFixed} />
      </LinearGradient>

      <View style={styles.nextBody}>
        <View style={styles.nextTop}>
          <EventCover event={event} style={styles.nextThumb} iconSize={36}>
            <View style={styles.thumbChip}>
              <Text style={styles.thumbDay}>{live ? 'Live' : dayLabel(event.startsAt, { compact: true })}</Text>
              <Text style={styles.thumbTime}>{time}</Text>
            </View>
          </EventCover>
          <View style={{ flex: 1, minWidth: 0, justifyContent: 'space-between' }}>
            <View>
              <View style={styles.inline}>
                <MaterialIcons name={meta.icon} size={15} color={rally.secondary} />
                <Text style={styles.overline}>{meta.label}</Text>
              </View>
              <Text style={styles.nextTitle}>
                {event.title}
              </Text>
              <View style={styles.inline}>
                <MaterialIcons name="pin-drop" size={15} color={rally.primary} />
                <Text style={styles.muted}>
                  {event.locationName}
                </Text>
              </View>
            </View>
            <View style={styles.goingRow}>
              <View style={styles.statusPill}>
                <MaterialIcons name="check-circle" size={13} color={rally.secondary} />
                <Text style={styles.statusPillText}>You&apos;re Going</Text>
              </View>
              {!live && (
                <Pressable onPress={() => cancel(event.id)} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.cancelLink}>Cancel RSVP</Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>

        <Pressable
          style={styles.attendeesBox}
          onPress={onShowAttendees}
          accessibilityRole="button"
          accessibilityLabel={`See all ${event.goingCount} people going`}>
          <View style={[styles.inline, { flex: 1 }]}>
            <AvatarStack
              people={shownFriends}
              extra={Math.max(event.goingCount - shownFriends.length, 0)}
              size={24}
              ring={rally.surfaceContainerLow}
            />
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.labelStrong}>{event.goingCount} Hokies Going</Text>
              <Text style={[styles.labelMuted, { fontSize: 10 }]}>
                {live ? `${event.checkedInCount} checked in so far` : 'Tap to see who’s going'}
              </Text>
            </View>
          </View>
          <MaterialIcons name="chevron-right" size={20} color={rally.onSurfaceVariant} />
        </Pressable>

        <View style={styles.twoCol}>
          <Pressable style={styles.dirBtn} onPress={() => openDirections(event)} accessibilityRole="button">
            <MaterialIcons name="navigation" size={18} color={rally.primary} />
            <View>
              <Text style={styles.labelStrong}>Directions</Text>
              <Text style={[styles.labelMuted, { fontSize: 10 }]}>
                {walkMinutes(event, origin)}m walk from {originIsUser ? 'you' : 'Drillfield'}
              </Text>
            </View>
          </Pressable>
          <Pressable style={styles.chatBtn} onPress={() => showToast('Event chat is coming soon')} accessibilityRole="button">
            <MaterialIcons name="forum" size={18} color={rally.white} />
            <Text style={[styles.labelStrong, { color: rally.white }]}>Event Chat</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

function EventRow({ event }: { event: RallyEvent }) {
  const { join, cancel, toggleSave, showToast } = useEvents();
  const past = isPast(event);
  const d = new Date(event.startsAt);
  const going = event.isGoing;
  const left = spotsLeft(event);
  const disabledLabel = left === 0 ? 'Full' : rsvpClosed(event) ? 'Closed' : null;

  return (
    <Pressable style={styles.row} onPress={() => openEvent(event)}>
      <View style={styles.rowTop}>
        <View style={[styles.inline, { gap: 12, flex: 1, alignItems: 'flex-start' }]}>
          <View style={styles.dateTile}>
            <Text style={styles.dateTileDay}>{tileLabel(d, past)}</Text>
            <Text style={styles.dateTileNum}>{d.getDate()}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.rowWhen}>
              {past
                ? `${fullDate(event.startsAt)} • Ended`
                : `${dayLabel(event.startsAt)} • ${clock(event.startsAt)}${event.endsAt ? ` - ${clock(event.endsAt)}` : ''}`}
            </Text>
            <Text style={styles.rowTitle}>
              {event.title}
            </Text>
            <View style={styles.inline}>
              <MaterialIcons name="location-on" size={14} color={rally.onSurfaceVariant} />
              <Text style={[styles.muted, { fontSize: 13 }]}>
                {event.locationName}
                {event.locationDetails ? ` (${event.locationDetails})` : ''}
              </Text>
            </View>
          </View>
        </View>
        {!past &&
          (event.isSaved ? (
            <IconButton
              icon="bookmark"
              label="Remove from saved"
              onPress={() => toggleSave(event.id)}
              size={18}
              color={rally.primary}
              style={styles.roundBtn}
            />
          ) : (
            <IconButton
              icon="calendar-month"
              label="Add to calendar"
              onPress={() => showToast('Calendar sync is coming soon')}
              size={18}
              color={rally.onSurfaceVariant}
              style={styles.roundBtn}
            />
          ))}
      </View>
      <View style={styles.rowBottom}>
        <View style={styles.inline}>
          <View style={styles.smallPill}>
            <MaterialIcons name="group" size={13} color={rally.onSurfaceVariant} />
            <Text style={styles.labelMuted}>
              {event.goingCount} {past ? 'went' : 'going'}
            </Text>
          </View>
          {past && !going && (
            <Text style={[styles.smallPillText, { backgroundColor: rally.surfaceContainer, color: rally.onSurfaceVariant }]}>
              Missed
            </Text>
          )}
          {!past && going && (
            <Text style={[styles.smallPillText, { backgroundColor: rally.primaryFixed, color: rally.onPrimaryFixed }]}>
              ✓ You&apos;re Going
            </Text>
          )}
          {!past && !going && event.isSaved && (
            <Text style={[styles.smallPillText, { backgroundColor: rally.burntOrangeTint, color: rally.secondary }]}>
              Saved
            </Text>
          )}
        </View>
        {!past && (
          <RsvpButton
            going={going}
            disabledLabel={disabledLabel}
            onJoin={() => join(event.id)}
            onCancel={() => cancel(event.id)}
          />
        )}
      </View>
    </Pressable>
  );
}

// Stats: total attended, attended this semester, and events the user hosted
function MilestoneCard({ attended, hostedCount }: { attended: RallyEvent[]; hostedCount: number }) {
  const count = attended.length;
  const thisSemester = attended.filter((e) => startTime(e) >= semesterStart().getTime()).length;
  const badge = count >= 10 ? 'Super Hokie' : count >= 3 ? 'Rising Hokie' : 'New Hokie';

  return (
    <View style={styles.milestone}>
      <View style={[styles.rowTop, { alignItems: 'center' }]}>
        <View style={[styles.inline, { gap: 8 }]}>
          <View style={styles.milestoneIcon}>
            <MaterialIcons name="workspace-premium" size={18} color={rally.white} />
          </View>
          <Text style={styles.rowTitle}>Your Rally Stats</Text>
        </View>
        <View style={styles.badge}>
          <MaterialIcons name="military-tech" size={14} color={rally.onTertiaryFixed} />
          <Text style={[styles.labelMuted, { color: rally.onTertiaryFixed }]}>{badge}</Text>
        </View>
      </View>
      <View style={styles.statsRow}>
        <Stat value={count} label={`${count === 1 ? 'Event' : 'Events'} attended`} />
        <Stat value={thisSemester} label={`This semester (${semesterName()})`} />
        <Stat value={hostedCount} label={`${hostedCount === 1 ? 'Event' : 'Events'} hosted`} />
      </View>
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.milestoneCount}>{value}</Text>
      <Text style={[styles.labelMuted, { textAlign: 'center' }]}>{label}</Text>
    </View>
  );
}

function EmptyState({ icon, text }: { icon: 'event-available' | 'history' | 'bookmark-border'; text: string }) {
  return (
    <View style={styles.empty}>
      <MaterialIcons name={icon} size={32} color={rally.onSurfaceVariant} />
      <Text style={[styles.muted, { textAlign: 'center' }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  scroll: { paddingHorizontal: GUTTER, paddingBottom: 32 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, paddingBottom: 8 },
  headline: { ...type.headlineSm, color: rally.onSurface },
  sectionTitle: { marginTop: 14, marginBottom: 8 },
  syncBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: rally.surfaceContainer },
  tabs: {
    flexDirection: 'row',
    backgroundColor: rally.surfaceContainerLow,
    borderRadius: 12,
    padding: 4,
    marginTop: 4,
    marginBottom: 14,
    ...shadow.sm,
  },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8, borderRadius: 8 },
  tabActive: { backgroundColor: rally.surfaceContainerLowest, ...shadow.sm },
  tabText: { ...type.labelMd },
  tabCount: {
    fontFamily: fonts.bold,
    fontSize: 10,
    color: rally.onSurfaceVariant,
    backgroundColor: rally.surfaceContainerHighest,
    paddingHorizontal: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  tabCountActive: { color: rally.white, backgroundColor: rally.primaryContainer },
  nextCard: { borderRadius: 16, overflow: 'hidden', backgroundColor: rally.surfaceContainerLowest, ...shadow.md },
  nextBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  nextBannerText: { ...type.labelSm, color: rally.white, textTransform: 'uppercase', marginLeft: 4, flexShrink: 1 },
  nextBody: { padding: 12, gap: 10 },
  nextTop: { flexDirection: 'row', gap: 12 },
  nextThumb: { width: 72, height: 72, borderRadius: 10 },
  thumbChip: {
    position: 'absolute',
    top: 4,
    left: 4,
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(254,248,246,0.92)',
  },
  thumbDay: { fontFamily: fonts.bold, fontSize: 9, color: rally.primary, textTransform: 'uppercase' },
  thumbTime: { fontFamily: fonts.extraBold, fontSize: 13, color: rally.onSurface },
  overline: { ...type.labelSm, color: rally.secondary, textTransform: 'uppercase' },
  nextTitle: { ...type.headlineSm, color: rally.onSurface, marginVertical: 2 },
  muted: { ...type.bodyMd, color: rally.onSurfaceVariant, flexShrink: 1 },
  goingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: rally.burntOrangeTint,
  },
  statusPillText: { ...type.labelSm, color: rally.secondary },
  cancelLink: { ...type.labelSm, color: rally.primary, textDecorationLine: 'underline' },
  attendeesBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: rally.surfaceContainerLow,
    borderRadius: 12,
    padding: 10,
  },
  labelStrong: { ...type.labelMd, color: rally.onSurface },
  labelMuted: { ...type.labelSm, color: rally.onSurfaceVariant },
  twoCol: { flexDirection: 'row', gap: 8 },
  dirBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainer,
  },
  chatBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: rally.secondary,
    ...shadow.sm,
  },
  list: { gap: 10 },
  row: { backgroundColor: rally.surfaceContainerLowest, borderRadius: 12, padding: 12, gap: 8, ...shadow.sm },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  dateTile: {
    width: 44,
    height: 48,
    borderRadius: 8,
    backgroundColor: rally.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateTileDay: { ...type.labelSm, color: rally.primary, textTransform: 'uppercase' },
  dateTileNum: { ...type.headlineSm, color: rally.onSurface },
  rowWhen: { ...type.labelSm, color: rally.secondary },
  rowTitle: { ...type.titleMd, color: rally.onSurface },
  roundBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: rally.surfaceContainer },
  rowBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  smallPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: rally.surfaceContainer,
    marginRight: 4,
  },
  smallPillText: {
    ...type.labelSm,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  endedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainer,
  },
  endedTitle: { ...type.titleMd, color: rally.onSurfaceVariant },
  milestone: { padding: 12, borderRadius: 14, backgroundColor: rally.surfaceContainerLow, ...shadow.sm },
  milestoneIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: rally.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: rally.tertiaryFixed,
  },
  milestoneCount: { ...type.headlineLg, color: rally.primary },
  statsRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: rally.surfaceContainerLowest,
  },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 40, paddingHorizontal: 24 },
});
