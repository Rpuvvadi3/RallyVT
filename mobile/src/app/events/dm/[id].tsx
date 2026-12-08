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

import { DmBubble } from '@/components/dms/dm-bubble';
import { Avatar } from '@/components/events/avatar';
import { Dialog, type DialogOptions } from '@/components/events/dialog';
import { ReportSheet, type ReportTarget } from '@/components/safety/report-sheet';
import { IconButton } from '@/components/events/icon-button';
import { openPerson } from '@/components/friends/person-row';
import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import type { DirectMessage } from '@/lib/dms/types';
import { useDm } from '@/lib/dms/use-dm';
import { useEvents } from '@/lib/events/events-store';
import { goBack } from '@/lib/navigation';

const MAX_LENGTH = 2000;

// A private conversation with one friend. Read-only if you're no longer friends.
export default function DirectMessageScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { showToast } = useEvents();
  const dm = useDm(id);
  const { info, messages, status, error, hasMore, loadingOlder, myId } = dm;
  const [draft, setDraft] = useState('');
  const [dialog, setDialog] = useState<(DialogOptions & { onConfirm: () => void }) | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const person = info?.person;
  const firstName = person?.fullName.split(' ')[0] ?? 'them';

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    dm.send(text).then((err) => err && showToast(err));
  };

  const onLongPress = useCallback(
    (message: DirectMessage) => {
      if (message.failed) {
        setDialog({
          title: 'Discard message?',
          message: "This message wasn't sent. Remove it from the conversation?",
          icon: 'delete-outline',
          confirmLabel: 'Discard',
          cancelLabel: 'Keep',
          destructive: true,
          onConfirm: () => dm.discard(message),
        });
        return;
      }
      // Their message: report it
      if (message.senderId !== myId) {
        setReport({ chatKind: 'dm', chatId: id, messageId: message.id, senderName: person?.fullName ?? '' });
        return;
      }
      setDialog({
        title: 'Delete message?',
        message: 'It will show as "Message deleted" for both of you.',
        icon: 'delete-outline',
        confirmLabel: 'Delete',
        cancelLabel: 'Cancel',
        destructive: true,
        onConfirm: () => dm.remove(message).then((err) => err && showToast(err)),
      });
    },
    [dm, id, myId, person?.fullName, showToast],
  );

  const onPressFailed = useCallback(
    (message: DirectMessage) => {
      dm.retry(message).then((err) => err && showToast(err));
    },
    [dm, showToast],
  );

  return (
    <View style={styles.screen}>
      {/* Header: tap the name to see their profile */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={styles.headerRow}>
          <IconButton
            icon="arrow-back"
            label="Go back"
            onPress={() => goBack('/events/messages')}
            size={24}
            style={styles.iconBtn}
          />
          <Pressable
            style={styles.titleBox}
            onPress={() => openPerson(id)}
            disabled={!person}
            accessibilityRole="button"
            accessibilityHint="Opens their profile">
            {person && <Avatar name={person.fullName} photoUrl={person.photoUrl} size={36} />}
            <View style={styles.titleText}>
              <Text style={styles.title} numberOfLines={1}>
                {person?.fullName ?? 'Direct message'}
              </Text>
              {person && (
                <Text style={styles.subtitle} numberOfLines={1}>
                  {info?.canPost ? [person.year, person.major].filter(Boolean).join(' • ') || 'Friend' : 'Read-only'}
                </Text>
              )}
            </View>
          </Pressable>
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'web' ? undefined : 'padding'}>
        {status === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator color={rally.primaryContainer} />
          </View>
        ) : status === 'error' ? (
          <View style={styles.center}>
            <MaterialIcons name={error?.code === 403 ? 'lock-outline' : 'cloud-off'} size={34} color={rally.onSurfaceVariant} />
            <Text style={styles.emptyText}>{error?.text ?? "Couldn't load this conversation."}</Text>
            <Pressable
              style={styles.retry}
              onPress={error?.code === 403 ? () => router.replace({ pathname: '/events/person/[id]', params: { id } }) : dm.reload}
              accessibilityRole="button">
              <Text style={styles.retryText}>{error?.code === 403 ? 'View profile' : 'Try again'}</Text>
            </Pressable>
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.center}>
            {person && <Avatar name={person.fullName} photoUrl={person.photoUrl} size={72} />}
            <Text style={styles.emptyTitle}>{person?.fullName}</Text>
            <Text style={styles.emptyText}>
              {info?.canPost ? `This is the start of your conversation with ${firstName}. Say hi!` : 'No messages.'}
            </Text>
          </View>
        ) : (
          <FlatList
            inverted
            data={messages}
            keyExtractor={(m) => m.id}
            renderItem={({ item, index }) => (
              <DmBubble
                message={item}
                older={messages[index + 1]}
                newer={messages[index - 1]}
                mine={item.senderId === myId}
                onLongPress={onLongPress}
                onPressFailed={onPressFailed}
              />
            )}
            onEndReached={hasMore ? dm.loadOlder : undefined}
            onEndReachedThreshold={0.3}
            ListFooterComponent={
              loadingOlder ? <ActivityIndicator style={{ marginVertical: 16 }} color={rally.primaryContainer} /> : null
            }
            contentContainerStyle={{ paddingVertical: 8 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
          />
        )}

        {/* Composer, or the read-only bar once you're no longer friends */}
        {status === 'ready' &&
          info &&
          (info.canPost ? (
            <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
              <TextInput
                style={styles.input}
                value={draft}
                onChangeText={setDraft}
                placeholder={`Message ${firstName}`}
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
              {/* Same wording for unfriended and blocked, so it doesn't reveal who blocked whom */}
              <Text style={styles.closedText}>You can only message friends you haven&apos;t blocked. This conversation is read-only.</Text>
            </View>
          ))}
      </KeyboardAvoidingView>

      {report && (
        <ReportSheet
          {...report}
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
  titleText: { flex: 1, minWidth: 0 },
  title: { ...type.headlineSm, color: rally.onSurface },
  subtitle: { ...type.labelMd, color: rally.onSurfaceVariant },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  emptyTitle: { ...type.headlineSm, color: rally.onSurface, textAlign: 'center' },
  emptyText: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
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
  closedText: { ...type.labelMd, color: rally.onSurfaceVariant, flexShrink: 1 },
});
