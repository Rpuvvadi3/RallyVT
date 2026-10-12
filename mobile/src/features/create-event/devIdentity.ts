// INTERIM host identity for local development and the controlled class demo. This is NOT authentication.
// It only works against a local server that has RALLY_DEV_IDENTITY=true (see server/src/events/devIdentity.js).
// When real login lands, replace devAuthHeaders() with the signed-in user's token header and delete this file.

// Simran's seeded user from server/db/seed.sql (not a secret: it is a fixed test id committed to the repo)
const DEV_USER_ID = '00000000-0000-0000-0000-000000000003';

// Sent in development builds only; production builds send no identity, so the server answers 401
export function devAuthHeaders(): Record<string, string> {
  return __DEV__ ? { 'X-User-Id': DEV_USER_ID } : {};
}
