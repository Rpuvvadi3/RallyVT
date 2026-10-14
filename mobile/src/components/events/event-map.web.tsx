import { MaterialIcons } from '@expo/vector-icons';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, StyleSheet, View } from 'react-native';

import { rally } from '@/constants/event-theme';
import { DRILLFIELD } from '@/lib/events/format';
import type { RallyEvent } from '@/lib/events/types';

import type { CampusMapProps } from './event-map';
import { MapPin } from './map-pin';

// Web map: react-native-maps doesn't run in the browser, so this uses Leaflet with OpenStreetMap tiles. Same props and behavior as the phone map in event-map.tsx: pan/zoom, tap a pin to
// select it, tap the map to clear, and it reports what's in view so the list below matches the map.

// OpenStreetMap's own tiles: free, no key, attribution required. Their usage policy is for light use (fine for
// development and demos); a real launch should switch to a tile provider with an API key.
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const CAMPUS_ZOOM = 16;
// Keep the map's focus in the strip between the search overlay (top) and the bottom panel, like mapPadding on the phone
const PAD_TOP = 110;
const PAD_BOTTOM = 260;
const PIN_BOX = { width: 68, height: 76 }; // room for the pin, its halo, and the count badge

type LMap = Leaflet.Map;
type LMarker = Leaflet.Marker;

// Leaflet touches `window` as soon as it loads, and the web build pre-renders pages where there is none,
// so it's only loaded inside effects (in the browser)
let leaflet: typeof Leaflet | null = null;
function getLeaflet(): typeof Leaflet {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  leaflet ??= require('leaflet') as typeof Leaflet;
  return leaflet;
}

function boundsOf(map: LMap) {
  const b = map.getBounds();
  return { north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() };
}

// Map center that puts `latlng` in the middle of the visible strip instead of behind the bottom panel
function paddedCenter(map: LMap, latlng: Leaflet.LatLngExpression, zoom: number) {
  const point = map.project(latlng, zoom).add([0, (PAD_BOTTOM - PAD_TOP) / 2]);
  return map.unproject(point, zoom);
}

export function CampusMap({ groups, selectedId, onSelect, onBoundsChange, center }: CampusMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LMap | null>(null);
  const markersRef = useRef(new Map<string, LMarker>());
  // Each marker's DOM element; the React pin is rendered into it with a portal
  const [pinElements, setPinElements] = useState<Record<string, HTMLElement>>({});
  const handlers = useRef({ onSelect, onBoundsChange });
  useEffect(() => {
    handlers.current = { onSelect, onBoundsChange };
  });

  // Create the map once
  useEffect(() => {
    if (!containerRef.current) return;
    const L = getLeaflet();
    const map = L.map(containerRef.current, { zoomControl: false, attributionControl: true });
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map);
    map.setView(paddedCenter(map, [DRILLFIELD.latitude, DRILLFIELD.longitude], CAMPUS_ZOOM), CAMPUS_ZOOM);
    map.on('moveend', () => handlers.current.onBoundsChange(boundsOf(map)));
    map.on('click', () => handlers.current.onSelect(null));
    mapRef.current = map;
    handlers.current.onBoundsChange(boundsOf(map));
    // The container can get its final size after the first layout
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(containerRef.current);
    const markers = markersRef.current;
    return () => {
      resize.disconnect();
      map.remove();
      markers.clear();
      mapRef.current = null;
    };
  }, []);

  // Keep one marker per pin group
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const L = getLeaflet();
    const markers = markersRef.current;
    const wanted = new Set(groups.map((g) => g.id));
    let changed = false;
    for (const [id, marker] of markers) {
      if (!wanted.has(id)) {
        marker.remove();
        markers.delete(id);
        changed = true;
      }
    }
    for (const g of groups) {
      const existing = markers.get(g.id);
      if (existing) {
        existing.setLatLng([g.latitude, g.longitude]);
        continue;
      }
      const icon = L.divIcon({
        className: '',
        html: '',
        iconSize: [PIN_BOX.width, PIN_BOX.height],
        iconAnchor: [PIN_BOX.width / 2, PIN_BOX.height - 10], // the pin's tip
      });
      const marker = L.marker([g.latitude, g.longitude], { icon, keyboard: false }).addTo(map);
      const el = marker.getElement();
      if (el) L.DomEvent.disableClickPropagation(el); // a pin tap shouldn't also count as a map tap
      markers.set(g.id, marker);
      changed = true;
    }
    if (changed) {
      const next: Record<string, HTMLElement> = {};
      for (const [id, marker] of markers) {
        const el = marker.getElement();
        if (el) next[id] = el;
      }
      setPinElements(next);
    }
  }, [groups]);

  // Selected pin on top
  useEffect(() => {
    for (const [id, marker] of markersRef.current) marker.setZIndexOffset(id === selectedId ? 1000 : 0);
  }, [selectedId, pinElements]);

  // "Locate me" and similar: fly there
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !center) return;
    const zoom = Math.max(map.getZoom(), CAMPUS_ZOOM);
    map.flyTo(paddedCenter(map, [center.coords.latitude, center.coords.longitude], zoom), zoom, { duration: 0.4 });
  }, [center]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0, background: '#e6e8eb' }} />
      {groups.map((g) => {
        const el = pinElements[g.id];
        if (!el) return null;
        return createPortal(
          <Pressable
            onPress={() => onSelect(g.id)}
            accessibilityRole="button"
            accessibilityLabel={g.events.length === 1 ? g.events[0].title : `${g.events.length} events at ${g.events[0].locationName}`}
            style={styles.pinBox}>
            <MapPin group={g} selected={g.id === selectedId} />
          </Pressable>,
          el,
          g.id,
        );
      })}
    </View>
  );
}

// Small map on the event details page: centered on the event, not interactive, with a pin over the spot
export function MiniMap({ event }: { event: RallyEvent }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const L = getLeaflet();
    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      touchZoom: false,
      boxZoom: false,
      keyboard: false,
    });
    L.tileLayer(TILES, { maxZoom: 19 }).addTo(map);
    map.setView([event.latitude, event.longitude], 17);
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(containerRef.current);
    return () => {
      resize.disconnect();
      map.remove();
    };
  }, [event.latitude, event.longitude]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <div ref={containerRef} style={{ position: 'absolute', inset: 0, background: '#e6e8eb' }} />
      {/* Pin with its tip on the event (the map is centered there) */}
      <View style={styles.miniPin}>
        <MaterialIcons name="location-on" size={40} color={rally.primaryContainer} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pinBox: { width: PIN_BOX.width, height: PIN_BOX.height, alignItems: 'center', justifyContent: 'flex-end' },
  miniPin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -20, marginTop: -37, zIndex: 500 },
});
