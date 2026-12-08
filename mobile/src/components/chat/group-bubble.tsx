import { MaterialIcons } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/events/avatar';
import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import { dayDivider, sameDay } from '@/lib/chat/format';
import { clock } from '@/lib/events/format';

const GROUP_GAP = 5 * 60 * 1000; // back-to-back messages within 5 minutes sit close together and share one time
const AVATAR = 30;

// One line of the group chat: a confirmed message from the server, or one of my own still being sent / failed
export type GroupBubbleItem = {
  key: string;
  messageId?: string; // the server's id (confirmed messages only), so someone else's message can be reported
  senderKey: string; // who sent it ('me' for all of my messages), so runs can be grouped
  mine: boolean;
  name: string;
  photoUrl: string | null;
  body: string;
  createdAt: string;
  state?: 'sending' | 'failed';
  error?: string;
};

// Whether b follows a closely enough (same sender, same day, within 5 minutes) to be in the same run
function sameRun(a: GroupBubbleItem | undefined, b: GroupBubbleItem | undefined) {
  if (!a || !b || a.senderKey !== b.senderKey || !sameDay(a.createdAt, b.createdAt)) return false;
  return Math.abs(new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) <= GROUP_GAP;
}

type GroupBubbleProps = {
  item: GroupBubbleItem;
  older: GroupBubbleItem | undefined; // the message just before this one in time
  newer: GroupBubbleItem | undefined; // the message just after this one in time
  onRetry: (key: string) => void;
  onDiscard: (key: string) => void;
  onReport?: (item: GroupBubbleItem) => void; // long press on someone else's message
};

// Styled like the direct-message bubbles (components/dms/dm-bubble.tsx): mine on the right in maroon, theirs on the left.
// Others' runs start with their photo and name; the time shows under the last message of each run.
export const GroupBubble = memo(function GroupBubble({ item, older, newer, onRetry, onDiscard, onReport }: GroupBubbleProps) {
  const newDay = !older || !sameDay(item.createdAt, older.createdAt);
  const startsRun = !sameRun(older, item);
  const endsRun = !sameRun(item, newer);
  const failed = item.state === 'failed';
  const sending = item.state === 'sending';
  const reportable = !item.mine && !!item.messageId && !!onReport;

  return (
    <View>
      {newDay && (
        <View style={styles.divider} accessibilityRole="header">
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>{dayDivider(item.createdAt)}</Text>
          <View style={styles.dividerLine} />
        </View>
      )}
      <View style={[styles.row, item.mine ? styles.rowMine : styles.rowTheirs, startsRun && !newDay && styles.runStart]}>
        {!item.mine && <View style={styles.gutter}>{startsRun && <Avatar name={item.name} photoUrl={item.photoUrl} size={AVATAR} />}</View>}
        <View style={[styles.col, item.mine && styles.colMine]}>
          {!item.mine && startsRun && (
            <Text style={styles.sender} numberOfLines={1}>
              {item.name}
            </Text>
          )}
          <Pressable
            onPress={failed ? () => onRetry(item.key) : undefined}
            onLongPress={failed ? () => onDiscard(item.key) : reportable ? () => onReport?.(item) : undefined}
            delayLongPress={350}
            disabled={!failed && !reportable}
            style={({ pressed }) => [
              styles.bubble,
              item.mine ? styles.bubbleMine : styles.bubbleTheirs,
              sending && styles.pending,
              failed && styles.bubbleFailed,
              pressed && { opacity: 0.8 },
            ]}
            accessibilityHint={failed ? 'Not sent. Tap to retry, or press and hold to discard.' : reportable ? 'Press and hold to report' : undefined}>
            <Text style={[styles.body, item.mine && !failed && { color: rally.white }]} selectable={!failed}>
              {item.body}
            </Text>
          </Pressable>
          {failed ? (
            <View style={styles.failedRow}>
              <MaterialIcons name="error-outline" size={13} color={rally.error} />
              <Text style={styles.failedText}>{item.error ? `${item.error} Tap to retry.` : 'Not sent. Tap to retry.'}</Text>
            </View>
          ) : (
            (endsRun || sending) && <Text style={styles.time}>{sending ? 'Sending…' : clock(item.createdAt)}</Text>
          )}
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: GUTTER, paddingTop: 18, paddingBottom: 6 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: rally.outlineVariant },
  dividerText: { ...type.labelSm, color: rally.onSurfaceVariant },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: GUTTER, paddingVertical: 2 },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },
  runStart: { marginTop: 10 },
  gutter: { width: AVATAR, alignSelf: 'flex-start' },
  col: { maxWidth: '78%', alignItems: 'flex-start' },
  colMine: { alignItems: 'flex-end' },
  sender: { ...type.labelSm, color: rally.secondary, marginLeft: 4, marginBottom: 2 },
  bubble: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18 },
  bubbleMine: { backgroundColor: rally.primaryContainer, borderBottomRightRadius: 6 },
  bubbleTheirs: { backgroundColor: rally.surfaceContainer, borderBottomLeftRadius: 6 },
  bubbleFailed: { backgroundColor: rally.errorContainer, borderWidth: 1, borderColor: rally.error },
  pending: { opacity: 0.6 },
  body: { ...type.bodyLg, color: rally.onSurface },
  time: { ...type.labelSm, fontFamily: fonts.semiBold, fontSize: 10, color: rally.onSurfaceVariant, marginTop: 3, marginHorizontal: 4 },
  failedRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3, maxWidth: '100%' },
  failedText: { ...type.labelSm, color: rally.error, flexShrink: 1 },
});
