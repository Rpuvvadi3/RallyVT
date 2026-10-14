import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { fonts, rally } from '@/constants/event-theme';
import { resolveImageUrl } from '@/lib/api';
import { initials } from '@/lib/events/format';
import type { Person } from '@/lib/events/types';

const FALLBACK_COLORS = [
  { bg: rally.primaryFixed, fg: rally.onPrimaryFixed },
  { bg: rally.secondaryFixed, fg: rally.onSecondaryFixed },
  { bg: rally.tertiaryFixed, fg: rally.onTertiaryFixed },
];

type AvatarProps = {
  name: string;
  photoUrl?: string | null;
  size?: number;
  ring?: string; // border color, for overlapping stacks
  colorIndex?: number;
};

// Profile photo, or colored initials when there is no photo
export function Avatar({ name, photoUrl, size = 32, ring, colorIndex = 0 }: AvatarProps) {
  const palette = FALLBACK_COLORS[colorIndex % FALLBACK_COLORS.length];
  const frame = {
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth: ring ? 2 : 0,
    borderColor: ring,
  };
  const uri = resolveImageUrl(photoUrl);
  if (uri) {
    return <Image source={{ uri }} style={[frame, { backgroundColor: palette.bg }]} contentFit="cover" />;
  }
  return (
    <View style={[frame, styles.initialsBox, { backgroundColor: palette.bg }]}>
      <Text style={[styles.initials, { color: palette.fg, fontSize: Math.max(9, size * 0.36) }]}>
        {initials(name)}
      </Text>
    </View>
  );
}

// Overlapping avatars with an optional "+N" bubble
export function AvatarStack({
  people,
  extra = 0,
  size = 28,
  ring = rally.white,
}: {
  people: Person[];
  extra?: number;
  size?: number;
  ring?: string;
}) {
  return (
    <View style={styles.stack}>
      {people.map((p, i) => (
        <View key={p.id} style={{ marginLeft: i === 0 ? 0 : -size / 3.5 }}>
          <Avatar name={p.fullName} photoUrl={p.photoUrl} size={size} ring={ring} colorIndex={i} />
        </View>
      ))}
      {extra > 0 && (
        <View
          style={[
            styles.initialsBox,
            {
              marginLeft: people.length ? -size / 3.5 : 0,
              width: size,
              height: size,
              borderRadius: size / 2,
              borderWidth: 2,
              borderColor: ring,
              backgroundColor: rally.primaryContainer,
            },
          ]}>
          <Text style={[styles.initials, { color: rally.white, fontSize: Math.max(9, size * 0.34) }]}>
            +{extra}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  initialsBox: { alignItems: 'center', justifyContent: 'center' },
  initials: { fontFamily: fonts.bold },
  stack: { flexDirection: 'row', alignItems: 'center' },
});
