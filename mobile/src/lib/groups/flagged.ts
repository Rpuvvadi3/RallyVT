// The server's "this message may be hurtful" answer to POST /groups/:id/messages (see server/src/moderation.js).
// Kept free of imports so it can be unit tested on its own (flagged.test.ts).
export const FLAGGED_CODE = 'flagged-language';
export const FLAGGED_PROMPT = 'This message may contain language that could be hurtful. Would you like to edit it before sending?';

// True only for the language warning: HTTP 422 whose JSON body has code 'flagged-language'. Works on the app's ApiError
// (status + parsed body). Network errors (status 0), other 422s and every other failure are NOT warnings.
export function isFlaggedLanguage(err: unknown): boolean {
  const e = err as { status?: unknown; body?: { code?: unknown } | null } | null | undefined;
  return !!e && e.status === 422 && e.body?.code === FLAGGED_CODE;
}
