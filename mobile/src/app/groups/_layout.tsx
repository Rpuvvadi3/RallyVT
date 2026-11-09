import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Stack } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';

import { rally } from '@/constants/event-theme';
import { EventsProvider } from '@/lib/events/events-store';

// Groups section: home (index), create, and group details ([id]). Opened by URL (/groups) for now;
// it isn't linked from the bottom navigation yet.
export default function GroupsLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  if (!fontsLoaded && !fontError) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: rally.surface }}>
        <ActivityIndicator color={rally.primaryContainer} />
      </View>
    );
  }

  // EventsProvider is the same events store the Events screens use: it lets Group Events reuse the regular event rows and RSVP
  return (
    <EventsProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: rally.surface } }} />
    </EventsProvider>
  );
}
