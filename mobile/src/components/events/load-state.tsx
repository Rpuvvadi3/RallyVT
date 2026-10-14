import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { rally, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';

// Reloads the events list quietly whenever this screen comes back into view
// (e.g. after creating an event or changing an RSVP on another screen)
export function useRefreshOnFocus() {
  const { requestRefresh } = useEvents();
  useFocusEffect(
    useCallback(() => {
      requestRefresh((n) => n + 1);
    }, [requestRefresh]),
  );
}

// Spinner while the events list first loads, or an error with a Retry button. Renders nothing once loaded.
export function LoadState() {
  const { status, loadError, refresh } = useEvents();
  if (status === 'ready') return null;
  if (status === 'loading') {
    return (
      <View style={styles.box}>
        <ActivityIndicator color={rally.primaryContainer} />
        <Text style={styles.text}>Loading rallies…</Text>
      </View>
    );
  }
  return (
    <View style={styles.box}>
      <MaterialIcons name="cloud-off" size={32} color={rally.onSurfaceVariant} />
      <Text style={styles.text}>{loadError ?? "Couldn't load events."}</Text>
      <Pressable style={styles.retry} onPress={() => refresh()} accessibilityRole="button">
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 48, paddingHorizontal: 24 },
  text: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  retry: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 10, backgroundColor: rally.primaryContainer },
  retryText: { ...type.labelMd, color: rally.white },
});
