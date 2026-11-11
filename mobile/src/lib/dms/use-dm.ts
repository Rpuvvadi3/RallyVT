// Everything the DM screen needs for one conversation: messages (newest first), live updates, paging back,
// sending with instant placeholders, retry, delete, and read tracking. Mirrors lib/chat/use-event-chat.ts.
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '@/lib/api';
import { getSessionUser } from '@/lib/auth/session';
import { mergeNewestFirst as merge } from '@/lib/chat/format';
import { getChatSocket } from '@/lib/chat/socket';

import { deleteDm, fetchDmMessages, markDmRead, postDm } from './api';
import { useDms } from './dms-store';
import { type DirectMessage, type DmInfo, partnerId } from './types';

const POLL_MS = 15_000; // only while the live connection is down

function errorText(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

// userId: the friend this conversation is with
export function useDm(userId: string) {
  const { setOpenDm, clearUnread } = useDms();
  const [info, setInfo] = useState<DmInfo | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<{ text: string; code: number } | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [myId, setMyId] = useState<string | null>(null);
  const myIdRef = useRef<string | null>(null);
  const lastReadAt = useRef(0);
  const loaded = useRef(false);
  const messagesRef = useRef<DirectMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Tells the server this conversation has been seen (at most every 2 seconds)
  const markRead = useCallback(() => {
    clearUnread(userId);
    const now = Date.now();
    if (now - lastReadAt.current < 2000) return;
    lastReadAt.current = now;
    markDmRead(userId).catch(() => {});
  }, [userId, clearUnread]);

  // Loads the newest page and merges it in (first load, reconnects, and polling)
  const loadLatest = useCallback(
    () =>
      fetchDmMessages(userId).then(
        (page) => {
          const known = messagesRef.current;
          const local = known.filter((m) => m.pending || m.failed);
          // First load, or so much was missed that the new page doesn't touch what we have: start over from it
          const startOver =
            !loaded.current || (page.hasMore && !page.messages.some((m) => known.some((k) => k.id === m.id)));
          loaded.current = true;
          setInfo(page.conversation);
          setMessages((current) => (startOver ? merge(local, page.messages) : merge(current, page.messages)));
          if (startOver) setHasMore(page.hasMore);
          setStatus('ready');
          setError(null);
          markRead();
        },
        (err) => {
          setError({ text: errorText(err, "Couldn't load this conversation."), code: err instanceof ApiError ? err.status : 0 });
          setStatus((s) => (s === 'ready' ? s : 'error'));
        },
      ),
    [userId, markRead],
  );

  useEffect(() => {
    getSessionUser().then((user) => {
      myIdRef.current = user?.id ?? null;
      setMyId(user?.id ?? null);
    });
  }, []);

  useEffect(() => {
    setOpenDm(userId);
    loadLatest();

    const socket = getChatSocket();
    const onMessage = (message: DirectMessage) => {
      if (partnerId(message, myIdRef.current) !== userId) return;
      setMessages((current) => {
        // Our own message coming back: replace the placeholder instead of adding a copy
        const rest = message.clientId ? current.filter((m) => m.id !== message.clientId) : current;
        return merge(rest, [{ ...message, clientId: null }]);
      });
      markRead();
    };
    const onDeleted = (payload: { messageId: string }) => {
      setMessages((current) =>
        current.map((m) => (m.id === payload.messageId ? { ...m, body: null, deleted: true } : m)),
      );
    };
    const onConnect = () => loadLatest();

    socket.on('dm:message', onMessage);
    socket.on('dm:deleted', onDeleted);
    socket.on('connect', onConnect);

    // Fallback if the live connection is down (e.g. a network that blocks WebSockets)
    const poll = setInterval(() => {
      if (!socket.connected) loadLatest();
    }, POLL_MS);

    return () => {
      setOpenDm(null);
      socket.off('dm:message', onMessage);
      socket.off('dm:deleted', onDeleted);
      socket.off('connect', onConnect);
      clearInterval(poll);
    };
  }, [userId, loadLatest, setOpenDm, markRead]);

  const loadOlder = useCallback(async () => {
    if (!hasMore || loadingOlder) return;
    const oldest = [...messages].reverse().find((m) => !m.pending && !m.failed);
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      const page = await fetchDmMessages(userId, oldest.id);
      setMessages((current) => merge(current, page.messages));
      setHasMore(page.hasMore);
    } catch {
      // Scrolling up again will retry
    } finally {
      setLoadingOlder(false);
    }
  }, [userId, hasMore, loadingOlder, messages]);

  // Sends a placeholder right away, then swaps it for the server's copy (or marks it failed)
  const deliver = useCallback(
    async (localId: string, body: string): Promise<string | null> => {
      try {
        const { message } = await postDm(userId, body, localId);
        setMessages((current) => merge(current.filter((m) => m.id !== localId), [{ ...message, clientId: null }]));
        return null;
      } catch (err) {
        setMessages((current) => current.map((m) => (m.id === localId ? { ...m, pending: false, failed: true } : m)));
        // Unfriended while typing: refresh so the composer turns into the read-only bar
        if (err instanceof ApiError && err.status === 403) loadLatest();
        return errorText(err, 'Message not sent.');
      }
    },
    [userId, loadLatest],
  );

  // Returns an error message to show, or null when sent
  const send = useCallback(
    (text: string) => {
      const body = text.trim();
      if (!body || !myId) return Promise.resolve(null);
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const placeholder: DirectMessage = {
        id: localId,
        senderId: myId,
        recipientId: userId,
        body,
        createdAt: new Date().toISOString(),
        deleted: false,
        pending: true,
      };
      setMessages((current) => [placeholder, ...current]);
      return deliver(localId, body);
    },
    [userId, myId, deliver],
  );

  const retry = useCallback(
    (message: DirectMessage) => {
      if (!message.failed || !message.body) return Promise.resolve(null);
      setMessages((current) => current.map((m) => (m.id === message.id ? { ...m, pending: true, failed: false } : m)));
      return deliver(message.id, message.body);
    },
    [deliver],
  );

  const discard = useCallback((message: DirectMessage) => {
    setMessages((current) => current.filter((m) => m.id !== message.id));
  }, []);

  // Returns an error message to show, or null when deleted
  const remove = useCallback(
    async (message: DirectMessage) => {
      try {
        await deleteDm(userId, message.id);
        setMessages((current) => current.map((m) => (m.id === message.id ? { ...m, body: null, deleted: true } : m)));
        return null;
      } catch (err) {
        return errorText(err, "Couldn't delete that message.");
      }
    },
    [userId],
  );

  return { info, messages, status, error, hasMore, loadingOlder, myId, reload: loadLatest, loadOlder, send, retry, discard, remove };
}
