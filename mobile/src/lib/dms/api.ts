// Direct message API calls. Conversations are addressed by the other person's user id.
import { router } from 'expo-router';

import { apiJson } from '@/lib/api';

import type { DirectMessage, DmInfo, DmSummary } from './types';

export type DmPage = { conversation: DmInfo; messages: DirectMessage[]; hasMore: boolean };

// Newest first. Pass the oldest message id you have as `before` to get the page before it.
export function fetchDmMessages(userId: string, before?: string) {
  const query = before ? `?before=${encodeURIComponent(before)}` : '';
  return apiJson<DmPage>(`/dms/${userId}/messages${query}`);
}

export function postDm(userId: string, body: string, clientId: string) {
  return apiJson<{ message: DirectMessage }>(`/dms/${userId}/messages`, { method: 'POST', body: { body, clientId } });
}

export function deleteDm(userId: string, messageId: string) {
  return apiJson<{ ok: true }>(`/dms/${userId}/messages/${messageId}`, { method: 'DELETE' });
}

export function markDmRead(userId: string) {
  return apiJson<{ ok: true }>(`/dms/${userId}/read`, { method: 'POST' });
}

export function fetchDms() {
  return apiJson<{ conversations: DmSummary[] }>('/dms');
}

// Opens your conversation with a friend (it's created when the first message is sent)
export function openDm(userId: string) {
  router.push({ pathname: '/events/dm/[id]', params: { id: userId } });
}
