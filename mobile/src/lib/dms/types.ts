// Shapes the direct messages API returns (server/src/dms/routes.js). Field names match the server's JSON.
import type { Person } from '@/lib/events/types';

export type DirectMessage = {
  id: string; // a temporary "local-..." id until the server confirms it
  senderId: string;
  recipientId: string;
  body: string | null; // null once deleted
  createdAt: string; // ISO timestamp
  deleted: boolean;
  clientId?: string | null; // the sender's temporary id, echoed back by the server
  // Only on this device, for messages being sent:
  pending?: boolean;
  failed?: boolean;
};

// Who a conversation is with, sent with its messages. canPost is false once you're no longer friends.
export type DmInfo = {
  person: Person;
  canPost: boolean;
};

// One direct message conversation in the Messages tab
export type DmSummary = DmInfo & {
  unreadCount: number;
  lastMessage: DirectMessage;
};

// The other person in a message, from the point of view of the user with id myId
export function partnerId(message: Pick<DirectMessage, 'senderId' | 'recipientId'>, myId: string | null) {
  return message.senderId === myId ? message.recipientId : message.senderId;
}
