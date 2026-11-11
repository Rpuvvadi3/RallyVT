import { MaterialIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { IconButton } from '@/components/events/icon-button';
import { fonts, rally, shadow, type } from '@/constants/event-theme';
import { timeAgo, timeLeft, type IconName } from '@/lib/events/format';
import type { AppNotification } from '@/lib/notifications/api';

// Icon and colors for each type. Anything not listed (e.g. a type a teammate just added) falls back to the bell.
const LOOK: Record<string, { icon: IconName; tint: string; color: string; tag?: string }> = {
  waitlist_offer: { icon: 'bolt', tint: rally.secondaryFixed, color: rally.onSecondaryFixed, tag: 'Spot Opened!' },
  waitlist_expired: { icon: 'timer-off', tint: rally.surfaceContainerHigh, color: rally.onSurfaceVariant, tag: 'Spot Expired' },
  waitlist_closed: { icon: 'hourglass-disabled', tint: rally.surfaceContainerHigh, color: rally.onSurfaceVariant, tag: 'Waitlist Closed' },
  event_updated: { icon: 'edit-location-alt', tint: rally.primaryFixed, color: rally.onPrimaryFixed, tag: 'Event Update' },
  event_cancelled: { icon: 'event-busy', tint: rally.errorContainer, color: rally.error, tag: 'Cancelled' },
  event_reminder: { icon: 'alarm', tint: rally.tertiaryFixed, color: rally.onTertiaryFixed, tag: 'Reminder' },
};
const FALLBACK = { icon: 'notifications' as IconName, tint: rally.surfaceContainerHigh, color: rally.onSurfaceVariant };

export function NotificationCard({
  item,
  now,
  onOpen,
  onDismiss,
  onClaim,
  onPass,
}: {
  item: AppNotification;
  now: number;
  onOpen: () => void;
  onDismiss: () => void;
  onClaim: () => void;
  onPass: () => void;
}) {
  const look = LOOK[item.type] ?? FALLBACK;
  const canClaim = item.offerExpiresAt != null && new Date(item.offerExpiresAt).getTime() > now;
  const claimed = item.data.claimed === true;
  const offerOver = item.type === 'waitlist_offer' && !canClaim && !claimed;
  const body = offerOver ? 'This reserved spot is no longer available.' : item.body;

  // The card itself isn't a button: the tappable part (opens the event) and the Dismiss / Pass / Claim buttons sit side by
  // side, because a button inside a button is invalid on web and confuses screen readers.
  return (
    <View style={[styles.card, !item.read && styles.unread]}>
      <View style={styles.top}>
        <Pressable
          onPress={onOpen}
          accessibilityRole="button"
          accessibilityLabel={`${item.read ? '' : 'Unread. '}${item.title}. ${body ?? ''}`}
          style={({ pressed }) => [styles.main, pressed && { opacity: 0.7 }]}>
          <View style={[styles.icon, { backgroundColor: claimed ? rally.tertiaryFixed : look.tint }]}>
            <MaterialIcons name={claimed ? 'check-circle' : look.icon} size={24} color={claimed ? rally.onTertiaryFixed : look.color} />
          </View>
          <View style={styles.text}>
            {(('tag' in look && look.tag) || canClaim) && (
              <View style={styles.tagRow}>
                {claimed ? (
                  <Text style={[styles.tag, { backgroundColor: rally.tertiaryFixed, color: rally.onTertiaryFixed }]}>Spot Claimed</Text>
                ) : (
                  'tag' in look && look.tag && !offerOver && (
                    <Text style={[styles.tag, { backgroundColor: look.tint, color: look.color }]}>{look.tag}</Text>
                  )
                )}
                {canClaim && item.offerExpiresAt && (
                  <View style={styles.timer}>
                    <MaterialIcons name="timer" size={13} color={rally.secondary} />
                    <Text style={styles.timerText}>{timeLeft(item.offerExpiresAt, now)} to claim</Text>
                  </View>
                )}
              </View>
            )}
            <Text style={styles.title}>{item.title}</Text>
            {body && <Text style={styles.body}>{body}</Text>}
          </View>
          <View style={styles.side}>
            <Text style={styles.muted}>{timeAgo(item.createdAt, now)}</Text>
            {!item.read && <View style={styles.dot} />}
          </View>
        </Pressable>
        {!canClaim && (
          <IconButton icon="close" label={`Dismiss ${item.title}`} onPress={onDismiss} size={16} color={rally.onSurfaceVariant} style={styles.dismiss} />
        )}
      </View>

      {canClaim && (
        <View style={styles.actions}>
          <Pressable style={styles.passBtn} onPress={onPass} accessibilityRole="button">
            <Text style={[styles.btnText, { color: rally.onSurfaceVariant }]}>Pass</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.claimBtn, pressed && { transform: [{ scale: 0.96 }] }]}
            onPress={onClaim}
            accessibilityRole="button">
            <MaterialIcons name="check" size={16} color={rally.white} />
            <Text style={[styles.btnText, { color: rally.white }]}>Claim Spot</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 12, gap: 10, borderRadius: 12, backgroundColor: rally.surfaceContainerLowest, ...shadow.sm },
  unread: { backgroundColor: rally.burntOrangeTint },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 2 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 2 },
  tag: { ...type.labelSm, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  timer: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  timerText: { ...type.labelSm, color: rally.secondary },
  title: { ...type.titleMd, color: rally.onSurface },
  body: { ...type.bodyMd, color: rally.onSurfaceVariant },
  muted: { ...type.labelSm, color: rally.onSurfaceVariant },
  side: { alignItems: 'flex-end', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: rally.primary },
  dismiss: { width: 24, height: 24 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  passBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: rally.surfaceContainerHigh },
  claimBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: rally.secondary, ...shadow.sm },
  btnText: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 16 },
});
