import { MaterialIcons } from '@expo/vector-icons';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { rally, shadow, type } from '@/constants/event-theme';
import type { IconName } from '@/lib/events/format';

export type DialogOptions = {
  title: string;
  message: string;
  icon?: IconName;
  confirmLabel?: string;
  cancelLabel?: string; // omit for a single-button notice
  destructive?: boolean;
};

// Centered popup used for RSVP confirmations (works on web, unlike Alert.alert)
export function Dialog({
  title,
  message,
  icon,
  confirmLabel = 'OK',
  cancelLabel,
  destructive = false,
  onClose,
}: DialogOptions & { onClose: (ok: boolean) => void }) {
  return (
    <Modal transparent animationType="fade" onRequestClose={() => onClose(false)}>
      <Pressable style={styles.backdrop} onPress={() => onClose(false)} accessibilityLabel="Close">
        <Pressable style={styles.card} onPress={() => {}} accessibilityRole="alert">
          {icon && (
            <View style={[styles.icon, destructive && { backgroundColor: rally.burntOrangeTint }]}>
              <MaterialIcons name={icon} size={26} color={destructive ? rally.secondary : rally.primary} />
            </View>
          )}
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          <View style={styles.buttons}>
            {cancelLabel && (
              <Pressable style={[styles.btn, styles.secondaryBtn]} onPress={() => onClose(false)}>
                <Text style={[styles.btnText, { color: rally.onSurface }]}>{cancelLabel}</Text>
              </Pressable>
            )}
            <Pressable
              style={[styles.btn, { backgroundColor: destructive ? rally.secondary : rally.primaryContainer }]}
              onPress={() => onClose(true)}>
              <Text style={[styles.btnText, { color: rally.white }]}>{confirmLabel}</Text>
            </Pressable>
          </View>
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
    padding: 24,
    alignItems: 'center',
    gap: 8,
    ...shadow.lg,
  },
  icon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: rally.primaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: { ...type.headlineSm, color: rally.onSurface, textAlign: 'center' },
  message: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 12, alignSelf: 'stretch' },
  btn: { flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  secondaryBtn: { backgroundColor: rally.surfaceContainer },
  btnText: { ...type.titleMd },
});
