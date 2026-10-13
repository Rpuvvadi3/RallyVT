import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { colors } from '@/constants/colors';

import { ui } from './theme';

// A read-only map preview built from OpenStreetMap tiles (© OpenStreetMap contributors, ODbL).
// It needs no map package, so it behaves the same on web, iOS and Android. It does NOT pan or zoom, and tiles are
// downloaded from tile.openstreetmap.org, so it needs an internet connection. OSM's tile servers are meant for light
// use: a production release should switch to a proper tile provider. The pin marks a verified location from our list,
// never a point the user drops by hand.

const TILE = 128; // CSS pixels per tile. Tiles come from one zoom level deeper so the map stays sharp on 2x screens.
const HEIGHT = 144;

// Web-Mercator "slippy map" tile coordinates for a point at a zoom level (fractional, so we can center exactly)
export function project(latitude: number, longitude: number, zoom: number) {
  const n = 2 ** zoom;
  const latRad = (latitude * Math.PI) / 180;
  return {
    x: ((longitude + 180) / 360) * n,
    y: ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  };
}

interface Props {
  latitude: number;
  longitude: number;
  pinLabel?: string | null; // when null/undefined no pin is drawn (overview mode)
  zoom?: number;
}

export function LocationMap({ latitude, longitude, pinLabel, zoom = 16 }: Props) {
  const [width, setWidth] = useState(0);
  const tileZoom = zoom + 1;
  const center = project(latitude, longitude, tileZoom);
  const left = center.x * TILE - width / 2;
  const top = center.y * TILE - HEIGHT / 2;
  const maxTile = 2 ** tileZoom - 1;

  const tiles: { key: string; x: number; y: number; uri: string }[] = [];
  if (width > 0) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + HEIGHT) / TILE); ty++) {
      for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
        if (tx < 0 || ty < 0 || tx > maxTile || ty > maxTile) continue;
        tiles.push({
          key: `${tx}/${ty}`,
          x: tx * TILE - left,
          y: ty * TILE - top,
          uri: `https://tile.openstreetmap.org/${tileZoom}/${tx}/${ty}.png`,
        });
      }
    }
  }

  const description = pinLabel ? `Map preview of ${pinLabel}` : 'Map preview of the Virginia Tech campus';

  return (
    <View
      style={styles.map}
      onLayout={(event: LayoutChangeEvent) => setWidth(Math.round(event.nativeEvent.layout.width))}
      accessible
      accessibilityRole="image"
      accessibilityLabel={description}>
      {tiles.map((tile) => (
        <Image
          key={tile.key}
          source={{ uri: tile.uri }}
          cachePolicy="memory-disk"
          contentFit="fill"
          style={{ position: 'absolute', left: tile.x, top: tile.y, width: TILE, height: TILE }}
        />
      ))}

      {pinLabel ? (
        <View pointerEvents="none" style={[styles.pin, { left: width / 2 - 60, top: HEIGHT / 2 - 48 }]}>
          <View style={styles.pinLabel}>
            <View style={styles.pinDot} />
            <Text style={styles.pinLabelText}>Meet Here</Text>
          </View>
          <MaterialIcons name="location-on" size={32} color={colors.maroon} style={styles.pinIcon} />
        </View>
      ) : (
        <View pointerEvents="none" style={styles.hint}>
          <Text style={styles.hintText}>Pick a location to see it on the map</Text>
        </View>
      )}

      <View pointerEvents="none" style={[styles.badge, styles.badgeLeft]}>
        <Text style={styles.badgeText}>
          {latitude.toFixed(4)}, {longitude.toFixed(4)}
        </Text>
      </View>
      <View pointerEvents="none" style={[styles.badge, styles.badgeRight]}>
        <Text style={styles.badgeText}>© OpenStreetMap contributors</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { width: '100%', height: HEIGHT, borderRadius: 12, overflow: 'hidden', backgroundColor: '#E5E3DF', borderWidth: 1, borderColor: ui.border },
  pin: { position: 'absolute', width: 120, alignItems: 'center' },
  pinLabel: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.maroon, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  pinDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FF8933' },
  pinLabelText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, color: colors.white },
  pinIcon: { marginTop: -4 },
  hint: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(103, 2, 43, 0.08)' },
  hintText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12, color: colors.maroonDark, backgroundColor: 'rgba(255,255,255,0.9)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  badge: { position: 'absolute', bottom: 6, backgroundColor: 'rgba(255,255,255,0.9)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  badgeLeft: { left: 6 },
  badgeRight: { right: 6 },
  badgeText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 9, color: ui.text },
});
