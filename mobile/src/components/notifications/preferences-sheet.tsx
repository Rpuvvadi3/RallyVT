import { MaterialIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, View } from 'react-native';

import { Sheet } from '@/components/events/sheet';
import { GUTTER, rally, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import type { IconName } from '@/lib/events/format';
import { fetchMuted, saveMuted, type NotificationSetting } from '@/lib/notifications/api';

const OPTIONS: { key: NotificationSetting; icon: IconName; title: string; detail: string }[] = [
  { key: 'event_updates', icon: 'edit-location-alt', title: 'Event Updates', detail: 'When a host changes a rally you signed up for' },
  { key: 'reminders', icon: 'alarm', title: 'Event Reminders', detail: "An hour before a rally you're going to or hosting" },
];

// On web, Switch takes the "on" knob color from a separate prop (default teal) that React Native's types don't list
const WEB_ON_THUMB = Platform.OS === 'web' ? { activeThumbColor: rally.white } : {};

// Each switch saves as soon as it's flipped, and flips back if the save fails
export function PreferencesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { showToast } = useEvents();
  const [muted, setMuted] = useState<NotificationSetting[] | null>(null);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    fetchMuted()
      .then((list) => {
        if (active) setMuted(list);
      })
      .catch(() => {
        if (!active) return;
        showToast("Couldn't load your preferences.");
        onClose();
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  async function toggle(key: NotificationSetting, on: boolean) {
    if (!muted) return;
    const before = muted;
    const next = on ? muted.filter((setting) => setting !== key) : [...muted, key];
    setMuted(next);
    try {
      await saveMuted(next);
    } catch {
      setMuted(before);
      showToast("Couldn't save that. Please try again.");
    }
  }

  return (
    <Sheet visible={visible} title="Notification Preferences" onClose={onClose}>
      <View style={styles.list}>
        {OPTIONS.map((option) => (
          <View key={option.key} style={styles.row}>
            <MaterialIcons name={option.icon} size={22} color={rally.primary} />
            <View style={styles.text}>
              <Text style={styles.title}>{option.title}</Text>
              <Text style={styles.detail}>{option.detail}</Text>
            </View>
            <Switch
              accessibilityLabel={option.title}
              disabled={!muted}
              value={muted ? !muted.includes(option.key) : true}
              onValueChange={(on) => toggle(option.key, on)}
              trackColor={{ true: rally.primaryContainer, false: rally.surfaceDim }}
              thumbColor={rally.white}
              {...WEB_ON_THUMB}
            />
          </View>
        ))}
        <View style={styles.note}>
          <MaterialIcons name="info-outline" size={16} color={rally.onSurfaceVariant} />
          <Text style={[styles.detail, { flex: 1 }]}>
            You will always get notified for open waitlist spots (an open spot only lasts 15 minutes) and cancelled rallies.
          </Text>
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: GUTTER, paddingBottom: 8, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, backgroundColor: rally.surfaceContainerLowest },
  text: { flex: 1, minWidth: 0 },
  title: { ...type.titleMd, color: rally.onSurface },
  detail: { ...type.bodyMd, fontSize: 13, color: rally.onSurfaceVariant },
  note: { flexDirection: 'row', gap: 8, padding: 4 },
});
