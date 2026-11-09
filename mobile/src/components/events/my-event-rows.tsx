import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fonts, rally, shadow, type } from '@/constants/event-theme';
import { useEvents } from '@/lib/events/events-store';
import {
  clock,
  dayLabel,
  endTime,
  fullDate,
  isLive,
  isPast,
  rsvpClosed,
  semesterName,
  semesterStart,
  spotsLeft,
  startTime,
} from '@/lib/events/format';
import { useHostActions } from '@/lib/events/host-actions';
import type { RallyEvent } from '@/lib/events/types';
import { useWaitlistAction } from '@/lib/events/waitlist';

import { RsvpButton, WaitlistButton } from './event-card';
import { IconButton } from './icon-button';

export const byStart = (a: RallyEvent, b: RallyEvent) => startTime(a) - startTime(b);
export const byStartDesc = (a: RallyEvent, b: RallyEvent) => startTime(b) - startTime(a);

export function openEvent(e: RallyEvent) {
  router.push({ pathname: '/events/[id]', params: { id: e.id } });
}

// Small label above the day number: "TODAY", "TMRW", "THU", or the month for later/past dates
function tileLabel(d: Date, past: boolean) {
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (!past && days === 0) return 'Today';
  if (!past && days === 1) return 'Tmrw';
  if (!past && days > 1 && days < 7) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short' });
}

function whenLine(e: RallyEvent) {
  if (e.status === 'cancelled') return `${fullDate(e.startsAt)} • Cancelled`;
  if (isPast(e)) return `${fullDate(e.startsAt)} • Ended`;
  if (isLive(e)) return `Happening now • until ${clock(new Date(endTime(e)))}`;
  return `${dayLabel(e.startsAt)} • ${clock(e.startsAt)}${e.endsAt ? ` - ${clock(e.endsAt)}` : ''}`;
}

// Purple "🔒 Invite only" tag
export function InviteTag() {
  return (
    <View style={[styles.smallPill, { backgroundColor: rally.inviteTint }]}>
      <MaterialIcons name="lock" size={12} color={rally.invite} />
      <Text style={[styles.labelMuted, { color: rally.invite }]}>Invite only</Text>
    </View>
  );
}

// Date tile, when, title, location — shared top half of every row
function RowHeader({ event, right }: { event: RallyEvent; right?: React.ReactNode }) {
  const d = new Date(event.startsAt);
  const done = isPast(event) || event.status === 'cancelled';
  const invite = event.visibility === 'invite_only';
  return (
    <View style={styles.rowTop}>
      <View style={[styles.inline, { gap: 12, flex: 1, alignItems: 'flex-start' }]}>
        <View style={[styles.dateTile, invite && { backgroundColor: rally.inviteTint }]}>
          <Text style={[styles.dateTileDay, invite && { color: rally.invite }]}>{tileLabel(d, done)}</Text>
          <Text style={styles.dateTileNum}>{d.getDate()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.rowWhen, invite && { color: rally.invite }]}>{whenLine(event)}</Text>
          <Text style={styles.rowTitle}>{event.title}</Text>
          <View style={styles.inline}>
            <MaterialIcons name="location-on" size={14} color={rally.onSurfaceVariant} />
            <Text style={styles.muted}>
              {event.locationName}
              {event.locationDetails ? ` (${event.locationDetails})` : ''}
            </Text>
          </View>
        </View>
      </View>
      {right}
    </View>
  );
}

