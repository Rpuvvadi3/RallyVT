// One live connection to the server for the whole app (Socket.IO). It only receives updates;
// sending goes through the REST API. Reconnects on its own and reads the latest login token each time.
import { io, type Socket } from 'socket.io-client';

import { API_URL } from '@/constants/colors';
import { getSessionToken } from '@/lib/auth/session';

import type { DirectMessage } from '@/lib/dms/types';

import type { ChatMessage } from './types';

// Event chat updates, plus direct messages (sent to both people in the conversation)
export type ChatServerEvents = {
  'chat:message': (message: ChatMessage) => void;
  'chat:deleted': (payload: { eventId: string; messageId: string }) => void;
  'dm:message': (message: DirectMessage) => void;
  'dm:deleted': (payload: { messageId: string; senderId: string; recipientId: string }) => void;
};

let socket: Socket<ChatServerEvents> | null = null;

export function getChatSocket(): Socket<ChatServerEvents> {
  if (!socket) {
    socket = io(API_URL, {
      // Plain WebSockets work the same on phones and web, and skip the long-polling handshake
      transports: ['websocket'],
      auth: (cb) => {
        getSessionToken().then((token) => cb({ token: token ?? '' }));
      },
    });
  }
  return socket;
}

// For log out: drop the connection so the next user gets a fresh one
export function disconnectChatSocket() {
  socket?.disconnect();
  socket = null;
}
