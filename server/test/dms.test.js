// Direct messages API (/dms) against REAL PostgreSQL. Skipped unless TEST_DATABASE_URL points at a local database
// with migrations 001-008 applied.
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node --test test/dms.test.js
const H = require('./harness');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = require('../src/app');
const { uid, newUser } = H;
const real = { skip: !H.REAL && 'needs TEST_DATABASE_URL (real PostgreSQL)' };

let server, base;
test.before(async () => {
  await H.lock();
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server.close();
  await H.reset();
  await H.close();
});
test.beforeEach(() => H.reset());

async function call(method, url, user, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${user.token}` } : {}) },
    body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const send = (from, to, body, clientId = uid()) => call('POST', `/dms/${to.id}/messages`, from, { body, clientId });
const read = (me, other, qs = '') => call('GET', `/dms/${other.id}/messages${qs}`, me);
const list = async (me) => (await call('GET', '/dms', me)).body.conversations;
const bodies = (r) => r.body.messages.map((m) => m.body);

async function befriend(a, b) {
  assert.equal((await call('POST', `/friends/${b.id}/request`, a)).status < 300, true);
  assert.equal((await call('POST', `/friends/${a.id}/accept`, b)).status < 300, true);
}

// Two friends; a has a profile, b doesn't
async function friends() {
  const a = await newUser();
  const b = await newUser();
  await H.db.query(`INSERT INTO profiles (user_id, full_name, photo_url) VALUES ($1, 'Alice Hokie', '/uploads/a.png')`, [a.id]);
  await befriend(a, b);
  return { a, b };
}

test('login required', real, async () => {
  const other = { id: uid() };
  assert.equal((await call('GET', '/dms', null)).status, 401);
  assert.equal((await read(null, other)).status, 401);
  assert.equal((await send(null, other, 'hi')).status, 401);
});

test('friends exchange messages and both see the same conversation, newest first', real, async () => {
  const { a, b } = await friends();
  const empty = await read(a, b);
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.messages, []);
  assert.equal(empty.body.conversation.canPost, true);
  assert.equal(empty.body.conversation.person.id, b.id);

  const m1 = await send(a, b, 'Want to play pickup tonight?');
  const m2 = await send(b, a, 'Yes, 7pm at McComas');
  assert.deepEqual([m1.status, m2.status], [201, 201]);
  assert.equal(m1.body.message.senderId, a.id);
  assert.equal(m1.body.message.recipientId, b.id);
  assert.ok(m1.body.message.clientId);

  assert.deepEqual(bodies(await read(a, b)), ['Yes, 7pm at McComas', 'Want to play pickup tonight?']);
  assert.deepEqual(bodies(await read(b, a)), bodies(await read(a, b)));
  assert.equal((await read(b, a)).body.conversation.person.fullName, 'Alice Hokie');

  // Messaging from either side uses one thread
  const { rows } = await H.db.query('SELECT count(*)::int AS n FROM dm_threads WHERE $1 IN (user_a, user_b)', [a.id]);
  assert.equal(rows[0].n, 1);
});

test('the conversation list shows the latest message and unread count, and reading clears it', real, async () => {
  const { a, b } = await friends();
  assert.deepEqual(await list(a), []);
  await send(a, b, 'one');
  await send(a, b, 'two');

  const [forB] = await list(b);
  assert.equal(forB.person.id, a.id);
  assert.equal(forB.unreadCount, 2);
  assert.equal(forB.lastMessage.body, 'two');
  assert.equal(forB.canPost, true);
  const [forA] = await list(a);
  assert.equal(forA.unreadCount, 0, 'your own messages are never unread');

  assert.equal((await call('POST', `/dms/${a.id}/read`, b)).status, 200);
  assert.equal((await list(b))[0].unreadCount, 0);

  // Newest activity first across conversations
  const c = await newUser();
  await befriend(b, c);
  await send(c, b, 'hey from c');
  assert.deepEqual((await list(b)).map((x) => x.person.id), [c.id, a.id]);
});

test('only friends can message; strangers, yourself and unknown people are refused', real, async () => {
  const a = await newUser();
  const stranger = await newUser();
  const s = await send(a, stranger, 'hi');
  assert.equal(s.status, 403);
  assert.equal(s.body.code, 'not-friends');
  assert.equal((await read(a, stranger)).status, 403);
  assert.equal((await send(a, a, 'me')).status, 404);
  assert.equal((await send(a, { id: uid() }, 'ghost')).status, 404);
  assert.equal((await call('GET', '/dms/not-a-uuid/messages', a)).status, 404);

  // a pending request isn't enough
  await call('POST', `/friends/${stranger.id}/request`, a);
  assert.equal((await send(a, stranger, 'hi')).status, 403);
});

test('after unfriending, both keep the history but the conversation is read-only', real, async () => {
  const { a, b } = await friends();
  await send(a, b, 'before');
  assert.equal((await call('DELETE', `/friends/${b.id}`, a)).status < 300, true);

  const r = await read(b, a);
  assert.equal(r.status, 200);
  assert.deepEqual(bodies(r), ['before']);
  assert.equal(r.body.conversation.canPost, false);
  assert.equal((await send(b, a, 'after')).status, 403);
  assert.equal((await list(a))[0].canPost, false);
});

test('older pages with before= stitch together', real, async () => {
  const { a, b } = await friends();
  for (let i = 1; i <= 5; i++) await send(i % 2 ? a : b, i % 2 ? b : a, `m${i}`);
  const p1 = await read(a, b, '?limit=2');
  assert.deepEqual([bodies(p1), p1.body.hasMore], [['m5', 'm4'], true]);
  const p2 = await read(a, b, `?limit=2&before=${p1.body.messages[1].id}`);
  assert.deepEqual([bodies(p2), p2.body.hasMore], [['m3', 'm2'], true]);
  const p3 = await read(a, b, `?limit=2&before=${p2.body.messages[1].id}`);
  assert.deepEqual([bodies(p3), p3.body.hasMore], [['m1'], false]);
});

test('you can delete your own messages but not theirs', real, async () => {
  const { a, b } = await friends();
  const mine = (await send(a, b, 'oops')).body.message;
  const theirs = (await send(b, a, 'keep this')).body.message;

  assert.equal((await call('DELETE', `/dms/${b.id}/messages/${theirs.id}`, a)).status, 403);
  assert.equal((await call('DELETE', `/dms/${b.id}/messages/${mine.id}`, a)).status, 200);
  assert.equal((await call('DELETE', `/dms/${b.id}/messages/${uid()}`, a)).status, 404);

  const seen = (await read(b, a)).body.messages;
  assert.deepEqual(seen.map((m) => [m.body, m.deleted]), [['keep this', false], [null, true]]);
  // deleted messages don't count as unread
  assert.equal((await list(b))[0].unreadCount, 0);
});

test('empty and overly long messages are rejected', real, async () => {
  const { a, b } = await friends();
  assert.equal((await send(a, b, '   ')).body.code, 'empty');
  assert.equal((await send(a, b, 'x'.repeat(2001))).body.code, 'too-long');
  assert.equal((await send(a, b, '  trimmed  ')).body.message.body, 'trimmed');
});
