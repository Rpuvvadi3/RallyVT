import { MaterialIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { EmptyBox, GroupCard, goBack, LoadBox } from '@/components/groups/group-parts';
import { TopBar } from '@/components/events/top-bar';
import { fonts, GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { describeError, listGroups, myGroups, TYPE_META, TYPES, type Group, type GroupFailure, type GroupType } from '@/lib/groups/api';

type Tab = 'discover' | 'mine';

// Groups home: browse and search every group, filter by type, or switch to My Groups
export default function GroupsHomeScreen() {
  const [tab, setTab] = useState<Tab>('discover');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(''); // the query actually sent (waits for typing to pause)
  const [filter, setFilter] = useState<GroupType | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<GroupFailure | null>(null);
  const latest = useRef(0); // only the newest request may update the screen

  useEffect(() => {
    const t = setTimeout(() => setSearch(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  const load = useCallback(
    async (pull = false) => {
      const id = ++latest.current;
      if (pull) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const rows = tab === 'mine' ? await myGroups() : await listGroups({ q: search, type: filter });
        if (id === latest.current) setGroups(rows);
      } catch (err) {
        if (id === latest.current) {
          setGroups([]);
          setError(describeError(err));
        }
      } finally {
        if (id === latest.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [tab, search, filter],
  );

  // Reloads on tab/search/filter change, and when coming back from Create or Details (membership may have changed)
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // My Groups is a short list, so type filtering there is done on the phone
  const shown = tab === 'mine' && filter ? groups.filter((g) => g.type === filter) : groups;
  const searching = tab === 'discover' && (!!search.trim() || !!filter);

  return (
    <View style={styles.screen}>
      <TopBar title="Groups" onBack={goBack} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={rally.primaryContainer} />}>
        <View style={styles.headerRow}>
          <Text style={styles.headline}>Teams & Communities</Text>
          <Pressable style={styles.createBtn} onPress={() => router.push('/groups/create')} accessibilityRole="button" accessibilityLabel="Create Group">
            <MaterialIcons name="add" size={18} color={rally.white} />
            <Text style={styles.createText}>Create</Text>
          </Pressable>
        </View>

        <View style={styles.tabs}>
          <TabButton label="Discover" active={tab === 'discover'} onPress={() => setTab('discover')} />
          <TabButton label="My Groups" active={tab === 'mine'} onPress={() => setTab('mine')} />
        </View>

        {tab === 'discover' && (
          <View style={styles.searchBox}>
            <MaterialIcons name="search" size={20} color={rally.onSurfaceVariant} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search groups"
              placeholderTextColor={rally.onSurfaceVariant}
              returnKeyType="search"
              autoCorrect={false}
              maxLength={60}
              accessibilityLabel="Search groups"
            />
            {!!query && (
              <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
                <MaterialIcons name="close" size={18} color={rally.onSurfaceVariant} />
              </Pressable>
            )}
          </View>
        )}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          <FilterChip label="All" active={filter === null} onPress={() => setFilter(null)} />
          {TYPES.map((t) => (
            <FilterChip key={t} label={TYPE_META[t].label} icon={TYPE_META[t].icon} active={filter === t} onPress={() => setFilter(filter === t ? null : t)} />
          ))}
        </ScrollView>

        <LoadBox loading={loading} error={error} onRetry={() => load()} />

        {!loading && !error && shown.length === 0 &&
          (tab === 'mine' && !filter ? (
            <EmptyBox
              icon="group-add"
              text="You haven't joined any groups yet. Find one on Discover, or start your own."
              action={{ label: 'Browse groups', onPress: () => setTab('discover') }}
            />
          ) : searching || filter ? (
            <EmptyBox icon="search-off" text="No groups match that. Try a different search or filter." />
          ) : (
            <EmptyBox icon="groups" text="No groups yet. Be the first to create one!" action={{ label: 'Create a group', onPress: () => router.push('/groups/create') }} />
          ))}

        {!loading && !error && shown.length > 0 && (
          <View style={styles.list}>
            {shown.map((g) => (
              <GroupCard key={g.id} group={g} />
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function TabButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.tab, active && styles.tabActive]} accessibilityRole="tab" accessibilityState={{ selected: active }}>
      <Text style={[styles.tabText, { color: active ? rally.primary : rally.onSurfaceVariant }]}>{label}</Text>
    </Pressable>
  );
}

function FilterChip({ label, icon, active, onPress }: { label: string; icon?: keyof typeof MaterialIcons.glyphMap; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.filter, active && styles.filterActive]} accessibilityRole="button" accessibilityState={{ selected: active }}>
      {icon && <MaterialIcons name={icon} size={15} color={active ? rally.white : rally.onSurfaceVariant} />}
      <Text style={[styles.filterText, { color: active ? rally.white : rally.onSurface }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  scroll: { paddingHorizontal: GUTTER, paddingBottom: 32 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, paddingBottom: 8 },
  headline: { ...type.headlineSm, color: rally.onSurface },
  createBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingLeft: 10, paddingRight: 14, borderRadius: 18, backgroundColor: rally.primaryContainer, ...shadow.sm },
  createText: { ...type.labelMd, color: rally.white },
  tabs: { flexDirection: 'row', backgroundColor: rally.surfaceContainerLow, borderRadius: 12, padding: 4, marginTop: 4, marginBottom: 12, ...shadow.sm },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8 },
  tabActive: { backgroundColor: rally.surfaceContainerLowest, ...shadow.sm },
  tabText: { ...type.labelMd },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: rally.cardBorder,
  },
  searchInput: { flex: 1, ...type.bodyMd, color: rally.onSurface, fontFamily: fonts.regular, height: 44, outlineStyle: 'none' } as object,
  filters: { gap: 8, paddingVertical: 12 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: rally.surfaceContainer },
  filterActive: { backgroundColor: rally.primaryContainer },
  filterText: { ...type.labelMd },
  list: { gap: 10 },
});
