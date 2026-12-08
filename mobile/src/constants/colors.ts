import Constants from 'expo-constants';

// Rally VT colors (from the profile wireframe)
export const colors = {
  maroon: '#861f41',
  maroonDark: '#67022b',
  maroonTint: '#FBF2F4',
  orange: '#994700',
  green: '#16A34A',
  red: '#ba1a1a',
  background: '#f9f9fa',
  card: '#ffffff',
  input: '#f3f3f4',
  chip: '#e8e8e9',
  textDark: '#1E232A',
  textMuted: '#64748B',
  white: '#ffffff',
};

// Server address. Set EXPO_PUBLIC_API_URL to override; otherwise uses the laptop running
// Expo (so it works from a phone on the same Wi-Fi), falling back to localhost
const expoHost = Constants.expoConfig?.hostUri?.split(':')[0];
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? (expoHost ? `http://${expoHost}:3000` : 'http://localhost:3000');

// Plain http sends login tokens and chat messages unencrypted. Fine on your own Wi-Fi while developing; a release build
// must point EXPO_PUBLIC_API_URL at an https:// server (see docs/security-team-notes.md).
if (!__DEV__ && API_URL.startsWith('http://')) {
  console.warn(`API_URL is not HTTPS (${API_URL}). Logins and messages will travel unencrypted.`);
}
