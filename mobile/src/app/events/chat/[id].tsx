import { MaterialIcons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MessageRow } from '@/components/chat/message-row';
import { Dialog, type DialogOptions } from '@/components/events/dialog';
import { ReportSheet, type ReportTarget } from '@/components/safety/report-sheet';
import { IconButton } from '@/components/events/icon-button';
import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import type { ChatMessage } from '@/lib/chat/types';
import { useEventChat } from '@/lib/chat/use-event-chat';
import { useEvents } from '@/lib/events/events-store';

const MAX_LENGTH = 2000;

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/events/messages');
}

function openDetails(id: string) {
  router.push({ pathname: '/events/[id]', params: { id } });
}

// One event's group chat: everyone going plus the host. Read-only once the event ends or is cancelled.
export default function EventChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { showToast } = useEvents();
  const chat = useEventChat(id);
  const { info, messages, status, error, hasMore, loadingOlder, me } = chat;
  const [draft, setDraft] = useState('');
  const [dialog, setDialog] = useState<(DialogOptions & { onConfirm: () => void }) | null>(null);
  const [report, setReport] = useState<(ReportTarget & { canRemove: boolean; message: ChatMessage }) | null>(null);

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    chat.send(text).then((err) => err && showToast(err));
  };

  const onLongPress = useCallback(
    (message: ChatMessage) => {
      if (message.failed) {
        setDialog({
          title: 'Discard message?',
          message: "This message wasn't sent. Remove it from the chat?",
          icon: 'delete-outline',
          confirmLabel: 'Discard',
          cancelLabel: 'Keep',
          destructive: true,
          onConfirm: () => chat.discard(message),
        });
        return;
      }
      const mine = message.sender?.id === me?.id;
      // Someone else's message: report it (the host can also remove it from there)
      if (!mine && message.sender) {
        setReport({
          chatKind: 'event',
          chatId: id,
          messageId: message.id,
          senderName: message.sender.fullName,
          canRemove: !!info?.isHost,
          message,
        });
        return;
      }
      if (!mine && !info?.isHost) return;
      setDialog({
        title: 'Delete message?',
        message: mine
          ? 'It will show as "Message deleted" for everyone.'
          : `Remove ${message.sender?.fullName.split(' ')[0] ?? 'this'}'s message for everyone? As the host you can remove any message.`,
        icon: 'delete-outline',
        confirmLabel: 'Delete',
        cancelLabel: 'Cancel',
        destructive: true,
        onConfirm: () => chat.remove(message).then((err) => err && showToast(err)),
      });
    },
    [chat, id, me?.id, info?.isHost, showToast],
  );

  const onPressFailed = useCallback(
    (message: ChatMessage) => {
      chat.retry(message).then((err) => err && showToast(err));
    },
    [chat, showToast],
  );

  const subtitle = !info
    ? 'Event chat'
    : info.closedReason
      ? 'Chat closed • Read-only'
      : `${info.memberCount} ${info.memberCount === 1 ? 'member' : 'members'} • Event chat`;

  return (
    <View style={styles.screen}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={styles.headerRow}>
          <IconButton icon="arrow-back" label="Go back" onPress={goBack} size={24} style={styles.iconBtn} />
          <View style={[styles.hash, info?.closedReason && { backgroundColor: rally.surfaceContainer }]}>
            <MaterialIcons
              name={info?.closedReason ? 'lock' : 'tag'}
              size={18}
              color={info?.closedReason ? rally.onSurfaceVariant : rally.primary}
            />
          </View>
          <Pressable style={styles.titleBox} onPress={() => openDetails(id)} accessibilityRole="button" accessibilityHint="Opens the event details">
            <Text style={styles.title} numberOfLines={1}>
              {info?.title ?? 'Event Chat'}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          </Pressable>
          <IconButton icon="info-outline" label="Event details" onPress={() => openDetails(id)} style={styles.iconBtn} />
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'web' ? undefined : 'padding'}>
        {status === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator color={rally.primaryContainer} />
          </View>
        ) : status === 'error' ? (
          <ErrorState text={error?.text ?? "Couldn't load this chat."} notMember={error?.code === 403} id={id} onRetry={chat.reload} />
        ) : messages.length === 0 ? (
          <View style={styles.center}>
            <View style={styles.emptyIcon}>
              <MaterialIcons name="forum" size={30} color={rally.primary} />
            </View>
            <Text style={styles.emptyTitle}>Welcome to #{info?.title}</Text>
            <Text style={styles.emptyText}>
              {info?.canPost
                ? 'This is the start of the chat. Say hi and coordinate with everyone going!'
                : 'Nobody said anything in this chat.'}
            </Text>
          </View>
        ) : (
          <FlatList
            inverted
            data={messages}
            keyExtractor={(m) => m.id}
            renderItem={({ item, index }) => (
              <MessageRow
                message={item}
                older={messages[index + 1]}
                hostId={info?.hostId ?? null}
                onLongPress={onLongPress}
                onPressFailed={onPressFailed}
              />
            )}
            onEndReached={hasMore ? chat.loadOlder : undefined}
            onEndReachedThreshold={0.3}
            ListFooterComponent={
              loadingOlder ? (
                <ActivityIndicator style={{ marginVertical: 16 }} color={rally.primaryContainer} />
              ) : !hasMore ? (
                <Text style={styles.startText}>This is the start of #{info?.title}</Text>
              ) : null
            }
            contentContainerStyle={{ paddingVertical: 8 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
          />
        )}

        {/* Composer, or the read-only bar once the chat has closed */}
        {status === 'ready' && info && (
          info.canPost ? (
            <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
              <TextInput
                style={styles.input}
                value={draft}
                onChangeText={setDraft}
                placeholder={`Message #${info.title}`}
                placeholderTextColor={rally.onSurfaceVariant}
                multiline
                maxLength={MAX_LENGTH}
                accessibilityLabel="Message"
                submitBehavior={Platform.OS === 'web' ? 'submit' : 'newline'}
                onSubmitEditing={Platform.OS === 'web' ? send : undefined}
              />
              <Pressable
                onPress={send}
                disabled={!draft.trim()}
                style={[styles.sendBtn, !draft.trim() && styles.sendBtnDisabled]}
                accessibilityRole="button"
                accessibilityLabel="Send">
                <MaterialIcons name="send" size={20} color={rally.white} />
              </Pressable>
            </View>
          ) : (
            <View style={[styles.closedBar, { paddingBottom: Math.max(insets.bottom, 12) }]} accessibilityRole="text">
              <MaterialIcons name="lock" size={16} color={rally.onSurfaceVariant} />
              <Text style={styles.closedText}>
                {info.closedReason === 'cancelled'
                  ? 'This rally was cancelled. The chat is read-only.'
                  : 'This rally has ended. The chat is read-only.'}
              </Text>
            </View>
          )
        )}
      </KeyboardAvoidingView>

      {report && (
        <ReportSheet
          {...report}
          extraAction={
            report.canRemove
              ? {
                  label: 'Delete for everyone',
                  icon: 'delete-outline',
                  onPress: () => {
                    const target = report.message;
                    setReport(null);
                    chat.remove(target).then((err) => err && showToast(err));
                  },
                }
              : undefined
          }
          onClose={(toast) => {
            setReport(null);
            if (toast) showToast(toast);
          }}
        />
      )}
      {dialog && (
        <Dialog
          {...dialog}
          onClose={(ok) => {
            setDialog(null);
            if (ok) dialog.onConfirm();
          }}
        />
      )}
    </View>
  );
}

