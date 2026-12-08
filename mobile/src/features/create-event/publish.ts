// Publishing an event, and doing it SAFELY when the event repeats.
//
// The danger: a server that is older than the app doesn't know about repeating events. It ignores the repeat rule, creates only the
// FIRST date, and answers "created". The app would then show "published!" while 51 dates are missing. So for a repeating event:
//   1. BEFORE sending anything, ask the server what it supports (GET /capabilities). A server that is too old (no such route), or
//      whose database isn't ready, or that can't be asked, means: nothing is sent and the form is kept.
//   2. AFTER the answer, check that the whole series really exists (every date, one series, consistent). If not, it is reported as a
//      partial publish: never as success, and never retried automatically (a retry could pile duplicates on what was created).
// An ordinary single event skips both steps and is published exactly as it always was.
//
// This file has no imports (only types), so it can be unit tested against real and fake servers. The app supplies the `transport`.
import type { EventPayload } from './form';

export interface SavedEvent {
  id: string;
  title: string;
  visibility: 'public' | 'invite_only';
  starts_at: string;
  location_name: string;
  series_id?: string | null;
  series_index?: number | null;
}

// The record of a repeating event, as the server returns it
export interface SavedSeries {
  id: string;
  timezone: string;
  startDate: string;
  occurrenceCount: number;
  stoppedBy: 'rule' | 'max' | 'horizon'; // why the dates ended: the rule, the 52-date limit, or the 366-day limit
}

// What happened to the publish request. "unknown" means we never got an answer: the event MAY have been saved.
// `events` has every date that was created (one entry for an ordinary event); `series` is set only for a repeating event.
export type PublishResult =
  | { kind: 'created'; event: SavedEvent; events: SavedEvent[]; series: SavedSeries | null; invitedCount: number; replay: boolean }
  | { kind: 'invalid'; message: string; fields: Record<string, string>; unknownInvites: string[] }
  | { kind: 'unauthorized' }
  | { kind: 'conflict' }
  | { kind: 'unavailable'; message: string }
  | { kind: 'failed' }
  | { kind: 'unknown' }
  // A repeating event, and the server can't be trusted to publish it. NOTHING was sent.
  | { kind: 'unsupported' } // the server is too old (or its database isn't updated) to publish repeating events
  | { kind: 'unverified' } // we couldn't find out whether it can (no connection, timeout, error)
  // The server answered "created", but not with the whole series. Something WAS created. Do not report success, do not retry.
  | { kind: 'partial'; created: number; expected: number | null; reason: string };

// Sends one request. Resolves { status, body } for any answer from the server, or null when there was none (offline, timeout).
export type Transport = (request: { method: 'GET' | 'POST'; path: string; body?: unknown; timeoutMs: number }) => Promise<{ status: number; body: any } | null>;

export type Support = 'supported' | 'unsupported' | 'unknown';

export const CAPABILITY_TIMEOUT_MS = 8000;
const PUBLISH_TIMEOUT_MS = 15000;
const MAX_SERIES = 52;

// ---------------------------------------------------------------- 1. does the server support repeating events? ----------

// 200 with features.recurringEvents === true is the ONLY "yes". A server that has no such route (404/405) is an older one: no.
// Anything else (a 5xx, an odd answer, a login problem) doesn't tell us either way.
export function interpretCapabilities(status: number, body: unknown): Support {
  if (status === 404 || status === 405) return 'unsupported';
  if (status !== 200) return 'unknown';
  const features = (body as { features?: { recurringEvents?: unknown } } | null)?.features;
  if (features && typeof features === 'object') return features.recurringEvents === true ? 'supported' : 'unsupported';
  return 'unsupported'; // a 200 that doesn't describe features is not the server we need (e.g. a web page from a proxy)
}

// "Yes" is remembered for the rest of the session (a server doesn't lose a feature), so a retry after a lost answer is never blocked
// by a flaky check. "No" and "unknown" are asked again each time (the server may have been updated since).
let supportConfirmed = false;
export function resetSupportCache() {
  supportConfirmed = false;
}