// An event someone else is hosting: upcoming RSVP, saved, invitation, or history
export function EventRow({ event }: { event: RallyEvent }) {
  const { join, cancel, toggleSave, acceptInvite, declineInvite, showToast } = useEvents();
  const cancelled = event.status === 'cancelled';
  const done = isPast(event) || cancelled;
  const going = event.isGoing;
  const invite = event.visibility === 'invite_only';
  const pendingInvite = invite && event.isInvited && !going && !done;
  const left = spotsLeft(event);
  const disabledLabel = left === 0 ? 'Full' : rsvpClosed(event) ? 'Closed' : null;
  const waitlist = useWaitlistAction(event);

  const right = done ? null : invite ? null : event.isSaved ? (
    <IconButton icon="bookmark" label="Remove from saved" onPress={() => toggleSave(event.id)} size={18} color={rally.primary} style={styles.roundBtn} />
  ) : (
    <IconButton
      icon="calendar-month"
      label="Add to calendar"
      onPress={() => showToast('Calendar sync is coming soon')}
      size={18}
      color={rally.onSurfaceVariant}
      style={styles.roundBtn}
    />
  );

  return (
    <Pressable style={[styles.row, invite && styles.inviteRow]} onPress={() => openEvent(event)}>
      {pendingInvite && (
        <Text style={styles.invitedBy}>
          <MaterialIcons name="mail-outline" size={12} color={rally.invite} /> {event.host.fullName} invited you
        </Text>
      )}
      <RowHeader event={event} right={right} />
      <View style={styles.rowBottom}>
        <View style={[styles.inline, { flexWrap: 'wrap', gap: 4 }]}>
          {invite && <InviteTag />}
          {cancelled ? (
            <Text style={[styles.pillText, { backgroundColor: rally.errorContainer, color: rally.error }]}>Cancelled by host</Text>
          ) : (
            <View style={styles.smallPill}>
              <MaterialIcons name="group" size={13} color={rally.onSurfaceVariant} />
              <Text style={styles.labelMuted}>
                {event.goingCount} {done ? 'went' : 'going'}
              </Text>
            </View>
          )}
          {!done && going && (
            <Text style={[styles.pillText, { backgroundColor: rally.primaryFixed, color: rally.onPrimaryFixed }]}>✓ You&apos;re Going</Text>
          )}
        </View>
        {pendingInvite ? (
          <View style={styles.inline}>
            <Pressable style={styles.declineBtn} onPress={() => declineInvite(event.id)} accessibilityRole="button">
              <Text style={[styles.btnText, { color: rally.onSurfaceVariant }]}>Decline</Text>
            </Pressable>
            {waitlist ? (
              <WaitlistButton action={waitlist} />
            ) : (
              <Pressable
                style={[styles.acceptBtn, disabledLabel && { backgroundColor: rally.surfaceDim }]}
                disabled={!!disabledLabel}
                onPress={() => acceptInvite(event.id)}
                accessibilityRole="button">
                <Text style={[styles.btnText, { color: rally.white }]}>{disabledLabel ?? 'Accept'}</Text>
              </Pressable>
            )}
          </View>
        ) : waitlist ? (
          <WaitlistButton action={waitlist} />
        ) : (
          !done && <RsvpButton going={going} disabledLabel={disabledLabel} onJoin={() => join(event.id)} onCancel={() => cancel(event.id)} />
        )}
      </View>
    </Pressable>
  );
}

