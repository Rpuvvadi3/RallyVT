// Chat security against REAL PostgreSQL: encryption at rest, who can read/post/delete/report, blocking, the shared send
// limit, revocation, and the backfill script. Skipped unless TEST_DATABASE_URL points at a local database with
// migrations 001-010 applied.
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node --test test/chat-security-real.test.js
process.env.SECURITY_LOG = 'off';
const H = require('./harness');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFile } = require('child_process');

const app = require('../src/app');
const { signSession } = require('../src/auth/tokens');
const { decryptBody, aadFor, UNAVAILABLE } = require('../src/security/crypto');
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
const q = (sql, p) => H.db.query(sql, p);
const one = async (sql, p) => (await q(sql, p)).rows[0];
const has = (buf, text) => Buffer.isBuffer(buf) && buf.includes(Buffer.from(text));

async function befriend(a, b) {
  assert.ok((await call('POST', `/friends/${b.id}/request`, a)).status < 300);
  assert.ok((await call('POST', `/friends/${a.id}/accept`, b)).status < 300);
}
const dm = (from, to, body) => call('POST', `/dms/${to.id}/messages`, from, { body, clientId: uid() });
const dmRead = (me, other) => call('GET', `/dms/${other.id}/messages`, me);

// An upcoming event hosted by host, with everyone in going RSVP'd
async function rally(host, ...going) {
  const { id } = await one(
    `INSERT INTO events (host_id, title, starts_at, ends_at, location_name, latitude, longitude)
     VALUES ($1, 'Spikeball', now() + interval '1 hour', now() + interval '3 hours', 'Drillfield', 37.2284, -80.4234) RETURNING id`,
    [host.id]
  );
  for (const u of going) await q('INSERT INTO event_rsvps (event_id, user_id) VALUES ($1, $2)', [id, u.id]);
  return id;
}
const evSend = (eventId, user, body) => call('POST', `/events/${eventId}/messages`, user, { body, clientId: uid() });
const evRead = (eventId, user) => call('GET', `/events/${eventId}/messages`, user);

async function group(owner, ...members) {
  const gid = (await call('POST', '/groups', owner, { name: `Sec ${uid().slice(0, 8)}`, type: 'club' })).body.group.id;
  for (const m of members) await call('POST', `/groups/${gid}/join`, m);
  return gid;
}
const grSend = (gid, user, body) => call('POST', `/groups/${gid}/messages`, user, { body, clientId: uid() });
const grRead = (gid, user, qs = '') => call('GET', `/groups/${gid}/messages${qs}`, user);
const report = (user, chatKind, chatId, messageId, reason = 'harassment') =>
  call('POST', '/reports', user, { chatKind, chatId, messageId, reason });

// ---- Encryption at rest ----------------------------------------------------------------------------------------------

test('DMs are stored encrypted, and read back (and previewed) as text', real, async () => {
  const a = await newUser(); const b = await newUser();
  await befriend(a, b);
  const sent = await dm(a, b, 'my dorm is Pritchard 312');
  assert.equal(sent.status, 201);
  const row = await one('SELECT thread_id, body, body_enc FROM dm_messages WHERE id = $1', [sent.body.message.id]);
  assert.equal(row.body, null);
  assert.ok(!has(row.body_enc, 'Pritchard'));
  assert.equal(decryptBody(row.body_enc, aadFor('dm_messages', row.thread_id, sent.body.message.id)), 'my dorm is Pritchard 312');
  assert.equal((await dmRead(b, a)).body.messages[0].body, 'my dorm is Pritchard 312');
  assert.equal((await call('GET', '/dms', b)).body.conversations[0].lastMessage.body, 'my dorm is Pritchard 312');
});

test('event chat (including system lines) and group chat are stored encrypted', real, async () => {
  const host = await newUser(); const guest = await newUser();
  const ev = await rally(host, guest);
  assert.equal((await evSend(ev, guest, 'running 5 min late')).status, 201);
  const { postSystemMessage } = require('../src/chat/messages');
  await postSystemMessage(ev, 'The host changed the time.');
  const evRows = (await q('SELECT body, body_enc FROM event_messages WHERE event_id = $1', [ev])).rows;
  assert.equal(evRows.length, 2);
  for (const r of evRows) assert.ok(r.body === null && !has(r.body_enc, 'late') && !has(r.body_enc, 'host'));
  assert.deepEqual((await evRead(ev, host)).body.messages.map((m) => m.body), ['The host changed the time.', 'running 5 min late']);
  const chats = (await call('GET', '/chats', host)).body.chats;
  assert.equal(chats.find((c) => c.eventId === ev).lastMessage.body, 'The host changed the time.');

  const gid = await group(host, guest);
  assert.equal((await grSend(gid, guest, 'bring cleats')).status, 201);
  const g = await one('SELECT body, body_enc FROM group_messages WHERE group_id = $1', [gid]);
  assert.ok(g.body === null && !has(g.body_enc, 'cleats'));
  assert.deepEqual((await grRead(gid, host)).body.messages.map((m) => m.body), ['bring cleats']);
});

