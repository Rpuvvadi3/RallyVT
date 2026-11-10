import { useEvents } from './events-store';
import { isPast, rsvpClosed, spotsLeft } from './format';
import { isMine } from './is-mine';
import type { RallyEvent } from './types';

// Where the current user stands with an event's waitlist:
// offer = a spot is reserved for them, waiting = they're in line, joinable = it's full, has a waitlist, and they could get in line,
// null = the waitlist doesn't apply (they're going or hosting, it's over, or there are spots)
export type WaitlistState = 'offer' | 'waiting' | 'joinable' | null;

export function waitlistState(e: RallyEvent, now = Date.now()): WaitlistState {
  if (e.isGoing || isMine(e) || e.status !== 'active' || isPast(e, now)) return null;
  if (e.visibility === 'invite_only' && !e.isInvited) return null;
  if (e.waitlistOfferExpiresAt && new Date(e.waitlistOfferExpiresAt).getTime() > now) return 'offer';
  if (e.waitlistPosition != null) return 'waiting';
  // A host can turn the waitlist off: then a full event is just full
  return spotsLeft(e) === 0 && !rsvpClosed(e, now) && e.waitlistEnabled !== false ? 'joinable' : null;
}

// The waitlist button for any event card: what it says and what it does, or null to show the normal RSVP button instead
export function useWaitlistAction(event: RallyEvent) {
  const { joinWaitlist, leaveWaitlist, claimSpot } = useEvents();
  const state = waitlistState(event);
  if (state === 'offer') return { state, label: 'Claim Spot', onPress: () => claimSpot(event.id) };
  if (state === 'waiting') return { state, label: `#${event.waitlistPosition} on Waitlist`, onPress: () => leaveWaitlist(event.id) };
  if (state === 'joinable') return { state, label: 'Join Waitlist', onPress: () => joinWaitlist(event.id) };
  return null;
}
