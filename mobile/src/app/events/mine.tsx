import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AttendeesSheet } from '@/components/events/attendees-sheet';
import { AvatarStack } from '@/components/events/avatar';
import { BottomNav } from '@/components/events/bottom-nav';
import { EventCover } from '@/components/events/event-cover';
import { IconButton } from '@/components/events/icon-button';
import { LiveDot } from '@/components/events/live-dot';
import { byStart, EventRow, HostRow, InviteTag, openEvent } from '@/components/events/my-event-rows';
import { LoadState, useRefreshOnFocus } from '@/components/events/load-state';
import { TopBar } from '@/components/events/top-bar';
import { fonts, GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import { CATEGORY_META, clockParts, dayLabel, isLive, isPast, timeUntil, walkMinutes } from '@/lib/events/format';
import { useHostActions } from '@/lib/events/host-actions';
import { openDirections } from '@/lib/events/links';
import { isMine } from '@/lib/events/is-mine';
import { useNow } from '@/lib/events/use-now';
import type { RallyEvent } from '@/lib/events/types';

type Tab = 'upcoming' | 'invites' | 'saved' | 'hosting';
const TABS: Tab[] = ['upcoming', 'invites', 'saved', 'hosting'];
// Narrower than this (small phones, big counts), the tab bar uses smaller text so the four tabs stay on one line
const COMPACT_TABS_BELOW = 330;

// My Events: what's coming up. Everything that's over lives on the History page.
export default function MyEventsScreen() {
  const { events, showToast, status, refreshing, refresh } = useEvents();
  useRefreshOnFocus();
  const { openCreate } = useHostActions();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.includes(params.tab as Tab) ? (params.tab as Tab) : 'upcoming');
  const [attendeesFor, setAttendeesFor] = useState<RallyEvent | null>(null);
  const [compactTabs, setCompactTabs] = useState(false);

  const now = useNow();
  const notMine = events.filter((e) => !isMine(e) && !isPast(e, now));
  // Invitations waiting for an answer
  const invitations = notMine
    .filter((e) => e.visibility === 'invite_only' && e.isInvited && !e.isGoing && e.status === 'active')
    .sort(byStart);
  // Only events you RSVP'd to. Cancelled ones stay until their date so you find out.
  const going = notMine.filter((e) => e.isGoing).sort(byStart);
  const saved = notMine.filter((e) => e.isSaved && e.status === 'active').sort(byStart);
  const hosting = events.filter((e) => isMine(e) && e.status === 'active' && !isPast(e, now)).sort(byStart);
  // Upcoming = your whole schedule: what you RSVP'd to plus what you're hosting (you'll be at both)
  const schedule = [...going, ...hosting].sort(byStart);
  const next = schedule.find((e) => e.status === 'active');
  const rest = schedule.filter((e) => e.id !== next?.id);
  // In line for a spot, with reserved spots first since those are on a timer
  const inLine = notMine
    .filter((e) => e.status === 'active' && e.waitlistPosition != null)
    .sort((a, b) => Number(b.waitlistOfferExpiresAt != null) - Number(a.waitlistOfferExpiresAt != null) || byStart(a, b));

  return (
    <View style={styles.screen}>
      <TopBar title="My Events" />
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh()} tintColor={rally.primaryContainer} />}>
        <View style={styles.headerRow}>
          <Text style={styles.headline}>Registered Events</Text>
          <View style={styles.headerBtns}>
            <Pressable
              style={styles.historyBtn}
              onPress={() => router.push('/events/history')}
              accessibilityRole="button"
              accessibilityLabel="History: past events, saves, and hosted rallies">
              <MaterialIcons name="history" size={18} color={rally.primary} />
              <Text style={styles.historyText}>History</Text>
            </Pressable>
            <IconButton
              icon="calendar-month"
              label="Calendar sync"
              onPress={() => showToast('Calendar sync is coming soon')}
              size={20}
              color={rally.primary}
              style={styles.roundBtn}
            />
          </View>
        </View>

        <View style={styles.tabs} onLayout={(e) => setCompactTabs(e.nativeEvent.layout.width < COMPACT_TABS_BELOW)}>
          <TabButton label="Upcoming" count={schedule.length} compact={compactTabs} active={tab === 'upcoming'} onPress={() => setTab('upcoming')} />
          <TabButton label="Invites" count={invitations.length} compact={compactTabs} highlight active={tab === 'invites'} onPress={() => setTab('invites')} />
          <TabButton label="Saved" count={saved.length} compact={compactTabs} active={tab === 'saved'} onPress={() => setTab('saved')} />
          <TabButton label="Hosting" count={hosting.length} compact={compactTabs} active={tab === 'hosting'} onPress={() => setTab('hosting')} />
        </View>

        <LoadState />

        {status === 'ready' && tab === 'invites' &&
          (invitations.length ? (
            <View style={styles.list}>
              {invitations.map((e) => (
                <EventRow key={e.id} event={e} />
              ))}
            </View>
          ) : (
            <EmptyState icon="mail-outline" text="No invitations right now. When someone invites you to a private rally, it shows up here." />
          ))}

        {status === 'ready' && tab === 'upcoming' && (
          <>
            {invitations.length > 0 && (
              <Pressable style={styles.inviteNudge} onPress={() => setTab('invites')} accessibilityRole="button">
                <MaterialIcons name="mail-outline" size={18} color={rally.invite} />
                <Text style={styles.inviteNudgeText}>
                  You have {invitations.length} {invitations.length === 1 ? 'invitation' : 'invitations'}
                </Text>
                <MaterialIcons name="chevron-right" size={18} color={rally.invite} />
              </Pressable>
            )}
            {next && <NextEventCard event={next} onShowAttendees={() => setAttendeesFor(next)} />}
            {rest.length > 0 && <Text style={[styles.headline, styles.sectionTitle]}>Coming Up</Text>}
            <View style={styles.list}>
              {rest.map((e) => (isMine(e) ? <HostRow key={e.id} event={e} showHostingTag /> : <EventRow key={e.id} event={e} />))}
            </View>
            {inLine.length > 0 && <Text style={[styles.headline, styles.sectionTitle]}>On the Waitlist</Text>}
            <View style={styles.list}>
              {inLine.map((e) => (
                <EventRow key={e.id} event={e} />
              ))}
            </View>
            {!schedule.length && !inLine.length && (
              <EmptyState icon="event-available" text="Nothing coming up yet. RSVP to something on the Events tab, or host your own rally!" />
            )}
          </>
        )}

        {status === 'ready' && tab === 'saved' &&
          (saved.length ? (
            <View style={styles.list}>
              {saved.map((e) => (
                <EventRow key={e.id} event={e} />
              ))}
            </View>
          ) : (
            <EmptyState icon="bookmark-border" text="Tap the bookmark on any event to save it for later." />
          ))}

        {status === 'ready' && tab === 'hosting' && (
          <>
            <Pressable style={styles.createCard} onPress={openCreate} accessibilityRole="button">
              <View style={styles.createIcon}>
                <MaterialIcons name="add" size={22} color={rally.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>Create a Rally</Text>
                <Text style={styles.labelMuted}>Pickup game, study table, food run — post it in a minute.</Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={rally.primary} />
            </Pressable>
            <Text style={[styles.headline, styles.sectionTitle]}>Live & Upcoming</Text>
            {hosting.length ? (
              <View style={styles.list}>
                {hosting.map((e) => (
                  <HostRow key={e.id} event={e} />
                ))}
              </View>
            ) : (
              <Text style={styles.labelMuted}>You aren&apos;t hosting anything coming up.</Text>
            )}
            <Pressable style={styles.historyLink} onPress={() => router.push({ pathname: '/events/history', params: { filter: 'hosted' } })}>
              <Text style={styles.historyLinkText}>Past rallies you hosted are in History</Text>
              <MaterialIcons name="chevron-right" size={18} color={rally.primary} />
            </Pressable>
          </>
        )}
      </ScrollView>
      <BottomNav active="mine" />
      {attendeesFor && <AttendeesSheet event={attendeesFor} visible onClose={() => setAttendeesFor(null)} />}
    </View>
  );
}

