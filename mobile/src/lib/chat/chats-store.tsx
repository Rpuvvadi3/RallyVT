// The user's event chats (Messages tab) and unread counts, kept live from the chat socket.
// Provided in app/events/_layout.tsx so the bottom bar badge and the Messages list share one copy.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { ApiError } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';

import { fetchChats } from './api';
import { getChatSocket } from './socket';
import type { ChatMessage, ChatSummary } from './types';

type ChatsContextValue = {
  chats: ChatSummary[];
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  myId: string | null;
  unreadTotal: number;
  refresh: () => Promise<void>;
  // The chat screen says which chat is on screen, so its new messages don't count as unread
  setOpenChat: (eventId: string | null) => void;
  clearUnread: (eventId: string) => void;
};

const ChatsContext = createContext<ChatsContextValue | null>(null);

export function ChatsProvider({ children }: { children: ReactNode }) {
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [status, setStatus] = useState<ChatsContextValue['status']>('loading');
  const [error, setError] = useState<string | null>(null);
  const [myId, setMyId] = useState<string | null>(null);
  const openChat = useRef<string | null>(null);
  const myIdRef = useRef<string | null>(null);
  const chatsRef = useRef<ChatSummary[]>([]);
  useEffect(() => {
    chatsRef.current = chats;
  }, [chats]);

  const refresh = useCallback(
    () =>
      fetchChats().then(
        ({ chats: list }) => {
          setChats(list);
          setStatus('ready');
          setError(null);
        },
        (err) => {
          setError(err instanceof ApiError ? err.message : "Couldn't load your chats.");
          setStatus((s) => (s === 'ready' ? s : 'error'));
        },
      ),
    [],
  );

  useEffect(() => {
    getSessionUser().then((user) => {
      myIdRef.current = user?.id ?? null;
      setMyId(user?.id ?? null);
    });
    refresh();

    const socket = getChatSocket();
    const onMessage = (message: ChatMessage) => {
      // A chat we didn't know about (e.g. just RSVP'd): reload the list
      if (!chatsRef.current.some((c) => c.eventId === message.eventId)) {
        refresh();
        return;
      }
      setChats((list) => {
        const chat = list.find((c) => c.eventId === message.eventId);
        if (!chat) return list;
        const fromOther = message.sender?.id !== myIdRef.current;
        const updated: ChatSummary = {
          ...chat,
          lastMessage: message,
          unreadCount: chat.unreadCount + (fromOther && openChat.current !== message.eventId ? 1 : 0),
        };
        return [updated, ...list.filter((c) => c !== chat)];
      });
    };
    const onDeleted = ({ eventId, messageId }: { eventId: string; messageId: string }) => {
      setChats((list) =>
        list.map((c) =>
          c.eventId === eventId && c.lastMessage?.id === messageId
            ? { ...c, lastMessage: { ...c.lastMessage, body: null, deleted: true } }
            : c,
        ),
      );
    };
    // Catch up on anything missed while disconnected
    const onConnect = () => refresh();

    socket.on('chat:message', onMessage);
    socket.on('chat:deleted', onDeleted);
    socket.on('connect', onConnect);
    return () => {
      socket.off('chat:message', onMessage);
      socket.off('chat:deleted', onDeleted);
      socket.off('connect', onConnect);
    };
  }, [refresh]);

  const setOpenChat = useCallback((eventId: string | null) => {
    openChat.current = eventId;
  }, []);

  const clearUnread = useCallback((eventId: string) => {
    setChats((list) => list.map((c) => (c.eventId === eventId && c.unreadCount > 0 ? { ...c, unreadCount: 0 } : c)));
  }, []);

  const unreadTotal = chats.reduce((sum, c) => sum + c.unreadCount, 0);

  return (
    <ChatsContext.Provider value={{ chats, status, error, myId, unreadTotal, refresh, setOpenChat, clearUnread }}>
      {children}
    </ChatsContext.Provider>
  );
}

export function useChats() {
  const value = useContext(ChatsContext);
  if (!value) throw new Error('useChats must be used inside ChatsProvider');
  return value;
}
