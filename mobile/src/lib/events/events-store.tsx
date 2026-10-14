import * as Location from 'expo-location';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { Dialog, type DialogOptions } from '@/components/events/dialog';
import { Toast } from '@/components/events/toast';

import {
  cancelDeadline,
  cancelWindowOpen,
  whenPhrase,
  DRILLFIELD,
  isPast,
  milesBetween,
  rsvpClosed,
  spotsLeft,
  type Coords,
} from './format';
import { isMine, mockAttendees, MOCK_EVENTS } from './mock-data';
import type { Person, RallyEvent } from './types';

// If the user is farther than this from campus, distances are measured from the Drillfield instead
const ON_CAMPUS_MILES = 5;

type EventsContextValue = {
  events: RallyEvent[];
  join: (id: string) => void;
  cancel: (id: string) => void;
  toggleSave: (id: string) => void;
  loadAttendees: (id: string) => Promise<Person[]>;
  acceptInvite: (id: string) => void;
  declineInvite: (id: string) => Promise<void>;
  showToast: (message: string) => void;
  // Where distances are measured from, and whether that's the user's real location
  origin: Coords;
  originIsUser: boolean;
  userLocation: Coords | null;
  locateUser: () => Promise<Coords | null>;
};

const EventsContext = createContext<EventsContextValue | null>(null);

// Asks for location permission (if it can) and returns the phone's position, or null
async function findLocation(): Promise<Coords | null> {
  try {
    let { status, canAskAgain } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted' && canAskAgain) ({ status } = await Location.requestForegroundPermissionsAsync());
    if (status !== 'granted') return null;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  } catch {
    return null;
  }
}

// Holds the events list and the current user's RSVPs/saves so every events screen stays in sync.
// TODO: when the API exists, load events from it and call it inside these actions.
export function EventsProvider({ children }: { children: ReactNode }) {
  const [events, setEvents] = useState<RallyEvent[]>(MOCK_EVENTS);
  const [toast, setToast] = useState<{ message: string; key: number } | null>(null);
  const [dialog, setDialog] = useState<(DialogOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const [userLocation, setUserLocation] = useState<Coords | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Recenter button: ask again if needed, then remember where the user is
  async function locateUser() {
    const coords = await findLocation();
    if (coords) setUserLocation(coords);
    return coords;
  }

  // Look up the location once when the events screens open
  useEffect(() => {
    let active = true;
    findLocation().then((coords) => {
      if (active && coords) setUserLocation(coords);
    });
    return () => {
      active = false;
    };
  }, []);

  const originIsUser = userLocation != null && milesBetween(userLocation, DRILLFIELD) <= ON_CAMPUS_MILES;
  const origin = originIsUser && userLocation ? userLocation : DRILLFIELD;

  function showToast(message: string) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, key: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }

  function ask(options: DialogOptions) {
    return new Promise<boolean>((resolve) => setDialog({ ...options, resolve }));
  }

  function closeDialog(ok: boolean) {
    dialog?.resolve(ok);
    setDialog(null);
  }

  function update(id: string, change: (e: RallyEvent) => RallyEvent) {
    setEvents((list) => list.map((e) => (e.id === id ? change(e) : e)));
  }

  // TODO: POST /events/:id/rsvp
  function join(id: string) {
    const event = events.find((e) => e.id === id);
    if (!event || event.isGoing || isPast(event) || isMine(event)) return;
    if (event.visibility === 'invite_only' && !event.isInvited) return;
    if (spotsLeft(event) === 0) return showToast('This rally is full.');
    if (rsvpClosed(event)) return showToast('RSVPs for this rally are closed.');
    update(id, (e) => ({ ...e, isGoing: true, goingCount: e.goingCount + 1 }));
    ask({
      icon: 'celebration',
      title: "You're in!",
      message: cancelWindowOpen(event)
        ? `You can cancel until ${whenPhrase(cancelDeadline(event))}. After that, the host is counting on you to show up.`
        : "The cancel window for this rally has already closed, so the host is counting on you to show up.",
      confirmLabel: 'Got it',
    });
  }

  // TODO: DELETE /events/:id/rsvp (the server must refuse once the event has ended)
  async function cancel(id: string) {
    const event = events.find((e) => e.id === id);
    if (!event || !event.isGoing || isPast(event)) return;
    // Placeholder for late cancellations until the team decides on a process: allow it with a warning
    const late = !cancelWindowOpen(event);
    const ok = await ask({
      icon: late ? 'warning-amber' : 'event-busy',
      title: 'Cancel your RSVP?',
      message: late
        ? `The cancel window closed ${whenPhrase(cancelDeadline(event))}. The host may be planning around your spot. Cancel anyway?`
        : 'Your spot will open up for another Hokie.',
      confirmLabel: 'Cancel RSVP',
      cancelLabel: 'Keep my spot',
      destructive: true,
    });
    if (!ok) return;
    update(id, (e) => ({ ...e, isGoing: false, goingCount: e.goingCount - 1 }));
    showToast('RSVP cancelled. Spot freed up for fellow Hokies.');
  }

  // TODO: POST / DELETE /events/:id/save
  function toggleSave(id: string) {
    const event = events.find((e) => e.id === id);
    if (!event || isPast(event)) return;
    update(id, (e) => ({ ...e, isSaved: !e.isSaved, savedCount: e.savedCount + (e.isSaved ? -1 : 1) }));
    showToast(event.isSaved ? 'Removed from Saved' : 'Saved to your rallies');
  }

  // Accepting an invite = RSVPing (same capacity / deadline rules). TODO: POST /events/:id/rsvp
  function acceptInvite(id: string) {
    join(id);
  }

  // Declining removes the invite, so the event disappears for this user. TODO: DELETE /events/:id/invite
  async function declineInvite(id: string) {
    const event = events.find((e) => e.id === id);
    if (!event || !event.isInvited || event.isGoing) return;
    const ok = await ask({
      icon: 'mail-outline',
      title: 'Decline this invite?',
      message: `It will be removed from your events. ${event.host.fullName.split(' ')[0]} won't be notified.`,
      confirmLabel: 'Decline',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (!ok) return;
    update(id, (e) => ({ ...e, isInvited: false }));
    showToast('Invite declined.');
  }

  // TODO: GET /events/:id/attendees
  async function loadAttendees(id: string) {
    const event = events.find((e) => e.id === id);
    return event ? mockAttendees(event) : [];
  }

  return (
    <EventsContext.Provider
      value={{
        events,
        join,
        cancel,
        toggleSave,
        loadAttendees,
        acceptInvite,
        declineInvite,
        showToast,
        origin,
        originIsUser,
        userLocation,
        locateUser,
      }}>
      {children}
      {toast && <Toast key={toast.key} message={toast.message} />}
      {dialog && <Dialog {...dialog} onClose={closeDialog} />}
    </EventsContext.Provider>
  );
}

export function useEvents() {
  const value = useContext(EventsContext);
  if (!value) throw new Error('useEvents must be used inside EventsProvider');
  return value;
}

export function useEvent(id: string | undefined) {
  const { events } = useEvents();
  return events.find((e) => e.id === id);
}
