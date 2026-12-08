// Blocking people and reporting chat messages (server: /users/:id/block and /reports, see docs/security-team-notes.md).
import { apiJson } from '@/lib/api';
import type { FriendStatus } from '@/lib/friends/api';

export type ChatKind = 'dm' | 'event' | 'group';
export type ReportReason = 'spam' | 'harassment' | 'inappropriate' | 'other';

export const REPORT_REASONS: { reason: ReportReason; label: string }[] = [
  { reason: 'harassment', label: 'Harassment or bullying' },
  { reason: 'spam', label: 'Spam' },
  { reason: 'inappropriate', label: 'Inappropriate content' },
  { reason: 'other', label: 'Something else' },
];

// Blocking: neither of you can DM or friend-request the other, and you stop seeing their messages in event and
// group chats. Friendships are kept.
export function blockUser(id: string) {
  return apiJson<{ blockedByMe: true; friendStatus: FriendStatus }>(`/users/${id}/block`, { method: 'POST' });
}

export function unblockUser(id: string) {
  return apiJson<{ blockedByMe: false }>(`/users/${id}/block`, { method: 'DELETE' });
}

// chatId: the other person (dm), the event (event), or the group (group)
export function reportMessage(chatKind: ChatKind, chatId: string, messageId: string, reason: ReportReason) {
  return apiJson<{ ok: true; alreadyReported?: boolean }>('/reports', {
    method: 'POST',
    body: { chatKind, chatId, messageId, reason },
  });
}
