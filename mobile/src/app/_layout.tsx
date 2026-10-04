import { Stack } from 'expo-router';

// Sets up page navigation with no default header
export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
