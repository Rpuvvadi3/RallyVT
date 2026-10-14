import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { resolveImageUrl } from '@/lib/api';
import { CATEGORY_META } from '@/lib/events/format';
import type { RallyEvent } from '@/lib/events/types';

// Event cover photo, or a category-colored gradient with an icon when there is no photo
export function EventCover({
  event,
  style,
  iconSize = 56,
  children,
}: {
  event: RallyEvent;
  style?: StyleProp<ViewStyle>;
  iconSize?: number;
  children?: React.ReactNode;
}) {
  const meta = CATEGORY_META[event.category];
  return (
    <View style={[styles.box, style]}>
      {event.coverImageUrl ? (
        <Image source={{ uri: resolveImageUrl(event.coverImageUrl)! }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
      ) : (
        <LinearGradient colors={[meta.color, meta.tint]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, styles.center]}>
          <MaterialIcons name={meta.icon} size={iconSize} color="rgba(255,255,255,0.55)" />
        </LinearGradient>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
});
