import { MaterialIcons } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/events/avatar';
import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import { dayDivider, sameDay, startsGroup } from '@/lib/chat/format';
import type { ChatMessage } from '@/lib/chat/types';
import { clock } from '@/lib/events/format';

const AVATAR = 36;

type MessageRowProps = {
  message: ChatMessage;
  older: ChatMessage | undefined; // the message just before this one in time
  hostId: string | null;
  onLongPress: (message: ChatMessage) => void;
  onPressFailed: (message: ChatMessage) => void;
};

// One line of the chat, Discord-style: a header (photo, name, time) when a new person starts talking,
// then their following messages stacked underneath. Rally VT updates are centered pills.
export const MessageRow = memo(function MessageRow({ message, older, hostId, onLongPress, onPressFailed }: MessageRowProps) {
  const newDay = !older || !sameDay(message.createdAt, older.createdAt);
  const header = startsGroup(message, older);

  return (
    <View>
      {newDay && (
        <View style={styles.divider} accessibilityRole="header">
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>{dayDivider(message.createdAt)}</Text>
          <View style={styles.dividerLine} />
        </View>
      )}
      {message.kind === 'system' ? (
        <View style={styles.system}>
          <MaterialIcons name="campaign" size={14} color={rally.secondary} />
          <Text style={styles.systemText}>{message.body}</Text>
          <Text style={styles.systemTime}>{clock(message.createdAt)}</Text>
        </View>
      ) : (
        <UserMessage message={message} header={header} hostId={hostId} onLongPress={onLongPress} onPressFailed={onPressFailed} />
      )}
    </View>
  );
});

function UserMessage({
  message,
  header,
  hostId,
  onLongPress,
  onPressFailed,
}: {
  message: ChatMessage;
  header: boolean;
  hostId: string | null;
  onLongPress: (message: ChatMessage) => void;
  onPressFailed: (message: ChatMessage) => void;
}) {
  const sender = message.sender;
  const name = sender?.fullName ?? 'Former member';
  return (
    <Pressable
      onLongPress={message.deleted || message.pending ? undefined : () => onLongPress(message)}
      onPress={message.failed ? () => onPressFailed(message) : undefined}
      delayLongPress={350}
      style={({ pressed }) => [styles.row, header && styles.rowHeader, pressed && !message.deleted && styles.pressed]}
      accessibilityHint={message.failed ? 'Not sent. Tap for options.' : undefined}>
      <View style={styles.gutter}>
        {header && <Avatar name={name} photoUrl={sender?.photoUrl} size={AVATAR} />}
      </View>
      <View style={styles.content}>
        {header && (
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            {sender && sender.id === hostId && (
              <View style={styles.hostTag}>
                <Text style={styles.hostTagText}>HOST</Text>
              </View>
            )}
            <Text style={styles.time}>{clock(message.createdAt)}</Text>
          </View>
        )}
        {message.deleted ? (
          <Text style={styles.deleted}>Message deleted</Text>
        ) : (
          <Text style={[styles.body, message.pending && styles.pending]} selectable={!message.failed}>
            {message.body}
          </Text>
        )}
        {message.failed && (
          <View style={styles.failedRow}>
            <MaterialIcons name="error-outline" size={13} color={rally.error} />
            <Text style={styles.failedText}>Not sent. Tap to retry.</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: GUTTER, paddingTop: 18, paddingBottom: 6 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: rally.outlineVariant },
  dividerText: { ...type.labelSm, color: rally.onSurfaceVariant },
  system: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    maxWidth: '88%',
    marginVertical: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: rally.burntOrangeTint,
  },
  systemText: { ...type.labelMd, color: rally.onSecondaryFixed, flexShrink: 1 },
  systemTime: { ...type.labelSm, fontSize: 10, color: rally.onSurfaceVariant },
  row: { flexDirection: 'row', paddingHorizontal: GUTTER, paddingVertical: 1 },
  rowHeader: { marginTop: 10 },
  pressed: { backgroundColor: rally.surfaceContainerLow },
  gutter: { width: AVATAR + 10 },
  content: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 1 },
  name: { ...type.titleMd, fontFamily: fonts.bold, color: rally.onSurface, flexShrink: 1 },
  hostTag: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, backgroundColor: rally.primaryContainer },
  hostTagText: { ...type.labelSm, fontSize: 9, color: rally.white },
  time: { ...type.labelSm, fontFamily: fonts.semiBold, color: rally.onSurfaceVariant },
  body: { ...type.bodyLg, color: rally.onSurface },
  pending: { opacity: 0.5 },
  deleted: { ...type.bodyMd, fontStyle: 'italic', color: rally.onSurfaceVariant },
  failedRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  failedText: { ...type.labelSm, color: rally.error },
});
