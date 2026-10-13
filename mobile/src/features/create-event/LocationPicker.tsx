import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors } from '@/constants/colors';

import { LocationMap } from './LocationMap';
import { FieldError, partStyles } from './parts';
import { ui } from './theme';
import { GROUP_LABELS, LANDMARKS, findLandmark, searchLandmarks, type Landmark, type LandmarkGroup } from './landmarks';

// Where the map looks before a location is chosen: the middle of the Virginia Tech campus (Drillfield center)
const CAMPUS_CENTER = { latitude: 37.2277829, longitude: -80.4219915 };
const GROUPS: LandmarkGroup[] = ['campus', 'blacksburg'];

interface Props {
  landmarkId: string | null;
  query: string;
  onQueryChange: (query: string) => void;
  onSelect: (id: string) => void;
  error?: string;
}

function Pill({ landmark, selected, onPress }: { landmark: Landmark; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.pill, selected && styles.pillSelected]}>
      {selected && <MaterialIcons name="check" size={14} color={colors.maroonDark} />}
      <Text style={[styles.pillText, selected && styles.pillTextSelected]}>{landmark.label}</Text>
    </Pressable>
  );
}

// Search box + quick picks + full list + map preview. Coordinates only ever come from the verified list.
export function LocationPicker({ landmarkId, query, onQueryChange, onSelect, error }: Props) {
  const [showAll, setShowAll] = useState(false);
  const selected = findLandmark(landmarkId);
  const searching = query.trim() !== '';
  const results = searching ? searchLandmarks(query) : [];
  const popular = LANDMARKS.filter((landmark) => landmark.popular);

  function choose(id: string) {
    onSelect(id);
    onQueryChange('');
    setShowAll(false);
  }

  return (
    <>
      <View style={styles.searchRow}>
        <MaterialIcons name="search" size={20} color={ui.textMuted} />
        <TextInput
          style={styles.searchInput}
          accessibilityLabel="Search locations"
          placeholder="Search buildings, NCB, CID, parks…"
          placeholderTextColor={ui.textMuted}
          autoCorrect={false}
          value={query}
          onChangeText={onQueryChange}
        />
        {searching && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => onQueryChange('')}>
            <MaterialIcons name="close" size={18} color={ui.textMuted} />
          </Pressable>
        )}
      </View>

      {searching ? (
        <View style={styles.results}>
          {results.length === 0 ? (
            <Text style={partStyles.noteText}>No supported location matches your search. Try a building name, a nickname like NCB, or &quot;downtown&quot;.</Text>
          ) : (
            results.slice(0, 8).map((landmark) => (
              <Pressable
                key={landmark.id}
                accessibilityRole="button"
                accessibilityLabel={`${landmark.label}, ${GROUP_LABELS[landmark.group]}`}
                onPress={() => choose(landmark.id)}
                style={styles.resultRow}>
                <MaterialIcons name="place" size={18} color={colors.orange} />
                <Text style={styles.resultLabel}>{landmark.label}</Text>
                <Text style={styles.resultGroup}>{GROUP_LABELS[landmark.group]}</Text>
              </Pressable>
            ))
          )}
        </View>
      ) : (
        <>
          <View style={partStyles.wrapRow}>
            {popular.map((landmark) => (
              <Pill key={landmark.id} landmark={landmark} selected={landmark.id === landmarkId} onPress={() => choose(landmark.id)} />
            ))}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showAll }}
            onPress={() => setShowAll((value) => !value)}
            style={styles.browseButton}>
            <Text style={styles.browseText}>{showAll ? 'Hide full list' : `Browse all ${LANDMARKS.length} locations`}</Text>
            <MaterialIcons name={showAll ? 'expand-less' : 'expand-more'} size={18} color={colors.maroon} />
          </Pressable>

          {showAll &&
            GROUPS.map((group) => (
              <View key={group} style={styles.group}>
                <Text style={styles.groupLabel}>{GROUP_LABELS[group]}</Text>
                <View style={partStyles.wrapRow}>
                  {LANDMARKS.filter((landmark) => landmark.group === group).map((landmark) => (
                    <Pill key={landmark.id} landmark={landmark} selected={landmark.id === landmarkId} onPress={() => choose(landmark.id)} />
                  ))}
                </View>
              </View>
            ))}
        </>
      )}

      <Text style={partStyles.noteText}>Supported locations: Virginia Tech campus and select Blacksburg spots. Pick one, then add exact details below.</Text>
      <FieldError message={error} />

      <LocationMap
        latitude={selected ? selected.latitude : CAMPUS_CENTER.latitude}
        longitude={selected ? selected.longitude : CAMPUS_CENTER.longitude}
        pinLabel={selected ? selected.label : null}
        zoom={selected ? 16 : 15}
      />
      {selected && (
        <View style={styles.selected}>
          <MaterialIcons name="location-on" size={20} color={colors.maroon} />
          <Text style={styles.selectedText}>{selected.label}</Text>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: ui.surfaceMuted },
  searchInput: { flex: 1, minHeight: 44, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 14, color: ui.text },
  results: { gap: 4 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 10, borderRadius: 10, backgroundColor: ui.surfaceMuted },
  resultLabel: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, color: ui.text },
  resultGroup: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, color: ui.textMuted },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 10, borderRadius: 8, backgroundColor: ui.surfaceSubtle },
  pillSelected: { backgroundColor: ui.primaryFixed },
  pillText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.textMuted },
  pillTextSelected: { fontFamily: 'PlusJakartaSans_700Bold', color: colors.maroonDark },
  browseButton: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 36, alignSelf: 'flex-start' },
  browseText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroon },
  group: { gap: 6 },
  groupLabel: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, letterSpacing: 1, color: ui.textMuted, textTransform: 'uppercase' },
  selected: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selectedText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 13, color: colors.maroonDark },
});
