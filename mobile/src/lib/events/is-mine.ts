import type { RallyEvent } from './types';

// True if the logged-in user is hosting this event. The server works this out from the login token.
export function isMine(e: RallyEvent) {
  return e.isHost;
}
