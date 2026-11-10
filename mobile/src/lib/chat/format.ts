import { clock } from '@/lib/events/format';

import type { ChatMessage } from './types';

const DAY = 24 * 60 * 60 * 1000;
const GROUP_GAP = 5 * 60 * 1000; // messages from the same person within 5 minutes share one header

function dayKey(iso: string) {
  return new Date(iso).toDateString();
}

export function sameDay(a: string, b: string) {
  return dayKey(a) === dayKey(b);
}

// Divider between days: "Today", "Yesterday", "Saturday, Nov 7" (adds the year if it isn't this year)
export function dayDivider(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(iso, now.toISOString())) return 'Today';
  if (sameDay(iso, new Date(now.getTime() - DAY).toISOString())) return 'Yesterday';
  return d.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });
}

// Time in the Messages list: "3:42 PM" today, then "Yesterday", a weekday this week, or "Nov 7"
export function listTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(iso, now.toISOString())) return clock(iso);
  if (sameDay(iso, new Date(now.getTime() - DAY).toISOString())) return 'Yesterday';
  if (now.getTime() - d.getTime() < 6 * DAY) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// Whether a message shows the sender's photo and name, or tucks under the previous message (Discord-style)
export function startsGroup(message: ChatMessage, older: ChatMessage | undefined) {
  if (!older || message.kind !== 'user' || older.kind !== 'user') return true;
  if (message.sender?.id !== older.sender?.id) return true;
  if (!sameDay(message.createdAt, older.createdAt)) return true;
  return new Date(message.createdAt).getTime() - new Date(older.createdAt).getTime() > GROUP_GAP;
}

// Combines two message lists newest first, without duplicates. Incoming copies win over current ones with the same id.
export function mergeNewestFirst<T extends { id: string; createdAt: string }>(current: T[], incoming: T[]) {
  const byId = new Map<string, T>();
  for (const m of current) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => {
    const t = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    return t !== 0 ? t : b.id.localeCompare(a.id);
  });
}

// One-line preview for the Messages list
export function previewText(message: ChatMessage, myId: string | null) {
  if (message.deleted) return 'Message deleted';
  if (message.kind === 'system') return message.body ?? '';
  const who = message.sender?.id === myId ? 'You' : (message.sender?.fullName.split(' ')[0] ?? 'Someone');
  return `${who}: ${message.body ?? ''}`;
}
