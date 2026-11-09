import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar, AvatarStack } from '@/components/events/avatar';
import { BottomNav } from '@/components/events/bottom-nav';
import { EventCover } from '@/components/events/event-cover';
import { CampusMap } from '@/components/events/event-map';
import { FilterSheet } from '@/components/events/filter-sheet';
import { IconButton } from '@/components/events/icon-button';
import { LiveDot } from '@/components/events/live-dot';
import { ProgressBar } from '@/components/events/progress-bar';
import { LoadState, useRefreshOnFocus } from '@/components/events/load-state';
import { TopBar } from '@/components/events/top-bar';
import { fonts, GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import { useHostActions } from '@/lib/events/host-actions';
import { activeFilterCount, applyFilters, DEFAULT_FILTERS, type EventFilters } from '@/lib/events/filters';
import {
  CATEGORY_META,
  dayAndClock,
  distanceLabel,
  DRILLFIELD,
  isLive,
  isPast,
  matchesQuery,
  rsvpClosed,
  shortName,
  spotsLeft,
  timeUntil,
  type Coords,
} from '@/lib/events/format';
import { openDirections } from '@/lib/events/links';
import { groupByLocation, inBounds, type Bounds } from '@/lib/events/map-groups';
import { isMine } from '@/lib/events/is-mine';
import { useNow } from '@/lib/events/use-now';
import type { EventCategory, RallyEvent } from '@/lib/events/types';
import { useWaitlistAction } from '@/lib/events/waitlist';

type Category = 'all' | 'live' | EventCategory;

// Text shown for an event on this screen (preview card + list rows), used by search
function mapSearchFields(e: RallyEvent) {
  return [e.title, e.locationName, e.locationDetails, e.host.fullName, e.host.major, CATEGORY_META[e.category].label];
}

function openEvent(e: RallyEvent) {
  router.push({ pathname: '/events/[id]', params: { id: e.id } });
}

// Campus map: pins for upcoming events (grouped by spot) and a panel listing what's in view
export default function CampusMapScreen() {
  const { events, origin, originIsUser, userLocation, locateUser, showToast, status } = useEvents();
  useRefreshOnFocus();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('all');
  const [filters, setFilters] = useState<EventFilters>(DEFAULT_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [center, setCenter] = useState<{ coords: Coords; key: number } | null>(null);

  const now = useNow();
  // Invite-only events never show on the map
  const upcoming = events.filter((e) => e.status === 'active' && e.visibility === 'public' && !isPast(e, now));
  const liveCount = upcoming.filter((e) => isLive(e, now)).length;
  const categories = [...new Set(upcoming.map((e) => e.category))];

  function matching(f: EventFilters) {
    return applyFilters(upcoming, f, origin)
      .filter((e) => (category === 'all' ? true : category === 'live' ? isLive(e, now) : e.category === category))
      .filter((e) => !(f.hideLive && isLive(e, now)))
      .filter((e) => matchesQuery(query, mapSearchFields(e)));
  }

  const pins = matching(filters);
  const groups = groupByLocation(pins);
  const selected = groups.find((g) => g.id === selectedId) ?? null;
  const inView = groups.filter((g) => inBounds(g, bounds)).flatMap((g) => g.events);
  const filterCount = activeFilterCount(filters);

  function select(id: string | null) {
    setSelectedId(id);
    if (id) setCollapsed(false);
  }

  async function recenter() {
    const coords = await locateUser();
    if (!coords) showToast('Turn on location to center the map on you');
    setCenter({ coords: coords ?? DRILLFIELD, key: Date.now() });
  }

  return (
    <View style={styles.screen}>
      <TopBar title="Campus Map" />
      <View style={styles.mapArea}>
        <CampusMap
          groups={groups}
          selectedId={selected?.id ?? null}
          onSelect={select}
          onBoundsChange={setBounds}
          center={center}
          showUser={userLocation != null}
        />
        {status !== 'ready' && (
          <View style={styles.loadOverlay}>
            <LoadState />
          </View>
        )}

        {/* Search + filter chips */}
        <View style={styles.overlayTop} pointerEvents="box-none">
          <View style={styles.searchBox}>
            <MaterialIcons name="search" size={22} color={rally.secondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search events, places, hosts..."
              placeholderTextColor={rally.onSurfaceVariant}
              style={styles.searchInput}
              accessibilityLabel="Search the map"
            />
            {query.length > 0 && (
              <IconButton icon="close" label="Clear search" onPress={() => setQuery('')} size={18} color={rally.onSurfaceVariant} />
            )}
            <IconButton
              icon="tune"
              label="Filter by day, time, and more"
              onPress={() => setFilterOpen(true)}
              size={20}
              color={filterCount ? rally.white : rally.onSurfaceVariant}
              style={[styles.tuneBtn, filterCount > 0 && { backgroundColor: rally.primaryContainer }]}
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip active={category === 'all'} onPress={() => setCategory('all')}>
              <Text style={[styles.chipText, category === 'all' && styles.chipTextActive]}>All Pins</Text>
              <Text style={[styles.chipCount, category === 'all' && styles.chipCountActive]}>{upcoming.length}</Text>
            </Chip>
            <Chip active={category === 'live'} onPress={() => setCategory('live')}>
              <LiveDot size={7} />
              <Text style={[styles.chipText, category === 'live' && styles.chipTextActive]}>Happening Now ({liveCount})</Text>
            </Chip>
            {categories.map((c) => (
              <Chip key={c} active={category === c} onPress={() => setCategory(c)}>
                <Text style={[styles.chipText, category === c && styles.chipTextActive]}>{CATEGORY_META[c].label}</Text>
              </Chip>
            ))}
          </ScrollView>
        </View>

        {/* Floating map controls + bottom panel */}
        <View style={styles.overlayBottom} pointerEvents="box-none">
          <View style={styles.controls} pointerEvents="box-none">
            <IconButton
              icon="my-location"
              label="Center on my location"
              onPress={recenter}
              size={19}
              color={rally.secondary}
              style={styles.recenterBtn}
              tooltipBelow={false}
            />
            <Pressable style={styles.listBtn} onPress={() => router.replace('/events')} accessibilityRole="button">
              <MaterialIcons name="format-list-bulleted" size={19} color={rally.secondaryContainer} />
              <Text style={styles.listBtnText}>List View</Text>
            </Pressable>
          </View>

          {selected && selected.events.length === 1 ? (
            <PreviewCard
              event={selected.events[0]}
              collapsed={collapsed}
              onToggle={() => setCollapsed(!collapsed)}
              onClose={() => select(null)}
            />
          ) : (
            <View style={styles.card}>
              <AccentStripe />
              <View style={styles.cardHeader}>
                <View style={[styles.inline, { flex: 1 }]}>
                  <MaterialIcons name={selected ? 'place' : 'travel-explore'} size={18} color={rally.secondary} />
                  <Text style={styles.panelTitle}>
                    {selected
                      ? `${selected.events.length} events at ${selected.events[0].locationName}`
                      : inView.length
                        ? `${inView.length} ${inView.length === 1 ? 'event' : 'events'} in this area`
                        : 'No events happening here'}
                  </Text>
                </View>
                {selected ? (
                  <IconButton icon="close" label="Back to all events in view" onPress={() => select(null)} size={18} color={rally.onSurfaceVariant} style={styles.collapseBtn} tooltipBelow={false} />
                ) : (
                  inView.length > 0 && (
                    <IconButton
                      icon={collapsed ? 'expand-less' : 'expand-more'}
                      label={collapsed ? 'Show list' : 'Hide list'}
                      onPress={() => setCollapsed(!collapsed)}
                      size={18}
                      color={rally.onSurfaceVariant}
                      style={styles.collapseBtn}
                      tooltipBelow={false}
                    />
                  )
                )}
              </View>
              {!selected && inView.length === 0 && (
                <Text style={styles.emptyText}>Try moving the map, zooming out, or changing your filters.</Text>
              )}
              {(selected || !collapsed) && (selected?.events ?? inView).length > 0 && (
                <ScrollView style={styles.rowList} contentContainerStyle={{ gap: 8 }} nestedScrollEnabled>
                  {(selected?.events ?? inView).map((e) => (
                    <CompactRow key={e.id} event={e} />
                  ))}
                </ScrollView>
              )}
            </View>
          )}
        </View>
      </View>
      <BottomNav active="map" />

      <FilterSheet
        visible={filterOpen}
        initial={filters}
        onClose={() => setFilterOpen(false)}
        onApply={(f) => {
          setFilters(f);
          setFilterOpen(false);
        }}
        countFor={(f) => matching(f).length}
        originLabel={originIsUser ? 'you' : 'the Drillfield'}
      />
    </View>
  );
}

function AccentStripe() {
  return (
    <View style={styles.accentStripe}>
      <View style={{ flex: 1, backgroundColor: rally.primary }} />
      <View style={{ flex: 1, backgroundColor: rally.secondaryContainer }} />
      <View style={{ flex: 1, backgroundColor: rally.primary }} />
    </View>
  );
}

function Chip({ active, onPress, children }: { active: boolean; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, active ? styles.chipActive : styles.chipIdle]}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}>
      {children}
    </Pressable>
  );
}

