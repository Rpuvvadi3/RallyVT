import { MaterialIcons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { rally, shadow, type } from '@/constants/event-theme';
import { CATEGORY_META, isLive } from '@/lib/events/format';
import type { PinGroup } from '@/lib/events/map-groups';

// Teardrop map pin. One event: that event's category icon. Several at the same spot: a general
// icon with the number of events.
export function MapPin({ group, selected }: { group: PinGroup; selected: boolean }) {
  const single = group.events.length === 1 ? group.events[0] : null;
  const meta = single ? CATEGORY_META[single.category] : null;
  const anyLive = group.events.some((e) => isLive(e));
  const size = selected ? 48 : 40;

  return (
    <View style={styles.wrap}>
      {selected && <View style={[styles.halo, { width: size + 16, height: size + 16, borderRadius: size }]} />}
      <View
        style={[
          styles.drop,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: selected ? rally.primaryContainer : (meta?.color ?? rally.inverseSurface),
          },
        ]}>
        <View style={{ transform: [{ rotate: '-45deg' }] }}>
          <MaterialIcons name={meta?.icon ?? 'event-note'} size={selected ? 24 : 20} color={rally.white} />
        </View>
      </View>
      {!single && (
        <View style={styles.count}>
          <Text style={styles.countText}>{group.events.length}</Text>
        </View>
      )}
      {anyLive && <View style={styles.liveDot} />}
      <View style={styles.shadowDot} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', padding: 10 },
  halo: { position: 'absolute', top: 2, backgroundColor: 'rgba(255,137,52,0.3)' },
  drop: {
    borderBottomRightRadius: 0,
    transform: [{ rotate: '45deg' }],
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: rally.white,
    ...shadow.md,
  },
  count: {
    position: 'absolute',
    top: 2,
    right: 0,
    minWidth: 20,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 999,
    alignItems: 'center',
    backgroundColor: rally.secondaryContainer,
    ...shadow.sm,
  },
  countText: { ...type.labelSm, color: rally.onSecondaryContainer },
  liveDot: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: rally.liveEmerald,
    borderWidth: 2,
    borderColor: rally.white,
  },
  shadowDot: { width: 10, height: 4, borderRadius: 4, backgroundColor: 'rgba(17,24,39,0.25)', marginTop: 4 },
});
