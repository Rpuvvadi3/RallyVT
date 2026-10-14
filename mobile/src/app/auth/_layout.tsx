import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { Stack } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';

import { ac } from '@/constants/auth-theme';
import { SignupProvider } from '@/lib/auth/signup-store';

// Auth section: welcome (index), sign up steps (email, verify, create, success), and log in
export default function AuthLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  if (!fontsLoaded && !fontError) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: ac.surfaceBase }}>
        <ActivityIndicator color={ac.primaryContainer} />
      </View>
    );
  }

  return (
    <SignupProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: ac.surfaceBase } }}>
        {/* No swiping back once the account exists */}
        <Stack.Screen name="success" options={{ gestureEnabled: false }} />
      </Stack>
    </SignupProvider>
  );
}
