import { router } from 'expo-router';

// Every "Create a Rally" and "Edit" button in the events screens goes through here.
// Both open Simran's Create Event screen (app/create-event.tsx); ?edit=<id> switches it to editing that event.
// Deleting is useEvents().deleteEvent (it needs the "are you sure?" popup from the events screens).
export function useHostActions() {
  return {
    openCreate: () => router.push('/create-event'),
    openEdit: (eventId: string) => router.push({ pathname: '/create-event', params: { edit: eventId } }),
  };
}
