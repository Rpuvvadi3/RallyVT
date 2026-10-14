import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';

import { rally } from '@/constants/event-theme';
import { DRILLFIELD, type Coords } from '@/lib/events/format';
import type { Bounds, PinGroup } from '@/lib/events/map-groups';
import type { RallyEvent } from '@/lib/events/types';

import { MapPin } from './map-pin';

// Native map (iOS: Apple Maps, Android: Google Maps). Web uses event-map.web.tsx instead.

const CAMPUS_DELTA = { latitudeDelta: 0.014, longitudeDelta: 0.012 };

export type CampusMapProps = {
  groups: PinGroup[];
  selectedId: string | null;
  onSelect: (groupId: string | null) => void;
  onBoundsChange: (b: Bounds | null) => void; // null = everything is visible (web)
  center: { coords: Coords; key: number } | null; // bump key to fly somewhere
  showUser: boolean;
};

function toBounds(r: Region): Bounds {
  return {
    north: r.latitude + r.latitudeDelta / 2,
    south: r.latitude - r.latitudeDelta / 2,
    east: r.longitude + r.longitudeDelta / 2,
    west: r.longitude - r.longitudeDelta / 2,
  };
}

export function CampusMap({ groups, selectedId, onSelect, onBoundsChange, center, showUser }: CampusMapProps) {
  const mapRef = useRef<MapView>(null);
  const initial = { ...DRILLFIELD, ...CAMPUS_DELTA };

  useEffect(() => {
    if (center) mapRef.current?.animateToRegion({ ...center.coords, ...CAMPUS_DELTA }, 400);
  }, [center]);

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      initialRegion={initial}
      onMapReady={() => onBoundsChange(toBounds(initial))}
      onRegionChangeComplete={(r) => onBoundsChange(toBounds(r))}
      onPress={(e) => {
        // Tapping empty map clears the selection (marker taps report action "marker-press")
        if (e.nativeEvent.action !== 'marker-press') onSelect(null);
      }}
      // Keep the map's center in the strip between the search overlay and the bottom panel
      mapPadding={{ top: 110, bottom: 260, left: 0, right: 0 }}
      showsUserLocation={showUser}
      showsMyLocationButton={false}
      showsPointsOfInterests={false}
      toolbarEnabled={false}
      pitchEnabled={false}>
      {groups.map((g) => (
        <Marker
          key={g.id}
          coordinate={{ latitude: g.latitude, longitude: g.longitude }}
          anchor={{ x: 0.5, y: 1 }}
          zIndex={g.id === selectedId ? 10 : 1}
          onPress={(e) => {
            e.stopPropagation();
            onSelect(g.id);
          }}>
          <MapPin group={g} selected={g.id === selectedId} />
        </Marker>
      ))}
    </MapView>
  );
}

// Small non-interactive map for the event details page
export function MiniMap({ event }: { event: RallyEvent }) {
  return (
    <MapView
      style={StyleSheet.absoluteFill}
      liteMode
      scrollEnabled={false}
      zoomEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
      initialRegion={{ latitude: event.latitude, longitude: event.longitude, latitudeDelta: 0.004, longitudeDelta: 0.004 }}>
      <Marker coordinate={{ latitude: event.latitude, longitude: event.longitude }} pinColor={rally.primaryContainer} />
    </MapView>
  );
}