test('an uppercase id in the URL still encrypts and decrypts correctly', real, async () => {
  const a = await newUser(); const b = await newUser();
  const gid = await group(a, b);
  assert.equal((await call('POST', `/groups/${gid.toUpperCase()}/messages`, a, { body: 'CAPS', clientId: uid() })).status, 201);
  assert.deepEqual((await grRead(gid, b)).body.messages.map((m) => m.body), ['CAPS']);
  const ev = await rally(a, b);
  assert.equal((await evSend(ev.toUpperCase(), b, 'caps too')).status, 201);
  assert.equal((await evRead(ev, a)).body.messages[0].body, 'caps too');
});

test('deleting erases the ciphertext too', real, async () => {
  const a = await newUser(); const b = await newUser();
  await befriend(a, b);
  const id = (await dm(a, b, 'oops wrong chat')).body.message.id;
  assert.equal((await call('DELETE', `/dms/${b.id}/messages/${id}`, a)).status, 200);
  const row = await one('SELECT body, body_enc, deleted_at FROM dm_messages WHERE id = $1', [id]);
  assert.ok(row.body === null && row.body_enc === null && row.deleted_at);

  const ev = await rally(a, b);
  const eid = (await evSend(ev, b, 'delete me')).body.message.id;
  assert.equal((await call('DELETE', `/events/${ev}/messages/${eid}`, b)).status, 200);
  const er = await one('SELECT body, body_enc FROM event_messages WHERE id = $1', [eid]);
  assert.ok(er.body === null && er.body_enc === null);
});

test('ciphertext copied onto another message shows "Message unavailable", not the other text', real, async () => {
  const a = await newUser(); const b = await newUser();
  await befriend(a, b);
  const m1 = (await dm(a, b, 'first')).body.message.id;
  const m2 = (await dm(a, b, 'second')).body.message.id;
  await q('UPDATE dm_messages SET body_enc = (SELECT body_enc FROM dm_messages WHERE id = $1) WHERE id = $2', [m1, m2]);
  const shown = (await dmRead(b, a)).body.messages.map((m) => m.body);
  assert.deepEqual(shown, [UNAVAILABLE, 'first']);
});

test('the database refuses a row with both plain text and ciphertext', real, async () => {
  const a = await newUser(); const b = await newUser();
  await befriend(a, b);
  const id = (await dm(a, b, 'x')).body.message.id;
  await assert.rejects(q(`UPDATE dm_messages SET body = 'x' WHERE id = $1`, [id]), { code: '23514' });
});

test('backfill: old plain-text messages read fine before, and are encrypted by the script', real, async () => {
  const a = await newUser(); const b = await newUser();
  await befriend(a, b);
  await dm(a, b, 'new style'); // makes the thread
  const { id: threadId } = await one('SELECT id FROM dm_threads WHERE $1 IN (user_a, user_b)', [a.id]);
  const { id: legacy } = await one(
    `INSERT INTO dm_messages (thread_id, sender_id, body, created_at) VALUES ($1, $2, 'from before 010', now() - interval '1 day') RETURNING id`,
    [threadId, b.id]
  );
  assert.deepEqual((await dmRead(a, b)).body.messages.map((m) => m.body), ['new style', 'from before 010']);

  const out = await new Promise((resolve, reject) =>
    execFile(process.execPath, [path.join(__dirname, '..', 'scripts', 'encrypt-chat-backfill.js')], { env: process.env }, (err, stdout, stderr) =>
      err ? reject(new Error(stderr || err.message)) : resolve(stdout)
    )
  );
  assert.match(out, /dm_messages: encrypted [1-9]/);
  assert.ok(!out.includes('from before 010'), 'the script never prints message text');
  const row = await one('SELECT body, body_enc FROM dm_messages WHERE id = $1', [legacy]);
  assert.ok(row.body === null && !has(row.body_enc, 'before'));
  assert.deepEqual((await dmRead(a, b)).body.messages.map((m) => m.body), ['new style', 'from before 010']);
});

