import { MaterialIcons } from '@expo/vector-icons';
import { useState, useSyncExternalStore } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { CATEGORY_META, clock, dayLabel, type IconName } from '@/lib/events/format';
import type { RallyEvent } from '@/lib/events/types';

import { EventCover } from './event-cover';
import { Sheet } from './sheet';

// Share card for the web version. Phones use the system share sheet (Share.share in links.ts); a browser's own
// share popup looks nothing like it (or doesn't exist), so web shows this instead. Opened with showShareSheet().

let current: { event: RallyEvent; message: string } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showShareSheet(event: RallyEvent, message: string) {
  current = { event, message };
  emit();
}

function closeShareSheet() {
  current = null;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Mounted once (in EventsProvider); renders the sheet whenever showShareSheet() was called
export function ShareSheetHost() {
  const open = useSyncExternalStore(subscribe, () => current, () => null);
  if (!open) return null;
  return <ShareSheet key={open.event.id} event={open.event} message={open.message} />;
}

function ShareSheet({ event, message }: { event: RallyEvent; message: string }) {
  const [copied, setCopied] = useState(false);
  const meta = CATEGORY_META[event.category];
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const canMore = !!nav?.share;

  async function copy() {
    try {
      await nav?.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const options: { icon: IconName; label: string; color: string; onPress: () => void }[] = [
    { icon: 'sms', label: 'Messages', color: '#34C759', onPress: () => Linking.openURL(`sms:?&body=${encodeURIComponent(message)}`) },
    {
      icon: 'mail',
      label: 'Mail',
      color: '#1C7CF4',
      onPress: () => Linking.openURL(`mailto:?subject=${encodeURIComponent(`Join me at ${event.title}`)}&body=${encodeURIComponent(message)}`),
    },
    { icon: copied ? 'check' : 'content-copy', label: copied ? 'Copied!' : 'Copy', color: rally.inverseSurface, onPress: copy },
    ...(canMore
      ? [{ icon: 'more-horiz' as IconName, label: 'More', color: rally.onSurfaceVariant, onPress: () => nav?.share({ text: message }).catch(() => {}) }]
      : []),
  ];

  return (
    <Sheet visible title="Share Rally" onClose={closeShareSheet}>
      <View style={styles.body}>
        <View style={styles.preview}>
          <EventCover event={event} style={styles.thumb} iconSize={28} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.overline}>{meta.label}</Text>
            <Text style={styles.title} numberOfLines={2}>
              {event.title}
            </Text>
            <Text style={styles.muted} numberOfLines={1}>
              {dayLabel(event.startsAt)} • {clock(event.startsAt)} • {event.locationName}
            </Text>
          </View>
        </View>

        <View style={styles.message}>
          <Text style={styles.messageText}>{message}</Text>
        </View>

        <View style={styles.options}>
          {options.map((o) => (
            <Pressable key={o.label} style={styles.option} onPress={o.onPress} accessibilityRole="button" accessibilityLabel={o.label}>
              <View style={[styles.optionIcon, { backgroundColor: o.color }]}>
                <MaterialIcons name={o.icon} size={24} color={rally.white} />
              </View>
              <Text style={styles.optionLabel}>{o.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: GUTTER, paddingBottom: 8, gap: 12 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, backgroundColor: rally.surfaceContainerLowest, ...shadow.sm },
  thumb: { width: 56, height: 56, borderRadius: 10 },
  overline: { ...type.labelSm, color: rally.secondary, textTransform: 'uppercase' },
  title: { ...type.titleMd, color: rally.onSurface },
  muted: { ...type.labelSm, color: rally.onSurfaceVariant },
  message: { padding: 12, borderRadius: 12, backgroundColor: rally.surfaceContainer },
  messageText: { ...type.bodyMd, color: rally.onSurface },
  options: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 4 },
  option: { alignItems: 'center', gap: 6, width: 72 },
  optionIcon: { width: 52, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  optionLabel: { ...type.labelSm, color: rally.onSurface },
});