// One-line event row used in the "in this area" and same-spot lists
function CompactRow({ event }: { event: RallyEvent }) {
  const live = isLive(event);
  return (
    <Pressable style={styles.compactRow} onPress={() => openEvent(event)} accessibilityRole="button">
      <EventCover event={event} style={styles.compactThumb} iconSize={22} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.compactTitle}>
          {event.title}
        </Text>
        <View style={styles.inline}>
          {live && <LiveDot size={6} color={rally.secondary} />}
          <Text style={styles.muted}>
            {live ? 'Happening now' : dayAndClock(event.startsAt)} • {event.locationName}
          </Text>
        </View>
      </View>
      {event.isGoing && <MaterialIcons name="check-circle" size={18} color={rally.liveEmerald} accessibilityLabel="You're going" />}
      <MaterialIcons name="chevron-right" size={20} color={rally.onSurfaceVariant} />
    </Pressable>
  );
}

function PreviewCard({
  event,
  collapsed,
  onToggle,
  onClose,
}: {
  event: RallyEvent;
  collapsed: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const { join, cancel, origin, originIsUser } = useEvents();
  const { openEdit } = useHostActions();
  const live = isLive(event);
  const left = spotsLeft(event);
  const going = event.isGoing;
  const waitlist = useWaitlistAction(event);
  const blocked = !going && !waitlist && (left === 0 || rsvpClosed(event));
  const meta = CATEGORY_META[event.category];

  return (
    <View style={styles.card}>
      <AccentStripe />
      <View style={styles.cardHeader}>
        <View style={[styles.inline, { flex: 1 }]}>
          <View style={styles.statusChip}>
            {live && <LiveDot color={rally.secondary} />}
            <Text style={styles.statusText}>{live ? 'Happening Now' : dayAndClock(event.startsAt)}</Text>
          </View>
          <MaterialIcons name="near-me" size={14} color={rally.secondary} />
          <Text style={styles.muted}>
            {distanceLabel(event, origin)} from {originIsUser ? 'you' : 'Drillfield'}
          </Text>
        </View>
        <IconButton
          icon={collapsed ? 'expand-less' : 'expand-more'}
          label={collapsed ? 'Expand' : 'Minimize'}
          onPress={onToggle}
          size={18}
          color={rally.onSurfaceVariant}
          style={styles.collapseBtn}
          tooltipBelow={false}
        />
        <IconButton icon="close" label="Close" onPress={onClose} size={18} color={rally.onSurfaceVariant} style={styles.collapseBtn} tooltipBelow={false} />
      </View>

      <Pressable style={styles.cardMain} onPress={() => openEvent(event)}>
        {!collapsed && (
          <EventCover event={event} style={styles.thumb} iconSize={32}>
            <Text style={styles.thumbTag}>{meta.label}</Text>
          </EventCover>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.cardTitle}>
            {event.title}
          </Text>
          <Text style={styles.cardSub}>
            {event.locationName}
            {event.locationDetails ? ` • ${event.locationDetails}` : ''}
          </Text>
          {!collapsed && (
            <View style={[styles.inline, { marginTop: 4 }]}>
              <Avatar name={event.host.fullName} photoUrl={event.host.photoUrl} size={18} />
              <Text style={styles.hostText}>
                {shortName(event.host.fullName)}
                {event.host.major ? ` (${event.host.major})` : ''}
              </Text>
              <MaterialIcons name="verified" size={14} color={rally.liveEmerald} accessibilityLabel="Verified VT student" />
            </View>
          )}
        </View>
      </Pressable>

      {!collapsed && (
        <>
          <View style={styles.statsBox}>
            <View style={styles.statsRow}>
              <View style={[styles.inline, { flex: 1 }]}>
                {event.friendsGoing.length > 0 && <AvatarStack people={event.friendsGoing} size={20} />}
                <Text style={styles.muted}>
                  <Text style={{ fontFamily: fonts.semiBold, color: rally.onSurface }}>
                    {event.goingCount} going
                  </Text>
                  {event.friendsGoing.length > 0 &&
                    ` • ${event.friendsGoing.length} ${event.friendsGoing.length === 1 ? 'friend' : 'friends'}`}
                </Text>
              </View>
              <Text style={styles.openLabel}>{left == null ? 'Open Invite' : left === 0 ? 'Full' : `${left} spots left`}</Text>
            </View>
            {event.capacity != null && (
              <ProgressBar value={event.goingCount / event.capacity} height={6} color={rally.secondary} track={rally.surfaceContainerHighest} />
            )}
          </View>

          <View style={styles.actions}>
            {isMine(event) ? (
              <Pressable
                onPress={() => openEdit(event.id)}
                accessibilityRole="button"
                style={[styles.actionBtn, { backgroundColor: rally.surfaceContainerLowest, borderWidth: 1.5, borderColor: rally.primary }]}>
                <MaterialIcons name="edit" size={18} color={rally.primary} />
                <Text style={[styles.actionText, { color: rally.primary }]}>Edit</Text>
              </Pressable>
            ) : (
              <Pressable
                disabled={blocked}
                onPress={() => (waitlist ? waitlist.onPress() : going ? cancel(event.id) : join(event.id))}
                accessibilityRole="button"
                style={[
                  styles.actionBtn,
                  going
                    ? { backgroundColor: rally.surfaceContainerLowest, borderWidth: 1.5, borderColor: rally.primary }
                    : { backgroundColor: blocked ? rally.surfaceDim : rally.primaryContainer },
                ]}>
                <MaterialIcons name={going ? 'event-busy' : waitlist ? 'hourglass-top' : 'add-circle'} size={18} color={going ? rally.primary : rally.white} />
                <Text style={[styles.actionText, { color: going ? rally.primary : rally.white }]}>
                  {going ? 'Cancel RSVP' : waitlist ? waitlist.label : blocked ? (left === 0 ? 'Full' : 'Closed') : 'Quick RSVP'}
                </Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => openDirections(event)}
              accessibilityRole="button"
              style={[styles.actionBtn, { backgroundColor: rally.surfaceContainer }]}>
              <MaterialIcons name="directions-walk" size={18} color={rally.secondary} />
              <Text style={[styles.actionText, { color: rally.secondary }]}>Directions</Text>
            </Pressable>
          </View>
          {!live && <Text style={styles.startsIn}>Starts {timeUntil(event.startsAt)}</Text>}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  mapArea: { flex: 1, backgroundColor: rally.surfaceContainerHighest },
  loadOverlay: {
    position: 'absolute',
    left: GUTTER,
    right: GUTTER,
    top: '30%',
    borderRadius: 12,
    backgroundColor: rally.surfaceContainerLowest,
    zIndex: 20,
    ...shadow.lg,
  },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  overlayTop: { position: 'absolute', top: 12, left: 0, right: 0, gap: 8 },
  searchBox: {
    marginHorizontal: GUTTER,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 6,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainerLowest,
    ...shadow.md,
  },
  searchInput: { ...type.bodyMd, flex: 1, color: rally.onSurface, paddingVertical: 0 },
  tuneBtn: { width: 36, height: 36, borderRadius: 8 },
  chips: { gap: 6, paddingHorizontal: GUTTER, paddingVertical: 2 },
  chip: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 999, ...shadow.sm },
  chipActive: { backgroundColor: rally.primaryContainer },
  chipIdle: { backgroundColor: rally.surfaceContainerLowest },
  chipText: { ...type.labelMd, color: rally.onSurface },
  chipTextActive: { color: rally.white },
  chipCount: {
    ...type.labelSm,
    fontSize: 10,
    color: rally.onSurfaceVariant,
    backgroundColor: rally.surfaceContainer,
    paddingHorizontal: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  chipCountActive: { color: rally.white, backgroundColor: 'rgba(255,255,255,0.2)' },
  overlayBottom: { position: 'absolute', left: GUTTER, right: GUTTER, bottom: 12, gap: 10 },
  controls: { alignItems: 'flex-end', gap: 10 },
  recenterBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: rally.surfaceContainerLowest, ...shadow.lg },
  listBtn: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: rally.inverseSurface,
    ...shadow.lg,
  },
  listBtnText: { ...type.labelMd, color: rally.inverseOnSurface },
  card: {
    backgroundColor: rally.surfaceContainerLowest,
    borderRadius: 12,
    padding: 12,
    paddingTop: 15,
    gap: 8,
    overflow: 'hidden',
    ...shadow.lg,
  },
  accentStripe: { position: 'absolute', top: 0, left: 0, right: 0, height: 5, flexDirection: 'row' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  panelTitle: { ...type.titleMd, color: rally.onSurface, flexShrink: 1 },
  emptyText: { ...type.bodyMd, color: rally.onSurfaceVariant },
  rowList: { maxHeight: 232 },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: 10,
    backgroundColor: rally.surfaceContainerLow,
  },
  compactThumb: { width: 44, height: 44, borderRadius: 8 },
  compactTitle: { ...type.titleMd, fontSize: 15, color: rally.onSurface },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: rally.burntOrangeTint,
    marginRight: 4,
  },
  statusText: { ...type.labelSm, color: rally.secondary },
  muted: { ...type.labelSm, color: rally.onSurfaceVariant, flexShrink: 1 },
  collapseBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: rally.surfaceContainer },
  cardMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  thumb: { width: 60, height: 60, borderRadius: 8 },
  thumbTag: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    ...type.labelSm,
    fontSize: 9,
    textTransform: 'uppercase',
    color: rally.inverseOnSurface,
    backgroundColor: 'rgba(30,35,42,0.8)',
    paddingHorizontal: 4,
    borderRadius: 4,
    overflow: 'hidden',
  },
  cardTitle: { ...type.headlineSm, color: rally.onSurface },
  cardSub: { ...type.bodyMd, color: rally.onSurfaceVariant, marginTop: 2 },
  hostText: { ...type.labelSm, color: rally.onSurface, flexShrink: 1 },
  statsBox: { backgroundColor: rally.surfaceContainerLow, borderRadius: 8, padding: 10, gap: 6 },
  statsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  openLabel: { ...type.labelSm, color: rally.secondary, textTransform: 'uppercase' },
  actions: { flexDirection: 'row', gap: 8 },
  actionBtn: { flex: 1, height: 44, borderRadius: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  actionText: { ...type.titleMd },
  startsIn: { ...type.labelSm, color: rally.onSurfaceVariant, textAlign: 'center' },
});
