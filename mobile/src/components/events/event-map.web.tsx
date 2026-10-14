import { MaterialIcons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { rally, type } from '@/constants/event-theme';
import type { RallyEvent } from '@/lib/events/types';

import type { CampusMapProps } from './event-map';
import { MapPin } from './map-pin';

// Web fallback: react-native-maps does not run in the browser, so pins are placed on a plain
// campus-colored canvas by projecting lat/lng into the box. It can't pan, so everything counts as visible.

const BOUNDS = { north: 37.2325, south: 37.2185, west: -80.4275, east: -80.4155 };

// Pins are squeezed into the strip between the search overlay (top) and the bottom panel
const VISIBLE = { top: 0.3, bottom: 0.58, left: 0.08, right: 0.92 };

function position(lat: number, lng: number) {
  const x = Math.min(Math.max((lng - BOUNDS.west) / (BOUNDS.east - BOUNDS.west), 0), 1);
  const y = Math.min(Math.max((BOUNDS.north - lat) / (BOUNDS.north - BOUNDS.south), 0), 1);
  return {
    left: `${(VISIBLE.left + x * (VISIBLE.right - VISIBLE.left)) * 100}%`,
    top: `${(VISIBLE.top + y * (VISIBLE.bottom - VISIBLE.top)) * 100}%`,
  } as const;
}

export function CampusMap({ groups, selectedId, onSelect, onBoundsChange }: CampusMapProps) {
  useEffect(() => {
    onBoundsChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Pressable style={[StyleSheet.absoluteFill, styles.canvas]} onPress={() => onSelect(null)} accessible={false}>
      <View style={styles.drillfield}>
        <Text style={styles.label}>DRILLFIELD</Text>
      </View>
      {groups.map((g) => (
        <Pressable
          key={g.id}
          onPress={() => onSelect(g.id)}
          accessibilityRole="button"
          accessibilityLabel={g.events.length === 1 ? g.events[0].title : `${g.events.length} events at ${g.events[0].locationName}`}
          style={[styles.pin, position(g.latitude, g.longitude), { zIndex: g.id === selectedId ? 10 : 1 }]}>
          <MapPin group={g} selected={g.id === selectedId} />
        </Pressable>
      ))}
    </Pressable>
  );
}

export function MiniMap({ event }: { event: RallyEvent }) {
  return (
    <View style={[StyleSheet.absoluteFill, styles.canvas, styles.center]}>
      <MaterialIcons name="location-on" size={36} color={rally.primaryContainer} />
      <Text style={styles.label}>{event.locationName.toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: { backgroundColor: '#e6e8eb', overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  drillfield: {
    position: 'absolute',
    left: '32%',
    top: '36%',
    width: '36%',
    height: '18%',
    borderRadius: 999,
    backgroundColor: '#DBE5D3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { ...type.labelSm, color: rally.onSurfaceVariant, letterSpacing: 1 },
  pin: { position: 'absolute', transform: [{ translateX: '-50%' }, { translateY: '-100%' }] },
});
