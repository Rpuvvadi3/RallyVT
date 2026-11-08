// Everything the chat screen needs for one event: messages (newest first), live updates, paging back,
// sending with instant placeholders, retry, delete, and read tracking.
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';

import { deleteMessage, fetchMessages, markChatRead, postMessage } from './api';
import { useChats } from './chats-store';
import { getChatSocket } from './socket';
import type { ChatInfo, ChatMessage, ChatSender } from './types';

const POLL_MS = 15_000; // only while the live connection is down

// Newest first, no duplicates. Server copies win over local ones with the same id.
function merge(current: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map<string, ChatMessage>();
  for (const m of current) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => {
    const t = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    return t !== 0 ? t : b.id.localeCompare(a.id);
  });
}

function errorText(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

export function useEventChat(eventId: string) {
  const { setOpenChat, clearUnread } = useChats();
  const [info, setInfo] = useState<ChatInfo | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<{ text: string; code: number } | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [me, setMe] = useState<ChatSender | null>(null);
  const lastReadAt = useRef(0);
  const loaded = useRef(false);
  const messagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Tells the server this chat has been seen (at most every 2 seconds)
  const markRead = useCallback(() => {
    clearUnread(eventId);
    const now = Date.now();
    if (now - lastReadAt.current < 2000) return;
    lastReadAt.current = now;
    markChatRead(eventId).catch(() => {});
  }, [eventId, clearUnread]);

  // Loads the newest page and merges it in (first load, reconnects, and polling)
  const loadLatest = useCallback(
    () =>
      fetchMessages(eventId).then(
        (page) => {
          const known = messagesRef.current;
          const local = known.filter((m) => m.pending || m.failed);
          // First load, or so much was missed while away that the new page doesn't touch what we have:
          // start over from the newest page (keeping unsent messages) so there's no hidden gap.
          const startOver =
            !loaded.current || (page.hasMore && !page.messages.some((m) => known.some((k) => k.id === m.id)));
          loaded.current = true;
          setInfo(page.chat);
          setMessages((current) => (startOver ? merge(local, page.messages) : merge(current, page.messages)));
          if (startOver) setHasMore(page.hasMore);
          setStatus('ready');
          setError(null);
          markRead();
        },
        (err) => {
          setError({ text: errorText(err, "Couldn't load this chat."), code: err instanceof ApiError ? err.status : 0 });
          setStatus((s) => (s === 'ready' ? s : 'error'));
        },
      ),
    [eventId, markRead],
  );

  useEffect(() => {
    getSessionUser().then((user) => {
      if (user) {
        setMe({ id: user.id, fullName: `${user.firstName} ${user.lastName}`.trim(), photoUrl: user.photoUrl ?? null });
      }
    });
  }, []);

  useEffect(() => {
    setOpenChat(eventId);
    loadLatest();

    const socket = getChatSocket();
    const onMessage = (message: ChatMessage) => {
      if (message.eventId !== eventId) return;
      setMessages((current) => {
        // Our own message coming back: replace the placeholder instead of adding a copy
        const rest = message.clientId ? current.filter((m) => m.id !== message.clientId) : current;
        return merge(rest, [{ ...message, clientId: null }]);
      });
      markRead();
    };
    const onDeleted = (payload: { eventId: string; messageId: string }) => {
      if (payload.eventId !== eventId) return;
      setMessages((current) =>
        current.map((m) => (m.id === payload.messageId ? { ...m, body: null, deleted: true } : m)),
      );
    };
    const onConnect = () => loadLatest();

    socket.on('chat:message', onMessage);
    socket.on('chat:deleted', onDeleted);
    socket.on('connect', onConnect);

    // Fallback if the live connection is down (e.g. a network that blocks WebSockets)
    const poll = setInterval(() => {
      if (!socket.connected) loadLatest();
    }, POLL_MS);

    return () => {
      setOpenChat(null);
      socket.off('chat:message', onMessage);
      socket.off('chat:deleted', onDeleted);
      socket.off('connect', onConnect);
      clearInterval(poll);
    };
  }, [eventId, loadLatest, setOpenChat, markRead]);

  const loadOlder = useCallback(async () => {
    if (!hasMore || loadingOlder) return;
    const oldest = [...messages].reverse().find((m) => !m.pending && !m.failed);
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      const page = await fetchMessages(eventId, oldest.id);
      setMessages((current) => merge(current, page.messages));
      setHasMore(page.hasMore);
    } catch {
      // Scrolling up again will retry
    } finally {
      setLoadingOlder(false);
    }
  }, [eventId, hasMore, loadingOlder, messages]);

  // Sends a placeholder right away, then swaps it for the server's copy (or marks it failed)
  const deliver = useCallback(
    async (localId: string, body: string): Promise<string | null> => {
      try {
        const { message } = await postMessage(eventId, body, localId);
        setMessages((current) => merge(current.filter((m) => m.id !== localId), [{ ...message, clientId: null }]));
        return null;
      } catch (err) {
        setMessages((current) => current.map((m) => (m.id === localId ? { ...m, pending: false, failed: true } : m)));
        // The chat closed while typing: refresh so the composer turns into the read-only bar
        if (err instanceof ApiError && (err.status === 409 || err.status === 403)) loadLatest();
        return errorText(err, 'Message not sent.');
      }
    },
    [eventId, loadLatest],
  );

  // Returns an error message to show, or null when sent
  const send = useCallback(
    (text: string) => {
      const body = text.trim();
      if (!body || !me) return Promise.resolve(null);
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const placeholder: ChatMessage = {
        id: localId,
        eventId,
        kind: 'user',
        body,
        createdAt: new Date().toISOString(),
        deleted: false,
        sender: me,
        pending: true,
      };
      setMessages((current) => [placeholder, ...current]);
      return deliver(localId, body);
    },
    [eventId, me, deliver],
  );

  const retry = useCallback(
    (message: ChatMessage) => {
      if (!message.failed || !message.body) return Promise.resolve(null);
      setMessages((current) => current.map((m) => (m.id === message.id ? { ...m, pending: true, failed: false } : m)));
      return deliver(message.id, message.body);
    },
    [deliver],
  );

  const discard = useCallback((message: ChatMessage) => {
    setMessages((current) => current.filter((m) => m.id !== message.id));
  }, []);

  // Returns an error message to show, or null when deleted
  const remove = useCallback(
    async (message: ChatMessage) => {
      try {
        await deleteMessage(eventId, message.id);
        setMessages((current) => current.map((m) => (m.id === message.id ? { ...m, body: null, deleted: true } : m)));
        return null;
      } catch (err) {
        return errorText(err, "Couldn't delete that message.");
      }
    },
    [eventId],
  );

  return { info, messages, status, error, hasMore, loadingOlder, me, reload: loadLatest, loadOlder, send, retry, discard, remove };
}
