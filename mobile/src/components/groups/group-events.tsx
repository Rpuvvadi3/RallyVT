import { MaterialIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Dialog } from '@/components/events/dialog';
import { EventRow, HostRow } from '@/components/events/my-event-rows';
import { Sheet } from '@/components/events/sheet';
import { fonts, rally, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import { clock, dayLabel, isPast } from '@/lib/events/format';
import {
  canManageGroup,
  describeError,
  describeLinkError,
  getGroup,
  linkGroupEvent,
  listGroupEvents,
  unlinkGroupEvent,
  type Group,
  type GroupEvent,
  type GroupFailure,
} from '@/lib/groups/api';

const TITLES = { intramural: 'Games, practices & meetups', club: 'Club events', other: 'Group events' } as const;
const EMPTY_HINT = {
  intramural: 'Games, practices and meetups for this team will show up here.',
  club: 'Club meetings and events will show up here.',
  other: 'Events for this group will show up here.',
} as const;

// The Events section of Group Details. Events are ordinary RallyVT events (same rows, RSVP and invite behavior as the Events tab);
// the server only returns the ones you're allowed to see. Owners/admins can create one (reusing the Create Event form), link an
// event they already host, or remove one from the group (which never deletes the event).
export function GroupEventsSection({ group }: { group: Group }) {
  const { events: myEvents, requestRefresh } = useEvents();
  const [when, setWhen] = useState<'upcoming' | 'past'>('upcoming');
  const [items, setItems] = useState<GroupEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<GroupFailure | null>(null);
  const [manage, setManage] = useState(canManageGroup(group));
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [removing, setRemoving] = useState<GroupEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const r = await listGroupEvents(group.id, when);
      if (id !== latest.current) return;
      setItems(r.events);
      setManage(r.canManage);
    } catch (err) {
      if (id === latest.current) {
        setItems([]);
        setError(describeError(err));
      }
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [group.id, when]);

  // Reloads when the tab changes and whenever this screen comes back into view (e.g. after Create Group Event)
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Rows use the live copy from the shared events list when there is one, so an RSVP changes the row right away
  const live = new Map(myEvents.map((e) => [e.id, e]));
  const shown = items.map((e) => live.get(e.id) ?? e);

  async function createGroupEvent() {
    setNote(null);
    setBusy(true);
    try {
      // Check again that this person can still manage the group before opening the form (the server checks too)
      const fresh = await getGroup(group.id);
      if (!canManageGroup(fresh)) {
        setManage(false);
        setNote({ tone: 'error', text: "You're no longer an owner or admin of this group, so you can't create group events." });
        return;
      }
      router.push({ pathname: '/create-event', params: { groupId: group.id, groupName: group.name } });
    } catch (err) {
      setNote({ tone: 'error', text: describeError(err).message });
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    const e = removing;
    setRemoving(null);
    if (!e) return;
    setBusy(true);
    setNote(null);
    try {
      await unlinkGroupEvent(group.id, e.id);
      setNote({ tone: 'ok', text: `"${e.title}" was removed from the group. The event itself is unchanged.` });
      requestRefresh((n) => n + 1);
      await load();
    } catch (err) {
      setNote({ tone: 'error', text: describeLinkError(err).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View>
      <Text style={styles.section}>{TITLES[group.type]}</Text>

      {manage && (
        <View style={styles.manage}>
          <Pressable style={[styles.createBtn, busy && { opacity: 0.6 }]} onPress={createGroupEvent} disabled={busy} accessibilityRole="button">
            <MaterialIcons name="add-circle-outline" size={20} color={rally.white} />
            <View style={{ flex: 1 }}>
              <Text style={styles.createTitle}>Create Group Event</Text>
              <Text style={styles.createSub}>{group.type === 'intramural' ? 'Schedule a game, practice or meetup' : 'Uses the regular Create Event form'}</Text>
            </View>
          </Pressable>
          <Pressable style={styles.linkBtn} onPress={() => setPickerOpen(true)} accessibilityRole="button">
            <MaterialIcons name="link" size={18} color={rally.primary} />
            <Text style={styles.linkText}>Add an event I&apos;m hosting</Text>
          </Pressable>
        </View>
      )}

      {!!note && (
        <View style={[styles.note, note.tone === 'ok' ? { backgroundColor: rally.tertiaryFixed } : { backgroundColor: rally.errorContainer }]} accessibilityRole="alert">
          <MaterialIcons name={note.tone === 'ok' ? 'check-circle' : 'error-outline'} size={18} color={note.tone === 'ok' ? rally.onTertiaryFixed : rally.error} />
          <Text style={[styles.noteText, { color: note.tone === 'ok' ? rally.onTertiaryFixed : rally.error }]}>{note.text}</Text>
        </View>
      )}

      <View style={styles.tabs}>
        {(['upcoming', 'past'] as const).map((w) => (
          <Pressable key={w} onPress={() => setWhen(w)} style={[styles.tab, when === w && styles.tabActive]} accessibilityRole="tab" accessibilityState={{ selected: when === w }}>
            <Text style={[styles.tabText, { color: when === w ? rally.primary : rally.onSurfaceVariant }]}>{w === 'upcoming' ? 'Upcoming' : 'Past'}</Text>
          </Pressable>
        ))}
      </View>

      {loading && (
        <View style={styles.box}>
          <ActivityIndicator color={rally.primaryContainer} />
          <Text style={styles.muted}>Loading events…</Text>
        </View>
      )}

      {!loading && error && (
        <View style={styles.box} accessibilityRole="alert">
          <MaterialIcons name={error.setup ? 'construction' : 'cloud-off'} size={28} color={rally.onSurfaceVariant} />
          <Text style={[styles.muted, { textAlign: 'center' }]}>{error.setup ? error.message : `Couldn't load events. ${error.message}`}</Text>
          {!error.setup && (
            <Pressable style={styles.retry} onPress={load} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          )}
        </View>
      )}

      {!loading && !error && shown.length === 0 && (
        <View style={styles.box}>
          <MaterialIcons name="event" size={28} color={rally.onSurfaceVariant} />
          <Text style={[styles.muted, { textAlign: 'center' }]}>
            {when === 'upcoming' ? `No upcoming events yet. ${manage ? 'Create one above.' : EMPTY_HINT[group.type]}` : 'No past events for this group.'}
          </Text>
        </View>
      )}

      {!loading && !error && shown.length > 0 && (
        <View style={styles.list}>
          {shown.map((e) => (
            <View key={e.id} style={{ gap: 4 }}>
              {e.isHost ? <HostRow event={e} /> : <EventRow event={e} />}
              {manage && (
                <Pressable
                  style={styles.remove}
                  onPress={() => setRemoving(items.find((x) => x.id === e.id) ?? null)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${e.title} from this group`}>
                  <MaterialIcons name="link-off" size={14} color={rally.onSurfaceVariant} />
                  <Text style={styles.removeText}>Remove from group</Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>
      )}

      {removing && (
        <Dialog
          title="Remove from group?"
          message={`"${removing.title}" will no longer be listed in ${group.name}. The event is not deleted or cancelled: it stays on RallyVT with everyone who RSVP'd.`}
          icon="link-off"
          confirmLabel="Remove"
          cancelLabel="Keep"
          destructive
          onClose={(ok) => (ok ? confirmRemove() : setRemoving(null))}
        />
      )}

      <LinkExistingSheet
        visible={pickerOpen}
        group={group}
        candidates={myEvents.filter((e) => e.isHost && e.status === 'active' && !isPast(e))}
        onClose={() => setPickerOpen(false)}
        onLinked={async (e) => {
          setNote({ tone: 'ok', text: `"${e.title}" was added to the group.` });
          requestRefresh((n) => n + 1);
          await load();
        }}
      />
    </View>
  );
}

// Lists events I host (from the shared events list) that aren't in this group yet, each with an Add button
function LinkExistingSheet({
  visible,
  group,
  candidates,
  onClose,
  onLinked,
}: {
  visible: boolean;
  group: Group;
  candidates: { id: string; title: string; startsAt: string; visibility: 'public' | 'invite_only' }[];
  onClose: () => void;
  onLinked: (e: { id: string; title: string }) => Promise<void>;
}) {
  const [already, setAlready] = useState<Set<string> | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  // Which of my events are already in this group (so they aren't offered again)
  const loadLinked = useCallback(async () => {
    setLoadError(null);
    try {
      const r = await listGroupEvents(group.id, 'all');
      setAlready(new Set(r.events.map((e) => e.id)));
    } catch (err) {
      setLoadError(describeError(err).message);
    }
  }, [group.id]);

  useEffect(() => {
    if (!visible) return;
    setAlready(null);
    setErrors({});
    loadLinked();
  }, [visible, loadLinked]);

  const offered = candidates.filter((c) => !already?.has(c.id)).sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt));

  async function add(c: { id: string; title: string }) {
    if (adding) return;
    setAdding(c.id);
    setErrors((e) => ({ ...e, [c.id]: '' }));
    try {
      await linkGroupEvent(group.id, c.id);
      setAlready((s) => new Set([...(s ?? []), c.id]));
      await onLinked(c);
    } catch (err) {
      setErrors((e) => ({ ...e, [c.id]: describeLinkError(err).message }));
    } finally {
      setAdding(null);
    }
  }

  return (
    <Sheet visible={visible} title="Add an event I'm hosting" onClose={onClose}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
        {loadError ? (
          <View style={styles.box}>
            <Text style={[styles.muted, { textAlign: 'center' }]}>{loadError}</Text>
            <Pressable style={styles.retry} onPress={loadLinked} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : already === null ? (
          <ActivityIndicator color={rally.primaryContainer} style={{ margin: 24 }} />
        ) : offered.length === 0 ? (
          <Text style={[styles.muted, { textAlign: 'center', padding: 16 }]}>
            You&apos;re not hosting any upcoming events that aren&apos;t already in this group. Use Create Group Event to make one.
          </Text>
        ) : (
          offered.map((c) => (
            <View key={c.id} style={styles.pick}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.pickTitle} numberOfLines={1}>
                  {c.title}
                </Text>
                <Text style={styles.muted}>
                  {dayLabel(c.startsAt)} • {clock(c.startsAt)}
                  {c.visibility === 'invite_only' ? ' • Invite only' : ''}
                </Text>
                {!!errors[c.id] && <Text style={styles.pickError}>{errors[c.id]}</Text>}
              </View>
              <Pressable style={[styles.addBtn, adding === c.id && { opacity: 0.6 }]} onPress={() => add(c)} disabled={!!adding} accessibilityRole="button" accessibilityLabel={`Add ${c.title} to the group`}>
                {adding === c.id ? <ActivityIndicator size="small" color={rally.white} /> : <Text style={styles.addText}>Add</Text>}
              </Pressable>
            </View>
          ))
        )}
        <Text style={[styles.muted, { fontSize: 12, textAlign: 'center' }]}>
          Group members only see an invite-only event if they&apos;re invited to it. Adding it to a group doesn&apos;t change who can see it.
        </Text>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  section: { ...type.headlineSm, color: rally.onSurface, marginTop: 22, marginBottom: 8 },
  manage: { gap: 8, marginBottom: 10 },
  createBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: rally.primaryContainer },
  createTitle: { ...type.titleMd, color: rally.white, fontFamily: fonts.bold },
  createSub: { ...type.labelMd, color: rally.primaryFixed },
  linkBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 40, borderRadius: 12, backgroundColor: rally.surfaceContainer },
  linkText: { ...type.labelMd, color: rally.primary },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, marginBottom: 10 },
  noteText: { ...type.labelMd, flex: 1 },
  tabs: { flexDirection: 'row', backgroundColor: rally.surfaceContainerLow, borderRadius: 12, padding: 4, marginBottom: 12 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8 },
  tabActive: { backgroundColor: rally.surfaceContainerLowest },
  tabText: { ...type.labelMd },
  list: { gap: 12 },
  box: { alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 16 },
  muted: { ...type.bodyMd, color: rally.onSurfaceVariant },
  retry: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 10, backgroundColor: rally.primaryContainer },
  retryText: { ...type.labelMd, color: rally.white },
  remove: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', paddingHorizontal: 6, paddingVertical: 4 },
  removeText: { ...type.labelMd, color: rally.onSurfaceVariant, textDecorationLine: 'underline' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: rally.surfaceContainerLowest, borderWidth: 1, borderColor: rally.cardBorder },
  pickTitle: { ...type.titleMd, color: rally.onSurface },
  pickError: { ...type.labelMd, color: rally.error, marginTop: 4 },
  addBtn: { minWidth: 64, height: 36, borderRadius: 10, backgroundColor: rally.primaryContainer, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  addText: { ...type.labelMd, color: rally.white },
});