function ErrorState({ text, notMember, id, onRetry }: { text: string; notMember: boolean; id: string; onRetry: () => void }) {
  return (
    <View style={styles.center}>
      <MaterialIcons name={notMember ? 'lock-outline' : 'cloud-off'} size={34} color={rally.onSurfaceVariant} />
      <Text style={styles.emptyText}>{text}</Text>
      <Pressable
        style={styles.retry}
        onPress={notMember ? () => openDetails(id) : onRetry}
        accessibilityRole="button">
        <Text style={styles.retryText}>{notMember ? 'View rally' : 'Try again'}</Text>
      </Pressable>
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
  hash: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.primaryFixed,
  },
  titleBox: { flex: 1, minWidth: 0 },
  title: { ...type.headlineSm, color: rally.onSurface },
  subtitle: { ...type.labelMd, color: rally.onSurfaceVariant },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.primaryFixed,
  },
  emptyTitle: { ...type.headlineSm, color: rally.onSurface, textAlign: 'center' },
  emptyText: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  startText: { ...type.labelMd, color: rally.onSurfaceVariant, textAlign: 'center', marginVertical: 16 },
  retry: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 10, backgroundColor: rally.primaryContainer },
  retryText: { ...type.labelMd, color: rally.white },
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
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.primaryContainer,
  },
  sendBtnDisabled: { backgroundColor: rally.surfaceDim },
  closedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 12,
    paddingHorizontal: GUTTER,
    backgroundColor: rally.surfaceContainer,
  },
  closedText: { ...type.labelMd, color: rally.onSurfaceVariant },
});
