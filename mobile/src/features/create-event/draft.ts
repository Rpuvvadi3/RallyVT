// "Save as Draft & Exit": the form is saved to the user's account on our server (the event_drafts table), so it survives
// closing or restarting the app and follows the user to another phone. A draft is NOT an event: it is never published and
// never appears in Browse/Join. These calls need the login token (apiJson attaches it).
import { ApiError, apiJson } from '@/lib/api';

import { restoreForm, serializeForm } from './draft-codec';
import type { FormState } from './form';

export type FetchResult =
  | { kind: 'found'; form: FormState; note: string | null }
  | { kind: 'none' }
  | { kind: 'unavailable' } // the server's drafts table has not been created yet
  | { kind: 'error'; message: string };

export type SaveResult = { kind: 'saved' } | { kind: 'unavailable' } | { kind: 'error'; message: string };

const NOT_SET_UP = (err: unknown) => err instanceof ApiError && err.status === 503 && err.body?.code === 'drafts-not-set-up';

export async function fetchDraft(): Promise<FetchResult> {
  try {
    const result = await apiJson<{ draft: { data: unknown; updatedAt: string } | null }>('/event-draft', { timeoutMs: 6000 });
    if (!result.draft) return { kind: 'none' };
    const restored = restoreForm(result.draft.data, new Date());
    return restored ? { kind: 'found', form: restored.form, note: restored.note } : { kind: 'none' };
  } catch (err) {
    if (NOT_SET_UP(err)) return { kind: 'unavailable' };
    return { kind: 'error', message: err instanceof ApiError ? err.message : "Couldn't load your draft." };
  }
}

export async function saveDraft(form: FormState): Promise<SaveResult> {
  try {
    await apiJson('/event-draft', { method: 'PUT', body: { data: serializeForm(form) } });
    return { kind: 'saved' };
  } catch (err) {
    if (NOT_SET_UP(err)) return { kind: 'unavailable' };
    return { kind: 'error', message: err instanceof ApiError ? err.message : "Couldn't save your draft. Check your connection and try again." };
  }
}

// Best effort: used after publishing or discarding, where a failure should never get in the user's way
export async function deleteDraft(): Promise<void> {
  try {
    await apiJson('/event-draft', { method: 'DELETE' });
  } catch {
    // an old draft left behind is harmless: it is replaced the next time one is saved
  }
}
