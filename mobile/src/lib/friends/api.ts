// Typed calls to the server's /users and /friends routes for the friends feature
import { apiJson } from '@/lib/api';
import type { Person } from '@/lib/events/types';

// How the logged-in user is connected to someone else
export type FriendStatus = 'self' | 'none' | 'requested' | 'incoming' | 'friends';

// Friends you have in common: up to 2 first names, plus the total count
export type Mutuals = { names: string[]; count: number };

// What GET /users/:id returns
export type PersonProfile = {
  profile: {
    id: string;
    fullName: string;
    photoUrl: string | null;
    pronouns: string;
    year: string;
    major: string;
    bio: string;
    interests: string[];
    hostedCount: number;
  };
  friendStatus: FriendStatus;
  mutuals: Mutuals;
  blockedByMe?: boolean; // missing from servers older than 010_security.sql
};

// What GET /friends returns: requests to me, requests I sent, and my friends
export type FriendLists = {
  incoming: (Person & { mutuals: Mutuals })[];
  sent: Person[];
  friends: Person[];
};

// What GET /friends/notifications returns
export type FriendNotifications = {
  requests: { count: number; names: string[] };
  accepted: { person: Person; acceptedAt: string }[];
  unreadCount: number;
};

// What the friend request, accept, decline and unfriend calls return
type StatusReply = { friendStatus: FriendStatus };

// Finds people by name or email; an empty search returns nobody
export async function searchPeople(query: string) {
  const reply = await apiJson<{ people: Person[] }>(`/users/search?q=${encodeURIComponent(query)}`);
  return reply.people;
}

// Loads someone's profile, how you're connected, and your mutual friends
export function getPerson(id: string) {
  return apiJson<PersonProfile>(`/users/${id}`);
}

// Loads your incoming requests, sent requests, and friends list
export function getFriends() {
  return apiJson<FriendLists>('/friends');
}

// Sends a friend request (or accepts theirs if they already asked you)
export function sendRequest(id: string) {
  return apiJson<StatusReply>(`/friends/${id}/request`, { method: 'POST' });
}

// Takes back a friend request you sent that they haven't answered yet
export function cancelRequest(id: string) {
  return apiJson<StatusReply>(`/friends/${id}/request`, { method: 'DELETE' });
}

// Accepts a friend request someone sent you, so you become friends
export function acceptRequest(id: string) {
  return apiJson<StatusReply>(`/friends/${id}/accept`, { method: 'POST' });
}

// Quietly declines a friend request someone sent you (they are not told)
export function declineRequest(id: string) {
  return apiJson<StatusReply>(`/friends/${id}/decline`, { method: 'POST' });
}

// Removes someone from your friends list
export function unfriend(id: string) {
  return apiJson<StatusReply>(`/friends/${id}`, { method: 'DELETE' });
}

// Loads the bell's notifications: pending requests, accepted requests, and the unread count
export function getNotifications() {
  return apiJson<FriendNotifications>('/friends/notifications');
}

// Tells the server you've seen your "accepted your request" notices
export function markNotificationsSeen() {
  return apiJson<{ ok: true }>('/friends/notifications/seen', { method: 'POST' });
}

// Turns mutuals into "Raaga, Simran +2 mutual friends"; empty text when there are none
export function mutualsLine(mutuals: Mutuals) {
  if (mutuals.count === 0) return '';
  const extra = mutuals.count - mutuals.names.length;
  return `${mutuals.names.join(', ')}${extra > 0 ? ` +${extra}` : ''} mutual friend${mutuals.count === 1 ? '' : 's'}`;
}
