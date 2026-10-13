// Locations an event can be hosted at. Typed place names never become coordinates: the host must pick one of these.
// Coordinates are the feature centers published by OpenStreetMap (© OpenStreetMap contributors, ODbL), looked up on
// 2026-10-12 via nominatim.openstreetmap.org (restricted to the Blacksburg area), except where another source is named.
// Large places (the Drillfield, parks) are a single center point; hosts add precision in the meeting-spot note.
//
// Not included because a coordinate could not be verified: D2 / Dietrich dining, Turner Place, Cranwell Center,
// the intramural fields, the Huckleberry Trail (a long line, not a point). Randolph Hall is being demolished.
// "CID" is the Creativity and Innovation District, not one building: it is anchored at the Center for the Arts.
// "NCB" is a common student shorthand for the New Classroom Building; the abbreviation itself is not in official sources.

export type LandmarkGroup = 'campus' | 'blacksburg';

export interface Landmark {
  id: string;
  label: string;
  group: LandmarkGroup;
  latitude: number;
  longitude: number;
  source: string;
  aliases: string[]; // extra words that find this place in the search box
  popular?: boolean; // shown as a quick pick before the host searches
}

export const GROUP_LABELS: Record<LandmarkGroup, string> = {
  campus: 'On campus',
  blacksburg: 'Around Blacksburg',
};