// ---- Who can read, post, delete and report --------------------------------------------------------------------------

test('outsiders can not read, post in, delete from, or report any chat', real, async () => {
  const a = await newUser(); const b = await newUser(); const outsider = await newUser();
  await befriend(a, b);
  const dmId = (await dm(a, b, 'private')).body.message.id;
  assert.equal((await dmRead(outsider, a)).status, 403);
  assert.equal((await dm(outsider, a, 'hi')).status, 403);
  assert.equal((await call('DELETE', `/dms/${a.id}/messages/${dmId}`, outsider)).status, 403);
  assert.equal((await report(outsider, 'dm', a.id, dmId)).status, 404);
  assert.equal((await report(outsider, 'dm', b.id, dmId)).status, 404);

  const ev = await rally(a, b);
  const evId = (await evSend(ev, b, 'members only')).body.message.id;
  assert.equal((await evRead(ev, outsider)).status, 403);
  assert.equal((await evSend(ev, outsider, 'let me in')).status, 403);
  assert.equal((await call('DELETE', `/events/${ev}/messages/${evId}`, outsider)).status, 403);
  assert.equal((await report(outsider, 'event', ev, evId)).status, 404);

  const gid = await group(a, b);
  const gId = (await grSend(gid, b, 'team only')).body.message.id;
  const peek = await grRead(gid, outsider);
  assert.equal(peek.status, 403);
  assert.ok(!JSON.stringify(peek.body).includes('team only'));
  assert.equal((await grSend(gid, outsider, 'hi')).status, 403);
  assert.equal((await report(outsider, 'group', gid, gId)).status, 404);
});

test('a message id from another chat is not found in this one', real, async () => {
  const a = await newUser(); const b = await newUser(); const c = await newUser();
  await befriend(a, b);
  await befriend(a, c);
  const toB = (await dm(a, b, 'for b')).body.message.id;
  // c is a's friend too, but the message belongs to the a-b conversation
  assert.equal((await call('DELETE', `/dms/${a.id}/messages/${toB}`, c)).status, 404);
  assert.equal((await report(c, 'dm', a.id, toB)).status, 404);
});

// ---- Blocking ---------------------------------------------------------------------------------------------------------

test('blocking: no DMs or friend requests either way; history stays readable; unblock restores', real, async () => {
  const a = await newUser(); const b = await newUser();
  await befriend(a, b);
  await dm(b, a, 'before the block');
  const blocked = await call('POST', `/users/${b.id}/block`, a);
  assert.equal(blocked.status, 200);
  assert.equal(blocked.body.blockedByMe, true);
  assert.equal(blocked.body.friendStatus, 'friends', 'blocking does not unfriend');

  assert.equal((await dm(b, a, 'hello?')).body.code, 'blocked');
  assert.equal((await dm(a, b, 'hello?')).body.code, 'blocked');
  const hist = await dmRead(b, a);
  assert.equal(hist.status, 200);
  assert.equal(hist.body.conversation.canPost, false);
  assert.deepEqual(hist.body.messages.map((m) => m.body), ['before the block']);
  assert.equal((await call('GET', '/dms', a)).body.conversations[0].canPost, false);
  assert.deepEqual((await call('GET', '/users/blocked', a)).body.people.map((p) => p.id), [b.id]);
  assert.equal((await call('GET', `/users/${b.id}`, a)).body.blockedByMe, true);

  const c = await newUser();
  await call('POST', `/users/${c.id}/block`, a);
  assert.equal((await call('POST', `/friends/${a.id}/request`, c)).status, 403);
  assert.equal((await call('POST', `/friends/${c.id}/request`, a)).status, 403);

  assert.equal((await call('DELETE', `/users/${b.id}/block`, a)).status, 200);
  assert.equal((await dm(b, a, 'we good?')).status, 201);
  assert.equal((await call('POST', `/users/${a.id}/block`, a)).status, 400);
});

test('blocking withdraws pending friend requests between the two', real, async () => {
  const a = await newUser(); const b = await newUser();
  await call('POST', `/friends/${a.id}/request`, b);
  await call('POST', `/users/${b.id}/block`, a);
  const { n } = await one(
    'SELECT count(*)::int AS n FROM friendships WHERE $1 IN (requester_id, addressee_id) AND $2 IN (requester_id, addressee_id)',
    [a.id, b.id]
  );
  assert.equal(n, 0);
});