function TabButton({
  label,
  count,
  active,
  compact,
  highlight = false,
  onPress,
}: {
  label: string;
  count: number;
  active: boolean;
  compact: boolean; // smaller text when the bar is narrow
  highlight?: boolean; // purple count when there's something waiting (Invites)
  onPress: () => void;
}) {
  // Each tab is as wide as its label and count (not a fixed quarter), and the label never wraps: at worst it's cut short with "…"
  return (
    <Pressable
      onPress={onPress}
      style={[styles.tab, compact && styles.tabCompact, active && styles.tabActive]}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label}, ${count}`}>
      <Text numberOfLines={1} style={[styles.tabText, compact && styles.tabTextCompact, { color: active ? rally.primary : rally.onSurfaceVariant }]}>
        {label}
      </Text>
      <Text
        numberOfLines={1}
        style={[styles.tabCount, compact && styles.tabCountCompact, active && styles.tabCountActive, highlight && count > 0 && styles.tabCountInvite]}>
        {count}
      </Text>
    </Pressable>
  );
}

function NextEventCard({ event, onShowAttendees }: { event: RallyEvent; onShowAttendees: () => void }) {
  const { cancel, origin, originIsUser } = useEvents();
  const { openEdit } = useHostActions();
  const hosting = isMine(event);
  const live = isLive(event);
  const meta = CATEGORY_META[event.category];
  const { time } = clockParts(event.startsAt);
  const shownFriends = event.friendsGoing.slice(0, 2);
  const invite = event.visibility === 'invite_only';

  return (
    <Pressable style={[styles.nextCard, invite && { borderWidth: 2, borderColor: rally.invite }]} onPress={() => openEvent(event)}>
      <LinearGradient
        colors={invite ? [rally.invite, '#7A68AE', rally.invite] : [rally.primary, rally.primaryContainer, rally.secondary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.nextBanner}>
        <View style={[styles.inline, { flex: 1 }]}>
          <LiveDot />
          <Text style={styles.nextBannerText}>
            {live ? 'Happening now • Have fun!' : `Next event ${timeUntil(event.startsAt)} • Ready to Rally!`}
          </Text>
        </View>
        <MaterialIcons name={invite ? 'lock' : 'bolt'} size={18} color={rally.tertiaryFixed} />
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
              <Text style={styles.nextTitle}>{event.title}</Text>
              <View style={styles.inline}>
                <MaterialIcons name="pin-drop" size={15} color={rally.primary} />
                <Text style={styles.muted}>{event.locationName}</Text>
              </View>
            </View>
            <View style={styles.goingRow}>
              {invite && <InviteTag />}
              <View style={styles.statusPill}>
                <MaterialIcons name={hosting ? 'star' : 'check-circle'} size={13} color={rally.secondary} />
                <Text style={styles.statusPillText}>{hosting ? "You're Hosting" : "You're Going"}</Text>
              </View>
              {hosting ? (
                <Pressable onPress={() => openEdit(event.id)} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.cancelLink}>Edit</Text>
                </Pressable>
              ) : (
                !live && (
                  <Pressable onPress={() => cancel(event.id)} hitSlop={8} accessibilityRole="button">
                    <Text style={styles.cancelLink}>Cancel RSVP</Text>
                  </Pressable>
                )
              )}
            </View>
          </View>
        </View>

        <Pressable style={styles.attendeesBox} onPress={onShowAttendees} accessibilityRole="button" accessibilityLabel={`See all ${event.goingCount} people going`}>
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
                Tap to see who’s going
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
          <Pressable
            style={styles.chatBtn}
            onPress={() => router.push({ pathname: '/events/chat/[id]', params: { id: event.id } })}
            accessibilityRole="button">
            <MaterialIcons name="forum" size={18} color={rally.white} />
            <Text style={[styles.labelStrong, { color: rally.white }]}>Event Chat</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

function EmptyState({ icon, text }: { icon: 'event-available' | 'bookmark-border' | 'mail-outline'; text: string }) {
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
  headerBtns: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headline: { ...type.headlineSm, color: rally.onSurface },
  sectionTitle: { marginTop: 14, marginBottom: 8 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  roundBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: rally.surfaceContainer },
  historyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: rally.surfaceContainer,
  },
  historyText: { ...type.labelMd, color: rally.primary },
  tabs: {
    flexDirection: 'row',
    backgroundColor: rally.surfaceContainerLow,
    borderRadius: 12,
    padding: 4,
    marginTop: 4,
    marginBottom: 14,
    ...shadow.sm,
  },
  tab: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 8,
  },
  tabCompact: { gap: 2, paddingHorizontal: 2 },
  tabActive: { backgroundColor: rally.surfaceContainerLowest, ...shadow.sm },
  tabText: { ...type.labelMd, flexShrink: 1 },
  tabTextCompact: { fontSize: 11, letterSpacing: 0 },
  tabCount: {
    fontFamily: fonts.bold,
    fontSize: 10,
    color: rally.onSurfaceVariant,
    backgroundColor: rally.surfaceContainerHighest,
    paddingHorizontal: 6,
    borderRadius: 999,
    overflow: 'hidden',
    flexShrink: 0,
  },
  tabCountCompact: { paddingHorizontal: 4 },
  tabCountActive: { color: rally.white, backgroundColor: rally.primaryContainer },
  tabCountInvite: { color: rally.white, backgroundColor: rally.invite },
  inviteNudge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    borderRadius: 10,
    backgroundColor: rally.inviteTint,
  },
  inviteNudgeText: { ...type.labelMd, color: rally.invite, flex: 1 },
  list: { gap: 10 },
  rowTitle: { ...type.titleMd, color: rally.onSurface },
  nextCard: { borderRadius: 16, overflow: 'hidden', backgroundColor: rally.surfaceContainerLowest, ...shadow.md },
  nextBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 8 },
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
    backgroundColor: 'rgba(248,249,250,0.92)',
  },
  thumbDay: { fontFamily: fonts.bold, fontSize: 9, color: rally.primary, textTransform: 'uppercase' },
  thumbTime: { fontFamily: fonts.extraBold, fontSize: 13, color: rally.onSurface },
  overline: { ...type.labelSm, color: rally.secondary, textTransform: 'uppercase' },
  nextTitle: { ...type.headlineSm, color: rally.onSurface, marginVertical: 2 },
  muted: { ...type.bodyMd, color: rally.onSurfaceVariant, flexShrink: 1 },
  goingRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 6 },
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
  createCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: rally.primaryFixed,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: rally.primaryContainer,
  },
  createIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: rally.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 14 },
  historyLinkText: { ...type.labelMd, color: rally.primary },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 40, paddingHorizontal: 24 },
});
