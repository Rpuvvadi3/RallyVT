import { Pressable, StyleSheet, Text, View } from 'react-native';

import { rally, type } from '@/constants/event-theme';

import { IconButton } from './icon-button';

// "‹ 1 2 3 ›" page picker. Shows every page when there are few, otherwise a window around the current one.
export function Pagination({ page, pageCount, onChange }: { page: number; pageCount: number; onChange: (p: number) => void }) {
  if (pageCount <= 1) return null;
  const pages: (number | '…')[] = [];
  for (let p = 1; p <= pageCount; p++) {
    if (p === 1 || p === pageCount || Math.abs(p - page) <= 1) pages.push(p);
    else if (pages[pages.length - 1] !== '…') pages.push('…');
  }

  return (
    <View style={styles.row}>
      <IconButton
        icon="chevron-left"
        label="Previous page"
        onPress={() => onChange(Math.max(1, page - 1))}
        color={page === 1 ? rally.surfaceDim : rally.primary}
        style={styles.arrow}
        tooltipBelow={false}
      />
      {pages.map((p, i) =>
        p === '…' ? (
          <Text key={`gap-${i}`} style={styles.gap}>
            …
          </Text>
        ) : (
          <Pressable
            key={p}
            onPress={() => onChange(p)}
            style={[styles.page, p === page && styles.pageActive]}
            accessibilityRole="button"
            accessibilityLabel={`Page ${p}`}
            accessibilityState={{ selected: p === page }}>
            <Text style={[styles.pageText, p === page && { color: rally.white }]}>{p}</Text>
          </Pressable>
        ),
      )}
      <IconButton
        icon="chevron-right"
        label="Next page"
        onPress={() => onChange(Math.min(pageCount, page + 1))}
        color={page === pageCount ? rally.surfaceDim : rally.primary}
        style={styles.arrow}
        tooltipBelow={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 20 },
  arrow: { width: 36, height: 36 },
  page: {
    minWidth: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: rally.surfaceContainer,
  },
  pageActive: { backgroundColor: rally.primaryContainer },
  pageText: { ...type.labelMd, color: rally.onSurface },
  gap: { ...type.labelMd, color: rally.onSurfaceVariant },
});
