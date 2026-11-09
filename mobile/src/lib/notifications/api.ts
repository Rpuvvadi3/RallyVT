import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { apiJson } from '@/lib/api';

// The shapes GET /notifications returns (see server/src/notifications/routes.js)
export type NotificationCategory = 'events' | 'reminders';

export type AppNotification = {
  id: string;
  type: string;
  category: NotificationCategory;
  title: string;
  body: string | null;
  eventId: string | null;
  actor: { id: string; fullName: string; photoUrl: string | null } | null;
  data: { [key: string]: unknown };
  read: boolean;
  createdAt: string;
  offerExpiresAt: string | null; // only set while a waitlist offer can still be claimed
};

// The settings someone can turn off. Waitlist offers and cancellations always arrive.
export type NotificationSetting = 'event_updates' | 'reminders';

export const fetchNotifications = () =>
  apiJson<{ notifications: AppNotification[]; unreadCount: number }>('/notifications');
export const markRead = (id: string) => apiJson(`/notifications/${id}/read`, { method: 'POST' });
export const markAllRead = () => apiJson('/notifications/read-all', { method: 'POST' });
export const dismissNotification = (id: string) => apiJson(`/notifications/${id}`, { method: 'DELETE' });
export const fetchMuted = () =>
  apiJson<{ muted: NotificationSetting[] }>('/notifications/preferences').then((r) => r.muted);
export const saveMuted = (muted: NotificationSetting[]) =>
  apiJson('/notifications/preferences', { method: 'PUT', body: { muted } });

// There's no push yet, so the app checks in while a screen is open
export const POLL_MS = 30_000;

// How many notifications are unread, for the dot on the bell. Checks when the screen comes into view and while it stays
// open. Errors are ignored: a missing dot isn't worth interrupting anyone for, and the screens handle being logged out.
export function useUnreadCount() {
  const [count, setCount] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const check = () =>
        apiJson<{ unreadCount: number }>('/notifications/unread-count')
          .then((r) => {
            if (active) setCount(r.unreadCount);
          })
          .catch(() => {});
      check();
      const timer = setInterval(check, POLL_MS);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, []),
  );
  return count;
}
