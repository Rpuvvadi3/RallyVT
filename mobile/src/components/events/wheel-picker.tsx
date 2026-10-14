import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { fonts, rally, type } from '@/constants/event-theme';

const ITEM_HEIGHT = 38;
const VISIBLE_ROWS = 5; // must be odd so one row sits in the middle

export type WheelItem<T> = { value: T; label: string; disabled?: boolean };

// Phone-style scroll wheel: the row in the middle band is the selected one.
// Disabled rows are shown greyed out; landing on one moves to the nearest enabled row.
export function Wheel<T extends string | number>({
  items,
  value,
  onChange,
  label,
  inRow = false,
}: {
  items: WheelItem<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string; // for screen readers
  inRow?: boolean; // share the width with other wheels side by side
}) {
  const ref = useRef<ScrollView>(null);
  const lastIndex = useRef(-1);
  // True while we're scrolling the wheel ourselves, so those scroll events aren't read as a pick
  const programmatic = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const index = Math.max(0, items.findIndex((i) => i.value === value));

  function scrollToIndex(i: number, animated = false) {
    programmatic.current = true;
    lastIndex.current = i;
    ref.current?.scrollTo({ y: i * ITEM_HEIGHT, animated });
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => (programmatic.current = false), animated ? 400 : 80);
  }

  // Scroll to the selected value on mount and whenever it changes from outside the wheel
  useEffect(() => {
    if (index !== lastIndex.current) scrollToIndex(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  function nearestEnabled(i: number) {
    if (!items[i]?.disabled) return i;
    for (let d = 1; d < items.length; d++) {
      if (items[i + d] && !items[i + d].disabled) return i + d;
      if (items[i - d] && !items[i - d].disabled) return i - d;
    }
    return i;
  }

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (programmatic.current) return;
    const i = Math.min(items.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.y / ITEM_HEIGHT)));
    if (i !== lastIndex.current && !items[i].disabled) {
      lastIndex.current = i;
      onChange(items[i].value);
    }
  }

  // When the finger lets go on a greyed-out row, glide to the nearest real one
  function onScrollEnd(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (programmatic.current) return;
    const i = Math.min(items.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.y / ITEM_HEIGHT)));
    if (items[i]?.disabled) {
      const j = nearestEnabled(i);
      scrollToIndex(j, true);
      onChange(items[j].value);
    }
  }

  function step(delta: number) {
    const i = nearestEnabled(Math.min(items.length - 1, Math.max(0, index + delta)));
    scrollToIndex(i, true);
    onChange(items[i].value);
  }

  return (
    <View
      style={[styles.wheel, inRow && { flex: 1 }]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: items[index]?.label }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}>
      <View pointerEvents="none" style={styles.band} />
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        nestedScrollEnabled
        scrollEventThrottle={16}
        onScroll={onScroll}
        onMomentumScrollEnd={onScrollEnd}
        onScrollEndDrag={onScrollEnd}
        // If the list changes length, re-snap to the selected row (the old offset may no longer fit)
        onContentSizeChange={() => scrollToIndex(index)}
        contentContainerStyle={{ paddingVertical: ITEM_HEIGHT * Math.floor(VISIBLE_ROWS / 2) }}>
        {items.map((item, i) => (
          <Pressable
            key={String(item.value)}
            style={styles.item}
            disabled={item.disabled}
            onPress={() => {
              scrollToIndex(i, true);
              onChange(item.value);
            }}>
            <Text
              style={[styles.itemText, i === index && styles.itemTextActive, item.disabled && styles.itemTextDisabled]}
              numberOfLines={1}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wheel: { height: ITEM_HEIGHT * VISIBLE_ROWS, overflow: 'hidden' },
  band: {
    position: 'absolute',
    left: 4,
    right: 4,
    top: ITEM_HEIGHT * Math.floor(VISIBLE_ROWS / 2),
    height: ITEM_HEIGHT,
    borderRadius: 10,
    backgroundColor: rally.primaryFixed,
  },
  item: { height: ITEM_HEIGHT, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  itemText: { ...type.bodyLg, color: rally.onSurfaceVariant },
  itemTextActive: { fontFamily: fonts.bold, color: rally.primary },
  itemTextDisabled: { color: rally.surfaceDim },
});