export const LANDMARKS: Landmark[] = [
  // ---- On campus ----
  { id: 'drillfield', label: 'Drillfield', group: 'campus', latitude: 37.2277829, longitude: -80.4219915, source: 'OSM way 43586074', aliases: ['drill field', 'lawn'], popular: true },
  { id: 'burruss', label: 'Burruss Hall', group: 'campus', latitude: 37.2290557, longitude: -80.4237199, source: 'OSM relation 1074686', aliases: ['burruss'], popular: true },
  { id: 'torgersen', label: 'Torgersen Hall (Torg Bridge)', group: 'campus', latitude: 37.2297057, longitude: -80.4201748, source: 'OSM relation 1074689', aliases: ['torg', 'torg bridge', 'torgersen bridge'], popular: true },
  { id: 'newman', label: 'Newman Library', group: 'campus', latitude: 37.2288144, longitude: -80.4194466, source: 'OSM relation 548450', aliases: ['newman', 'library', 'study'], popular: true },
  { id: 'squires', label: 'Squires Student Center', group: 'campus', latitude: 37.2295934, longitude: -80.4179647, source: 'OSM way 32937985', aliases: ['squires', 'student center'], popular: true },
  { id: 'war-memorial', label: 'War Memorial Hall', group: 'campus', latitude: 37.2262611, longitude: -80.4206256, source: 'OSM way 32954440', aliases: ['war memorial', 'wmh', 'gym', 'rec', 'recreation', 'rec sports'], popular: true },
  { id: 'lane', label: 'Lane Stadium', group: 'campus', latitude: 37.2198923, longitude: -80.4180039, source: 'OSM way 126711097 (Wikipedia lists 37.22000, -80.41806)', aliases: ['lane', 'football', 'tailgate'], popular: true },
  { id: 'cassell', label: 'Cassell Coliseum', group: 'campus', latitude: 37.225507, longitude: -80.4189121, source: 'OSM relation 2422983', aliases: ['cassell', 'basketball'] },
  { id: 'mccomas', label: 'McComas Hall', group: 'campus', latitude: 37.2202293, longitude: -80.4226123, source: 'OSM relation 1165680', aliases: ['mccomas'] },
  { id: 'hahn', label: 'Hahn Garden Pavilion', group: 'campus', latitude: 37.2191548, longitude: -80.4241685, source: 'OSM way 425164295', aliases: ['hahn', 'garden', 'horticulture'] },
  { id: 'arts', label: 'Center for the Arts (CID)', group: 'campus', latitude: 37.2318136, longitude: -80.4181263, source: 'OSM way 357516085 (CID is a district; anchored here)', aliases: ['cid', 'creativity and innovation district', 'creativity innovation district', 'moss', 'moss arts center', 'icat'] },
  { id: 'ncb', label: 'New Classroom Building (NCB)', group: 'campus', latitude: 37.2293445, longitude: -80.4269802, source: 'OSM way 457355690', aliases: ['ncb', 'new classroom building', 'classroom building'] },
  { id: 'goodwin', label: 'Goodwin Hall', group: 'campus', latitude: 37.2323018, longitude: -80.4259878, source: 'OSM way 357515790', aliases: ['goodwin'] },
  { id: 'holden', label: 'Holden Hall', group: 'campus', latitude: 37.2302091, longitude: -80.4225561, source: 'OSM way 742733438', aliases: ['holden'] },
  { id: 'pamplin', label: 'Pamplin Hall', group: 'campus', latitude: 37.2286364, longitude: -80.4247795, source: 'OSM relation 1074688', aliases: ['pamplin', 'business'] },
  { id: 'norris', label: 'Norris Hall', group: 'campus', latitude: 37.2296917, longitude: -80.4233473, source: 'OSM way 60193992', aliases: ['norris'] },
  { id: 'mcbryde', label: 'McBryde Hall', group: 'campus', latitude: 37.2305949, longitude: -80.4217943, source: 'OSM way 43082481', aliases: ['mcbryde'] },
  { id: 'derring', label: 'Derring Hall', group: 'campus', latitude: 37.2289848, longitude: -80.4257118, source: 'OSM way 43082478', aliases: ['derring'] },
  { id: 'glc', label: 'Graduate Life Center', group: 'campus', latitude: 37.2283422, longitude: -80.4176176, source: 'OSM way 32709465', aliases: ['glc', 'grad'] },
  { id: 'media', label: 'Media Building', group: 'campus', latitude: 37.2288358, longitude: -80.415317, source: 'OSM way 32935323', aliases: ['media', 'draper'] },
  { id: 'surge', label: 'Surge Space Building', group: 'campus', latitude: 37.2330548, longitude: -80.4231058, source: 'OSM way 43315949', aliases: ['surge'] },
  { id: 'pritchard', label: 'Pritchard Hall', group: 'campus', latitude: 37.224244, longitude: -80.4200104, source: 'OSM relation 308029', aliases: ['pritchard', 'dorm', 'residence hall'] },
  { id: 'owens', label: 'Owens Food Court', group: 'campus', latitude: 37.2265281, longitude: -80.4191123, source: 'OSM node 559136251', aliases: ['owens', 'dining', 'food'] },
  { id: 'west-end', label: 'West End Market', group: 'campus', latitude: 37.2232473, longitude: -80.4220072, source: 'OSM relation 1205946', aliases: ['west end', 'dining', 'food'] },
  { id: 'henderson', label: 'Henderson Lawn', group: 'campus', latitude: 37.2307204, longitude: -80.416166, source: 'OSM way 25668106', aliases: ['henderson', 'lawn'] },
  { id: 'alumni-mall', label: 'Alumni Mall', group: 'campus', latitude: 37.2296537, longitude: -80.4189714, source: 'OSM way 492211782', aliases: ['alumni'] },
  { id: 'duck-pond', label: 'Duck Pond', group: 'campus', latitude: 37.2261281, longitude: -80.4285877, source: 'OSM relation 315682', aliases: ['duck pond', 'pond'] },

  // ---- Around Blacksburg ----
  { id: 'market-square', label: 'Market Square Park', group: 'blacksburg', latitude: 37.2290151, longitude: -80.4147879, source: 'OSM way 131765527', aliases: ['market square', 'downtown', 'farmers market', 'main street'], popular: true },
  { id: 'library', label: 'Blacksburg Library', group: 'blacksburg', latitude: 37.2259535, longitude: -80.4125869, source: 'OSM way 33743509', aliases: ['library', 'town library'] },
  { id: 'wong', label: 'Wong Park (Bennett Hill)', group: 'blacksburg', latitude: 37.2341141, longitude: -80.4140893, source: 'OSM way 32515107', aliases: ['wong', 'bennett hill', 'park'] },
  { id: 'smithfield', label: 'Smithfield Plantation', group: 'blacksburg', latitude: 37.2179149, longitude: -80.4320138, source: 'OSM way 1298947248', aliases: ['smithfield', 'historic'] },
  { id: 'aquatic', label: 'Blacksburg Aquatic Center', group: 'blacksburg', latitude: 37.2431727, longitude: -80.4110398, source: 'OSM way 54790533', aliases: ['aquatic', 'pool', 'swim'] },
  { id: 'community-center', label: 'Blacksburg Community Center', group: 'blacksburg', latitude: 37.2441913, longitude: -80.4121164, source: 'OSM way 54792142', aliases: ['community center'] },
  { id: 'heritage', label: 'Heritage Community Park', group: 'blacksburg', latitude: 37.2408944, longitude: -80.4595134, source: 'OSM way 32515118', aliases: ['heritage', 'park'] },
  { id: 'crc', label: 'Corporate Research Center', group: 'blacksburg', latitude: 37.2012008, longitude: -80.4090267, source: 'OSM relation 1182915', aliases: ['crc', 'research center'] },
  { id: 'pandapas', label: 'Pandapas Pond (near Blacksburg)', group: 'blacksburg', latitude: 37.281265, longitude: -80.4684486, source: 'OSM relation 304879', aliases: ['pandapas', 'pond', 'hiking', 'trail', 'jefferson national forest'] },
];

export function findLandmark(id: string | null): Landmark | undefined {
  return LANDMARKS.find((landmark) => landmark.id === id);
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Finds locations whose name or aliases contain every word the host typed ("ncb", "new class", "torg bridge").
// Names that start with the query come first, then name matches, then alias matches.
export function searchLandmarks(query: string): Landmark[] {
  const words = normalize(query).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const scored: { landmark: Landmark; score: number }[] = [];
  for (const landmark of LANDMARKS) {
    const name = normalize(landmark.label);
    const haystack = [name, ...landmark.aliases.map(normalize)].join(' | ');
    if (!words.every((word) => haystack.includes(word))) continue;
    let score = 3;
    if (name.startsWith(words.join(' '))) score = 0;
    else if (words.every((word) => name.includes(word))) score = 1;
    else if (landmark.aliases.some((alias) => normalize(alias).startsWith(words.join(' ')))) score = 2;
    scored.push({ landmark, score });
  }
  return scored.sort((a, b) => a.score - b.score).map((entry) => entry.landmark);
}
