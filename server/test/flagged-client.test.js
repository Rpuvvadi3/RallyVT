// The mobile app's check for the language warning (mobile/src/lib/groups/flagged.ts). The mobile project has no test runner,
// so it is tested here; Node runs the TypeScript helper directly (it has no imports). Needs Node 22.18+.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const helperUrl = pathToFileURL(path.join(__dirname, '..', '..', 'mobile', 'src', 'lib', 'groups', 'flagged.ts')).href;
const loadHelper = () => import(helperUrl);
// Older Node versions cannot load .ts files: skip (instead of failing) there
const needsTs = { skip: !process.features.typescript && 'needs Node 22.18+ to run the TypeScript helper' };

// What the app's apiJson throws for a non-2xx answer: ApiError(message = data.error, status, body = parsed JSON)
const apiError = (status, body, message = 'x') => Object.assign(new Error(message), { status, body });

test('the server\'s flagged-language 422 is recognised', needsTs, async () => {
  const { isFlaggedLanguage, FLAGGED_CODE, FLAGGED_PROMPT } = await loadHelper();
  assert.equal(isFlaggedLanguage(apiError(422, { code: FLAGGED_CODE, error: FLAGGED_PROMPT }, FLAGGED_PROMPT)), true);
});

test('nothing else is treated as a language warning (network errors, other 422s, other failures)', needsTs, async () => {
  const { isFlaggedLanguage, FLAGGED_CODE, FLAGGED_PROMPT } = await loadHelper();
  assert.equal(isFlaggedLanguage(apiError(0, null, "Couldn't reach the server.")), false, 'network error');
  assert.equal(isFlaggedLanguage(apiError(422, null)), false, '422 without a body');
  assert.equal(isFlaggedLanguage(apiError(422, { error: FLAGGED_PROMPT })), false, '422 with the text but no code');
  assert.equal(isFlaggedLanguage(apiError(422, { code: 'something-else' })), false, 'another 422');
  assert.equal(isFlaggedLanguage(apiError(400, { code: FLAGGED_CODE })), false, 'right code, wrong status');
  assert.equal(isFlaggedLanguage(apiError(403, { code: 'not-a-member' })), false, 'not a member');
  assert.equal(isFlaggedLanguage(apiError(500, null)), false, 'server error');
  assert.equal(isFlaggedLanguage(new Error('boom')), false, 'plain Error');
  for (const v of [null, undefined, 'flagged-language', 422, {}]) assert.equal(isFlaggedLanguage(v), false, String(v));
});

test('the app and the server agree on the code and the wording', needsTs, async () => {
  const { FLAGGED_CODE, FLAGGED_PROMPT } = await loadHelper();
  const server = require('../src/moderation');
  assert.equal(FLAGGED_CODE, server.FLAGGED_CODE);
  assert.equal(FLAGGED_PROMPT, server.FLAGGED_MESSAGE);
});
