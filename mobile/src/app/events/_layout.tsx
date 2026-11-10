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
import { ChatsProvider } from '@/lib/chat/chats-store';
import { DmsProvider } from '@/lib/dms/dms-store';
import { EventsProvider } from '@/lib/events/events-store';

// Events section: browse (index), map, my events (mine), messages, event details ([id]), event chat (chat/[id]),
// direct messages (dm/[id], new-message), person profiles, and notifications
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
      <ChatsProvider>
      <DmsProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: rally.surface } }}>
        {/* The tab screens swap without a slide; details and chats slide in */}
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="map" options={{ animation: 'none' }} />
        <Stack.Screen name="mine" options={{ animation: 'none' }} />
        <Stack.Screen name="messages" options={{ animation: 'none' }} />
        <Stack.Screen name="[id]" />
        <Stack.Screen name="chat/[id]" />
        <Stack.Screen name="dm/[id]" />
        <Stack.Screen name="new-message" />
      </Stack>
      </DmsProvider>
      </ChatsProvider>
    </EventsProvider>
  );
}
