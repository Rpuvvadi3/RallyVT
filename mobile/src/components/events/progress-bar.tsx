import { View } from 'react-native';

import { rally } from '@/constants/event-theme';

// Rounded capacity bar; value is 0..1
export function ProgressBar({
  value,
  height = 8,
  color = rally.secondaryContainer,
  track = rally.surfaceContainer,
}: {
  value: number;
  height?: number;
  color?: string;
  track?: string;
}) {
  const pct = Math.min(Math.max(value, 0), 1) * 100;
  return (
    <View style={{ height, borderRadius: height, backgroundColor: track, overflow: 'hidden' }}>
      <View style={{ width: `${pct}%`, height: '100%', borderRadius: height, backgroundColor: color }} />
    </View>
  );
}
