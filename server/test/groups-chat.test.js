// Group chat API (GET/POST /groups/:id/messages) against REAL PostgreSQL. Skipped unless TEST_DATABASE_URL points at a local database.
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node --test test/groups-chat.test.js
// The race tests below fire bursts of 40 sends, so this file lifts the per-person send limit. The limit itself is
// tested in chat-security-real.test.js.
process.env.CHAT_SEND_LIMIT = '1000';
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
    body: body === undefined || method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const makeGroup = async (owner, name = 'Chat Group') => (await call('POST', '/groups', owner, { name, type: 'club' })).body.group.id;
const send = (gid, user, body, clientId = uid()) => call('POST', `/groups/${gid}/messages`, user, { body, clientId });
const read = (gid, user, qs = '') => call('GET', `/groups/${gid}/messages${qs}`, user);
const storedCount = async (gid) => (await H.db.query('SELECT count(*)::int AS n FROM group_messages WHERE group_id = $1', [gid])).rows[0].n;
const bodies = (r) => r.body.messages.map((m) => m.body);

// a group with an owner (a, who has a profile) and a joined member (b, no profile)
async function pair() {
  const a = await newUser(); const b = await newUser();
  await H.db.query(`INSERT INTO profiles (user_id, full_name, photo_url) VALUES ($1, 'Alice Hokie', '/uploads/a.png')`, [a.id]);
  const gid = await makeGroup(a);
  await call('POST', `/groups/${gid}/join`, b);
  return { a, b, gid };
}

test('login required', real, async () => {
  const gid = uid();
  assert.equal((await read(gid, null)).status, 401);
  assert.equal((await send(gid, null, 'hi')).status, 401);
});

test('two members exchange messages; both see them in order with sender info', real, async () => {
  const { a, b, gid } = await pair();
  const m1 = await send(gid, a, 'Anyone up for Tuesday?');
  const m2 = await send(gid, b, 'Yes! 7pm at the Rec fields');
  const m3 = await send(gid, a, 'See you there');
  assert.deepEqual([m1.status, m2.status, m3.status], [201, 201, 201]);
  assert.ok(m1.body.message.seq < m2.body.message.seq && m2.body.message.seq < m3.body.message.seq);

  const asA = await read(gid, a);
  const asB = await read(gid, b);
  assert.deepEqual(bodies(asA), ['Anyone up for Tuesday?', 'Yes! 7pm at the Rec fields', 'See you there']);
  assert.deepEqual(bodies(asB), bodies(asA));
  assert.deepEqual(asA.body.messages.map((m) => m.mine), [true, false, true]);
  assert.deepEqual(asB.body.messages.map((m) => m.mine), [false, true, false]);
  const first = asA.body.messages[0];
  assert.deepEqual(first.sender, { id: a.id, name: 'Alice Hokie', photoUrl: '/uploads/a.png' });
  assert.equal(asA.body.messages[1].sender.id, b.id);
  assert.ok(asA.body.messages[1].sender.name, 'a sender without a profile still gets a display name');
  assert.ok(first.id && first.clientId && first.createdAt && Number.isInteger(first.seq));
  assert.equal(asA.body.hasMore, false);
  assert.equal(asA.body.lastSeq, m3.body.message.seq);
});

test('messages persist: they are read back from the database, not from memory', real, async () => {
  const { a, gid } = await pair();
  await send(gid, a, 'saved for later');
  const row = (await H.db.query('SELECT body, body_enc, sender_id FROM group_messages WHERE group_id = $1', [gid])).rows;
  assert.equal(row.length, 1);
  assert.equal(row[0].sender_id, a.id);
  // Stored encrypted (010_security.sql): no plain text column, and the ciphertext doesn't contain the words
  assert.equal(row[0].body, null);
  assert.ok(Buffer.isBuffer(row[0].body_enc) && !row[0].body_enc.includes(Buffer.from('saved for later')));
  assert.deepEqual(bodies(await read(gid, a)), ['saved for later']);
});

