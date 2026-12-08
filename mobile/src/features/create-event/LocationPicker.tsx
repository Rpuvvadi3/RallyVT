import { MaterialIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors } from '@/constants/colors';

import { makeRequestId, placeFromLandmark, type PlaceChoice } from './form';
import { GROUP_LABELS, LANDMARKS, searchLandmarks, type Landmark } from './landmarks';
import { FieldError, partStyles } from './parts';
import { PlaceMap } from './PlaceMap';
import { loadPlace, searchPlaces, type PlaceSuggestion } from './placesApi';
import { ui } from './theme';

const SEARCH_DELAY_MS = 350;
const MAX_CAMPUS_RESULTS = 5;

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
  campus: 'Campus spot',
  saved: 'Saved location',
};

// Lower-case letters and digits only, so "Newman Library" and "newman  library!" compare equal
const sameName = (a: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, '');

function Pill({ landmark, selected, onPress }: { landmark: Landmark; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.pill, selected && styles.pillSelected]}>
      {selected && <MaterialIcons name="check" size={14} color={colors.maroonDark} />}
      <Text style={[styles.pillText, selected && styles.pillTextSelected]}>{landmark.label}</Text>
    </Pressable>
  );
}

// The search box is the main way to find a place (Google Places through our server, plus the campus spots in landmarks.ts).
// Three popular campus shortcuts sit underneath until the host starts typing. The chosen place shows in the box, and on the map.
// If the server has no Google key yet, typing still finds campus places and says so.
export function LocationPicker({ place, query, onQueryChange, onSelect, error }: Props) {
  const [remote, setRemote] = useState<Remote | null>(null);
  const [retry, setRetry] = useState(0);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [pickError, setPickError] = useState('');
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const session = useRef(makeRequestId());
  const latest = useRef(0);

  const trimmed = query.trim();
  const searching = trimmed.length > 0;
  const wantsGoogle = trimmed.length >= 2;
  const localMatches = searching ? searchLandmarks(query).slice(0, MAX_CAMPUS_RESULTS) : [];
  const popular = LANDMARKS.filter((landmark) => landmark.popular);
  // Only trust an answer that belongs to what is typed right now; otherwise we are still waiting
  const answer = remote && remote.q === trimmed ? remote : null;
  // A Google result for a place already listed as a campus spot would only repeat it
  const campusNames = new Set(localMatches.map((landmark) => sameName(landmark.label)));
  const suggestions = answer?.status === 'ok' ? answer.suggestions.filter((suggestion) => !campusNames.has(sameName(suggestion.name))) : [];
  // The box shows what is being typed; when it is empty and not being edited, it shows the chosen place
  const boxText = searching || focused ? query : (place?.name ?? '');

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
    setPickError('');
    inputRef.current?.blur(); // closes the keyboard; the box then shows the chosen place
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
      <View style={[styles.searchRow, place && !searching && !focused && styles.searchRowChosen]}>
        <MaterialIcons name={place && !searching && !focused ? 'location-on' : 'search'} size={20} color={place && !searching && !focused ? colors.maroon : ui.textMuted} />
        <TextInput
          ref={inputRef}
          style={[styles.searchInput, place && !searching && !focused && styles.searchInputChosen]}
          accessibilityLabel={place ? `Location: ${place.name}. Search to change it` : 'Search locations'}
          placeholder="Search any place or address…"
          placeholderTextColor={ui.textMuted}
          autoCorrect={false}
          value={boxText}
          onChangeText={onQueryChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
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
              <Text style={styles.groupLabel}>Campus spots</Text>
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
              {(answer === null || answer.status !== 'ok' || suggestions.length > 0 || localMatches.length === 0) && <Text style={styles.groupLabel}>Places</Text>}
              {answer === null && (
                <View style={styles.statusRow}>
                  <ActivityIndicator size="small" color={colors.maroon} />
                  <Text style={partStyles.noteText}>Searching…</Text>
                </View>
              )}
              {answer?.status === 'ok' && answer.suggestions.length === 0 && localMatches.length === 0 && (
                <Text style={partStyles.noteText}>No places found. Try a different name or address.</Text>
              )}
              {suggestions.map((suggestion) => (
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
              {suggestions.length > 0 && <Text style={styles.attribution}>Powered by Google</Text>}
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
        <View style={partStyles.wrapRow}>
          {popular.map((landmark) => (
            <Pill key={landmark.id} landmark={landmark} selected={place?.source === 'campus' && place.name === landmark.label} onPress={() => choose(placeFromLandmark(landmark))} />
          ))}
        </View>
      )}

      {pickError !== '' && <Text style={styles.errorText}>{pickError}</Text>}
      <FieldError message={error} />

      <PlaceMap latitude={place ? place.latitude : null} longitude={place ? place.longitude : null} title={place?.name ?? null} />
      {place && !searching && (
        <View style={styles.selected}>
          <MaterialIcons name="check-circle" size={16} color={colors.maroon} />
          <View style={partStyles.flex}>
            {focused && <Text style={styles.selectedText}>{place.name}</Text>}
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
  searchRowChosen: { backgroundColor: ui.primaryFixed },
  searchInput: { flex: 1, minHeight: 44, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 14, color: ui.text },
  searchInputChosen: { fontFamily: 'PlusJakartaSans_700Bold', color: colors.maroonDark },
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
  groupLabel: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, letterSpacing: 1, color: ui.textMuted, textTransform: 'uppercase', marginTop: 4 },
  selected: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selectedText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 13, color: colors.maroonDark },
});
