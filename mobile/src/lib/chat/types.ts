// Shapes the chat API returns (server/src/chat/). Field names match the server's JSON.
import type { EventCategory } from '@/lib/events/types';

export type ChatSender = {
  id: string;
  fullName: string;
  photoUrl: string | null;
};

export type ChatMessage = {
  id: string; // a temporary "local-..." id until the server confirms it
  eventId: string;
  kind: 'user' | 'system'; // system = a line from Rally VT, like "The host changed the time"
  body: string | null; // null once deleted
  createdAt: string; // ISO timestamp
  deleted: boolean;
  sender: ChatSender | null; // null for system lines
  clientId?: string | null; // the sender's temporary id, echoed back by the server
  // Only on this device, for messages being sent:
  pending?: boolean;
  failed?: boolean;
};

// About one event's chat, sent with its messages
export type ChatInfo = {
  eventId: string;
  title: string;
  hostId: string;
  isHost: boolean;
  canPost: boolean;
  closedReason: null | 'ended' | 'cancelled';
  memberCount: number; // host + everyone going
};

// One row in the Messages tab
export type ChatSummary = {
  eventId: string;
  title: string;
  category: EventCategory;
  coverImageUrl: string | null;
  startsAt: string;
  isHost: boolean;
  closed: boolean;
  cancelled: boolean;
  memberCount: number;
  unreadCount: number;
  lastMessage: ChatMessage | null;
};