test('blocking hides the blocked person in event and group chats, for the blocker only', real, async () => {
  const host = await newUser(); const troll = await newUser(); const other = await newUser();
  const ev = await rally(host, troll, other);
  await call('POST', `/users/${troll.id}/block`, host);
  await evSend(ev, other, 'hi all');
  await evSend(ev, troll, 'spam spam');
  assert.deepEqual((await evRead(ev, host)).body.messages.map((m) => m.body), ['hi all']);
  assert.deepEqual((await evRead(ev, other)).body.messages.map((m) => m.body), ['spam spam', 'hi all']);
  const preview = (await call('GET', '/chats', host)).body.chats.find((c) => c.eventId === ev);
  assert.equal(preview.lastMessage.body, 'hi all');
  assert.equal(preview.unreadCount, 1);

  const gid = await group(host, troll, other);
  await grSend(gid, troll, 'more spam');
  const seen = await grRead(gid, host);
  assert.deepEqual(seen.body.messages, []);
  assert.ok(seen.body.lastSeq > 0, 'the cursor still moves past hidden messages');
  assert.deepEqual((await grRead(gid, other)).body.messages.map((m) => m.body), ['more spam']);
});

// ---- Reports ----------------------------------------------------------------------------------------------------------

test('reports: members report others\' messages once; the text is kept encrypted even after deletion', real, async () => {
  const host = await newUser(); const sender = await newUser();
  const ev = await rally(host, sender);
  const mid = (await evSend(ev, sender, 'something nasty')).body.message.id;
  assert.equal((await report(host, 'event', ev, mid)).status, 201);
  assert.equal((await report(host, 'event', ev, mid)).body.alreadyReported, true);
  assert.equal((await report(sender, 'event', ev, mid)).status, 400, "can't report your own");
  assert.equal((await report(host, 'event', ev, mid, 'because')).status, 400, 'reason must be from the list');

  await call('DELETE', `/events/${ev}/messages/${mid}`, sender);
  const r = await one('SELECT id, reported_user_id, body_enc FROM message_reports WHERE message_id = $1', [mid]);
  assert.equal(r.reported_user_id, sender.id);
  assert.ok(!has(r.body_enc, 'nasty'));
  assert.equal(decryptBody(r.body_enc, aadFor('message_reports', r.id, mid)), 'something nasty');
});

// ---- Limits and sessions ------------------------------------------------------------------------------------------------

test('every chat shares one send limit: 10 messages per 10 seconds per person', real, async () => {
  const a = await newUser(); const b = await newUser();
  const gid = await group(a, b);
  for (let i = 0; i < 10; i++) assert.equal((await grSend(gid, a, `m${i}`)).status, 201);
  const limited = await grSend(gid, a, 'one too many');
  assert.equal(limited.status, 429);
  assert.equal(limited.body.code, 'rate-limited');
  const ev = await rally(a, b);
  assert.equal((await evSend(ev, a, 'still limited')).status, 429, 'the limit is per person across chats');
  assert.equal((await grSend(gid, b, 'b is fine')).status, 201);
  // A retried send (same clientId) is not a new message, so it isn't refused
  const cid = uid();
  const c = await newUser();
  await call('POST', `/groups/${gid}/join`, c);
  for (let i = 0; i < 9; i++) await grSend(gid, c, `c${i}`);
  assert.equal((await call('POST', `/groups/${gid}/messages`, c, { body: 'tenth', clientId: cid })).status, 201);
  assert.equal((await call('POST', `/groups/${gid}/messages`, c, { body: 'tenth', clientId: cid })).status, 200);
});

test('logout-all and deleted accounts end sessions on the real database too', real, async () => {
  const a = await newUser();
  const second = signSession(a.id, 0);
  assert.equal((await call('POST', '/auth/logout-all', a)).status, 200);
  assert.equal((await call('GET', '/dms', { token: second })).status, 401);
  const { token_version: v } = await one('SELECT token_version FROM users WHERE id = $1', [a.id]);
  assert.equal(v, 1);
  assert.equal((await call('GET', '/dms', { token: signSession(a.id, 1) })).status, 200);

  const gone = await newUser();
  await q('DELETE FROM users WHERE id = $1', [gone.id]);
  assert.equal((await call('GET', '/dms', gone)).status, 401);
});
