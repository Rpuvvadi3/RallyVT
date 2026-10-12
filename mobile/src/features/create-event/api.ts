import { API_URL } from '@/constants/colors';

import { devAuthHeaders } from './devIdentity';
import type { EventPayload } from './form';

const TIMEOUT_MS = 15000;

export interface SavedEvent {
  id: string;
  title: string;
  visibility: 'public' | 'invite_only';
  starts_at: string;
  location_name: string;
}

// What happened to the publish request. "unknown" means we never got an answer: the event MAY have been saved.
export type PublishResult =
  | { kind: 'created'; event: SavedEvent; invitedCount: number; replay: boolean }
  | { kind: 'invalid'; message: string; fields: Record<string, string>; unknownInvites: string[] }
  | { kind: 'unauthorized' }
  | { kind: 'conflict' }
  | { kind: 'unavailable'; message: string }
  | { kind: 'failed' }
  | { kind: 'unknown' };

// Sends the event to the server. Retrying with the same payload.id is safe: the server returns the already-saved
// event instead of creating a second one, so a timeout or lost response can simply be retried.
export async function createEvent(payload: EventPayload): Promise<PublishResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let status: number;
  let body: any = null;
  try {
    const response = await fetch(`${API_URL}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...devAuthHeaders() },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    status = response.status;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
  } catch {
    // Network error, server down, or timeout: we cannot tell whether the server saved the event
    return { kind: 'unknown' };
  } finally {
    clearTimeout(timer);
  }

  if ((status === 200 || status === 201) && body?.event?.id) {
    return { kind: 'created', event: body.event, invitedCount: body.invitedCount ?? 0, replay: status === 200 };
  }
  if (status === 200 || status === 201 || status === 502 || status === 504) return { kind: 'unknown' };
  if (status === 400 || status === 422) {
    return {
      kind: 'invalid',
      message: body?.error ?? 'Some fields need attention.',
      fields: body?.fields ?? {},
      unknownInvites: body?.unknownInvites ?? [],
    };
  }
  if (status === 401) return { kind: 'unauthorized' };
  if (status === 409) return { kind: 'conflict' };
  if (status === 503) return { kind: 'unavailable', message: body?.error ?? 'The events database is not ready.' };
  return { kind: 'failed' };
}
