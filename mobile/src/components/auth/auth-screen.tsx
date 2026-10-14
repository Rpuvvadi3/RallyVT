import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ac, at, elevation, MAX_WIDTH, SCREEN_PADDING } from '@/constants/auth-theme';

// Screen frame for the auth flow: optional header, scrolling body, footer pinned to the bottom
export function AuthScreen({
  title,
  children,
  footer,
}: {
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {title && <AuthHeader title={title} />}
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.column}>
            <View>{children}</View>
            {footer && <View style={styles.footer}>{footer}</View>}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// Back button, centered title, and the account avatar on the right
function AuthHeader({ title }: { title: string }) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        hitSlop={4}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/auth'))}
        style={({ pressed }) => [styles.back, pressed && { backgroundColor: ac.surfaceSubtle }]}>
        <MaterialIcons name="arrow-back" size={22} color={ac.foreground} />
      </Pressable>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.avatar}>
        <MaterialIcons name="person" size={18} color={ac.onPrimary} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: ac.surfaceBase },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: SCREEN_PADDING, paddingTop: 8, paddingBottom: 24 },
  column: { flex: 1, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', justifyContent: 'space-between' },
  footer: { paddingTop: 24 },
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
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  title: { ...at.titleMd, color: ac.primary },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: ac.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
});
