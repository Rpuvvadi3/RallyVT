import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { colors } from '@/constants/colors';

import { CAMPUS_CENTER as CAMPUS, MAP_HEIGHT, type PlaceMapProps } from './place-map-shared';
import { ui } from './theme';

// Native map for the chosen event location (iOS: Apple Maps, Android: Google Maps, per react-native-maps).
// Drag to pan and pinch to zoom. The web build uses PlaceMap.web.tsx (Leaflet) instead.
// With no place chosen yet it shows the Virginia Tech campus and a hint, with no marker.


export function PlaceMap({ latitude, longitude, title }: PlaceMapProps) {
  const mapRef = useRef<MapView>(null);
  const chosen = latitude !== null && longitude !== null;

  // Fly to a newly chosen place
  useEffect(() => {
    const target = latitude !== null && longitude !== null ? { latitude, longitude } : CAMPUS;
    const delta = latitude !== null && longitude !== null ? 0.006 : 0.014;
    mapRef.current?.animateToRegion({ ...target, latitudeDelta: delta, longitudeDelta: delta }, 350);
  }, [latitude, longitude]);

  return (
    <View style={styles.box} accessibilityLabel={chosen ? `Map showing ${title ?? 'the chosen place'}` : 'Map of the Virginia Tech campus'}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={{ ...(chosen ? { latitude, longitude } : CAMPUS), latitudeDelta: chosen ? 0.006 : 0.014, longitudeDelta: chosen ? 0.006 : 0.014 }}
        scrollEnabled
        zoomEnabled
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}>
        {chosen && <Marker coordinate={{ latitude, longitude }} title={title ?? undefined} pinColor={colors.maroon} />}
      </MapView>
      {!chosen && (
        <View pointerEvents="none" style={styles.hint}>
          <Text style={styles.hintText}>Pick a location to place the pin</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', height: MAP_HEIGHT, borderRadius: 12, overflow: 'hidden', backgroundColor: '#E5E3DF', borderWidth: 1, borderColor: ui.border },
  hint: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(103, 2, 43, 0.06)' },
  hintText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroonDark, backgroundColor: 'rgba(255,255,255,0.92)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
});
