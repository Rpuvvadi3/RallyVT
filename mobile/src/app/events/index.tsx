import { MaterialIcons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { BottomNav } from '@/components/events/bottom-nav';
import { cardSearchFields, EventCard } from '@/components/events/event-card';
import { FilterSheet } from '@/components/events/filter-sheet';
import { ForYouRow } from '@/components/events/for-you';
import { IconButton } from '@/components/events/icon-button';
import { LiveCard, LiveHeader, liveOrder, liveSearchFields } from '@/components/events/live-card';
import { LiveDot } from '@/components/events/live-dot';
import { LoadState, useRefreshOnFocus } from '@/components/events/load-state';
import { Pagination } from '@/components/events/pagination';
import { Sheet } from '@/components/events/sheet';
import { TopBar } from '@/components/events/top-bar';
import { fonts, GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import { useHostActions } from '@/lib/events/host-actions';
import { useRecommendations } from '@/lib/events/recommendations';
import { collapseForFeed } from '@/lib/events/series';
import { useNow } from '@/lib/events/use-now';
import { activeFilterCount, applyFilters, DEFAULT_FILTERS, whenSummary, type EventFilters } from '@/lib/events/filters';
import { CATEGORY_META, isLive, isPast, matchesQuery, milesBetween, startTime } from '@/lib/events/format';
import type { EventCategory, RallyEvent } from '@/lib/events/types';

type Category = 'all' | 'live' | EventCategory;
type Sort = 'soonest' | 'closest';

const PAGE_SIZE = 7;
const CATEGORY_FILTERS: EventCategory[] = ['sports', 'study', 'food', 'social', 'outdoors', 'arts'];
const SORT_LABELS: Record<Sort, string> = { soonest: 'Starting soonest', closest: 'Closest to me' };

// Browse events: search, category pills, Happening Now carousel, and the paged event feed
export default function BrowseEventsScreen() {
  const { events, origin, originIsUser, status, refreshing, refresh } = useEvents();
  const { openCreate } = useHostActions();
  const recommendations = useRecommendations();
  useRefreshOnFocus();
  const { width } = useWindowDimensions();
  const listRef = useRef<FlatList<RallyEvent>>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('all');
  const [sort, setSort] = useState<Sort>('soonest');
  const [filters, setFilters] = useState<EventFilters>(DEFAULT_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [page, setPage] = useState(1);

  // Go back to page 1 whenever what's being shown changes
  const viewKey = JSON.stringify([query, category, sort, filters]);
  const [lastViewKey, setLastViewKey] = useState(viewKey);
  if (viewKey !== lastViewKey) {
    setLastViewKey(viewKey);
    setPage(1);
  }

  const now = useNow();
  // Invite-only events never show here; they live in the invitee's My Events
  const upcoming = events.filter((e) => e.status === 'active' && e.visibility === 'public' && !isPast(e, now));
  const totalLive = upcoming.filter((e) => isLive(e, now)).length;

  function matching(f: EventFilters) {
    const inCategory = applyFilters(upcoming, f, origin).filter(
      (e) => category === 'all' || category === 'live' || e.category === category,
    );
    // Filters and search decide which DATES qualify; only then does a repeating event shrink to one card (the first qualifying date),
    // so "Tomorrow", or a search for a friend going to one date, finds the right date of a series
    const searched = inCategory.filter((e) => matchesQuery(query, isLive(e, now) ? liveSearchFields(e) : cardSearchFields(e)));
    const { live, rest } = collapseForFeed(searched, { hideLive: f.hideLive, isLive: (e) => isLive(e, now) });
    return { live, rest: category === 'live' ? [] : rest };
  }

  const { live: liveUnsorted, rest } = matching(filters);
  const live = [...liveUnsorted].sort(liveOrder);
  const sorted = [...rest].sort((a, b) =>
    sort === 'closest' ? milesBetween(origin, a) - milesBetween(origin, b) : startTime(a) - startTime(b),
  );
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const pageItems = category === 'live' ? live : sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const todayCount = upcoming.filter((e) => new Date(e.startsAt).toDateString() === new Date().toDateString()).length;
  const filterCount = activeFilterCount(filters);
  const when = whenSummary(filters);

  function changePage(p: number) {
    setPage(p);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }

  const header = (
    <View>
      {/* Search */}
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <MaterialIcons name="search" size={20} color={rally.onSurfaceVariant} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search events, hosts, places..."
            placeholderTextColor="rgba(86,66,69,0.7)"
            style={styles.searchInput}
            returnKeyType="search"
            accessibilityLabel="Search events, hosts, and places"
          />
          {query.length > 0 && (
            <IconButton icon="close" label="Clear search" onPress={() => setQuery('')} size={18} color={rally.onSurfaceVariant} />
          )}
        </View>
        <IconButton
          icon="tune"
          label="Filter events"
          onPress={() => setFilterOpen(true)}
          size={20}
          color={filterCount ? rally.white : rally.primary}
          style={[styles.filterBtn, filterCount > 0 && { backgroundColor: rally.primaryContainer }]}>
          {filterCount > 0 && (
            <View style={styles.filterBadge}>
              <Text style={styles.filterBadgeText}>{filterCount}</Text>
            </View>
          )}
        </IconButton>
      </View>

      {/* Category pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -GUTTER }}
        contentContainerStyle={styles.pills}>
        <Pill label="All Events" active={category === 'all'} onPress={() => setCategory('all')} />
        <Pill label={`Happening Now (${totalLive})`} live active={category === 'live'} onPress={() => setCategory('live')} />
        {CATEGORY_FILTERS.map((c) => (
          <Pill key={c} label={CATEGORY_META[c].label} active={category === c} onPress={() => setCategory(c)} />
        ))}
      </ScrollView>

      {filterCount > 0 && (
        <View style={styles.activeFilters}>
          <MaterialIcons name="filter-list" size={16} color={rally.primary} />
          <Text style={styles.activeFiltersText}>
            {when ?? `${filterCount} ${filterCount === 1 ? 'filter' : 'filters'} on`}
            {when && filterCount > 1 ? ` + ${filterCount - 1} more` : ''}
          </Text>
          <Pressable onPress={() => setFilters(DEFAULT_FILTERS)} hitSlop={8} accessibilityRole="button">
            <Text style={styles.clearText}>Clear all</Text>
          </Pressable>
        </View>
      )}

      {/* Happening Now carousel (when "Happening Now" is selected, live events fill the main list instead) */}
      {category !== 'live' && live.length > 0 && (
        <View style={{ marginBottom: 14 }}>
          <LiveHeader count={live.length} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -GUTTER }}
            contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 12 }}
            snapToInterval={live.length > 1 ? width - GUTTER * 2 - 32 + 12 : undefined}
            decelerationRate="fast">
            {live.map((e) => (
              <LiveCard key={e.id} event={e} width={live.length > 1 ? width - GUTTER * 2 - 32 : width - GUTTER * 2} />
            ))}
          </ScrollView>
        </View>
      )}

      {/* For You: only on the plain browse view, since a search or filter means they're looking for something specific */}
      {category === 'all' && query.trim() === '' && filterCount === 0 && <ForYouRow items={recommendations} />}

      {/* Section header */}
      <View style={styles.sectionHeader}>
        {category === 'live' ? (
          <LiveHeader count={live.length} />
        ) : (
          <>
            <Text style={styles.sectionTitle}>Campus Rallies & Hangouts</Text>
            <Text style={styles.countPill}>{todayCount} today</Text>
            <Pressable
              style={styles.sortBtn}
              onPress={() => setSortOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Sort: ${SORT_LABELS[sort]}`}>
              <Text style={styles.sortText}>Sort: {sort === 'soonest' ? 'Soonest' : 'Closest'}</Text>
              <MaterialIcons name="keyboard-arrow-down" size={16} color={rally.primary} />
            </Pressable>
          </>
        )}
      </View>
    </View>
  );

  const footer = (
    <View>
      {category !== 'live' && <Pagination page={page} pageCount={pageCount} onChange={changePage} />}
      <View style={styles.footerCard}>
        <View style={styles.footerIcon}>
          <MaterialIcons name="campaign" size={22} color={rally.secondary} />
        </View>
        <Text style={styles.footerTitle}>Starting something on campus?</Text>
        <Text style={styles.footerText}>
          Spikeball game, board game night, or study table? Rally your fellow Hokies in 30 seconds.
        </Text>
        <Pressable style={styles.footerBtn} onPress={openCreate} accessibilityRole="button">
          <Text style={styles.footerBtnText}>Create a Campus Rally</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <TopBar title="Events" />
      <FlatList
        ref={listRef}
        data={pageItems}
        keyExtractor={(e) => e.id}
        renderItem={({ item }) => <EventCard event={item} />}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ListEmptyComponent={
          status !== 'ready' ? (
            <LoadState />
          ) : (
            <View style={styles.empty}>
              <MaterialIcons name="search-off" size={32} color={rally.onSurfaceVariant} />
              <Text style={styles.emptyText}>
                {category === 'live' ? 'Nothing is happening right now that matches.' : 'No rallies match that. Try another filter or search.'}
              </Text>
            </View>
          )
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh()} tintColor={rally.primaryContainer} />}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />
      <BottomNav active="events" />

      <FilterSheet
        visible={filterOpen}
        initial={filters}
        onClose={() => setFilterOpen(false)}
        onApply={(f) => {
          setFilters(f);
          setFilterOpen(false);
        }}
        countFor={(f) => {
          const r = matching(f);
          return r.live.length + r.rest.length;
        }}
        originLabel={originIsUser ? 'you' : 'the Drillfield'}
      />

      <Sheet visible={sortOpen} title="Sort by" onClose={() => setSortOpen(false)}>
        <View style={styles.sortList}>
          {(Object.keys(SORT_LABELS) as Sort[]).map((s) => (
            <Pressable
              key={s}
              style={styles.sortOption}
              accessibilityRole="button"
              accessibilityState={{ selected: sort === s }}
              onPress={() => {
                setSort(s);
                setSortOpen(false);
              }}>
              <MaterialIcons name={s === 'soonest' ? 'schedule' : 'near-me'} size={20} color={rally.secondary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.sortOptionText}>{SORT_LABELS[s]}</Text>
                {s === 'closest' && !originIsUser && (
                  <Text style={styles.sortHint}>Using the Drillfield until we can see your location</Text>
                )}
              </View>
              {sort === s && <MaterialIcons name="check" size={20} color={rally.primary} />}
            </Pressable>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

function Pill({ label, active, live = false, onPress }: { label: string; active: boolean; live?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.pill, active ? styles.pillActive : styles.pillIdle]}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}>
      {live && <LiveDot size={7} />}
      <Text
        style={[
          styles.pillText,
          { color: active ? rally.white : live ? rally.liveEmerald : rally.onSurface },
          live && !active && { fontFamily: fonts.bold },
        ]}>
        {label}
      </Text>
      {active && <View style={styles.pillDot} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  list: { paddingHorizontal: GUTTER, paddingBottom: 24 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8, paddingBottom: 8 },
  searchBox: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: rally.surfaceContainer,
  },
  searchInput: { ...type.bodyMd, flex: 1, color: rally.onSurface, paddingVertical: 0 },
  filterBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: rally.surfaceContainerHigh },
  filterBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: rally.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: { ...type.labelSm, fontSize: 10, color: rally.onSecondaryContainer },
  pills: { gap: 6, paddingBottom: 10, paddingHorizontal: GUTTER },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    ...shadow.sm,
  },
  pillActive: { backgroundColor: rally.primary },
  pillIdle: { backgroundColor: rally.surfaceContainerLowest },
  pillText: { ...type.labelMd },
  pillDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: rally.secondaryContainer },
  activeFilters: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
    borderRadius: 10,
    backgroundColor: rally.primaryFixed,
  },
  activeFiltersText: { ...type.labelMd, color: rally.onPrimaryFixed, flex: 1 },
  clearText: { ...type.labelMd, color: rally.primary, textDecorationLine: 'underline' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  sectionTitle: { ...type.headlineSm, color: rally.onSurface, flex: 1 },
  sortBtn: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  countPill: {
    ...type.labelSm,
    color: rally.onSurfaceVariant,
    backgroundColor: rally.surfaceContainer,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
    flexShrink: 0,
  },
  sortText: { ...type.labelMd, color: rally.primary },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  emptyText: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  footerCard: {
    marginTop: 16,
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainerLow,
  },
  footerIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: rally.secondaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  footerTitle: { ...type.headlineSm, color: rally.onSurface, textAlign: 'center' },
  footerText: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center', maxWidth: 300, marginTop: 2 },
  footerBtn: {
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: rally.secondaryContainer,
  },
  footerBtnText: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 16, color: rally.onSecondaryContainer },
  sortList: { paddingHorizontal: GUTTER, paddingBottom: 8 },
  sortOption: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  sortOptionText: { ...type.bodyLg, color: rally.onSurface },
  sortHint: { ...type.labelSm, color: rally.onSurfaceVariant },
});