// A rally the user is hosting: host-only numbers (going, saved, invited) and Edit.
// showHostingTag marks it as yours where it's mixed in with RSVPs (My Events → Upcoming).
export function HostRow({ event, showHostingTag = false }: { event: RallyEvent; showHostingTag?: boolean }) {
  const { openEdit } = useHostActions();
  const cancelled = event.status === 'cancelled';
  const past = isPast(event);
  const invite = event.visibility === 'invite_only';

  return (
    <Pressable style={[styles.row, invite && styles.inviteRow]} onPress={() => openEvent(event)}>
      <RowHeader event={event} />
      <View style={styles.rowBottom}>
        <View style={[styles.inline, { flexWrap: 'wrap', gap: 4 }]}>
          {showHostingTag && (
            <View style={styles.hostingTag}>
              <MaterialIcons name="star" size={12} color={rally.secondary} />
              <Text style={styles.hostingTagText}>Hosting</Text>
            </View>
          )}
          {invite && <InviteTag />}
          {cancelled ? (
            <Text style={[styles.pillText, { backgroundColor: rally.errorContainer, color: rally.error }]}>Cancelled</Text>
          ) : (
            <>
              <StatPill icon="group" text={`${event.goingCount}${event.capacity ? `/${event.capacity}` : ''} ${past ? 'went' : 'going'}`} />
              {invite && !past && <StatPill icon="mail-outline" text={`${event.invitedCount} invited`} />}
              {!past && !invite && <StatPill icon="bookmark" text={`${event.savedCount} saved`} />}
            </>
          )}
        </View>
        {!past && !cancelled && (
          <Pressable style={styles.editBtn} onPress={() => openEdit(event.id)} accessibilityRole="button" accessibilityLabel={`Edit ${event.title}`}>
            <MaterialIcons name="edit" size={15} color={rally.primary} />
            <Text style={[styles.btnText, { color: rally.primary }]}>Edit</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

function StatPill({ icon, text }: { icon: 'group' | 'bookmark' | 'pin-drop' | 'mail-outline'; text: string }) {
  return (
    <View style={styles.smallPill}>
      <MaterialIcons name={icon} size={13} color={rally.onSurfaceVariant} />
      <Text style={styles.labelMuted}>{text}</Text>
    </View>
  );
}

// Totals for the History page: attended, attended this semester, hosted
export function StatsCard({ attended, hostedCount }: { attended: RallyEvent[]; hostedCount: number }) {
  const count = attended.length;
  const thisSemester = attended.filter((e) => startTime(e) >= semesterStart().getTime()).length;
  const badge = count >= 10 ? 'Super Hokie' : count >= 3 ? 'Rising Hokie' : 'New Hokie';

  return (
    <View style={styles.stats}>
      <View style={[styles.rowTop, { alignItems: 'center' }]}>
        <View style={[styles.inline, { gap: 8 }]}>
          <View style={styles.statsIcon}>
            <MaterialIcons name="workspace-premium" size={18} color={rally.white} />
          </View>
          <Text style={styles.rowTitle}>Your Rally Stats</Text>
        </View>
        <View style={styles.badge}>
          <MaterialIcons name="military-tech" size={14} color={rally.onTertiaryFixed} />
          <Text style={[styles.labelMuted, { color: rally.onTertiaryFixed }]}>{badge}</Text>
        </View>
      </View>
      <View style={styles.statsRow}>
        <Stat value={count} label={`${count === 1 ? 'Event' : 'Events'} attended`} />
        <Stat value={thisSemester} label={`This semester (${semesterName()})`} />
        <Stat value={hostedCount} label={`${hostedCount === 1 ? 'Event' : 'Events'} hosted`} />
      </View>
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={[styles.labelMuted, { textAlign: 'center' }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  row: { backgroundColor: rally.surfaceContainerLowest, borderRadius: 12, padding: 12, gap: 8, ...shadow.sm },
  inviteRow: { borderLeftWidth: 4, borderLeftColor: rally.invite },
  invitedBy: { ...type.labelSm, color: rally.invite },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  dateTile: {
    width: 44,
    height: 48,
    borderRadius: 8,
    backgroundColor: rally.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateTileDay: { ...type.labelSm, color: rally.primary, textTransform: 'uppercase' },
  dateTileNum: { ...type.headlineSm, color: rally.onSurface },
  rowWhen: { ...type.labelSm, color: rally.secondary },
  rowTitle: { ...type.titleMd, color: rally.onSurface },
  muted: { ...type.bodyMd, fontSize: 13, color: rally.onSurfaceVariant, flexShrink: 1 },
  labelMuted: { ...type.labelSm, color: rally.onSurfaceVariant },
  roundBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: rally.surfaceContainer },
  rowBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  hostingTag: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: rally.burntOrangeTint },
  hostingTagText: { ...type.labelSm, color: rally.secondary },
  smallPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: rally.surfaceContainer,
  },
  pillText: { ...type.labelSm, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  btnText: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 16 },
  acceptBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: rally.invite },
  declineBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: rally.surfaceContainer },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: rally.primary,
  },
  stats: { padding: 12, borderRadius: 14, backgroundColor: rally.surfaceContainerLow, ...shadow.sm },
  statsIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: rally.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: rally.tertiaryFixed,
  },
  statsRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: rally.surfaceContainerLowest,
  },
  statValue: { ...type.headlineLg, color: rally.primary },
});
