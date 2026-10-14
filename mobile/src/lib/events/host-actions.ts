import { useEvents } from './events-store';

// Every "Create a Rally" and "Edit" button in the events screens goes through here.
// TODO: when the Create Event screen is merged in, replace these two bodies with router.push(...)
// to that screen (for edit, pass the event id). Nothing else needs to change.
export function useHostActions() {
  const { showToast } = useEvents();
  return {
    openCreate: () => showToast('Create Event is coming soon'),
    openEdit: (_eventId: string) => showToast('Editing events is coming soon'),
  };
}