test('the latest page, then older pages with before=, stitch together in chronological order', real, async () => {
  const { a, b, gid } = await pair();
  const all = [];
  for (let i = 1; i <= 7; i++) {
    await send(gid, i % 2 ? a : b, `m${i}`);
    all.push(`m${i}`);
  }
  const p1 = await read(gid, a, '?limit=3');
  assert.deepEqual(bodies(p1), ['m5', 'm6', 'm7']);
  assert.equal(p1.body.hasMore, true);
  const p2 = await read(gid, a, `?limit=3&before=${p1.body.messages[0].seq}`);
  assert.deepEqual(bodies(p2), ['m2', 'm3', 'm4']);
  assert.equal(p2.body.hasMore, true);
  const p3 = await read(gid, a, `?limit=3&before=${p2.body.messages[0].seq}`);
  assert.deepEqual(bodies(p3), ['m1']);
  assert.equal(p3.body.hasMore, false);
  assert.deepEqual([...bodies(p3), ...bodies(p2), ...bodies(p1)], all);
  // an exact fit has no phantom next page
  assert.equal((await read(gid, a, '?limit=7')).body.hasMore, false);
  // limit is clamped, not an error
  assert.equal((await read(gid, a, '?limit=100000')).status, 200);
  assert.equal((await read(gid, a, '?limit=0')).status, 200);
});

test('polling: after=<lastSeq> returns only new messages, and keeps the cursor when there are none', real, async () => {
  const { a, b, gid } = await pair();
  await send(gid, a, 'one');
  const opened = await read(gid, b);
  let cursor = opened.body.lastSeq;
  const quiet = await read(gid, b, `?after=${cursor}`);
  assert.deepEqual([quiet.status, quiet.body.messages, quiet.body.hasMore, quiet.body.lastSeq], [200, [], false, cursor]);

  await send(gid, a, 'two');
  await send(gid, a, 'three');
  const poll = await read(gid, b, `?after=${cursor}`);
  assert.deepEqual(bodies(poll), ['two', 'three']);
  cursor = poll.body.lastSeq;
  assert.deepEqual((await read(gid, b, `?after=${cursor}`)).body.messages, []);

  // a long gap is fetched in pages: hasMore says "ask again right away", oldest first so the cursor never skips anything
  for (let i = 1; i <= 5; i++) await send(gid, a, `n${i}`);
  const c1 = await read(gid, b, `?after=${cursor}&limit=2`);
  assert.deepEqual([bodies(c1), c1.body.hasMore], [['n1', 'n2'], true]);
  const c2 = await read(gid, b, `?after=${c1.body.lastSeq}&limit=2`);
  assert.deepEqual([bodies(c2), c2.body.hasMore], [['n3', 'n4'], true]);
  const c3 = await read(gid, b, `?after=${c2.body.lastSeq}&limit=2`);
  assert.deepEqual([bodies(c3), c3.body.hasMore], [['n5'], false]);
});

test('retrying a send with the same clientId never duplicates the message', real, async () => {
  const { a, b, gid } = await pair();
  const cid = uid();
  const first = await send(gid, a, 'only once', cid);
  const retry = await send(gid, a, 'only once', cid);
  const again = await send(gid, a, 'only once (edited text is ignored on a retry)', cid);
  assert.deepEqual([first.status, retry.status, again.status], [201, 200, 200]);
  assert.equal(first.body.duplicate, undefined);
  assert.equal(retry.body.duplicate, true);
  assert.equal(retry.body.message.id, first.body.message.id);
  assert.equal(again.body.message.body, 'only once');
  assert.equal(await storedCount(gid), 1);
  // simultaneous retries (a double tap) also collapse to one
  const cid2 = uid();
  const rs = await Promise.all([1, 2, 3, 4, 5].map(() => send(gid, a, 'double tap', cid2)));
  assert.ok(rs.every((r) => r.body.message.id === rs[0].body.message.id));
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal(await storedCount(gid), 2);
  // the id only has to be unique per sender
  assert.equal((await send(gid, b, 'same id, other person', cid)).status, 201);
  assert.equal(await storedCount(gid), 3);
});

