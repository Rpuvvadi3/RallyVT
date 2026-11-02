// Isolated tests for /groups. No database is touched: ../src/db is replaced by a small in-memory fake that understands
// the exact statements groups/routes.js sends. Run with:  node --test test/
process.env.DATABASE_URL = 'postgres://fake:fake@127.0.0.1:1/fake'; // never connected to; dotenv does not override it
process.env.JWT_SECRET = 'test-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { state, uid, install } = require('./fake-db');
install();

const app = require('../src/app');
const { signSession } = require('../src/auth/tokens');

// ---- helpers ----------------------------------------------------------------------------------------------------
let server, base;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
test.beforeEach(() => { state.users.clear(); state.groups = []; state.members = []; });

function newUser() {
  const id = uid();
  state.users.add(id);
  return { id, token: signSession(id) };
}
async function call(method, url, user, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${user.token}` } : {}) },
    body: body === undefined || method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const create = (u, over = {}) => call('POST', '/groups', u, { name: 'VT Soccer', type: 'intramural', description: 'Fall league', ...over });

// ---- tests ------------------------------------------------------------------------------------------------------
test('every groups endpoint requires login', async () => {
  for (const [m, u] of [['POST', '/groups'], ['GET', '/groups'], ['GET', '/groups/mine'], ['GET', `/groups/${uid()}`], ['GET', `/groups/${uid()}/members`], ['POST', `/groups/${uid()}/join`], ['POST', `/groups/${uid()}/leave`]]) {
    assert.equal((await call(m, u, null, {})).status, 401, `${m} ${u}`);
  }
  assert.equal((await call('GET', '/groups', { token: 'garbage' })).status, 401);
});

test('create: caller becomes owner and sole member', async () => {
  const a = newUser();
  const r = await create(a);
  assert.equal(r.status, 201);
  assert.deepEqual([r.body.group.ownerId, r.body.group.myRole, r.body.group.memberCount, r.body.group.isMember], [a.id, 'owner', 1, true]);
  assert.equal(r.body.group.type, 'intramural');
});

test('create: validation', async () => {
  const a = newUser();
  assert.equal((await create(a, { name: 'x' })).status, 400);
  assert.equal((await create(a, { name: 'x'.repeat(61) })).status, 400);
  assert.equal((await create(a, { name: '   ' })).status, 400);
  assert.equal((await create(a, { type: 'sports' })).status, 400);
  assert.equal((await create(a, { description: 'd'.repeat(501) })).status, 400);
  assert.equal((await create(a, { name: 5 })).status, 400);
  assert.equal((await call('POST', '/groups', a, '{bad json')).status, 400);
  const d = await call('POST', '/groups', a, { name: 'Defaults' });
  assert.equal(d.body.group.type, 'other');
  assert.equal(d.body.group.description, null);
});

test('create: duplicate names rejected, ignoring case and spaces', async () => {
  const a = newUser(); const b = newUser();
  assert.equal((await create(a)).status, 201);
  const dup = await create(b, { name: '  vt SOCCER ' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'name-taken');
  assert.equal(state.groups.length, 1);
});

test('create: token for a deleted user is a 401, not a 500', async () => {
  const ghost = { token: signSession(uid()) };
  assert.equal((await create(ghost)).status, 401);
});

test('list/search/filter/paginate; wildcard characters are literal', async () => {
  const a = newUser();
  await create(a, { name: 'Soccer', type: 'intramural', description: null });
  await create(a, { name: 'Chess Club', type: 'club', description: 'plays soccer-chess' });
  await create(a, { name: '100% Fun', type: 'other', description: null });
  await create(a, { name: 'Zebra', type: 'other', description: null });
  const names = (r) => r.body.groups.map((g) => g.name);
  assert.deepEqual(names(await call('GET', '/groups', a)), ['100% Fun', 'Chess Club', 'Soccer', 'Zebra']);
  assert.deepEqual(names(await call('GET', '/groups?q=soccer', a)), ['Chess Club', 'Soccer']);
  assert.deepEqual(names(await call('GET', '/groups?type=club', a)), ['Chess Club']);
  assert.deepEqual(names(await call('GET', '/groups?q=%25', a)), ['100% Fun']); // "%" matches only a literal percent
  assert.deepEqual(names(await call('GET', '/groups?limit=2&offset=1', a)), ['Chess Club', 'Soccer']);
  assert.equal((await call('GET', '/groups?type=bogus', a)).status, 400);
});

test('details: non-members see public info; unknown or malformed id is 404', async () => {
  const a = newUser(); const b = newUser();
  const id = (await create(a)).body.group.id;
  const r = await call('GET', `/groups/${id}`, b);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.group.isMember, r.body.group.myRole, r.body.group.memberCount], [false, null, 1]);
  assert.equal((await call('GET', `/groups/${uid()}`, b)).status, 404);
  assert.equal((await call('GET', '/groups/not-a-uuid', b)).status, 404);
});

test('join: works, is idempotent, 404 for unknown group', async () => {
  const a = newUser(); const b = newUser();
  const id = (await create(a)).body.group.id;
  const j1 = await call('POST', `/groups/${id}/join`, b);
  assert.equal(j1.status, 200);
  assert.deepEqual([j1.body.group.myRole, j1.body.group.memberCount], ['member', 2]);
  const j2 = await call('POST', `/groups/${id}/join`, b);
  assert.equal(j2.body.group.memberCount, 2);
  assert.equal(state.members.filter((m) => m.user_id === b.id).length, 1);
  // joining as the owner must not demote them
  assert.equal((await call('POST', `/groups/${id}/join`, a)).body.group.myRole, 'owner');
  assert.equal((await call('POST', `/groups/${uid()}/join`, b)).status, 404);
});

test('members list: members only, owner first', async () => {
  const a = newUser(); const b = newUser(); const c = newUser();
  const id = (await create(a)).body.group.id;
  await call('POST', `/groups/${id}/join`, b);
  assert.equal((await call('GET', `/groups/${id}/members`, c)).status, 403);
  const r = await call('GET', `/groups/${id}/members`, b);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.members.map((m) => [m.userId, m.role]), [[a.id, 'owner'], [b.id, 'member']]);
  assert.equal((await call('GET', `/groups/${uid()}/members`, b)).status, 404);
});

test('mine: only my groups', async () => {
  const a = newUser(); const b = newUser();
  const g1 = (await create(a, { name: 'One' })).body.group.id;
  await create(b, { name: 'Two' });
  await call('POST', `/groups/${g1}/join`, b);
  assert.deepEqual((await call('GET', '/groups/mine', b)).body.groups.map((g) => g.name), ['One', 'Two']);
  assert.deepEqual((await call('GET', '/groups/mine', a)).body.groups.map((g) => g.name), ['One']);
  assert.deepEqual((await call('GET', '/groups/mine', newUser())).body.groups, []);
});

test('leave: member leaves; non-member and unknown group are rejected', async () => {
  const a = newUser(); const b = newUser(); const c = newUser();
  const id = (await create(a)).body.group.id;
  await call('POST', `/groups/${id}/join`, b);
  const r = await call('POST', `/groups/${id}/leave`, b);
  assert.deepEqual([r.status, r.body.groupDeleted, r.body.newOwnerId], [200, false, null]);
  assert.equal((await call('GET', `/groups/${id}`, a)).body.group.memberCount, 1);
  assert.equal((await call('POST', `/groups/${id}/leave`, c)).status, 400);
  assert.equal((await call('POST', `/groups/${id}/leave`, b)).status, 400); // already left
  assert.equal((await call('POST', `/groups/${uid()}/leave`, b)).status, 404);
});

test('owner leaves: ownership passes to an admin first, else the longest-standing member', async () => {
  const a = newUser(); const b = newUser(); const c = newUser(); const d = newUser();
  const id = (await create(a)).body.group.id;
  for (const u of [b, c, d]) await call('POST', `/groups/${id}/join`, u);
  state.members.find((m) => m.user_id === d.id).role = 'admin'; // d joined last but is an admin
  const r = await call('POST', `/groups/${id}/leave`, a);
  assert.deepEqual([r.status, r.body.groupDeleted, r.body.newOwnerId], [200, false, d.id]);
  const g = (await call('GET', `/groups/${id}`, d)).body.group;
  assert.deepEqual([g.ownerId, g.myRole, g.memberCount], [d.id, 'owner', 3]);
  assert.equal(state.members.filter((m) => m.group_id === id && m.role === 'owner').length, 1);
  // no admins left: next owner is the earliest joiner (b)
  const r2 = await call('POST', `/groups/${id}/leave`, d);
  assert.equal(r2.body.newOwnerId, b.id);
});

test('last member (the owner) leaving deletes the group and frees the name', async () => {
  const a = newUser(); const b = newUser();
  const id = (await create(a)).body.group.id;
  const r = await call('POST', `/groups/${id}/leave`, a);
  assert.deepEqual([r.status, r.body.groupDeleted], [200, true]);
  assert.equal((await call('GET', `/groups/${id}`, a)).status, 404);
  assert.equal((await create(b)).status, 201);
});

test('existing Event Creation routes still mount and are still guarded', async () => {
  assert.equal((await call('POST', '/events', null, {})).status, 401);
  assert.equal((await call('GET', '/event-draft', null)).status, 401);
  assert.equal((await call('GET', '/places/search?q=x', null)).status, 401);
});
