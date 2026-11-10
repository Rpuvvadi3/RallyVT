import { MaterialIcons } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import { dayDivider, sameDay } from '@/lib/chat/format';
import type { DirectMessage } from '@/lib/dms/types';
import { clock } from '@/lib/events/format';

const GROUP_GAP = 5 * 60 * 1000; // back-to-back messages within 5 minutes sit close together and share one time

// Whether b follows a closely enough (same sender, same day, within 5 minutes) to be in the same group
function sameGroup(a: DirectMessage | undefined, b: DirectMessage | undefined) {
  if (!a || !b || a.senderId !== b.senderId || !sameDay(a.createdAt, b.createdAt)) return false;
  return Math.abs(new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) <= GROUP_GAP;
}

type DmBubbleProps = {
  message: DirectMessage;
  older: DirectMessage | undefined; // the message just before this one in time
  newer: DirectMessage | undefined; // the message just after this one in time
  mine: boolean;
  onLongPress: (message: DirectMessage) => void;
  onPressFailed: (message: DirectMessage) => void;
};

// One message in a direct conversation: yours on the right in maroon, theirs on the left.
// The time shows under the last message of each run.
export const DmBubble = memo(function DmBubble({ message, older, newer, mine, onLongPress, onPressFailed }: DmBubbleProps) {
  const newDay = !older || !sameDay(message.createdAt, older.createdAt);
  const startsRun = !sameGroup(older, message);
  const endsRun = !sameGroup(message, newer);

  return (
    <View>
      {newDay && (
        <View style={styles.divider} accessibilityRole="header">
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>{dayDivider(message.createdAt)}</Text>
          <View style={styles.dividerLine} />
        </View>
      )}
      <View style={[styles.row, mine ? styles.rowMine : styles.rowTheirs, startsRun && !newDay && styles.runStart]}>
        <Pressable
          onLongPress={message.deleted || message.pending ? undefined : () => onLongPress(message)}
          onPress={message.failed ? () => onPressFailed(message) : undefined}
          delayLongPress={350}
          style={({ pressed }) => [
            styles.bubble,
            mine ? styles.bubbleMine : styles.bubbleTheirs,
            message.deleted && styles.bubbleDeleted,
            message.pending && styles.pending,
            pressed && !message.deleted && { opacity: 0.8 },
          ]}
          accessibilityHint={message.failed ? 'Not sent. Tap to retry.' : undefined}>
          {message.deleted ? (
            <Text style={styles.deleted}>Message deleted</Text>
          ) : (
            <Text style={[styles.body, mine && { color: rally.white }]} selectable={!message.failed}>
              {message.body}
            </Text>
          )}
        </Pressable>
        {message.failed ? (
          <View style={styles.failedRow}>
            <MaterialIcons name="error-outline" size={13} color={rally.error} />
            <Text style={styles.failedText}>Not sent. Tap to retry.</Text>
          </View>
        ) : (
          (endsRun || message.pending) && (
            <Text style={styles.time}>{message.pending ? 'Sending…' : clock(message.createdAt)}</Text>
          )
        )}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: GUTTER, paddingTop: 18, paddingBottom: 6 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: rally.outlineVariant },
  dividerText: { ...type.labelSm, color: rally.onSurfaceVariant },
  row: { paddingHorizontal: GUTTER, paddingVertical: 2 },
  rowMine: { alignItems: 'flex-end' },
  rowTheirs: { alignItems: 'flex-start' },
  runStart: { marginTop: 10 },
  bubble: { maxWidth: '78%', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18 },
  bubbleMine: { backgroundColor: rally.primaryContainer, borderBottomRightRadius: 6 },
  bubbleTheirs: { backgroundColor: rally.surfaceContainer, borderBottomLeftRadius: 6 },
  bubbleDeleted: { backgroundColor: 'transparent', borderWidth: 1, borderColor: rally.outlineVariant },
  pending: { opacity: 0.6 },
  body: { ...type.bodyLg, color: rally.onSurface },
  deleted: { ...type.bodyMd, fontStyle: 'italic', color: rally.onSurfaceVariant },
  time: { ...type.labelSm, fontFamily: fonts.semiBold, fontSize: 10, color: rally.onSurfaceVariant, marginTop: 3, marginHorizontal: 4 },
  failedRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  failedText: { ...type.labelSm, color: rally.error },
});
