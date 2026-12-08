// Ending a session. Every way of logging out goes through here, so the live chat connection is always closed too:
// otherwise it stays signed in as the previous person and keeps receiving their messages on a shared phone.
import { apiJson, ApiError } from '@/lib/api';
import { disconnectChatSocket } from '@/lib/chat/socket';

import { clearSession } from './session';

// Forget the login on this device only
export async function signOutThisDevice() {
  disconnectChatSocket();
  await clearSession();
}

// Sign this account out on every phone and browser (server: POST /auth/logout-all), then on this device.
// Throws if the server couldn't be reached, so the person isn't told it worked when the other devices are still in.
export async function signOutEverywhere() {
  try {
    await apiJson('/auth/logout-all', { method: 'POST' });
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) throw err; // 401: already signed out everywhere
  }
  await signOutThisDevice();
}
