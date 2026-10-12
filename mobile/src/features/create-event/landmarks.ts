// Locations an event can be hosted at. Typed place names never become coordinates: the host must pick one of these.
// Coordinates are the feature centers published by OpenStreetMap (© OpenStreetMap contributors, ODbL), checked on
// 2026-10-12 against nominatim.openstreetmap.org, except where a different source is named. The meeting-spot note
// on the form is where hosts add precision (large places like the Drillfield are a single center point).

export type LandmarkGroup = 'campus' | 'blacksburg';

export interface Landmark {
  id: string;
  label: string;
  group: LandmarkGroup;
  latitude: number;
  longitude: number;
  source: string;
}

export const GROUP_LABELS: Record<LandmarkGroup, string> = {
  campus: 'On campus',
  blacksburg: 'Around Blacksburg',
};

export const LANDMARKS: Landmark[] = [
  { id: 'drillfield', label: 'Drillfield', group: 'campus', latitude: 37.2277829, longitude: -80.4219915, source: 'OSM way 43586074' },
  { id: 'burruss', label: 'Burruss Hall', group: 'campus', latitude: 37.2290557, longitude: -80.4237199, source: 'OSM relation 1074686' },
  { id: 'torgersen', label: 'Torgersen Hall (Torg Bridge)', group: 'campus', latitude: 37.2297057, longitude: -80.4201748, source: 'OSM relation 1074689' },
  { id: 'newman', label: 'Newman Library', group: 'campus', latitude: 37.2288144, longitude: -80.4194466, source: 'OSM relation 548450' },
  { id: 'squires', label: 'Squires Student Center', group: 'campus', latitude: 37.2295934, longitude: -80.4179647, source: 'OSM way 32937985' },
  { id: 'lane', label: 'Lane Stadium', group: 'campus', latitude: 37.2198923, longitude: -80.4180039, source: 'OSM way 126711097 (Wikipedia lists 37.22000, -80.41806)' },
  { id: 'cassell', label: 'Cassell Coliseum', group: 'campus', latitude: 37.22222, longitude: -80.41889, source: 'Wikipedia (Cassell Coliseum)' },
  { id: 'mccomas', label: 'McComas Hall', group: 'campus', latitude: 37.2202293, longitude: -80.4226123, source: 'OSM relation 1165680' },
  { id: 'hahn', label: 'Hahn Garden Pavilion', group: 'campus', latitude: 37.2191548, longitude: -80.4241685, source: 'OSM way 425164295' },
  { id: 'market-square', label: 'Market Square Park', group: 'blacksburg', latitude: 37.2290151, longitude: -80.4147879, source: 'OSM way 131765527' },
  { id: 'library', label: 'Blacksburg Library', group: 'blacksburg', latitude: 37.2259535, longitude: -80.4125869, source: 'OSM way 33743509' },
  { id: 'heritage', label: 'Heritage Community Park', group: 'blacksburg', latitude: 37.2408944, longitude: -80.4595134, source: 'OSM way 32515118' },
  { id: 'aquatic', label: 'Blacksburg Aquatic Center', group: 'blacksburg', latitude: 37.2431727, longitude: -80.4110398, source: 'OSM way 54790533' },
  { id: 'pandapas', label: 'Pandapas Pond (near Blacksburg)', group: 'blacksburg', latitude: 37.281265, longitude: -80.4684486, source: 'OSM relation 304879' },
];

export function findLandmark(id: string | null): Landmark | undefined {
  return LANDMARKS.find((landmark) => landmark.id === id);
}
