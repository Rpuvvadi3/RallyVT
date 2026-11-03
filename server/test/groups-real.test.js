// Groups checks that only real PostgreSQL can prove (races, constraints, cascades). Skipped unless TEST_DATABASE_URL points at a
// local database.
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node --test test/groups-real.test.js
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
const create = (u, over = {}) => call('POST', '/groups', u, { name: 'VT Soccer', type: 'intramural', description: 'Fall league', ...over });
const sqlCode = (p) => p.then(() => null, (e) => e.code);

test('the one-owner-per-group index rejects a second owner', real, async () => {
  const a = await newUser(); const b = await newUser();
  const id = (await create(a)).body.group.id;
  await call('POST', `/groups/${id}/join`, b);
  assert.equal(await sqlCode(H.setRole(id, b.id, 'owner')), '23505');
  assert.equal(await H.ownerCount(id), 1);
});

test('simultaneous creates of the same name: exactly one wins, the rest get 409', real, async () => {
  const users = await Promise.all([1, 2, 3, 4, 5, 6].map(() => newUser()));
  const results = await Promise.all(users.map((u, i) => create(u, { name: i % 2 ? ' VT soccer' : 'vt SOCCER ' })));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 5);
  assert.equal(await H.groupCount(), 1);
});

test('simultaneous joins by the same person create one membership', real, async () => {
  const a = await newUser(); const b = await newUser();
  const id = (await create(a)).body.group.id;
  const rs = await Promise.all([1, 2, 3, 4, 5].map(() => call('POST', `/groups/${id}/join`, b)));
  assert.ok(rs.every((r) => r.status === 200));
  assert.equal(await H.membershipCount(b.id), 1);
});

test('owner and a member leaving at the same moment never leave 0 or 2 owners', real, async () => {
  for (let round = 0; round < 5; round++) {
    await H.reset();
    const a = await newUser(); const b = await newUser(); const c = await newUser();
    const id = (await create(a, { name: `Race ${round}` })).body.group.id;
    await call('POST', `/groups/${id}/join`, b);
    await call('POST', `/groups/${id}/join`, c);
    const rs = await Promise.all([call('POST', `/groups/${id}/leave`, a), call('POST', `/groups/${id}/leave`, b)]);
    assert.deepEqual(rs.map((r) => r.status), [200, 200], `round ${round}`);
    assert.equal(await H.ownerCount(id), 1, `round ${round}`);
    const g = (await call('GET', `/groups/${id}`, c)).body.group;
    assert.deepEqual([g.memberCount, g.myRole, g.ownerId], [1, 'owner', c.id], `round ${round}`);
  }
});

test('deleting a user removes their groups and memberships (ON DELETE CASCADE)', real, async () => {
  const a = await newUser(); const b = await newUser();
  const id = (await create(a)).body.group.id;
  await call('POST', `/groups/${id}/join`, b);
  await H.db.query('DELETE FROM users WHERE id = $1', [a.id]);
  assert.equal((await call('GET', `/groups/${id}`, b)).status, 404);
  assert.equal(await H.membershipCount(b.id), 0);
});

test('"_" in a search is literal', real, async () => {
  const a = await newUser();
  await create(a, { name: 'Under_score', description: null });
  await create(a, { name: 'UnderXscore', description: null });
  assert.deepEqual((await call('GET', '/groups?q=r_s', a)).body.groups.map((g) => g.name), ['Under_score']);
});

test('schema pieces reserved for chat and group events behave', real, async () => {
  const a = await newUser(); const b = await newUser();
  const gid = (await create(a)).body.group.id;
  const q = (sql, p) => H.db.query(sql, p);
  // chat: seq increases, a retried send (same client_id) is rejected, an empty body is rejected
  const cid = uid();
  const ins = 'INSERT INTO group_messages (group_id, sender_id, body, client_id) VALUES ($1,$2,$3,$4)';
  const m1 = (await q(`${ins} RETURNING seq::int`, [gid, a.id, 'hi', cid])).rows[0].seq;
  const m2 = (await q(`${ins} RETURNING seq::int`, [gid, a.id, 'again', uid()])).rows[0].seq;
  assert.ok(m2 > m1);
  assert.equal(await sqlCode(q(ins, [gid, a.id, 'dup', cid])), '23505');
  assert.equal(await sqlCode(q(ins, [gid, a.id, '   ', uid()])), '23514');
  // group events: an event belongs to at most one group
  const ev = (await q(
    `INSERT INTO events (host_id, title, starts_at, location_name, latitude, longitude)
     VALUES ($1, 'Test rally', now() + interval '1 day', 'Drillfield', 37.2284, -80.4234) RETURNING id`,
    [a.id],
  )).rows[0].id;
  await q('INSERT INTO group_events (group_id, event_id, added_by) VALUES ($1,$2,$3)', [gid, ev, a.id]);
  const gid2 = (await create(b, { name: 'Other group' })).body.group.id;
  assert.equal(await sqlCode(q('INSERT INTO group_events (group_id, event_id, added_by) VALUES ($1,$2,$3)', [gid2, ev, b.id])), '23505');
  // deleting the event removes the link; deleting the group removes its messages
  await q('DELETE FROM events WHERE id = $1', [ev]);
  assert.equal((await q('SELECT count(*)::int AS n FROM group_events WHERE group_id = $1', [gid])).rows[0].n, 0);
  await call('POST', `/groups/${gid}/leave`, a); // sole member -> group deleted
  assert.equal((await q('SELECT count(*)::int AS n FROM group_messages WHERE group_id = $1', [gid])).rows[0].n, 0);
});
