import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';

import { openPerson, PersonRow } from '@/components/friends/person-row';
import { GUTTER, rally, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import { isPast } from '@/lib/events/format';
import type { Person, RallyEvent } from '@/lib/events/types';

import { Sheet } from './sheet';

// Popup list of everyone going to (or who went to) an event
export function AttendeesSheet({ event, visible, onClose }: { event: RallyEvent; visible: boolean; onClose: () => void }) {
  const { loadAttendees } = useEvents();
  // Results are tagged with the event they belong to; a mismatch means we're still loading
  const key = visible ? `${event.id}:${event.goingCount}` : null;
  const [loaded, setLoaded] = useState<{ key: string; people: Person[] } | null>(null);
  const people = loaded && loaded.key === key ? loaded.people : null;
  const friendIds = new Set(event.friendsGoing.map((f) => f.id));
  const ended = isPast(event);

  useEffect(() => {
    if (!key) return;
    let active = true;
    loadAttendees(event.id).then((list) => {
      if (active) setLoaded({ key, people: list });
    });
    return () => {
      active = false;
    };
  }, [key, event.id, loadAttendees]);

  return (
    <Sheet visible={visible} onClose={onClose} title={`${event.goingCount} Hokies ${ended ? 'went' : 'going'}`}>
      {people == null ? (
        <ActivityIndicator style={{ padding: 32 }} color={rally.primaryContainer} />
      ) : (
        <FlatList
          data={people}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.list}
          renderItem={({ item, index }) => (
            // Tapping someone closes this popup and opens their profile
            <PersonRow
              person={item}
              colorIndex={index}
              onPress={() => {
                onClose();
                openPerson(item.id);
              }}>
              {friendIds.has(item.id) && <Text style={styles.friendTag}>Friend</Text>}
            </PersonRow>
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: GUTTER, paddingBottom: 16 },
  friendTag: {
    ...type.labelSm,
    color: rally.secondary,
    backgroundColor: rally.burntOrangeTint,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: rally.surfaceContainerHighest },
});
