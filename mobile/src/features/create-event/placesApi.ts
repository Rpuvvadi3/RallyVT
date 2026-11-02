// Google Places search for the Create Event location box. These call OUR server (server/src/places/routes.js), which
// holds the Google key; the app never sees it. Errors are turned into plain results so the picker can show a message
// (or quietly fall back to the campus quick-picks when the server has no key yet).
import { ApiError, apiJson } from '@/lib/api';

import type { PlaceChoice } from './form';

export interface PlaceSuggestion {
  placeId: string;
  name: string;
  address: string | null;
}

export type SearchResult =
  | { kind: 'ok'; suggestions: PlaceSuggestion[] }
  | { kind: 'not-configured' }
  | { kind: 'error'; message: string };

export type DetailsResult = { kind: 'ok'; place: PlaceChoice } | { kind: 'error'; message: string };

function describe(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 0) return "Couldn't reach the server. Check your connection.";
    if (err.status === 401) return 'Your session expired. Log in again.';
    if (err.status === 429) return 'Too many searches. Wait a moment and try again.';
    if (err.status === 400 || err.status === 502) return err.message;
  }
  return fallback;
}

// `session` groups one search-and-pick into a single Google billing session
export async function searchPlaces(query: string, session: string): Promise<SearchResult> {
  try {
    const data = await apiJson<{ suggestions?: PlaceSuggestion[] }>(
      `/places/autocomplete?q=${encodeURIComponent(query)}&session=${encodeURIComponent(session)}`,
    );
    return { kind: 'ok', suggestions: data.suggestions ?? [] };
  } catch (err) {
    if (err instanceof ApiError && err.status === 503 && err.body?.code === 'places-not-configured') return { kind: 'not-configured' };
    return { kind: 'error', message: describe(err, "Place search isn't responding. Try again.") };
  }
}

export async function loadPlace(placeId: string, session: string): Promise<DetailsResult> {
  try {
    const data = await apiJson<{ place: { name: string; address: string | null; latitude: number; longitude: number } }>(
      `/places/details?placeId=${encodeURIComponent(placeId)}&session=${encodeURIComponent(session)}`,
    );
    const { name, address, latitude, longitude } = data.place;
    return { kind: 'ok', place: { name, address, latitude, longitude, source: 'google', placeId } };
  } catch (err) {
    return { kind: 'error', message: describe(err, "Couldn't load that place. Try again.") };
  }
}
