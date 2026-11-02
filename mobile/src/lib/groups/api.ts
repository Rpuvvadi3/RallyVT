import { apiJson, ApiError } from '@/lib/api';
import { clearSession } from '@/lib/auth/session';
import type { IconName } from '@/lib/events/format';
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

export type GroupMember = { userId: string; role: 'owner' | 'admin' | 'member'; joinedAt: string };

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

export type GroupFailure = { message: string; setup: boolean; notFound: boolean; code?: string };

// Turns an error into something honest to show. A 401 sends the student back to log in (same as the Events screens).
export function describeError(err: unknown): GroupFailure {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      clearSession();
      router.replace('/auth');
      return { message: 'Please log in again.', setup: false, notFound: false };
    }
    if (err.status === 503 && err.body?.code === 'groups-not-set-up') {
      return {
        message: "Groups aren't set up on the server yet. The database update for groups still needs to be applied, so there's nothing wrong with your account.",
        setup: true,
        notFound: false,
      };
    }
    return { message: err.message, setup: false, notFound: err.status === 404, code: err.body?.code };
  }
  return { message: 'Something went wrong. Please try again.', setup: false, notFound: false };
}