test('validation: text, length, clientId, cursors', real, async () => {
  const { a, gid } = await pair();
  const post = (body) => call('POST', `/groups/${gid}/messages`, a, body);
  assert.equal((await post({ clientId: uid() })).status, 400);
  assert.equal((await send(gid, a, '')).status, 400);
  assert.equal((await send(gid, a, '   \n\t ')).status, 400);
  assert.equal((await post({ body: 123, clientId: uid() })).status, 400);
  assert.equal((await post({ body: ['x'], clientId: uid() })).status, 400);
  assert.equal((await send(gid, a, 'x'.repeat(1001))).status, 400);
  assert.equal((await send(gid, a, 'x'.repeat(1000))).status, 201);
  assert.equal((await post({ body: 'no client id' })).status, 400);
  assert.equal((await post({ body: 'bad client id', clientId: 'abc' })).status, 400);
  assert.equal((await post({ body: 'bad client id', clientId: 12345 })).status, 400);
  assert.equal((await call('POST', `/groups/${gid}/messages`, a, '{bad json')).status, 400);
  assert.equal(await storedCount(gid), 1);
  // surrounding whitespace is trimmed; inner text (emoji, newlines, markup) is kept as typed
  const t = await send(gid, a, '  hi \u{1F44B}\nline two <b>x</b>  ');
  assert.equal(t.body.message.body, 'hi \u{1F44B}\nline two <b>x</b>');
  // bad cursors
  for (const qs of ['?after=abc', '?after=-1', '?before=1.5', '?after=1&before=9', '?after=99999999999999999999']) {
    assert.equal((await read(gid, a, qs)).status, 400, qs);
  }
});

test('the sender comes from the token; a senderId in the body is ignored', real, async () => {
  const { a, b, gid } = await pair();
  const r = await call('POST', `/groups/${gid}/messages`, a, { body: 'not from b', clientId: uid(), senderId: b.id, sender_id: b.id, sender: { id: b.id } });
  assert.equal(r.status, 201);
  assert.equal(r.body.message.sender.id, a.id);
  assert.equal((await H.db.query('SELECT sender_id FROM group_messages WHERE group_id = $1', [gid])).rows[0].sender_id, a.id);
});

test('non-members can neither read nor send, and nothing is stored', real, async () => {
  const { a, gid } = await pair();
  const outsider = await newUser();
  await send(gid, a, 'members only');
  const r = await read(gid, outsider);
  assert.deepEqual([r.status, r.body.code], [403, 'not-a-member']);
  assert.ok(!JSON.stringify(r.body).includes('members only'));
  assert.equal((await read(gid, outsider, '?after=0')).status, 403);
  assert.equal((await read(gid, outsider, '?before=999999')).status, 403);
  const s = await send(gid, outsider, 'let me in');
  assert.deepEqual([s.status, s.body.code], [403, 'not-a-member']);
  assert.equal(await storedCount(gid), 1);
  // unknown and malformed group ids
  assert.equal((await read(uid(), a)).status, 404);
  assert.equal((await send(uid(), a, 'x')).status, 404);
  assert.equal((await read('nope', a)).status, 404);
  assert.equal((await send('nope', a, 'x')).status, 404);
});

test('leaving revokes access immediately; history stays for the others; rejoining restores it', real, async () => {
  const { a, b, gid } = await pair();
  await send(gid, b, 'b was here');
  assert.equal((await call('POST', `/groups/${gid}/leave`, b)).status, 200);
  assert.equal((await read(gid, b)).status, 403);
  assert.equal((await read(gid, b, '?after=0')).status, 403);
  assert.equal((await send(gid, b, 'ghost message')).status, 403);
  assert.deepEqual(bodies(await read(gid, a)), ['b was here']); // what b said stays in the group's history
  assert.equal(await storedCount(gid), 1);
  await call('POST', `/groups/${gid}/join`, b);
  assert.deepEqual(bodies(await read(gid, b)), ['b was here']);
  assert.equal((await send(gid, b, 'back again')).status, 201);
});

test('a deleted group (last member left) takes its messages with it', real, async () => {
  const a = await newUser();
  const gid = await makeGroup(a, 'Short lived');
  await send(gid, a, 'bye');
  assert.equal((await call('POST', `/groups/${gid}/leave`, a)).body.groupDeleted, true);
  assert.equal((await read(gid, a)).status, 404);
  assert.equal((await send(gid, a, 'hello?')).status, 404);
  assert.equal(await storedCount(gid), 0);
});

test('a message is never accepted after the sender\'s leave has committed (send vs leave race)', real, async () => {
  for (let round = 0; round < 5; round++) {
    await H.reset();
    const { a, b, gid } = await pair();
    const sends = Array.from({ length: 8 }, (_, i) => send(gid, b, `race ${i}`));
    const leaving = call('POST', `/groups/${gid}/leave`, b);
    const results = await Promise.all([...sends, leaving]);
    assert.equal(results[8].status, 200);
    const accepted = results.slice(0, 8).filter((r) => r.status === 201).length;
    const rejected = results.slice(0, 8).filter((r) => r.status === 403).length;
    assert.equal(accepted + rejected, 8, `round ${round}: only 201 or 403 are allowed`);
    assert.equal(await storedCount(gid), accepted, `round ${round}: stored == accepted`);
    assert.equal((await send(gid, b, 'too late')).status, 403);
  }
});

