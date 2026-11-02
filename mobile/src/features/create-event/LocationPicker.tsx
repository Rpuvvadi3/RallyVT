import { MaterialIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors } from '@/constants/colors';

import { makeRequestId, placeFromLandmark, type PlaceChoice } from './form';
import { GROUP_LABELS, LANDMARKS, searchLandmarks, type Landmark, type LandmarkGroup } from './landmarks';
import { FieldError, partStyles } from './parts';
import { PlaceMap } from './PlaceMap';
import { loadPlace, searchPlaces, type PlaceSuggestion } from './placesApi';
import { ui } from './theme';

const GROUPS: LandmarkGroup[] = ['campus', 'blacksburg'];
const SEARCH_DELAY_MS = 350;

interface Props {
  place: PlaceChoice | null;
  query: string;
  onQueryChange: (query: string) => void;
  onSelect: (place: PlaceChoice) => void;
  error?: string;
}

// What the Google search last answered, tagged with the text it answered for (so stale answers are never shown)
type Remote =
  | { q: string; status: 'ok'; suggestions: PlaceSuggestion[] }
  | { q: string; status: 'not-configured' }
  | { q: string; status: 'error'; message: string };

const SOURCE_LABEL: Record<PlaceChoice['source'], string> = {
  google: 'From Google Places',
  campus: 'Campus quick pick',
  saved: 'Saved location',
};

function Pill({ landmark, selected, onPress }: { landmark: Landmark; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.pill, selected && styles.pillSelected]}>
      {selected && <MaterialIcons name="check" size={14} color={colors.maroonDark} />}
      <Text style={[styles.pillText, selected && styles.pillTextSelected]}>{landmark.label}</Text>
    </Pressable>
  );
}

