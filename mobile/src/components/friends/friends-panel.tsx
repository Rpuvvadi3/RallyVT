import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { colors } from '@/constants/colors';
import type { Person } from '@/lib/events/types';
import {
  acceptRequest,
  cancelRequest,
  declineRequest,
  type FriendLists,
  getFriends,
  mutualsLine,
  searchPeople,
} from '@/lib/friends/api';
import { openDm } from '@/lib/dms/api';

import { openPerson, PersonRow, PillButton } from './person-row';

// Friends tab on the profile page: find people, answer requests, see sent requests and your friends
export function FriendsPanel() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  const [lists, setLists] = useState<FriendLists | null>(null);
  const [error, setError] = useState('');
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);

  // Reload the lists every time this page comes into view (e.g. after visiting someone's profile)
  const loadLists = useCallback(() => {
    getFriends()
      .then((l) => {
        setLists(l);
        setError('');
      })
      .catch((err) => setError(err.message));
  }, []);
  useFocusEffect(loadLists);

  // Typing clears old results when the bar is empty, otherwise marks a search as in flight
  function changeQuery(text: string) {
    setQuery(text);
    if (text.trim() === '') setResults([]);
    setSearching(text.trim() !== '');
  }

  // Search a moment after the user stops typing, so we don't call the server on every letter
  useEffect(() => {
    const text = query.trim();
    if (text === '') return;
    let active = true;
    const timer = setTimeout(() => {
      searchPeople(text)
        .then((people) => {
          if (!active) return;
          setResults(people);
          setError('');
        })
        .catch((err) => {
          if (active) setError(err.message);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  // Runs Accept, Decline, or Cancel for one person, then reloads the lists (ignores taps while one is running)
  async function answer(action: (id: string) => Promise<unknown>, id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await action(id);
      loadLists();
    } catch (err: any) {
      setError(err.message ?? 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      {/* Search bar */}
      <View style={styles.searchRow}>
        <MaterialIcons name="search" size={20} color={colors.textMuted} />
        <TextInput
          style={styles.input}
          placeholder="Find people"
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={changeQuery}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      {error !== '' && <Text style={styles.errorText}>{error}</Text>}

      {/* Search results replace the lists while there's text in the search bar */}
      {query.trim() !== '' ? (
        <Section title="Results">
          {!searching && results.length === 0 && <Text style={styles.emptyText}>No one found yet.</Text>}
          {results.map((p, i) => (
            <PersonRow key={p.id} person={p} colorIndex={i} onPress={() => openPerson(p.id)} />
          ))}
        </Section>
      ) : (
        lists && (
          <>
            {lists.incoming.length > 0 && (
              <Section title={`Friend requests (${lists.incoming.length})`}>
                {lists.incoming.map((p, i) => (
                  <PersonRow
                    key={p.id}
                    person={p}
                    subtitle={mutualsLine(p.mutuals)}
                    colorIndex={i}
                    onPress={() => openPerson(p.id)}>
                    <PillButton label="Accept" filled onPress={() => answer(acceptRequest, p.id)} />
                    <PillButton label="Decline" onPress={() => answer(declineRequest, p.id)} />
                  </PersonRow>
                ))}
              </Section>
            )}

            {lists.sent.length > 0 && (
              <Section title={`Sent requests (${lists.sent.length})`}>
                {lists.sent.map((p, i) => (
                  <PersonRow key={p.id} person={p} colorIndex={i} onPress={() => openPerson(p.id)}>
                    <PillButton label="Cancel" onPress={() => answer(cancelRequest, p.id)} />
                  </PersonRow>
                ))}
              </Section>
            )}

            <Section title={`Friends (${lists.friends.length})`}>
              {lists.friends.length === 0 && (
                <Text style={styles.emptyText}>No friends yet. Search above to find people you know.</Text>
              )}
              {lists.friends.map((p, i) => (
                <PersonRow key={p.id} person={p} colorIndex={i} onPress={() => openPerson(p.id)}>
                  <PillButton label="Message" onPress={() => openDm(p.id)} />
                </PersonRow>
              ))}
            </Section>
          </>
        )
      )}
    </View>
  );
}

// White card with a small uppercase heading, like the cards on the Profile tab
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>{title.toUpperCase()}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: colors.card,
    boxShadow: '0px 1px 3px rgba(0, 0, 0, 0.08)',
  },
  input: {
    flex: 1,
    height: '100%',
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 14,
    color: colors.textDark,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 6,
    boxShadow: '0px 1px 3px rgba(0, 0, 0, 0.08)',
  },
  heading: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
    letterSpacing: 1,
    color: colors.textDark,
    marginBottom: 2,
  },
  emptyText: {
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    color: colors.textMuted,
    paddingVertical: 10,
  },
  errorText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 12,
    color: colors.red,
    textAlign: 'center',
  },
});
