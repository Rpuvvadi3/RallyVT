import { MaterialIcons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GroupBubble, type GroupBubbleItem } from '@/components/chat/group-bubble';
import { Dialog, type DialogOptions } from '@/components/events/dialog';
import { IconButton } from '@/components/events/icon-button';
import { ReportSheet, type ReportTarget } from '@/components/safety/report-sheet';
import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import {
  describeError,
  FLAGGED_PROMPT,
  getGroup,
  isFlaggedLanguage,
  listMessages,
  MESSAGE_MAX,
  newClientId,
  sendMessage,
  TYPE_META,
  type ChatMessage,
  type Group,
  type GroupFailure,
} from '@/lib/groups/api';

const POLL_MS = 2000;
const PAGE = 30;

// A message I've typed that the server hasn't confirmed yet. It keeps its clientId, so a retry can never post it twice.
// confirmed: the sender chose "Send anyway" after the language warning, so the server posts it instead of asking again.
type Pending = { clientId: string; body: string; status: 'sending' | 'failed'; error?: string; createdAt: string; confirmed?: boolean };
// loading | ready | no-access (left / not a member) | gone (group deleted) | error (couldn't load, or not set up)
type Phase = 'loading' | 'ready' | 'no-access' | 'gone' | 'error';

// Group chat: latest messages on open, "Load earlier messages" for history, and a poll every ~2 seconds while the screen is focused
export default function GroupChatScreen() {
  const { id, name: nameParam } = useLocalSearchParams<{ id: string; name?: string }>();
  const insets = useSafeAreaInsets();
  const [groupName, setGroupName] = useState(nameParam ?? 'Group chat');
  const [groupInfo, setGroupInfo] = useState<Group | null>(null); // for the header's icon and member count
  const [dialog, setDialog] = useState<(DialogOptions & { onConfirm: () => void; onCancel?: () => void }) | null>(null);
  const inputRef = useRef<TextInput>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [failure, setFailure] = useState<GroupFailure | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [earlierError, setEarlierError] = useState(false);
  const [offline, setOffline] = useState(false);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [notice, setNotice] = useState('');
  const [text, setTextState] = useState('');
  const textRef = useRef(''); // the live text, so two taps in the same instant can't both send it
  const setText = useCallback((v: string) => {
    textRef.current = v;
    setTextState(v);
  }, []);

  const phaseRef = useRef<Phase>('loading');
  const lastSeq = useRef(0); // newest seq we have: the polling cursor
  const messagesRef = useRef<ChatMessage[]>([]);
  const inFlight = useRef(false); // one poll at a time
  const delivering = useRef(new Set<string>()); // clientIds being sent right now (stops a double tap)
  const mounted = useRef(true);
  const scroller = useRef<ScrollView>(null);
  const stickToBottom = useRef(true);
  const scrollY = useRef(0);
  const contentH = useRef(0);
  const prepend = useRef<{ h: number; y: number } | null>(null);

  const setPhaseBoth = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Adds messages from the server: de-duplicated by seq, always shown in seq order, and clears any of my pending sends they confirm
  const merge = useCallback((incoming: ChatMessage[]) => {
    if (!incoming.length) return;
    const bySeq = new Map(messagesRef.current.map((m) => [m.seq, m]));
    for (const m of incoming) bySeq.set(m.seq, m);
    const next = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
    messagesRef.current = next;
    lastSeq.current = Math.max(lastSeq.current, next[next.length - 1].seq);
    setMessages(next);
    const confirmed = new Set(incoming.filter((m) => m.mine).map((m) => m.clientId));
    if (confirmed.size) setPending((p) => p.filter((x) => !confirmed.has(x.clientId)));
  }, []);

  // 403 = no longer a member, 404 = group deleted; anything else is a plain error
  const fail = useCallback(
    (err: unknown) => {
      const f = describeError(err);
      setFailure(f);
      setPhaseBoth(f.status === 403 ? 'no-access' : f.notFound ? 'gone' : 'error');
    },
    [setPhaseBoth],
  );

  const loadInitial = useCallback(async () => {
    setPhaseBoth('loading');
    setFailure(null);
    try {
      const group = await getGroup(id);
      if (!mounted.current) return false;
      setGroupName(group.name);
      setGroupInfo(group);
      if (!group.isMember) {
        setFailure({ message: 'Join this group to read and send messages.', setup: false, notFound: false, status: 403 });
        setPhaseBoth('no-access');
        return false;
      }
      const page = await listMessages(id, { limit: PAGE });
      if (!mounted.current) return false;
      messagesRef.current = [];
      lastSeq.current = 0;
      stickToBottom.current = true;
      merge(page.messages);
      setHasEarlier(page.hasMore);
      setPhaseBoth('ready');
      return true;
    } catch (err) {
      if (mounted.current) fail(err);
      return false;
    }
  }, [id, merge, fail, setPhaseBoth]);

  // Fetches everything newer than lastSeq (several pages if needed)
  const pollOnce = useCallback(async () => {
    for (let i = 0; i < 10; i++) {
      const page = await listMessages(id, { after: lastSeq.current, limit: 50 });
      if (!mounted.current || phaseRef.current !== 'ready') return;
      merge(page.messages);
      if (!page.hasMore) return;
    }
  }, [id, merge]);

  // Opens the chat, then polls every ~2s. Runs only while this screen is focused; leaving the screen stops it.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = async () => {
        if (!alive || phaseRef.current !== 'ready') return; // stopped (lost access, group gone, error): no more polling
        if (!inFlight.current) {
          inFlight.current = true;
          try {
            await pollOnce();
            if (alive) setOffline(false);
          } catch (err) {
            if (alive) {
              const status = (err as { status?: number }).status;
              if (status === 0 || (status !== undefined && status >= 500 && status !== 503)) setOffline(true); // keep what we have, keep trying
              else fail(err); // 401/403/404/503: stop and explain
            }
          } finally {
            inFlight.current = false;
          }
        }
        if (alive && phaseRef.current === 'ready') timer = setTimeout(tick, POLL_MS);
      };
      (async () => {
        if (phaseRef.current !== 'ready') {
          const ok = await loadInitial();
          if (!ok || !alive) return;
        }
        timer = setTimeout(tick, POLL_MS);
      })();
      return () => {
        alive = false;
        if (timer) clearTimeout(timer);
      };
    }, [loadInitial, pollOnce, fail]),
  );

  async function loadEarlier() {
    const oldest = messagesRef.current[0]?.seq;
    if (!oldest || loadingEarlier) return;
    setLoadingEarlier(true);
    setEarlierError(false);
    try {
      const page = await listMessages(id, { before: oldest, limit: PAGE });
      if (!mounted.current) return;
      prepend.current = { h: contentH.current, y: scrollY.current }; // keep the reader's place when older messages appear above
      stickToBottom.current = false;
      merge(page.messages);
      setHasEarlier(page.hasMore);
    } catch (err) {
      const f = describeError(err);
      if (f.status === 403 || f.notFound) fail(err);
      else setEarlierError(true);
    } finally {
      if (mounted.current) setLoadingEarlier(false);
    }
  }

  async function deliver(p: Pending) {
    if (delivering.current.has(p.clientId)) return;
    delivering.current.add(p.clientId);
    setPending((list) => list.map((x) => (x.clientId === p.clientId ? { ...x, status: 'sending', error: undefined } : x)));
    try {
      const result = await sendMessage(id, p.body, p.clientId, p.confirmed);
      if (mounted.current) {
        stickToBottom.current = true;
        merge([result.message]);
        setPending((list) => list.filter((x) => x.clientId !== p.clientId));
      }
    } catch (err) {
      if (!mounted.current) return;
      // The server held the message back and saved nothing: not a failed send. Drop the bubble and ask before it goes out.
      if (isFlaggedLanguage(err)) {
        setPending((list) => list.filter((x) => x.clientId !== p.clientId));
        askAboutLanguage(p);
        return;
      }
      const f = describeError(err);
      // Network trouble means we can't know if it arrived, so keep it for a retry (same clientId, so no duplicate)
      setPending((list) => list.map((x) => (x.clientId === p.clientId ? { ...x, status: 'failed', error: f.status === 0 || f.status === undefined ? "Couldn't reach the server." : f.message } : x)));
      if (f.status === 403 || f.notFound) fail(err);
    } finally {
      delivering.current.delete(p.clientId);
    }
  }

  // "Edit message" puts the original text back in the box (in front of anything typed since); "Send anyway" sends that same
  // message (same clientId, so never twice) with the confirmation
  function askAboutLanguage(p: Pending) {
    setDialog({
      title: 'Before you send',
      message: FLAGGED_PROMPT,
      icon: 'chat-bubble-outline',
      confirmLabel: 'Send anyway',
      cancelLabel: 'Edit message',
      onConfirm: () => {
        const again: Pending = { ...p, confirmed: true, status: 'sending', error: undefined, createdAt: new Date().toISOString() };
        setPending((list) => [...list, again]);
        stickToBottom.current = true;
        deliver(again);
      },
      onCancel: () => {
        const typedSince = textRef.current.trim();
        setText(typedSince ? `${p.body}\n${textRef.current}` : p.body);
        setTimeout(() => inputRef.current?.focus(), 100);
      },
    });
  }

  function submit() {
    const body = textRef.current.trim();
    if (!body || phaseRef.current !== 'ready') return;
    const p: Pending = { clientId: newClientId(), body, status: 'sending', createdAt: new Date().toISOString() };
    setText(''); // safe to clear: the message now lives in the pending list and can be retried
    setPending((list) => [...list, p]);
    stickToBottom.current = true;
    deliver(p);
  }

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    scrollY.current = contentOffset.y;
    stickToBottom.current = contentSize.height - (contentOffset.y + layoutMeasurement.height) < 80;
  }

  function onContentSizeChange(_w: number, h: number) {
    if (prepend.current) {
      scroller.current?.scrollTo({ y: prepend.current.y + (h - prepend.current.h), animated: false });
      prepend.current = null;
    } else if (stickToBottom.current) {
      scroller.current?.scrollToEnd({ animated: false });
    }
    contentH.current = h;
  }

  const backToGroup = () => router.replace({ pathname: '/groups/[id]', params: { id } });
  const goBack = () => (router.canGoBack() ? router.back() : backToGroup());
  const canSend = phase === 'ready' && text.trim().length > 0;

  // Confirmed messages and my unconfirmed ones as one list, so runs, dividers and times line up like the DM screen
  const items: GroupBubbleItem[] = [
    ...messages.map((m) => ({
      key: String(m.seq),
      messageId: m.id,
      senderKey: m.mine ? 'me' : m.sender.id,
      mine: m.mine,
      name: m.sender.name,
      photoUrl: m.sender.photoUrl,
      body: m.body,
      createdAt: m.createdAt,
    })),
    ...pending.map((p) => ({
      key: p.clientId,
      senderKey: 'me',
      mine: true,
      name: '',
      photoUrl: null,
      body: p.body,
      createdAt: p.createdAt,
      state: p.status,
      error: p.error,
    })),
  ];
  // Long press on someone else's message: report it (components/safety/report-sheet.tsx)
  const reportItem = (item: GroupBubbleItem) => {
    if (item.mine || !item.messageId) return;
    setReport({ chatKind: 'group', chatId: id, messageId: item.messageId, senderName: item.name });
  };
  const retryPending = (clientId: string) => {
    const p = pending.find((x) => x.clientId === clientId);
    if (p) deliver(p);
  };
  const askDiscard = (clientId: string) =>
    setDialog({
      title: 'Discard message?',
      message: "This message wasn't sent. Remove it from the conversation?",
      icon: 'delete-outline',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep',
      destructive: true,
      onConfirm: () => setPending((l) => l.filter((x) => x.clientId !== clientId)),
    });
  const subtitle = groupInfo ? `${groupInfo.memberCount} ${groupInfo.memberCount === 1 ? 'member' : 'members'} • ${TYPE_META[groupInfo.type].label}` : 'Group chat';

  return (
    <View style={styles.screen}>
      {/* Header: tap the name to see the group */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={styles.headerRow}>
          <IconButton icon="arrow-back" label="Go back" onPress={goBack} size={24} style={styles.iconBtn} />
          <Pressable style={styles.titleBox} onPress={backToGroup} accessibilityRole="button" accessibilityHint="Opens the group details">
            <View style={styles.groupIcon}>
              <MaterialIcons name={groupInfo ? TYPE_META[groupInfo.type].icon : 'groups'} size={22} color={rally.white} />
            </View>
            <View style={styles.titleText}>
              <Text style={styles.title} numberOfLines={1}>
                {groupName}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            </View>
          </Pressable>
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'web' ? undefined : 'padding'}>
      {phase === 'loading' && (
        <View style={styles.center}>
          <ActivityIndicator color={rally.primaryContainer} />
          <Text style={styles.muted}>Loading messages…</Text>
        </View>
      )}

      {(phase === 'no-access' || phase === 'gone' || phase === 'error') && failure && (
        <View style={styles.center} accessibilityRole="alert">
          <MaterialIcons name={phase === 'no-access' ? 'lock-outline' : phase === 'gone' ? 'search-off' : failure.setup ? 'construction' : 'cloud-off'} size={36} color={rally.onSurfaceVariant} />
          <Text style={[styles.muted, { textAlign: 'center' }]}>
            {phase === 'no-access'
              ? `${failure.message} If you left this group, join again to keep chatting.`
              : phase === 'gone'
                ? "This group doesn't exist anymore."
                : failure.message}
          </Text>
          {phase === 'error' && !failure.setup && (
            <Pressable style={styles.primaryBtn} onPress={loadInitial} accessibilityRole="button">
              <Text style={styles.primaryBtnText}>Try again</Text>
            </Pressable>
          )}
          <Pressable style={phase === 'error' && !failure.setup ? styles.linkBtn : styles.primaryBtn} onPress={phase === 'gone' ? () => router.replace('/groups') : backToGroup} accessibilityRole="button">
            <Text style={phase === 'error' && !failure.setup ? styles.linkText : styles.primaryBtnText}>{phase === 'gone' ? 'Back to Groups' : 'Back to group'}</Text>
          </Pressable>
        </View>
      )}

      {phase === 'ready' && (
        <>
          {offline && (
            <View style={styles.offline} accessibilityRole="alert">
              <MaterialIcons name="cloud-off" size={16} color={rally.secondary} />
              <Text style={styles.offlineText}>Can&apos;t reach the server. Retrying…</Text>
            </View>
          )}
          <ScrollView
            ref={scroller}
            style={{ flex: 1 }}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            onScroll={onScroll}
            scrollEventThrottle={50}
            onContentSizeChange={onContentSizeChange}>
            {hasEarlier && (
              <Pressable style={styles.earlier} onPress={loadEarlier} disabled={loadingEarlier} accessibilityRole="button">
                {loadingEarlier ? <ActivityIndicator size="small" color={rally.primary} /> : <MaterialIcons name="history" size={16} color={rally.primary} />}
                <Text style={styles.earlierText}>{earlierError ? "Couldn't load. Tap to retry" : 'Load earlier messages'}</Text>
              </Pressable>
            )}

            {messages.length === 0 && pending.length === 0 && (
              <View style={styles.empty}>
                <MaterialIcons name="forum" size={36} color={rally.onSurfaceVariant} />
                <Text style={[styles.muted, { textAlign: 'center' }]}>No messages yet. Say hi to the group!</Text>
              </View>
            )}

            {items.map((item, i) => (
              <GroupBubble
                key={item.key}
                item={item}
                older={items[i - 1]}
                newer={items[i + 1]}
                onRetry={retryPending}
                onDiscard={askDiscard}
                onReport={reportItem}
              />
            ))}
          </ScrollView>

          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            <TextInput
              ref={inputRef}
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder="Message the group"
              placeholderTextColor={rally.onSurfaceVariant}
              multiline
              maxLength={MESSAGE_MAX}
              accessibilityLabel="Message"
              onKeyPress={(e) => {
                const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
                if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
                  (e as unknown as { preventDefault?: () => void }).preventDefault?.();
                  submit();
                }
              }}
            />
            <Pressable style={[styles.send, !canSend && styles.sendDisabled]} onPress={submit} disabled={!canSend} accessibilityRole="button" accessibilityLabel="Send message">
              <MaterialIcons name="send" size={20} color={rally.white} />
            </Pressable>
          </View>
          {text.length > MESSAGE_MAX - 100 && <Text style={styles.counter}>{text.length}/{MESSAGE_MAX}</Text>}
          {notice !== '' && (
            <Text style={styles.counter} accessibilityLiveRegion="polite">
              {notice}
            </Text>
          )}
        </>
      )}
        {report && (
          <ReportSheet
            {...report}
            onClose={(message) => {
              setReport(null);
              if (message) {
                setNotice(message);
                setTimeout(() => setNotice(''), 4000);
              }
            }}
          />
        )}
      </KeyboardAvoidingView>

      {dialog && (
        <Dialog
          {...dialog}
          onClose={(ok) => {
            setDialog(null);
            if (ok) dialog.onConfirm();
            else dialog.onCancel?.();
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surfaceContainerLowest },
  flex: { flex: 1 },
  header: {
    backgroundColor: rally.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: rally.surfaceContainerHigh,
    zIndex: 10,
  },
  headerRow: { height: 60, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8 },
  iconBtn: { width: 40, height: 40 },
  titleBox: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  groupIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: rally.primaryContainer },
  titleText: { flex: 1, minWidth: 0 },
  title: { ...type.headlineSm, color: rally.onSurface },
  subtitle: { ...type.labelMd, color: rally.onSurfaceVariant },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 28 },
  muted: { ...type.bodyMd, color: rally.onSurfaceVariant },
  primaryBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12, backgroundColor: rally.primaryContainer },
  primaryBtnText: { ...type.labelMd, color: rally.white },
  linkBtn: { paddingVertical: 6 },
  linkText: { ...type.labelMd, color: rally.primary },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: GUTTER, paddingVertical: 6, backgroundColor: rally.burntOrangeTint },
  offlineText: { ...type.labelMd, color: rally.secondary },
  list: { paddingVertical: 8, flexGrow: 1 }, // each bubble row carries its own side padding, like the DM list
  earlier: { marginTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: rally.surfaceContainer, marginBottom: 8 },
  earlierText: { ...type.labelMd, color: rally.primary },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 60 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: GUTTER,
    paddingTop: 8,
    backgroundColor: rally.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: rally.surfaceContainerHigh,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 11,
    borderRadius: 21,
    backgroundColor: rally.surfaceContainerLow,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: rally.onSurface,
  },
  send: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: rally.primaryContainer },
  sendDisabled: { opacity: 0.4 },
  counter: { ...type.labelSm, color: rally.onSurfaceVariant, textAlign: 'right', paddingHorizontal: GUTTER, paddingBottom: 4 },
});