// Search box (Google Places through our server, plus the campus quick-picks), the chosen place, and an interactive map.
// If the server has no Google key yet, typing still finds campus places and says so.
export function LocationPicker({ place, query, onQueryChange, onSelect, error }: Props) {
  const [showAll, setShowAll] = useState(false);
  const [remote, setRemote] = useState<Remote | null>(null);
  const [retry, setRetry] = useState(0);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [pickError, setPickError] = useState('');
  const session = useRef(makeRequestId());
  const latest = useRef(0);

  const trimmed = query.trim();
  const searching = trimmed.length > 0;
  const wantsGoogle = trimmed.length >= 2;
  const localMatches = searching ? searchLandmarks(query).slice(0, 5) : [];
  const popular = LANDMARKS.filter((landmark) => landmark.popular);
  // Only trust an answer that belongs to what is typed right now; otherwise we are still waiting
  const answer = remote && remote.q === trimmed ? remote : null;

  // Debounced Google search. State is only set from the timer (never synchronously in the effect), and an answer that
  // arrives after the text changed is dropped.
  useEffect(() => {
    if (!wantsGoogle) return;
    const id = ++latest.current;
    const timer = setTimeout(async () => {
      const result = await searchPlaces(trimmed, session.current);
      if (id !== latest.current) return;
      if (result.kind === 'ok') setRemote({ q: trimmed, status: 'ok', suggestions: result.suggestions });
      else if (result.kind === 'not-configured') setRemote({ q: trimmed, status: 'not-configured' });
      else setRemote({ q: trimmed, status: 'error', message: result.message });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [trimmed, wantsGoogle, retry]);

  function choose(next: PlaceChoice) {
    onSelect(next);
    onQueryChange('');
    setShowAll(false);
    setPickError('');
  }

  async function chooseSuggestion(suggestion: PlaceSuggestion) {
    if (loadingId) return;
    setLoadingId(suggestion.placeId);
    setPickError('');
    const result = await loadPlace(suggestion.placeId, session.current);
    setLoadingId(null);
    if (result.kind === 'ok') {
      choose(result.place);
      session.current = makeRequestId(); // a new billing session starts with the next search
    } else {
      setPickError(result.message);
    }
  }

  return (
    <>
      <View style={styles.searchRow}>
        <MaterialIcons name="search" size={20} color={ui.textMuted} />
        <TextInput
          style={styles.searchInput}
          accessibilityLabel="Search locations"
          placeholder="Search any place or address…"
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
          {localMatches.length > 0 && (
            <>
              <Text style={styles.groupLabel}>Campus quick picks</Text>
              {localMatches.map((landmark) => (
                <Pressable
                  key={landmark.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${landmark.label}, ${GROUP_LABELS[landmark.group]}`}
                  onPress={() => choose(placeFromLandmark(landmark))}
                  style={styles.resultRow}>
                  <MaterialIcons name="school" size={18} color={colors.orange} />
                  <Text style={styles.resultLabel}>{landmark.label}</Text>
                  <Text style={styles.resultGroup}>{GROUP_LABELS[landmark.group]}</Text>
                </Pressable>
              ))}
            </>
          )}

          {wantsGoogle && (
            <>
              <Text style={styles.groupLabel}>Places</Text>
              {answer === null && (
                <View style={styles.statusRow}>
                  <ActivityIndicator size="small" color={colors.maroon} />
                  <Text style={partStyles.noteText}>Searching…</Text>
                </View>
              )}
              {answer?.status === 'ok' && answer.suggestions.length === 0 && <Text style={partStyles.noteText}>No places found. Try a different name or address.</Text>}
              {answer?.status === 'ok' &&
                answer.suggestions.map((suggestion) => (
                  <Pressable
                    key={suggestion.placeId}
                    accessibilityRole="button"
                    accessibilityLabel={suggestion.address ? `${suggestion.name}, ${suggestion.address}` : suggestion.name}
                    disabled={loadingId !== null}
                    onPress={() => chooseSuggestion(suggestion)}
                    style={[styles.resultRow, loadingId !== null && partStyles.disabled]}>
                    <MaterialIcons name="place" size={18} color={colors.maroon} />
                    <View style={partStyles.flex}>
                      <Text style={styles.resultLabel}>{suggestion.name}</Text>
                      {suggestion.address ? (
                        <Text style={partStyles.noteText} numberOfLines={1}>
                          {suggestion.address}
                        </Text>
                      ) : null}
                    </View>
                    {loadingId === suggestion.placeId && <ActivityIndicator size="small" color={colors.maroon} />}
                  </Pressable>
                ))}
              {answer?.status === 'ok' && answer.suggestions.length > 0 && <Text style={styles.attribution}>Powered by Google</Text>}
              {answer?.status === 'not-configured' && (
                <Text style={partStyles.noteText}>Google place search isn&apos;t set up on the server yet, so only campus spots are searchable for now.</Text>
              )}
              {answer?.status === 'error' && (
                <View style={styles.statusRow}>
                  <Text style={[partStyles.noteText, partStyles.flex]}>{answer.message}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Retry place search" onPress={() => setRetry((n) => n + 1)}>
                    <Text style={styles.retry}>Try again</Text>
                  </Pressable>
                </View>
              )}
            </>
          )}
          {!wantsGoogle && localMatches.length === 0 && <Text style={partStyles.noteText}>Keep typing to search places and addresses.</Text>}
        </View>
      ) : (
        <>
          <View style={partStyles.wrapRow}>
            {popular.map((landmark) => (
              <Pill key={landmark.id} landmark={landmark} selected={place?.source === 'campus' && place.name === landmark.label} onPress={() => choose(placeFromLandmark(landmark))} />
            ))}
          </View>

          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAll }} onPress={() => setShowAll((value) => !value)} style={styles.browseButton}>
            <Text style={styles.browseText}>{showAll ? 'Hide campus list' : `Browse all ${LANDMARKS.length} campus & Blacksburg spots`}</Text>
            <MaterialIcons name={showAll ? 'expand-less' : 'expand-more'} size={18} color={colors.maroon} />
          </Pressable>

          {showAll &&
            GROUPS.map((group) => (
              <View key={group} style={styles.group}>
                <Text style={styles.groupLabel}>{GROUP_LABELS[group]}</Text>
                <View style={partStyles.wrapRow}>
                  {LANDMARKS.filter((landmark) => landmark.group === group).map((landmark) => (
                    <Pill key={landmark.id} landmark={landmark} selected={place?.source === 'campus' && place.name === landmark.label} onPress={() => choose(placeFromLandmark(landmark))} />
                  ))}
                </View>
              </View>
            ))}
        </>
      )}

      {pickError !== '' && <Text style={styles.errorText}>{pickError}</Text>}
      <FieldError message={error} />

      <PlaceMap latitude={place ? place.latitude : null} longitude={place ? place.longitude : null} title={place?.name ?? null} />
      {place && (
        <View style={styles.selected}>
          <MaterialIcons name="location-on" size={20} color={colors.maroon} />
          <View style={partStyles.flex}>
            <Text style={styles.selectedText}>{place.name}</Text>
            <Text style={partStyles.noteText}>
              {SOURCE_LABEL[place.source]}
              {place.address ? ` · ${place.address}` : ''}
            </Text>
          </View>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: ui.surfaceMuted },
  searchInput: { flex: 1, minHeight: 44, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 14, color: ui.text },
  results: { gap: 4 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: ui.surfaceMuted },
  resultLabel: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, color: ui.text },
  resultGroup: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, color: ui.textMuted },
  attribution: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 10, color: ui.textMuted, textAlign: 'right' },
  retry: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroon },
  errorText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: colors.red },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 10, borderRadius: 8, backgroundColor: ui.surfaceSubtle },
  pillSelected: { backgroundColor: ui.primaryFixed },
  pillText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 12, color: ui.textMuted },
  pillTextSelected: { fontFamily: 'PlusJakartaSans_700Bold', color: colors.maroonDark },
  browseButton: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 36, alignSelf: 'flex-start' },
  browseText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroon },
  group: { gap: 6 },
  groupLabel: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, letterSpacing: 1, color: ui.textMuted, textTransform: 'uppercase', marginTop: 4 },
  selected: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selectedText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 13, color: colors.maroonDark },
});
