import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/colors';

import { CAMPUS_CENTER, MAP_HEIGHT, type PlaceMapProps } from './place-map-shared';
import { ui } from './theme';

// Web map for the chosen event location: Leaflet with OpenStreetMap tiles, same approach as the events map
// (components/events/event-map.web.tsx) because react-native-maps doesn't run in a browser. Drag to pan; use the
// +/- buttons to zoom (mouse-wheel zoom is off so scrolling the form doesn't get trapped by the map).
// OpenStreetMap's tile servers are for light use: a real launch should switch to a tile provider with a key.

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const CAMPUS: [number, number] = [CAMPUS_CENTER.latitude, CAMPUS_CENTER.longitude];
const PLACE_ZOOM = 16;

// A maroon pin drawn in SVG, so no image files have to be bundled for Leaflet's default marker
const PIN_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36"><path d="M14 0C6.3 0 0 6.1 0 13.6 0 24 14 36 14 36s14-12 14-22.4C28 6.1 21.7 0 14 0z" fill="#861f41"/><circle cx="14" cy="13.5" r="5" fill="#ffffff"/></svg>';

// Leaflet touches `window` as soon as it loads and the web build pre-renders pages where there is none,
// so it is only loaded inside effects (in the browser)
let leaflet: typeof Leaflet | null = null;
function getLeaflet(): typeof Leaflet {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  leaflet ??= require('leaflet') as typeof Leaflet;
  return leaflet;
}

export function PlaceMap({ latitude, longitude, title }: PlaceMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const markerRef = useRef<Leaflet.Marker | null>(null);
  const chosen = latitude !== null && longitude !== null;

  // Create the map once
  useEffect(() => {
    if (!containerRef.current) return;
    const L = getLeaflet();
    const map = L.map(containerRef.current, { zoomControl: true, scrollWheelZoom: false, attributionControl: true });
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map);
    map.setView(CAMPUS, 15);
    mapRef.current = map;
    // The container can get its final size after the first layout
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(containerRef.current);
    return () => {
      resize.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  // Move the pin (and the view) to the chosen place; with none chosen, show the campus and no pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (latitude === null || longitude === null) {
      markerRef.current?.remove();
      markerRef.current = null;
      map.setView(CAMPUS, 15);
      return;
    }
    const L = getLeaflet();
    const at: [number, number] = [latitude, longitude];
    if (markerRef.current) {
      markerRef.current.setLatLng(at);
    } else {
      const icon = L.divIcon({ className: '', html: PIN_SVG, iconSize: [28, 36], iconAnchor: [14, 36] });
      markerRef.current = L.marker(at, { icon, keyboard: false, title: title ?? undefined }).addTo(map);
    }
    map.setView(at, PLACE_ZOOM);
  }, [latitude, longitude, title]);

  return (
    <View style={styles.box} accessibilityLabel={chosen ? `Map showing ${title ?? 'the chosen place'}` : 'Map of the Virginia Tech campus'}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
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
  hint: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  hintText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroonDark, backgroundColor: 'rgba(255,255,255,0.92)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
});
