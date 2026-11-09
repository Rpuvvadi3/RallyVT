// Shared by PlaceMap.tsx (native) and PlaceMap.web.tsx (web). It lives in its own file because on the web build an
// import of './PlaceMap' resolves to PlaceMap.web.tsx itself, which would make these values circular and undefined.
export const MAP_HEIGHT = 220;

// The middle of the Virginia Tech campus: where the map looks before any place is chosen
export const CAMPUS_CENTER = { latitude: 37.2277829, longitude: -80.4219915 };

export interface PlaceMapProps {
  latitude: number | null;
  longitude: number | null;
  title?: string | null;
}
