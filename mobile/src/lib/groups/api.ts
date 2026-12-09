import { apiJson, ApiError } from '@/lib/api';
import { clearSession } from '@/lib/auth/session';
import type { IconName } from '@/lib/events/format';
import type { RallyEvent } from '@/lib/events/types';
import { router } from 'expo-router';

// Response shapes of server/src/groups/routes.js (the Groups API)
export type GroupType = 'intramural' | 'club' | 'other';

export type Group = {
  id: string;
  name: string;
  description: string | null;
  type: GroupType;
  ownerId: string;
  createdAt: string;
  memberCount: number;
  isMember: boolean;
  myRole: 'owner' | 'admin' | 'member' | null;
};

export type GroupMember = { userId: string; role: 'owner' | 'admin' | 'member'; joinedAt: string; name?: string };

// "other" is shown to students as "Community"
export const TYPE_META: Record<GroupType, { label: string; longLabel: string; icon: IconName; blurb: string }> = {
  intramural: { label: 'Intramural', longLabel: 'Intramural Team', icon: 'sports-soccer', blurb: 'A team for an intramural league or season' },
  club: { label: 'Club', longLabel: 'Club', icon: 'groups', blurb: 'A club or student organization' },
  other: { label: 'Community', longLabel: 'Community Group', icon: 'diversity-3', blurb: 'Friends, study groups, anything else' },
};
export const TYPES: GroupType[] = ['intramural', 'club', 'other'];

export const NAME_MIN = 2;
export const NAME_MAX = 60;
export const DESC_MAX = 500;

export async function listGroups({ q = '', type }: { q?: string; type?: GroupType | null } = {}) {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (type) params.set('type', type);
  params.set('limit', '50');
  return (await apiJson<{ groups: Group[] }>(`/groups?${params}`)).groups;
}

export async function myGroups() {
  return (await apiJson<{ groups: Group[] }>('/groups/mine')).groups;
}

export async function getGroup(id: string) {
  return (await apiJson<{ group: Group }>(`/groups/${id}`)).group;
}

export async function createGroup(input: { name: string; description: string; type: GroupType }) {
  return (await apiJson<{ group: Group }>('/groups', { method: 'POST', body: input })).group;
}

export async function joinGroup(id: string) {
  return (await apiJson<{ group: Group }>(`/groups/${id}/join`, { method: 'POST' })).group;
}

export async function leaveGroup(id: string) {
  return apiJson<{ ok: true; groupDeleted: boolean; newOwnerId: string | null }>(`/groups/${id}/leave`, { method: 'POST' });
}

export async function getMembers(id: string) {
  return (await apiJson<{ members: GroupMember[] }>(`/groups/${id}/members`)).members;
}

// The members endpoint only returns ids, so look names up on the profile endpoint.
// Not everyone has a profile yet, so a miss just falls back to "Hokie".
export async function memberName(userId: string): Promise<string> {
  try {
    const p = await apiJson<{ full_name?: string }>(`/profiles/${userId}`);
    return p.full_name?.trim() || 'Hokie';
  } catch {
    return 'Hokie';
  }
}

// ---- Group chat (GET/POST /groups/:id/messages) ----
export type ChatMessage = {
  id: string;
  seq: number;
  clientId: string;
  body: string;
  createdAt: string;
  mine: boolean;
  sender: { id: string; name: string; photoUrl: string | null };
};
export type MessagePage = { messages: ChatMessage[]; hasMore: boolean; lastSeq: number | null };

export const MESSAGE_MAX = 1000;

// after: only messages newer than this seq (polling). before: the page of history just older than this seq.
// With neither: the latest page. Messages always come back oldest first.
export function listMessages(id: string, { after, before, limit }: { after?: number; before?: number; limit?: number } = {}) {
  const params = new URLSearchParams();
  if (after !== undefined) params.set('after', String(after));
  if (before !== undefined) params.set('before', String(before));
  if (limit) params.set('limit', String(limit));
  const qs = params.toString();
  return apiJson<MessagePage>(`/groups/${id}/messages${qs ? `?${qs}` : ''}`);
}