test('many simultaneous senders: nothing lost, seq strictly increasing, a poller never skips a message', real, async () => {
  const { a, b, gid } = await pair();
  const watcher = await newUser();
  await call('POST', `/groups/${gid}/join`, watcher);
  let cursor = (await read(gid, watcher)).body.lastSeq; // null: nothing yet
  const seen = [];
  let sending = true;
  const poller = (async () => {
    while (sending || seen.length < 40) {
      const r = await read(gid, watcher, cursor === null ? '?limit=100' : `?after=${cursor}&limit=100`);
      for (const m of r.body.messages) seen.push(m.seq);
      if (r.body.lastSeq !== null) cursor = r.body.lastSeq;
      if (!sending && seen.length >= 40) break;
      await new Promise((r2) => setTimeout(r2, 5));
    }
  })();
  const out = await Promise.all(Array.from({ length: 40 }, (_, i) => send(gid, i % 2 ? a : b, `burst ${i}`)));
  sending = false;
  await poller;
  assert.ok(out.every((r) => r.status === 201));
  assert.equal(await storedCount(gid), 40);
  assert.equal(new Set(seen).size, 40, 'poller saw every message exactly once');
  assert.deepEqual(seen, [...seen].sort((x, y) => x - y), 'and in seq order');
});

test('existing Groups endpoints are unaffected (details, members, mine, search)', real, async () => {
  const { a, b, gid } = await pair();
  await send(gid, a, 'hello');
  assert.equal((await call('GET', `/groups/${gid}`, b)).body.group.memberCount, 2);
  assert.equal((await call('GET', `/groups/${gid}/members`, b)).body.members.length, 2);
  assert.deepEqual((await call('GET', '/groups/mine', b)).body.groups.map((g) => g.id), [gid]);
  assert.deepEqual((await call('GET', '/groups?q=chat', b)).body.groups.map((g) => g.id), [gid]);
});

// ---- Language warning (src/moderation.js): a flagged message is held back until the sender confirms ----------------------
const FLAGGED = 'what the fuck';
const sendConfirmed = (gid, user, body, clientId = uid(), confirmed = true) => call('POST', `/groups/${gid}/messages`, user, { body, clientId, confirmed });

test('a flagged message gets a friendly 422 and is NOT saved', real, async () => {
  const { a, b, gid } = await pair();
  const res = await send(gid, a, FLAGGED);
  assert.equal(res.status, 422);
  assert.equal(res.body.code, 'flagged-language');
  assert.equal(res.body.error, 'This message may contain language that could be hurtful. Would you like to edit it before sending?');
  assert.equal(res.body.message, undefined, 'no message is returned');
  assert.equal(await storedCount(gid), 0, 'nothing in the database');
  assert.deepEqual(bodies(await read(gid, b)), [], 'the other member sees nothing');
  assert.equal((await read(gid, b)).body.lastSeq, null, 'the polling cursor did not move');
});

test('clean messages (and look-alike words) are unaffected', real, async () => {
  const { a, gid } = await pair();
  for (const text of ['See you at the class on Tuesday', 'Please assess the passage', 'hello team']) {
    const res = await send(gid, a, text);
    assert.equal(res.status, 201, text);
    assert.equal(res.body.duplicate, undefined);
  }
  assert.equal(await storedCount(gid), 3);
});

test('"Send anyway": the same draft resent with confirmed:true is saved once, as the sender, in order', real, async () => {
  const { a, b, gid } = await pair();
  await send(gid, b, 'before');
  const clientId = uid();
  assert.equal((await send(gid, a, FLAGGED, clientId)).status, 422);
  const ok = await sendConfirmed(gid, a, FLAGGED, clientId);
  assert.equal(ok.status, 201);
  assert.equal(ok.body.message.body, FLAGGED);
  assert.equal(ok.body.message.mine, true);
  assert.equal(ok.body.message.sender.id, a.id);
  assert.deepEqual(bodies(await read(gid, b)), ['before', FLAGGED]);
  assert.equal(await storedCount(gid), 2);
});

