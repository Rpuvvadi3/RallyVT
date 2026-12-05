import { API_URL } from '@/constants/colors';
import { apiJson, authHeaders } from '@/lib/api';

import type { EventPayload } from './form';
import { publishEvent, type PublishResult, type Transport } from './publish';

const TIMEOUT_MS = 15000;

// The publish logic lives in publish.ts (so it can be tested without the app): for a repeating event it first checks that the server
// supports repeats, then checks that the whole series was created. This file only supplies the real network connection.

export type { PublishResult, SavedEvent, SavedSeries } from './publish';

// Sends one request to our server. Resolves with whatever the server answered, or null if there was no answer (offline, timeout).
const transport: Transport = async ({ method, path, body, timeoutMs }) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(method === 'POST' ? await authHeaders() : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    let parsed: any = null;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
    return { status: response.status, body: parsed };
  } catch {
    return null; // network error, server down, or timeout: we cannot tell what happened
  } finally {
    clearTimeout(timer);
  }
};

// Sends the event to the server. Retrying with the same payload.id is safe: the server returns the already-saved
// event instead of creating a second one, so a timeout or lost response can simply be retried.
// expectedDates: how many dates the app's preview showed for a repeating event (checked against what the server created).
export function createEvent(payload: EventPayload, options: { expectedDates?: number | null } = {}): Promise<PublishResult> {
  return publishEvent(transport, payload, options);
}
// ---- Editing an existing event (PATCH /events/:id; server/src/events/browse-routes.js) ----

export type UpdateResult =
  | { kind: 'saved'; changes: string[]; notifiedCount: number }
  | { kind: 'invalid'; message: string; fields: Record<string, string> }
  | { kind: 'refused'; message: string } // not the host, already cancelled, or already ended
  | { kind: 'unauthorized' }
  | { kind: 'failed'; message: string };

// Saving the same edit twice is harmless (the second time nothing changes), so failures can simply be retried.
export async function updateEvent(id: string, payload: EventPayload): Promise<UpdateResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let status: number;
  let body: any = null;
  try {
    const response = await fetch(`${API_URL}/events/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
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
    return { kind: 'failed', message: "Couldn't reach the server. Check your connection and try again." };
  } finally {
    clearTimeout(timer);
  }

  if (status === 200 && body?.event) return { kind: 'saved', changes: body.changes ?? [], notifiedCount: body.notifiedCount ?? 0 };
  if (status === 400) return { kind: 'invalid', message: body?.error ?? 'Some fields need attention.', fields: body?.fields ?? {} };
  if (status === 401) return { kind: 'unauthorized' };
  if (status === 403 || status === 404 || status === 409) return { kind: 'refused', message: body?.error ?? "This rally can't be edited." };
  return { kind: 'failed', message: body?.error ?? 'Something went wrong. Please try again.' };
}

// ---- Adding every date of a repeating event to a group ----

// Links all the dates in one step (POST /groups/:id/events { eventIds }): all of them or none. Safe to repeat: dates that are already
// linked are counted as duplicates. Errors are ApiErrors; describeLinkError (lib/groups/api.ts) turns them into plain sentences.
export function linkGroupEvents(groupId: string, eventIds: string[]) {
  return apiJson<{ linked: number; duplicates: number }>(`/groups/${groupId}/events`, { method: 'POST', body: { eventIds } });
}