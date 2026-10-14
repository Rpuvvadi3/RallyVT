import { MaterialIcons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ac, at, elevation, MAX_WIDTH, SCREEN_PADDING } from '@/constants/auth-theme';
import type { LegalDoc } from '@/lib/auth/legal-content';

// Full-screen window that shows the Terms of Service or Privacy Policy
export function LegalModal({ doc, onClose }: { doc: LegalDoc | null; onClose: () => void }) {
  return (
    <Modal visible={!!doc} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">
            {doc?.title}
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={4}
            style={({ pressed }) => [styles.close, pressed && { backgroundColor: ac.surfaceContainerHigh }]}>
            <MaterialIcons name="close" size={20} color={ac.foreground} />
          </Pressable>
        </View>
        {doc && (
          <ScrollView contentContainerStyle={styles.scroll}>
            <View style={styles.column}>
              <Text style={styles.updated}>Last updated {doc.updated}</Text>
              <Text style={styles.body}>{doc.intro}</Text>
              {doc.sections.map((s) => (
                <View key={s.heading} style={{ marginTop: 20 }}>
                  <Text style={styles.heading}>{s.heading}</Text>
                  <Text style={styles.body}>{s.body}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: ac.surfaceBase },
  header: {
    height: 56,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: ac.surfaceBase,
    zIndex: 1,
    ...elevation.header,
  },
  title: { ...at.titleMd, color: ac.primary },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: ac.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { paddingHorizontal: SCREEN_PADDING, paddingTop: 16, paddingBottom: 32 },
  column: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
  updated: { ...at.labelSm, color: ac.foregroundMuted, textTransform: 'uppercase', marginBottom: 12 },
  heading: { ...at.titleSm, color: ac.foreground, marginBottom: 4 },
  body: { ...at.bodyMd, color: ac.foregroundMuted, lineHeight: 22 },
});
