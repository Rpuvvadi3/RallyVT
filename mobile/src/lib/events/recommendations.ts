import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { apiJson } from '@/lib/api';

import { useEvents } from './events-store';
import { startTime } from './format';
import type { RallyEvent } from './types';
import { useNow } from './use-now';

// Why an event was recommended (server/src/events/recommend.js). type picks the icon; text is shown as is.
export type RecommendationReason = {
  type: 'friends' | 'group' | 'category' | 'host' | 'interest' | 'similar';
  text: string;
};

export type Recommendation = { event: RallyEvent; reason: RecommendationReason };

// The "For You" row: GET /events/recommended, reloaded whenever the screen comes into view.
// An empty list means the server doesn't know enough about the user yet, so the row should be hidden.
export function useRecommendations(): Recommendation[] {
  const { events, userLocation, originIsUser } = useEvents();
  const [items, setItems] = useState<Recommendation[]>([]);
  const now = useNow();
  // Only send a real location: without one the server just skips the "close to you" bonus
  const lat = originIsUser ? userLocation?.latitude : undefined;
  const lng = originIsUser ? userLocation?.longitude : undefined;

  const load = useCallback(async () => {
    try {
      const where = lat != null && lng != null ? `?lat=${lat}&lng=${lng}` : '';
      const { recommendations } = await apiJson<{ recommendations: Recommendation[] }>(`/events/recommended${where}`);
      setItems(recommendations);
    } catch {
      // The row is a bonus: on failure keep what's showing (or nothing) instead of an error. The events store
      // already handles a logged-out user.
    }
  }, [lat, lng]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Use the store's copy of each event, which is updated right away after a join or save, and drop the ones the user
  // has acted on or that started since, so a card disappears the moment you RSVP instead of on the next reload
  return items
    .map((r) => ({ ...r, event: events.find((e) => e.id === r.event.id) ?? r.event }))
    .filter(({ event: e }) =>
      e.status === 'active' && !e.isHost && !e.isGoing && !e.isSaved && !e.waitlistPosition && !e.waitlistOfferExpiresAt && startTime(e) > now,
    );
}
