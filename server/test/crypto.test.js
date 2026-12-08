// Encryption at rest for chat text (src/security/crypto.js). No database needed.
//   node --test test/crypto.test.js
const KEY1 = Buffer.alloc(32, 1).toString('base64');
const KEY2 = Buffer.alloc(32, 2).toString('base64');
process.env.CHAT_ENCRYPTION_KEYS = `1:${KEY1}`;
process.env.CHAT_ENCRYPTION_ACTIVE_KEY = '1';
process.env.SECURITY_LOG = 'off';

const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('../src/security/crypto');

const THREAD = '11111111-1111-4111-8111-111111111111';
const MSG = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

test.afterEach(() => c.reloadKeys({ CHAT_ENCRYPTION_KEYS: `1:${KEY1}`, CHAT_ENCRYPTION_ACTIVE_KEY: '1' }));

test('round trip, including emoji and new lines', () => {
  const text = 'Pickup at 7 \u{1F3D0}\nbring water';
  const buf = c.sealBody(text, 'dm_messages', THREAD, MSG);
  assert.equal(c.readBody({ body: null, body_enc: buf }, 'dm_messages', THREAD, MSG), text);
});

test('ciphertext hides the text and never repeats (fresh IV each time)', () => {
  const a = c.sealBody('meet at the Drillfield', 'dm_messages', THREAD, MSG);
  const b = c.sealBody('meet at the Drillfield', 'dm_messages', THREAD, MSG);
  assert.ok(!a.includes(Buffer.from('Drillfield')));
  assert.notDeepEqual(a, b);
  assert.equal(a[0], 1); // format version
  assert.equal(c.keyIdOf(a), 1);
});

test('any change to the stored bytes is detected', () => {
  const buf = c.sealBody('secret plans', 'dm_messages', THREAD, MSG);
  for (const i of [3, 20, buf.length - 1]) {
    const bad = Buffer.from(buf);
    bad[i] ^= 0xff;
    assert.throws(() => c.decryptBody(bad, c.aadFor('dm_messages', THREAD, MSG)), undefined, `byte ${i}`);
  }
  assert.throws(() => c.decryptBody(buf.subarray(0, 10), c.aadFor('dm_messages', THREAD, MSG)), /too short/);
});

test('a ciphertext moved to another row, conversation or table does not decrypt', () => {
  const buf = c.sealBody('only for this row', 'dm_messages', THREAD, MSG);
  assert.throws(() => c.decryptBody(buf, c.aadFor('dm_messages', THREAD, OTHER)));
  assert.throws(() => c.decryptBody(buf, c.aadFor('dm_messages', OTHER, MSG)));
  assert.throws(() => c.decryptBody(buf, c.aadFor('event_messages', THREAD, MSG)));
});

test('ids are compared case-insensitively (URLs may be uppercase, Postgres returns lowercase)', () => {
  const buf = c.sealBody('hi', 'group_messages', THREAD.toUpperCase(), MSG);
  assert.equal(c.decryptBody(buf, c.aadFor('group_messages', THREAD, MSG)), 'hi');
});

test('key rotation: old messages still read, new ones use the new key', () => {
  const old = c.sealBody('before rotation', 'dm_messages', THREAD, MSG);
  c.reloadKeys({ CHAT_ENCRYPTION_KEYS: `1:${KEY1},2:${KEY2}`, CHAT_ENCRYPTION_ACTIVE_KEY: '2' });
  assert.equal(c.decryptBody(old, c.aadFor('dm_messages', THREAD, MSG)), 'before rotation');
  const fresh = c.sealBody('after rotation', 'dm_messages', THREAD, MSG);
  assert.equal(c.keyIdOf(fresh), 2);
  // Once key 1 is removed, its messages can't be read (so rotate before removing a key)
  c.reloadKeys({ CHAT_ENCRYPTION_KEYS: `2:${KEY2}` });
  assert.throws(() => c.decryptBody(old, c.aadFor('dm_messages', THREAD, MSG)), /unknown key id 1/);
  assert.equal(c.decryptBody(fresh, c.aadFor('dm_messages', THREAD, MSG)), 'after rotation');
});

test('readBody: old plain-text rows still show, unreadable rows say so instead of failing', () => {
  assert.equal(c.readBody({ body: 'from before 010', body_enc: null }, 'dm_messages', THREAD, MSG), 'from before 010');
  assert.equal(c.readBody({ body: null, body_enc: null }, 'dm_messages', THREAD, MSG), null);
  const moved = c.sealBody('x', 'dm_messages', OTHER, MSG);
  assert.equal(c.readBody({ body: null, body_enc: moved }, 'dm_messages', THREAD, MSG), c.UNAVAILABLE);
});

test('bad key settings stop the server with a clear message (and no key material)', () => {
  assert.throws(() => c.loadKeys({}), /CHAT_ENCRYPTION_KEYS is not set/);
  assert.throws(() => c.loadKeys({ CHAT_ENCRYPTION_KEYS: '1:c2hvcnQ=' }), /must be 32 bytes/);
  assert.throws(() => c.loadKeys({ CHAT_ENCRYPTION_KEYS: `0:${KEY1}` }), /1 to 255/);
  assert.throws(() => c.loadKeys({ CHAT_ENCRYPTION_KEYS: `1:${KEY1},1:${KEY2}` }), /listed twice/);
  assert.throws(() => c.loadKeys({ CHAT_ENCRYPTION_KEYS: `1:${KEY1}`, CHAT_ENCRYPTION_ACTIVE_KEY: '3' }), /must be one of/);
  try {
    c.loadKeys({ CHAT_ENCRYPTION_KEYS: '1:c2hvcnQ=' });
  } catch (err) {
    assert.ok(!err.message.includes('c2hvcnQ'));
  }
  // Without an active id, the highest one is used
  assert.equal(c.loadKeys({ CHAT_ENCRYPTION_KEYS: `1:${KEY1},2:${KEY2}` }).activeId, 2);
});
