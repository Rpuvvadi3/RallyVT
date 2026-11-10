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

// Events section: browse (index), map, my events (mine), event details ([id]), person profiles, and notifications
export default function EventsLayout() {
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

  return (
    <EventsProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: rally.surface } }}>
        {/* The three tab screens swap without a slide; details slides in */}
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="map" options={{ animation: 'none' }} />
        <Stack.Screen name="mine" options={{ animation: 'none' }} />
        <Stack.Screen name="[id]" />
      </Stack>
    </EventsProvider>
  );
}
