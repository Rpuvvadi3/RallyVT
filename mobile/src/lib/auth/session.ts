import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { AuthUser } from './auth-api';

const TOKEN_KEY = 'rallyvt.sessionToken';
const USER_KEY = 'rallyvt.sessionUser';

// SecureStore on phones; localStorage on web (SecureStore has no web version)
const storage = {
  get: (key: string) =>
    Platform.OS === 'web' ? Promise.resolve(globalThis.localStorage?.getItem(key) ?? null) : SecureStore.getItemAsync(key),
  set: (key: string, value: string) =>
    Platform.OS === 'web' ? Promise.resolve(globalThis.localStorage?.setItem(key, value)) : SecureStore.setItemAsync(key, value),
  remove: (key: string) =>
    Platform.OS === 'web' ? Promise.resolve(globalThis.localStorage?.removeItem(key)) : SecureStore.deleteItemAsync(key),
};

// Saves the log in token and user after sign up or log in
export async function saveSession(token: string, user: AuthUser) {
  await storage.set(TOKEN_KEY, token);
  await storage.set(USER_KEY, JSON.stringify(user));
}

export function getSessionToken() {
  return storage.get(TOKEN_KEY);
}

export async function getSessionUser(): Promise<AuthUser | null> {
  const raw = await storage.get(USER_KEY);
  try {
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export async function clearSession() {
  await storage.remove(TOKEN_KEY);
  await storage.remove(USER_KEY);
}