export async function checkRecurringSupport(transport: Transport, timeoutMs = CAPABILITY_TIMEOUT_MS): Promise<Support> {
  if (supportConfirmed) return 'supported';
  const answer = await transport({ method: 'GET', path: '/capabilities', timeoutMs });
  if (!answer) return 'unknown';
  const verdict = interpretCapabilities(answer.status, answer.body);
  if (verdict === 'supported') supportConfirmed = true;
  return verdict;
}

// ---------------------------------------------------------------- 2. did the server really create the whole series? ----------

export type SeriesCheck =
  | { ok: true; events: SavedEvent[]; series: SavedSeries }
  | { ok: false; created: number; reason: string };

// Checks the answer to a repeating publish. `expectedDates` is how many dates the app's own preview showed (null = don't compare).
// Every rule here guards against a way the series could be incomplete or inconsistent; any failure is a partial publish.
export function verifySeries(body: any, expectedDates: number | null): SeriesCheck {
  const reported = Array.isArray(body?.events) ? body.events.length : body?.event?.id ? 1 : 0;
  const fail = (reason: string): SeriesCheck => ({ ok: false, created: reported, reason });

  const series = body?.series;
  if (!series || typeof series !== 'object' || typeof series.id !== 'string') return fail('the server did not create a repeating series');
  const count = series.occurrenceCount;
  if (!Number.isInteger(count) || count < 2 || count > MAX_SERIES) return fail('the series has an impossible number of dates');
  if (!Array.isArray(body.events)) return fail('the server did not list the dates it created');
  const events: SavedEvent[] = body.events;
  if (events.length !== count) return fail(`the server says ${count} dates but returned ${events.length}`);

  const ids = new Set<string>();
  const positions = new Set<number>();
  for (const e of events) {
    if (!e || typeof e.id !== 'string' || ids.has(e.id)) return fail('a date is missing or repeated');
    ids.add(e.id);
    if (e.series_id !== series.id) return fail('a date does not belong to the series');
    if (!Number.isInteger(e.series_index) || (e.series_index as number) < 0 || (e.series_index as number) >= count || positions.has(e.series_index as number)) {
      return fail('the dates are not numbered 1 to ' + count);
    }
    positions.add(e.series_index as number);
  }
  const ordered = [...events].sort((a, b) => (a.series_index as number) - (b.series_index as number));
  if (body.event?.id !== ordered[0].id) return fail('the first date does not match');
  // If the series ended because its own rule was met, the app's preview (the same rule) must agree. A series that was cut short by the
  // 52-date or 366-day limit may legitimately be shorter than the preview.
  if (series.stoppedBy === 'rule' && expectedDates !== null && count !== expectedDates) {
    return fail(`${expectedDates} dates were expected but ${count} were created`);
  }
  return { ok: true, events: ordered, series: series as SavedSeries };
}

// ---------------------------------------------------------------- 3. publishing ----------

export async function publishEvent(
  transport: Transport,
  payload: EventPayload,
  options: { expectedDates?: number | null; capabilityTimeoutMs?: number } = {},
): Promise<PublishResult> {
  const repeating = !!payload.recurrence;

  if (repeating) {
    const support = await checkRecurringSupport(transport, options.capabilityTimeoutMs);
    if (support === 'unsupported') return { kind: 'unsupported' };
    if (support === 'unknown') return { kind: 'unverified' };
  }

  const answer = await transport({ method: 'POST', path: '/events', body: payload, timeoutMs: PUBLISH_TIMEOUT_MS });
  // No answer (offline, timeout): we cannot tell whether the server saved the event
  if (!answer) return { kind: 'unknown' };
  const { status, body } = answer;

  if ((status === 200 || status === 201) && body?.event?.id) {
    if (repeating) {
      const check = verifySeries(body, options.expectedDates ?? null);
      if (!check.ok) return { kind: 'partial', created: check.created, expected: options.expectedDates ?? null, reason: check.reason };
      return { kind: 'created', event: check.events[0], events: check.events, series: check.series, invitedCount: body.invitedCount ?? 0, replay: status === 200 };
    }
    const events: SavedEvent[] = Array.isArray(body.events) && body.events.length > 0 ? body.events : [body.event];
    return { kind: 'created', event: body.event, events, series: body.series ?? null, invitedCount: body.invitedCount ?? 0, replay: status === 200 };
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
