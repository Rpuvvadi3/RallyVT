// Event chat API calls. All go through apiJson, so the login token is attached.
import { apiJson } from '@/lib/api';

import type { ChatInfo, ChatMessage, ChatSummary } from './types';

export type MessagesPage = { chat: ChatInfo; messages: ChatMessage[]; hasMore: boolean };

// Newest first. Pass the oldest message id you have as `before` to get the page before it.
export function fetchMessages(eventId: string, before?: string) {
  const query = before ? `?before=${encodeURIComponent(before)}` : '';
  return apiJson<MessagesPage>(`/events/${eventId}/messages${query}`);
}

export function postMessage(eventId: string, body: string, clientId: string) {
  return apiJson<{ message: ChatMessage }>(`/events/${eventId}/messages`, { method: 'POST', body: { body, clientId } });
}

export function deleteMessage(eventId: string, messageId: string) {
  return apiJson<{ ok: true }>(`/events/${eventId}/messages/${messageId}`, { method: 'DELETE' });
}

export function markChatRead(eventId: string) {
  return apiJson<{ ok: true }>(`/events/${eventId}/messages/read`, { method: 'POST' });
}

export function fetchChats() {
  return apiJson<{ chats: ChatSummary[] }>('/chats');
}