// clientId makes a retry safe: the server returns the original message instead of posting it twice.
// If the text may be hurtful, the server answers 422 with code FLAGGED_CODE and saves nothing; send the same message again
// with confirmed: true ("Send anyway") to post it.
export function sendMessage(id: string, body: string, clientId: string, confirmed = false) {
  return apiJson<{ message: ChatMessage; duplicate?: true }>(`/groups/${id}/messages`, {
    method: 'POST',
    body: confirmed ? { body, clientId, confirmed: true } : { body, clientId },
  });
}

export { FLAGGED_CODE, FLAGGED_PROMPT, isFlaggedLanguage } from './flagged';

// A random UUID v4 that works on phones (Hermes has no crypto.randomUUID), and on web
export function newClientId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ---- Group events (GET/POST /groups/:id/events, DELETE /groups/:id/events/:eventId) ----
// A group event is an ordinary event (same shape as GET /events) plus when/who linked it to the group
export type GroupEvent = RallyEvent & { linkedAt: string; linkedBy: string };
export type EventWhen = 'upcoming' | 'past' | 'all';

export const canManageGroup = (g: Pick<Group, 'myRole'>) => g.myRole === 'owner' || g.myRole === 'admin';

export function listGroupEvents(id: string, when: EventWhen = 'upcoming') {
  return apiJson<{ events: GroupEvent[]; canManage: boolean }>(`/groups/${id}/events?when=${when}`);
}

// Linking twice is harmless: the server answers 200 with duplicate: true
export function linkGroupEvent(id: string, eventId: string) {
  return apiJson<{ event: RallyEvent; linkedAt: string; duplicate?: true }>(`/groups/${id}/events`, { method: 'POST', body: { eventId } });
}

// Removes only the link: the event itself is not deleted or cancelled
export function unlinkGroupEvent(id: string, eventId: string) {
  return apiJson<{ ok: true }>(`/groups/${id}/events/${eventId}`, { method: 'DELETE' });
}

// Plain-language reason a link/unlink failed. retryable = trying the same thing again could work (network or server trouble).
export function describeLinkError(err: unknown): { message: string; retryable: boolean } {
  if (err instanceof ApiError) {
    const code = err.body?.code as string | undefined;
    if (code === 'not-a-manager') return { message: 'Only the group owner or an admin can add events to this group.', retryable: false };
    if (code === 'not-a-member') return { message: "You're not a member of this group anymore.", retryable: false };
    if (code === 'not-event-host') return { message: 'You can only add events you are hosting.', retryable: false };
    if (code === 'event-in-other-group') return { message: 'This event already belongs to another group.', retryable: false };
    if (code === 'cancelled') return { message: 'This event was cancelled, so it can’t be added to a group.', retryable: false };
    if (err.status === 404) return { message: "That group or event couldn't be found.", retryable: false };
    if (err.status === 503) return { message: "Groups aren't set up on the server yet.", retryable: false };
    if (err.status === 401) return { message: 'Please log in again.', retryable: false };
    if (err.status === 0) return { message: "Couldn't reach the server.", retryable: true };
    return { message: err.message, retryable: err.status >= 500 };
  }
  return { message: 'Something went wrong.', retryable: true };
}

// One-shot message for the next Group Details screen to show (e.g. after Create Group Event returns to it)
let flash: string | null = null;
export const setGroupFlash = (message: string) => {
  flash = message;
};
export function takeGroupFlash() {
  const m = flash;
  flash = null;
  return m;
}

export type GroupFailure = { message: string; setup: boolean; notFound: boolean; code?: string; status?: number };

// Turns an error into something honest to show. A 401 sends the student back to log in (same as the Events screens).
export function describeError(err: unknown): GroupFailure {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      clearSession();
      router.replace('/auth');
      return { message: 'Please log in again.', setup: false, notFound: false, status: 401 };
    }
    if (err.status === 503 && err.body?.code === 'groups-not-set-up') {
      return {
        message: "Groups aren't set up on the server yet. The database update for groups still needs to be applied, so there's nothing wrong with your account.",
        setup: true,
        notFound: false,
        status: 503,
      };
    }
    return { message: err.message, setup: false, notFound: err.status === 404, code: err.body?.code, status: err.status };
  }
  return { message: 'Something went wrong. Please try again.', setup: false, notFound: false };
}