test('duplicates: repeating a confirmed send, or retrying a saved flagged message, never posts it twice', real, async () => {
  const { a, gid } = await pair();
  const clientId = uid();
  const first = await sendConfirmed(gid, a, FLAGGED, clientId);
  assert.equal(first.status, 201);
  const again = await sendConfirmed(gid, a, FLAGGED, clientId);
  assert.equal(again.status, 200);
  assert.equal(again.body.duplicate, true);
  assert.equal(again.body.message.id, first.body.message.id);
  // the app lost the answer and retried WITHOUT the confirmation: the saved message is returned, not a warning
  const unconfirmedRetry = await send(gid, a, FLAGGED, clientId);
  assert.equal(unconfirmedRetry.status, 200);
  assert.equal(unconfirmedRetry.body.duplicate, true);
  assert.equal(unconfirmedRetry.body.message.id, first.body.message.id);
  assert.equal(await storedCount(gid), 1);
});

test('two simultaneous confirmed sends of the same message save one', real, async () => {
  const { a, gid } = await pair();
  const clientId = uid();
  const results = await Promise.all([sendConfirmed(gid, a, FLAGGED, clientId), sendConfirmed(gid, a, FLAGGED, clientId)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
  assert.equal(await storedCount(gid), 1);
});

test('only a real boolean true confirms: "true", 1 and missing do not', real, async () => {
  const { a, gid } = await pair();
  for (const confirmed of ['true', 1, 'yes', null, false, undefined]) {
    const res = await call('POST', `/groups/${gid}/messages`, a, { body: FLAGGED, clientId: uid(), ...(confirmed === undefined ? {} : { confirmed }) });
    assert.equal(res.status, 422, String(confirmed));
  }
  assert.equal(await storedCount(gid), 0);
});

test('confirming does not bypass the other rules: membership, empty text, length, clientId', real, async () => {
  const { a, gid } = await pair();
  const outsider = await newUser();
  const denied = await sendConfirmed(gid, outsider, FLAGGED);
  assert.equal(denied.status, 403, 'a non-member is refused (and is not told the text was flagged)');
  assert.equal(denied.body.code, 'not-a-member');
  assert.equal((await send(gid, outsider, FLAGGED)).status, 403, 'unconfirmed outsiders get 403, not 422');
  assert.equal((await sendConfirmed(gid, a, '   ')).status, 400);
  assert.equal((await sendConfirmed(gid, a, 'shit '.repeat(300))).status, 400, 'too long');
  assert.equal((await call('POST', `/groups/${gid}/messages`, a, { body: FLAGGED, clientId: 'nope', confirmed: true })).status, 400);
  assert.equal(await storedCount(gid), 0);
});

test('a member who left cannot use "Send anyway" either', real, async () => {
  const { b, gid } = await pair();
  await call('POST', `/groups/${gid}/leave`, b);
  assert.equal((await sendConfirmed(gid, b, FLAGGED)).status, 403);
  assert.equal((await send(gid, b, FLAGGED)).status, 403);
  assert.equal(await storedCount(gid), 0);
});

test('a flagged attempt leaves later chat working: polling and history see only what was sent', real, async () => {
  const { a, b, gid } = await pair();
  const m1 = await send(gid, a, 'one');
  await send(gid, b, FLAGGED); // held back
  const m2 = await send(gid, b, 'two');
  const polled = await read(gid, a, `?after=${m1.body.message.seq}`);
  assert.deepEqual(bodies(polled), ['two']);
  assert.equal(polled.body.lastSeq, m2.body.message.seq);
  assert.deepEqual(bodies(await read(gid, a)), ['one', 'two']);
});

test('the warning is a JSON 422 with exactly the fields the app reads (status, code, error), distinct from a real failure', real, async () => {
  const { a, gid } = await pair();
  const res = await fetch(`${base}/groups/${gid}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${a.token}` },
    body: JSON.stringify({ body: 'This is shit', clientId: uid() }),
  });
  assert.equal(res.status, 422);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await res.json(), {
    code: 'flagged-language',
    error: 'This message may contain language that could be hurtful. Would you like to edit it before sending?',
  });
  // real failures keep their own statuses, so the app can tell them apart from the warning
  assert.equal((await send(gid, a, '')).status, 400);
  assert.equal((await send(uid(), a, 'hi')).status, 404);
  assert.equal(await storedCount(gid), 0);
});
