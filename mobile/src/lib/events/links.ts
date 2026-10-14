import { Linking, Platform, Share } from 'react-native';

import { showShareSheet } from '@/components/events/share-sheet';

import { clock, dayLabel } from './format';
import type { RallyEvent } from './types';

// Opens walking directions in Apple Maps or Google Maps (defaults to Apple on iOS)
export function openDirections(e: RallyEvent, app?: 'apple' | 'google') {
  const useApple = app ? app === 'apple' : Platform.OS === 'ios';
  const dest = `${e.latitude},${e.longitude}`;
  const url = useApple
    ? `https://maps.apple.com/?daddr=${dest}&dirflg=w`
    : `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=walking`;
  Linking.openURL(url);
}

// Phones: the system share sheet. Web: our own share card (components/events/share-sheet.tsx), since browsers
// have no share sheet like the phone's.
// TODO: include a deep link to the event once the app has a URL scheme set up
export function shareEvent(e: RallyEvent) {
  const message = `Join me at "${e.title}" — ${dayLabel(e.startsAt)} ${clock(e.startsAt)} at ${e.locationName}. Find it on Rally VT!`;
  if (Platform.OS === 'web') return showShareSheet(e, message);
  Share.share({ message }).catch(() => {});
}
