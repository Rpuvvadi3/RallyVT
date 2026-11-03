// Event drafts (004_event_drafts.sql) against REAL PostgreSQL. Skipped unless TEST_DATABASE_URL points at a local database,
// because the fake database doesn't implement drafts.
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node --test test/drafts.test.js
const H = require('./harness');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = require('../src/app');
const { signSession } = require('../src/auth/tokens');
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
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const form = (over = {}) => ({ v: 1, title: 'Pickup soccer', description: 'Bring water', category: 'sports', locationName: 'Drillfield', tags: ['soccer', 'pickup'], ...over });
const code = (p) => p.then(() => null, (e) => e.code);
const draftCount = async (userId) => (await H.db.query('SELECT count(*)::int AS n FROM event_drafts WHERE user_id = $1', [userId])).rows[0].n;

test('requires login', real, async () => {
  assert.equal((await call('GET', '/event-draft', null)).status, 401);
  assert.equal((await call('PUT', '/event-draft', null, { data: form() })).status, 401);
});

test('no draft yet -> null', real, async () => {
  const a = await newUser();
  const r = await call('GET', '/event-draft', a);
  assert.deepEqual([r.status, r.body], [200, { draft: null }]);
});

test('save then restore: the form comes back exactly as saved (jsonb round trip)', real, async () => {
  const a = await newUser();
  const data = form({ unicode: 'Hokies \u{1F983} café', nested: { a: [1, 2, { b: null }] }, deadline: '2026-11-04T18:30:00.000Z' });
  const put = await call('PUT', '/event-draft', a, { data });
  assert.equal(put.status, 200);
  assert.ok(put.body.updatedAt);
  const got = await call('GET', '/event-draft', a);
  assert.deepEqual(got.body.draft.data, data);
  assert.equal(got.body.draft.updatedAt, put.body.updatedAt);
});

test('saving again replaces the draft (one per user) and moves updatedAt forward', real, async () => {
  const a = await newUser();
  const first = await call('PUT', '/event-draft', a, { data: form({ title: 'First' }) });
  await new Promise((r) => setTimeout(r, 15));
  const second = await call('PUT', '/event-draft', a, { data: form({ title: 'Second' }) });
  assert.ok(new Date(second.body.updatedAt) > new Date(first.body.updatedAt));
  assert.equal((await call('GET', '/event-draft', a)).body.draft.data.title, 'Second');
  assert.equal(await draftCount(a.id), 1);
});

test('drafts are private to their owner', real, async () => {
  const a = await newUser(); const b = await newUser();
  await call('PUT', '/event-draft', a, { data: form({ title: 'Secret plan' }) });
  assert.equal((await call('GET', '/event-draft', b)).body.draft, null);
  await call('DELETE', '/event-draft', b); // b deleting does not touch a's draft
  assert.equal((await call('GET', '/event-draft', a)).body.draft.data.title, 'Secret plan');
});

test('delete removes it; deleting twice is fine', real, async () => {
  const a = await newUser();
  await call('PUT', '/event-draft', a, { data: form() });
  assert.deepEqual((await call('DELETE', '/event-draft', a)).body, { ok: true });
  assert.equal((await call('GET', '/event-draft', a)).body.draft, null);
  assert.equal((await call('DELETE', '/event-draft', a)).status, 200);
});

test('validation: bad shape, wrong version, oversize (API and table CHECK)', real, async () => {
  const a = await newUser();
  assert.equal((await call('PUT', '/event-draft', a, {})).status, 400);
  assert.equal((await call('PUT', '/event-draft', a, { data: [1] })).status, 400);
  assert.equal((await call('PUT', '/event-draft', a, { data: { title: 'no version' } })).status, 400);
  assert.equal((await call('PUT', '/event-draft', a, { data: form({ pad: 'x'.repeat(20001) }) })).status, 413);
  // the table itself also refuses what the API would never send
  assert.equal(await code(H.db.query(`INSERT INTO event_drafts (user_id, data) VALUES ($1, '[1]'::jsonb)`, [a.id])), '23514');
  assert.equal(await code(H.db.query('INSERT INTO event_drafts (user_id, data) VALUES ($1, $2::jsonb)', [a.id, JSON.stringify({ pad: 'x'.repeat(20001) })])), '23514');
});

test('deleting the user deletes their draft (ON DELETE CASCADE)', real, async () => {
  const a = await newUser();
  await call('PUT', '/event-draft', a, { data: form() });
  await H.db.query('DELETE FROM users WHERE id = $1', [a.id]);
  assert.equal(await draftCount(a.id), 0);
});

test('a token for a user that no longer exists cannot save a draft', real, async () => {
  const r = await call('PUT', '/event-draft', { token: signSession(uid()) }, { data: form() });
  assert.ok(r.status >= 400, `got ${r.status}`); // the FK violation must not look like success
});
