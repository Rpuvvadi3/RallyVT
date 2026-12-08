// The in-memory limiter behind chat sends, logins, sign-up codes and reports (src/security/rate-limit.js).
//   node --test test/rate-limit.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLimiter } = require('../src/security/rate-limit');

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}

test('allows max attempts per window, then refuses until old ones age out', () => {
  const c = clock();
  const l = createLimiter({ max: 3, windowMs: 10_000, now: c.now });
  assert.deepEqual([l.tooFast('a'), l.tooFast('a'), l.tooFast('a'), l.tooFast('a')], [false, false, false, true]);
  assert.equal(l.tooFast('b'), false, 'other keys are separate');
  c.advance(9_999);
  assert.equal(l.tooFast('a'), true, 'still inside the window');
  c.advance(2);
  assert.equal(l.tooFast('a'), false, 'the first attempts have aged out');
});

test('refused attempts are not counted, so waiting out the window always works', () => {
  const c = clock();
  const l = createLimiter({ max: 2, windowMs: 1_000, now: c.now });
  l.tooFast('a');
  l.tooFast('a');
  for (let i = 0; i < 50; i++) assert.equal(l.tooFast('a'), true);
  c.advance(1_001);
  assert.equal(l.tooFast('a'), false);
});

test('hit / isLimited / reset (the failed-login pattern)', () => {
  const c = clock();
  const l = createLimiter({ max: 2, windowMs: 60_000, now: c.now });
  assert.equal(l.isLimited('acct'), false);
  l.hit('acct');
  assert.equal(l.isLimited('acct'), false, 'checking does not count');
  l.hit('acct');
  assert.equal(l.isLimited('acct'), true);
  l.reset('acct');
  assert.equal(l.isLimited('acct'), false);
});

test('prune drops expired keys so memory stays bounded', () => {
  const c = clock();
  const l = createLimiter({ max: 5, windowMs: 1_000, now: c.now });
  for (let i = 0; i < 100; i++) l.tooFast(`user-${i}`);
  assert.equal(l.size(), 100);
  c.advance(1_001);
  l.prune();
  assert.equal(l.size(), 0);
});
