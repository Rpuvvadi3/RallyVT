import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { TopBar } from '@/components/events/top-bar';
import { PersonRow } from '@/components/friends/person-row';
import { fonts, GUTTER, rally, type } from '@/constants/event-theme';
import type { Person } from '@/lib/events/types';
import { getFriends } from '@/lib/friends/api';
import { goBack } from '@/lib/navigation';

// Pick a friend to message. Only friends are listed, since you can only message friends.
export default function NewMessageScreen() {
  const [friends, setFriends] = useState<Person[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    getFriends()
      .then((lists) => active && setFriends([...lists.friends].sort((a, b) => a.fullName.localeCompare(b.fullName))))
      .catch((err) => active && setError(err.message ?? "Couldn't load your friends."));
    return () => {
      active = false;
    };
  }, []);

  const needle = query.trim().toLowerCase();
  const shown = (friends ?? []).filter((f) => !needle || f.fullName.toLowerCase().includes(needle));

  // Replace this screen so Back from the conversation returns to Messages
  const open = (id: string) => router.replace({ pathname: '/events/dm/[id]', params: { id } });

  return (
    <View style={styles.screen}>
      <TopBar title="New Message" showLocation={false} onBack={() => goBack('/events/messages')} />
      <View style={styles.searchBox}>
        <MaterialIcons name="search" size={20} color={rally.onSurfaceVariant} />
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Search your friends"
          placeholderTextColor={rally.onSurfaceVariant}
          autoFocus
          accessibilityLabel="Search your friends"
        />
      </View>
      {friends === null ? (
        <View style={styles.center}>
          {error ? <Text style={styles.emptyText}>{error}</Text> : <ActivityIndicator color={rally.primaryContainer} />}
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(p) => p.id}
          renderItem={({ item, index }) => (
            <View style={styles.item}>
              <PersonRow person={item} colorIndex={index} onPress={() => open(item.id)}>
                <MaterialIcons name="chat-bubble-outline" size={20} color={rally.primary} />
              </PersonRow>
            </View>
          )}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={shown.length === 0 ? styles.flexGrow : undefined}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={styles.emptyText}>
                {friends.length === 0
                  ? 'Add friends to start messaging them. Find people from the Friends tab on your profile.'
                  : 'No friends match that name.'}
              </Text>
              {friends.length === 0 && (
                <Pressable style={styles.button} onPress={() => router.push('/profile-setup')} accessibilityRole="button">
                  <Text style={styles.buttonText}>Find friends</Text>
                </Pressable>
              )}
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  flexGrow: { flexGrow: 1 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: GUTTER,
    marginVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainerLow,
  },
  search: { flex: 1, paddingVertical: 10, fontFamily: fonts.regular, fontSize: 15, color: rally.onSurface },
  item: { paddingHorizontal: GUTTER },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
  emptyText: { ...type.bodyMd, color: rally.onSurfaceVariant, textAlign: 'center' },
  button: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 10, backgroundColor: rally.primaryContainer },
  buttonText: { ...type.labelMd, color: rally.white },
});
