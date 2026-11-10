// The user's direct message conversations (Messages tab) and unread counts, kept live from the chat socket.
// Provided in app/events/_layout.tsx so the bottom bar badge and the Messages list share one copy.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { ApiError } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { getChatSocket } from '@/lib/chat/socket';

import { fetchDms } from './api';
import { type DirectMessage, type DmSummary, partnerId } from './types';

type DmsContextValue = {
  conversations: DmSummary[];
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  myId: string | null;
  unreadTotal: number;
  refresh: () => Promise<void>;
  // The DM screen says whose conversation is on screen, so its new messages don't count as unread
  setOpenDm: (userId: string | null) => void;
  clearUnread: (userId: string) => void;
};

const DmsContext = createContext<DmsContextValue | null>(null);

export function DmsProvider({ children }: { children: ReactNode }) {
  const [conversations, setConversations] = useState<DmSummary[]>([]);
  const [status, setStatus] = useState<DmsContextValue['status']>('loading');
  const [error, setError] = useState<string | null>(null);
  const [myId, setMyId] = useState<string | null>(null);
  const openDm = useRef<string | null>(null);
  const myIdRef = useRef<string | null>(null);
  const conversationsRef = useRef<DmSummary[]>([]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const refresh = useCallback(
    () =>
      fetchDms().then(
        ({ conversations: list }) => {
          setConversations(list);
          setStatus('ready');
          setError(null);
        },
        (err) => {
          setError(err instanceof ApiError ? err.message : "Couldn't load your messages.");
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
    const onMessage = (message: DirectMessage) => {
      const other = partnerId(message, myIdRef.current);
      // A new conversation: reload the list to get the other person's details
      if (!conversationsRef.current.some((c) => c.person.id === other)) {
        refresh();
        return;
      }
      setConversations((list) => {
        const convo = list.find((c) => c.person.id === other);
        if (!convo) return list;
        const fromOther = message.senderId !== myIdRef.current;
        const updated: DmSummary = {
          ...convo,
          lastMessage: { ...message, clientId: null },
          unreadCount: convo.unreadCount + (fromOther && openDm.current !== other ? 1 : 0),
        };
        return [updated, ...list.filter((c) => c !== convo)];
      });
    };
    const onDeleted = ({ messageId }: { messageId: string }) => {
      setConversations((list) =>
        list.map((c) =>
          c.lastMessage.id === messageId ? { ...c, lastMessage: { ...c.lastMessage, body: null, deleted: true } } : c,
        ),
      );
    };
    // Catch up on anything missed while disconnected
    const onConnect = () => refresh();

    socket.on('dm:message', onMessage);
    socket.on('dm:deleted', onDeleted);
    socket.on('connect', onConnect);
    return () => {
      socket.off('dm:message', onMessage);
      socket.off('dm:deleted', onDeleted);
      socket.off('connect', onConnect);
    };
  }, [refresh]);

  const setOpenDm = useCallback((userId: string | null) => {
    openDm.current = userId;
  }, []);

  const clearUnread = useCallback((userId: string) => {
    setConversations((list) =>
      list.map((c) => (c.person.id === userId && c.unreadCount > 0 ? { ...c, unreadCount: 0 } : c)),
    );
  }, []);

  const unreadTotal = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  return (
    <DmsContext.Provider value={{ conversations, status, error, myId, unreadTotal, refresh, setOpenDm, clearUnread }}>
      {children}
    </DmsContext.Provider>
  );
}

export function useDms() {
  const value = useContext(DmsContext);
  if (!value) throw new Error('useDms must be used inside DmsProvider');
  return value;
}
