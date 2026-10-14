import * as Location from 'expo-location';
import { router } from 'expo-router';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { Dialog, type DialogOptions } from '@/components/events/dialog';
import { ShareSheetHost } from '@/components/events/share-sheet';
import { Toast } from '@/components/events/toast';
import { ApiError, apiJson } from '@/lib/api';
import { clearSession } from '@/lib/auth/session';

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
import { isMine } from './is-mine';
import type { Person, RallyEvent } from './types';

// If the user is farther than this from campus, distances are measured from the Drillfield instead
const ON_CAMPUS_MILES = 5;

type LoadStatus = 'loading' | 'ready' | 'error';

type EventsContextValue = {
  events: RallyEvent[];
  status: LoadStatus; // first load of the events list
  loadError: string | null;
  refreshing: boolean; // pull-to-refresh in progress
  refresh: (opts?: { silent?: boolean }) => Promise<void>;
  // Ask for a quiet reload, e.g. when a screen comes back into view. Stable between renders, so it's
  // safe to call from focus effects: requestRefresh((n) => n + 1)
  requestRefresh: (update: (n: number) => number) => void;
  ensureEvent: (id: string) => Promise<void>; // fetch one event that isn't in the list yet
  join: (id: string) => Promise<void>;
  cancel: (id: string) => Promise<void>;
  toggleSave: (id: string) => Promise<void>;
  loadAttendees: (id: string) => Promise<Person[]>;
  acceptInvite: (id: string) => Promise<void>;
  declineInvite: (id: string) => Promise<void>;
  deleteEvent: (id: string) => Promise<boolean>; // host only; asks "are you sure?" first. true once deleted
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

const fetchEvents = () => apiJson<{ events: RallyEvent[] }>('/events').then((r) => r.events);

// Holds the events list (from GET /events) and the user's RSVPs/saves so every events screen stays in sync.
// Every action calls the server and then swaps in the event the server sends back.
export function EventsProvider({ children }: { children: ReactNode }) {
  const [events, setEvents] = useState<RallyEvent[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0); // bumped by screens when they come into view
  const [toast, setToast] = useState<{ message: string; key: number } | null>(null);
  const [dialog, setDialog] = useState<(DialogOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const [userLocation, setUserLocation] = useState<Coords | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loading = useRef(false); // a GET /events is in flight
  const busy = useRef(new Set<string>()); // events with an RSVP/save request in flight (stops double taps)

  // First load of the events list and the user's location
  useEffect(() => {
    let active = true;
    loading.current = true;
    fetchEvents()
      .then((list) => {
        if (!active) return;
        setEvents(list);
        setStatus('ready');
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) return handleLoggedOut();
        setLoadError(err instanceof ApiError ? err.message : "Couldn't load events.");
        setStatus('error');
      })
      .finally(() => {
        loading.current = false;
      });
    findLocation().then((coords) => {
      if (active && coords) setUserLocation(coords);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Quiet reload when a screen asks for one (requestRefresh), e.g. after creating an event elsewhere
  useEffect(() => {
    if (refreshTick === 0 || loading.current) return;
    let active = true;
    loading.current = true;
    fetchEvents()
      .then((list) => {
        if (!active) return;
        setEvents(list);
        setStatus('ready');
        setLoadError(null);
      })
      .catch((err) => {
        if (active && err instanceof ApiError && err.status === 401) handleLoggedOut();
      })
      .finally(() => {
        loading.current = false;
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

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

  // The login expired or was never there: forget it and go to log in
  function handleLoggedOut() {
    clearSession();
    showToast('Please log in again.');
    router.replace('/auth');
  }

  function handleError(err: unknown) {
    if (err instanceof ApiError && err.status === 401) return handleLoggedOut();
    showToast(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
  }

  // Swap in the server's copy of one event (or add it if it's new)
  function upsert(event: RallyEvent) {
    setEvents((list) => (list.some((e) => e.id === event.id) ? list.map((e) => (e.id === event.id ? event : e)) : [...list, event]));
  }

  // Reload the whole list. silent = no pull-to-refresh spinner (e.g. when a screen comes back into view)
  async function refresh({ silent = false }: { silent?: boolean } = {}) {
    if (loading.current) return;
    loading.current = true;
    if (!silent) setRefreshing(true);
    try {
      setEvents(await fetchEvents());
      setStatus('ready');
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) handleLoggedOut();
      else if (status !== 'ready') {
        setLoadError(err instanceof ApiError ? err.message : "Couldn't load events.");
        setStatus('error');
      } else if (!silent) handleError(err);
    } finally {
      loading.current = false;
      setRefreshing(false);
    }
  }

  async function ensureEvent(id: string) {
    if (events.some((e) => e.id === id)) return;
    try {
      upsert((await apiJson<{ event: RallyEvent }>(`/events/${id}`)).event);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return; // the screen shows "couldn't find"
      handleError(err);
    }
  }

  // Runs one RSVP/save request for an event, ignoring double taps while it's in flight
  async function send(id: string, path: string, method: 'POST' | 'DELETE') {
    if (busy.current.has(id)) return null;
    busy.current.add(id);
    try {
      const { event } = await apiJson<{ event: RallyEvent | null }>(path, { method });
      if (event) upsert(event);
      return event;
    } catch (err) {
      handleError(err);
      return null;
    } finally {
      busy.current.delete(id);
    }
  }

  // POST /events/:id/rsvp (the server re-checks every rule; these early checks just answer faster)
  async function join(id: string) {
    const event = events.find((e) => e.id === id);
    if (!event || event.isGoing || isPast(event) || isMine(event)) return;
    if (event.visibility === 'invite_only' && !event.isInvited) return;
    if (spotsLeft(event) === 0) return showToast('This rally is full.');
    if (rsvpClosed(event)) return showToast('RSVPs for this rally are closed.');
    const updated = await send(id, `/events/${id}/rsvp`, 'POST');
    if (!updated?.isGoing) return;
    ask({
      icon: 'celebration',
      title: "You're in!",
      message: cancelWindowOpen(updated)
        ? `You can cancel until ${whenPhrase(cancelDeadline(updated))}. After that, the host is counting on you to show up.`
        : 'The cancel window for this rally has already closed, so the host is counting on you to show up.',
      confirmLabel: 'Got it',
    });
  }

  // DELETE /events/:id/rsvp (the server refuses once the event has ended)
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
    const updated = await send(id, `/events/${id}/rsvp`, 'DELETE');
    if (updated && !updated.isGoing) showToast('RSVP cancelled. Spot freed up for fellow Hokies.');
  }

  // POST / DELETE /events/:id/save
  async function toggleSave(id: string) {
    const event = events.find((e) => e.id === id);
    if (!event || isPast(event)) return;
    const updated = await send(id, `/events/${id}/save`, event.isSaved ? 'DELETE' : 'POST');
    if (updated) showToast(updated.isSaved ? 'Saved to your rallies' : 'Removed from Saved');
  }

  // Accepting an invite = RSVPing (same capacity / deadline rules)
  async function acceptInvite(id: string) {
    await join(id);
  }

  // POST /events/:id/invite/decline: the invite is removed, so the event disappears for this user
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
    try {
      await apiJson(`/events/${id}/invite/decline`, { method: 'POST' });
      setEvents((list) => list.filter((e) => e.id !== id));
      showToast('Invite declined.');
    } catch (err) {
      handleError(err);
    }
  }

  // DELETE /events/:id (host only). The server keeps it as a cancelled rally and notifies everyone going.
  async function deleteEvent(id: string) {
    const event = events.find((e) => e.id === id);
    if (!event || !isMine(event) || isPast(event) || event.status === 'cancelled') return false;
    const n = event.goingCount;
    const ok = await ask({
      icon: 'delete-outline',
      title: 'Delete this rally?',
      message:
        n > 0
          ? `${n} ${n === 1 ? 'person has' : 'people have'} signed up. ${n === 1 ? 'They' : 'Everyone'} will be notified that "${event.title}" was cancelled. This can't be undone.`
          : `No one has signed up yet. "${event.title}" will be cancelled. This can't be undone.`,
      confirmLabel: 'Yes, delete',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (!ok || busy.current.has(id)) return false;
    busy.current.add(id);
    try {
      const result = await apiJson<{ event: RallyEvent; notifiedCount: number }>(`/events/${id}`, { method: 'DELETE' });
      upsert(result.event);
      const told = result.notifiedCount;
      showToast(told > 0 ? `Rally deleted. ${told} ${told === 1 ? 'person was' : 'people were'} notified.` : 'Rally deleted.');
      return true;
    } catch (err) {
      handleError(err);
      return false;
    } finally {
      busy.current.delete(id);
    }
  }

  // GET /events/:id/attendees
  async function loadAttendees(id: string) {
    try {
      return (await apiJson<{ attendees: Person[] }>(`/events/${id}/attendees`)).attendees;
    } catch (err) {
      handleError(err);
      return [];
    }
  }

  return (
    <EventsContext.Provider
      value={{
        events,
        status,
        loadError,
        refreshing,
        refresh,
        requestRefresh: setRefreshTick,
        ensureEvent,
        join,
        cancel,
        toggleSave,
        loadAttendees,
        acceptInvite,
        declineInvite,
        deleteEvent,
        showToast,
        origin,
        originIsUser,
        userLocation,
        locateUser: async () => {
          const coords = await findLocation();
          if (coords) setUserLocation(coords);
          return coords;
        },
      }}>
      {children}
      {toast && <Toast key={toast.key} message={toast.message} />}
      {dialog && <Dialog {...dialog} onClose={closeDialog} />}
      <ShareSheetHost />

    </EventsContext.Provider>
  );
}

export function useEvents() {
  const value = useContext(EventsContext);
  if (!value) throw new Error('useEvents must be used inside EventsProvider');
  return value;
}

// Same as useEvents, but returns null outside the events screens (e.g. the shared header on Create Event)
export function useOptionalEvents() {
  return useContext(EventsContext);
}

export function useEvent(id: string | undefined) {
  const { events } = useEvents();
  return events.find((e) => e.id === id);
}
