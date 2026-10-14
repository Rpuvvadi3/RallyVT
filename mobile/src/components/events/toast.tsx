import { MaterialIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { rally, shadow, type } from '@/constants/event-theme';

// Dark pill that fades in above the bottom bar (shown by EventsProvider.showToast)
export function Toast({ message }: { message: string }) {
  const insets = useSafeAreaInsets();
  const [anim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const nativeDriver = Platform.OS !== 'web';
    Animated.sequence([
      Animated.timing(anim, { toValue: 1, duration: 220, useNativeDriver: nativeDriver }),
      Animated.delay(2000),
      Animated.timing(anim, { toValue: 0, duration: 260, useNativeDriver: nativeDriver }),
    ]).start();
  }, [anim]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.toast,
        {
          bottom: insets.bottom + 96,
          opacity: anim,
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
        },
      ]}>
      <MaterialIcons name="check-circle" size={18} color={rally.liveEmerald} />
      <Text style={styles.text}>{message}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '90%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: rally.inverseSurface,
    ...shadow.lg,
  },
  text: { ...type.labelMd, color: rally.inverseOnSurface, flexShrink: 1 },
});
