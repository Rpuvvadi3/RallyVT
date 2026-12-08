import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { rally, shadow, type } from '@/constants/event-theme';
import type { IconName } from '@/lib/events/format';
import { type ChatKind, REPORT_REASONS, reportMessage, type ReportReason } from '@/lib/safety/api';

export type ReportTarget = {
  chatKind: ChatKind;
  chatId: string; // the other person (dm), the event, or the group
  messageId: string;
  senderName: string;
};

type Props = ReportTarget & {
  // Another thing to offer for this message, e.g. the host's "Delete for everyone"
  extraAction?: { label: string; icon: IconName; onPress: () => void };
  onClose: (toast?: string) => void;
};

// Long-press menu for someone else's chat message: report it (picking a reason), plus an optional extra action.
// Uses a centered card like Dialog so it works the same on phones and web.
export function ReportSheet({ chatKind, chatId, messageId, senderName, extraAction, onClose }: Props) {
  const [sending, setSending] = useState<ReportReason | null>(null);
  const firstName = senderName.split(' ')[0] || 'this person';

  async function send(reason: ReportReason) {
    if (sending) return;
    setSending(reason);
    try {
      const reply = await reportMessage(chatKind, chatId, messageId, reason);
      onClose(reply.alreadyReported ? 'You already reported this message.' : 'Thanks. The Rally VT team will review it.');
    } catch (err: any) {
      onClose(err?.message ?? "Couldn't send the report. Try again.");
    }
  }

  return (
    <Modal transparent animationType="fade" onRequestClose={() => onClose()}>
      <Pressable style={styles.backdrop} onPress={() => onClose()} accessibilityLabel="Close">
        <Pressable style={styles.card} onPress={() => {}} accessibilityRole="menu">
          {extraAction && (
            <Pressable
              style={[styles.option, styles.extra]}
              onPress={extraAction.onPress}
              accessibilityRole="button">
              <MaterialIcons name={extraAction.icon} size={20} color={rally.secondary} />
              <Text style={[styles.optionText, { color: rally.secondary }]}>{extraAction.label}</Text>
            </Pressable>
          )}
          <View style={styles.heading}>
            <MaterialIcons name="flag" size={18} color={rally.onSurfaceVariant} />
            <Text style={styles.title}>Report {firstName}&apos;s message</Text>
          </View>
          <Text style={styles.message}>Reports are private. {firstName} won&apos;t be told who reported it.</Text>
          {REPORT_REASONS.map(({ reason, label }) => (
            <Pressable
              key={reason}
              style={({ pressed }) => [styles.option, pressed && styles.pressed]}
              onPress={() => send(reason)}
              disabled={sending !== null}
              accessibilityRole="button">
              <Text style={styles.optionText}>{label}</Text>
              {sending === reason && <ActivityIndicator size="small" color={rally.primaryContainer} />}
            </Pressable>
          ))}
          <Pressable style={styles.cancel} onPress={() => onClose()} accessibilityRole="button">
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(17,24,39,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: rally.surfaceContainerLowest,
    borderRadius: 20,
    padding: 20,
    gap: 8,
    ...shadow.lg,
  },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  title: { ...type.titleMd, color: rally.onSurface },
  message: { ...type.bodyMd, color: rally.onSurfaceVariant, marginBottom: 4 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainer,
  },
  extra: { justifyContent: 'flex-start', backgroundColor: rally.burntOrangeTint },
  pressed: { opacity: 0.7 },
  optionText: { ...type.bodyMd, color: rally.onSurface, flexShrink: 1 },
  cancel: { height: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  cancelText: { ...type.titleMd, color: rally.onSurfaceVariant },
});
