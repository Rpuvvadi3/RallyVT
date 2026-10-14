import { milesBetween, startTime, type Coords } from './format';
import type { RallyEvent } from './types';

// Events closer together than this share one pin on the map
const SAME_SPOT_MILES = 40 / 1609; // ~40 meters

export type PinGroup = Coords & { id: string; events: RallyEvent[] };

export type Bounds = { north: number; south: number; east: number; west: number };

export function groupByLocation(events: RallyEvent[]): PinGroup[] {
  const groups: PinGroup[] = [];
  for (const e of [...events].sort((a, b) => startTime(a) - startTime(b))) {
    const group = groups.find((g) => milesBetween(g, e) <= SAME_SPOT_MILES);
    if (group) group.events.push(e);
    else groups.push({ id: e.id, latitude: e.latitude, longitude: e.longitude, events: [e] });
  }
  return groups;
}

export function inBounds(p: Coords, b: Bounds | null) {
  if (!b) return true;
  return p.latitude <= b.north && p.latitude >= b.south && p.longitude <= b.east && p.longitude >= b.west;
}
