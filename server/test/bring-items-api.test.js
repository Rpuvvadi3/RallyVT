// Recommended to Bring, saved with the event (events.bring_items, 010_event_bring_items.sql).
// Part 1 needs no database (the cleaning/validation helpers). Part 2 runs the real API against REAL PostgreSQL and is skipped
// unless TEST_DATABASE_URL points at a local database:
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node --test test/bring-items-api.test.js
const H = require('./harness');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = require('../src/app');
const { validateBringItems, legacyBringItems, bringItemsOf, bringKey, BRING_MAX, BRING_ITEM_MAX } = require('../src/events/bring');
const { uid, newUser } = H;
const real = { skip: !H.REAL && 'needs TEST_DATABASE_URL (real PostgreSQL)' };

// ---------------------------------------------------------------- Part 1: the helpers (no database) ----------

test('limits: 10 items, 30 characters', () => {
  assert.equal(BRING_MAX, 10);
  assert.equal(BRING_ITEM_MAX, 30);
});

test('validateBringItems: accepts a clean list and keeps the exact text', () => {
  assert.deepEqual(validateBringItems(['Water Bottle', 'Yoga Mat', "S'mores & Cocoa", 'Soccer Cleats']), {
    items: ['Water Bottle', 'Yoga Mat', "S'mores & Cocoa", 'Soccer Cleats'],
  });
  assert.deepEqual(validateBringItems(['ball']), { items: ['ball'] }, 'capitalization is the app\'s job: the text is stored as typed');
});

test('validateBringItems: not provided vs none', () => {
  assert.deepEqual(validateBringItems(undefined), { items: undefined }, 'left out: an edit keeps the saved list');
  assert.deepEqual(validateBringItems(null), { items: [] });
  assert.deepEqual(validateBringItems([]), { items: [] });
});

test('validateBringItems: tidies spaces and control characters', () => {
  assert.deepEqual(validateBringItems(['  Yoga   Mat  ', 'A\u0000B\tC']), { items: ['Yoga Mat', 'A B C'] });
});

test('validateBringItems: refuses more than 10, over 30 characters, repeats, blanks and non-text', () => {
  const eleven = Array.from({ length: 11 }, (_, i) => `Item ${i}`);
  assert.match(validateBringItems(eleven).error, /up to 10/);
  assert.equal(validateBringItems(eleven.slice(0, 10)).items.length, 10, 'exactly 10 is fine');
  assert.match(validateBringItems(['x'.repeat(31)]).error, /30 characters/);
  assert.equal(validateBringItems(['x'.repeat(30)]).items[0].length, 30, 'exactly 30 is fine');
  for (const list of [['Yoga Mat', 'yoga mat'], ['Yoga Mat', 'YOGA  MAT'], ['Yoga Mat', 'Yoga-Mat'], ['a', 'A']]) {
    assert.match(validateBringItems(list).error, /only be listed once/, JSON.stringify(list));
  }
  for (const list of [[''], ['   '], ['\u0000']]) assert.match(validateBringItems(list).error, /cannot be blank/, JSON.stringify(list));
  for (const list of [[1], [null], [{}], [['x']], [true]]) assert.match(validateBringItems(list).error, /must be text/, JSON.stringify(list));
  for (const notList of ['Yoga Mat', 5, {}, true]) assert.match(validateBringItems(notList).error, /must be a list/, String(notList));
});

test('bringKey ignores capitals, spacing and punctuation', () => {
  assert.equal(bringKey('Yoga Mat'), bringKey('yoga-mat'));
  assert.equal(bringKey('Laptop / Charger'), bringKey('laptop charger'));
  assert.notEqual(bringKey('Yoga Mat'), bringKey('Yoga Block'));
});

test('legacy bring- tags are read as items; the five suggestions keep their exact old names', () => {
  assert.deepEqual(legacyBringItems(['tailgate', 'bring-water-bottle', 'bring-laptop-charger', 'bring-hokie-passport']), ['Water Bottle', 'Laptop / Charger', 'Hokie Passport']);
  assert.deepEqual(legacyBringItems(['bring-controllers', 'bring-folding-chairs']), ['Controllers', 'Folding Chairs'], 'other bring- tags are title-cased');
  assert.deepEqual(legacyBringItems(['bring-water-bottle', 'bring-water-bottle']), ['Water Bottle'], 'no repeats');
  assert.deepEqual(legacyBringItems(['bring-', 'bring', 'xbring-a', 5, null]), [], 'only real bring- tags count');
  assert.deepEqual(legacyBringItems(undefined), []);
  assert.deepEqual(legacyBringItems(null), []);
});

test('bringItemsOf: the saved list wins; an empty list falls back to the legacy tags', () => {
  assert.deepEqual(bringItemsOf({ bring_items: ['Yoga Mat'], tags: ['bring-water-bottle'] }), ['Yoga Mat']);
  assert.deepEqual(bringItemsOf({ bring_items: [], tags: ['bring-water-bottle'] }), ['Water Bottle']);
  assert.deepEqual(bringItemsOf({ bring_items: null, tags: ['bring-water-bottle'] }), ['Water Bottle']);
  assert.deepEqual(bringItemsOf({ bring_items: [], tags: ['tailgate'] }), []);
  assert.deepEqual(bringItemsOf({}), []);
});

// ---------------------------------------------------------------- Part 2: the API on a real database ----------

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
const hours = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();
const eventBody = (over = {}) => ({
  id: uid(), title: 'Pickup game', category: 'sports', startsAt: hours(48), endsAt: hours(50), locationName: 'Drillfield',
  latitude: 37.2284, longitude: -80.4234, visibility: 'public', ...over,
});
const create = (host, over) => call('POST', '/events', host, eventBody(over));
const get = async (user, id) => (await call('GET', `/events/${id}`, user)).body.event;
const stored = async (id) => (await q('SELECT bring_items, tags FROM events WHERE id = $1', [id])).rows[0];
const eventCount = async (host) => (await q('SELECT count(*)::int AS n FROM events WHERE host_id = $1', [host.id])).rows[0].n;
// The same event as an edit sends it (PATCH takes the full body, like POST)
const editBody = (over = {}) => ({ title: 'Pickup game', category: 'sports', tags: [], startsAt: hours(48), endsAt: hours(50), locationName: 'Drillfield', latitude: 37.2284, longitude: -80.4234, ...over });
// An event written straight into the table the way the app did before this column existed (suggested items as bring- tags)
async function insertLegacy(host, tags) {
  const id = uid();
  await q(
    `INSERT INTO events (id, host_id, title, category, tags, starts_at, ends_at, location_name, latitude, longitude, visibility)
     VALUES ($1, $2, 'Old event', 'social', $3, now() + interval '2 days', now() + interval '2 days 2 hours', 'Drillfield', 37.2284, -80.4234, 'public')`,
    [id, host.id, tags]
  );
  return id;
}

test('the column exists, is a text array, defaults to empty, and is capped at 10 by the database itself', real, async () => {
  const col = (await q(`SELECT data_type, column_default, is_nullable FROM information_schema.columns WHERE table_name = 'events' AND column_name = 'bring_items'`)).rows[0];
  assert.deepEqual(col, { data_type: 'ARRAY', column_default: "'{}'::text[]", is_nullable: 'NO' });
  const host = await newUser();
  const legacyId = await insertLegacy(host, ['bring-water-bottle']);
  assert.deepEqual((await stored(legacyId)).bring_items, [], 'an event inserted without the column gets the empty default');
  await assert.rejects(
    () => q(`UPDATE events SET bring_items = ARRAY['1','2','3','4','5','6','7','8','9','10','11'] WHERE id = $1`, [legacyId]),
    (err) => err.code === '23514',
    'the database refuses an 11th item',
  );
});

test('publishing saves the suggested and custom items exactly as sent, and they come back from the API', real, async () => {
  const host = await newUser(); const guest = await newUser();
  const items = ['Water Bottle', 'Laptop / Charger', 'Yoga Mat', "S'mores & Cocoa", 'ball'];
  const made = await create(host, { bringItems: items });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.event.id;
  assert.deepEqual((await stored(id)).bring_items, items, 'saved in the database, order and text unchanged');
  assert.deepEqual((await get(host, id)).bringItems, items, 'host reads it');
  assert.deepEqual((await get(guest, id)).bringItems, items, 'any guest who can see the event reads it');
  const listed = (await call('GET', '/events', guest)).body.events.find((e) => e.id === id);
  assert.deepEqual(listed.bringItems, items, 'and it is in the events list');
  assert.deepEqual((await stored(id)).tags, [], 'nothing was squeezed into tags');
});

test('items are tidied on the way in (spaces, control characters) but keep their capitals and punctuation', real, async () => {
  const host = await newUser();
  const made = await create(host, { bringItems: ['  Yoga   Mat ', 'SOCCER cleats', 'A\u0007B'] });
  assert.equal(made.status, 201);
  assert.deepEqual((await get(host, made.body.event.id)).bringItems, ['Yoga Mat', 'SOCCER cleats', 'A B']);
});

test('leaving the list out, or sending null or [], saves an event with none', real, async () => {
  const host = await newUser();
  for (const over of [{}, { bringItems: null }, { bringItems: [] }]) {
    const made = await create(host, over);
    assert.equal(made.status, 201);
    const event = await get(host, made.body.event.id);
    assert.deepEqual(event.bringItems, []);
    assert.deepEqual((await stored(event.id)).bring_items, []);
  }
});

test('validation: more than 10, over 30 characters, repeats, blanks and non-text are refused and nothing is saved', real, async () => {
  const host = await newUser();
  const bad = [
    Array.from({ length: 11 }, (_, i) => `Item ${i}`),
    ['x'.repeat(31)],
    ['Yoga Mat', 'yoga  MAT'],
    ['Yoga Mat', 'yoga-mat'],
    ['Water Bottle', 'water bottle'],
    [''],
    ['   '],
    [42],
    [null],
    'Yoga Mat',
    { 0: 'Yoga Mat' },
  ];
  for (const bringItems of bad) {
    const res = await create(host, { bringItems });
    assert.equal(res.status, 400, JSON.stringify(bringItems));
    assert.ok(res.body.fields.bringItems, `field error for ${JSON.stringify(bringItems)}`);
  }
  assert.equal(await eventCount(host), 0, 'no event was created by any refused request');
  // the limits themselves are allowed
  assert.equal((await create(host, { bringItems: Array.from({ length: 10 }, (_, i) => `Item ${i}`) })).status, 201, 'exactly 10');
  assert.equal((await create(host, { bringItems: ['x'.repeat(30)] })).status, 201, 'exactly 30 characters');
});

test('retrying the same publish (same request id) returns the saved event, with its list, and creates no second event', real, async () => {
  const host = await newUser();
  const body = eventBody({ bringItems: ['Yoga Mat', 'Snacks'] });
  const first = await call('POST', '/events', host, body);
  const again = await call('POST', '/events', host, body);
  assert.deepEqual([first.status, again.status], [201, 200]);
  assert.equal(again.body.replay, true);
  assert.deepEqual(again.body.event.bring_items, ['Yoga Mat', 'Snacks']);
  assert.equal(await eventCount(host), 1);
});

test('older events: bring- tags are still shown as the list, with their exact old names; the tags are left as they were', real, async () => {
  const host = await newUser(); const guest = await newUser();
  const id = await insertLegacy(host, ['tailgate', 'bring-water-bottle', 'bring-laptop-charger', 'bring-controllers']);
  const event = await get(guest, id);
  assert.deepEqual(event.bringItems, ['Water Bottle', 'Laptop / Charger', 'Controllers']);
  assert.deepEqual(event.tags, ['tailgate', 'bring-water-bottle', 'bring-laptop-charger', 'bring-controllers'], 'nothing rewritten');
  assert.deepEqual((await stored(id)).bring_items, [], 'and nothing was converted in the database');
  const plain = await insertLegacy(host, ['tailgate']);
  assert.deepEqual((await get(guest, plain)).bringItems, [], 'an event with no items has an empty list');
});

test('an older app (sends bring- tags, no list) still works: the items show from the tags', real, async () => {
  const host = await newUser();
  const made = await create(host, { tags: ['bring-water-bottle', 'bring-sports-gear'] });
  assert.equal(made.status, 201);
  const event = await get(host, made.body.event.id);
  assert.deepEqual(event.bringItems, ['Water Bottle', 'Sports Gear']);
});

test('if an event has both, the saved list wins over leftover bring- tags', real, async () => {
  const host = await newUser();
  const made = await create(host, { tags: ['bring-water-bottle'], bringItems: ['Yoga Mat'] });
  assert.deepEqual((await get(host, made.body.event.id)).bringItems, ['Yoga Mat']);
});

test('editing: the host can change the list; leaving it out keeps it; [] clears it; a bad list is refused and nothing changes', real, async () => {
  const host = await newUser();
  const id = (await create(host, { bringItems: ['Water Bottle', 'Yoga Mat'] })).body.event.id;

  const changed = await call('PATCH', `/events/${id}`, host, editBody({ bringItems: ['Water Bottle', 'Snacks', 'Soccer Cleats'] }));
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.ok(changed.body.changes.includes('details'), 'participants are told the details changed');
  assert.deepEqual((await get(host, id)).bringItems, ['Water Bottle', 'Snacks', 'Soccer Cleats']);

  const kept = await call('PATCH', `/events/${id}`, host, editBody({ title: 'Pickup game (updated)' }));
  assert.equal(kept.status, 200);
  assert.deepEqual((await get(host, id)).bringItems, ['Water Bottle', 'Snacks', 'Soccer Cleats'], 'not sent = kept');

  const same = await call('PATCH', `/events/${id}`, host, editBody({ title: 'Pickup game (updated)', bringItems: ['Soccer Cleats', 'Snacks', 'Water Bottle'] }));
  assert.equal(same.status, 200);
  assert.ok(!same.body.changes.includes('details'), 'the same items in another order is not a change');

  const refused = await call('PATCH', `/events/${id}`, host, editBody({ title: 'Pickup game (updated)', bringItems: ['Snacks', 'snacks'] }));
  assert.equal(refused.status, 400);
  assert.ok(refused.body.fields.bringItems);
  assert.deepEqual((await get(host, id)).bringItems, ['Soccer Cleats', 'Snacks', 'Water Bottle'], 'unchanged after a refused edit (still the order saved by the edit before it)');

  const cleared = await call('PATCH', `/events/${id}`, host, editBody({ title: 'Pickup game (updated)', bringItems: [] }));
  assert.equal(cleared.status, 200);
  assert.deepEqual((await get(host, id)).bringItems, []);
});

test('editing an older event moves its bring- tags into the list (the host\'s edit sends the list and drops the tags)', real, async () => {
  const host = await newUser();
  const id = await insertLegacy(host, ['tailgate', 'bring-water-bottle']);
  assert.deepEqual((await get(host, id)).bringItems, ['Water Bottle']);
  const edited = await call('PATCH', `/events/${id}`, host, editBody({ category: 'social', tags: ['tailgate'], bringItems: ['Water Bottle', 'Lawn chair'] }));
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  const row = await stored(id);
  assert.deepEqual(row.bring_items, ['Water Bottle', 'Lawn chair']);
  assert.deepEqual(row.tags, ['tailgate']);
  assert.deepEqual((await get(host, id)).bringItems, ['Water Bottle', 'Lawn chair']);
});

test('only the host can edit the list', real, async () => {
  const host = await newUser(); const other = await newUser();
  const id = (await create(host, { bringItems: ['Yoga Mat'] })).body.event.id;
  assert.equal((await call('PATCH', `/events/${id}`, other, editBody({ bringItems: ['Hacked'] }))).status, 403);
  assert.deepEqual((await get(host, id)).bringItems, ['Yoga Mat']);
});

test('group events: an event with a list, linked to a group, shows the list to members; so does an older event', real, async () => {
  const owner = await newUser(); const member = await newUser(); const outsider = await newUser();
  const gid = (await call('POST', '/groups', owner, { name: `Team ${uid().slice(0, 8)}`, type: 'intramural' })).body.group.id;
  await call('POST', `/groups/${gid}/join`, member);

  const items = ['Soccer Cleats', 'Water Bottle', 'Orange slices'];
  const made = await create(owner, { title: 'Group scrimmage', bringItems: items });
  assert.equal(made.status, 201);
  assert.equal((await call('POST', `/groups/${gid}/events`, owner, { eventId: made.body.event.id })).status, 201);

  const legacyId = await insertLegacy(owner, ['bring-lawn-blanket']);
  assert.equal((await call('POST', `/groups/${gid}/events`, owner, { eventId: legacyId })).status, 201);

  const listed = await call('GET', `/groups/${gid}/events`, member);
  assert.equal(listed.status, 200);
  const byId = new Map(listed.body.events.map((e) => [e.id, e]));
  assert.deepEqual(byId.get(made.body.event.id).bringItems, items);
  assert.deepEqual(byId.get(legacyId).bringItems, ['Lawn Blanket']);
  assert.equal((await call('GET', `/groups/${gid}/events`, outsider)).status, 403, 'group permissions are unchanged');
});

test('invite-only events keep their list private to people who can see the event', real, async () => {
  const host = await newUser(); const invited = await newUser(); const stranger = await newUser();
  // (test users are not @vt.edu, so the invite is written straight into the table, the way the group-events tests do)
  const id = uid();
  await q(
    `INSERT INTO events (id, host_id, title, starts_at, ends_at, location_name, latitude, longitude, visibility, bring_items)
     VALUES ($1, $2, 'Private scrimmage', now() + interval '2 days', now() + interval '2 days 1 hour', 'Drillfield', 37.2284, -80.4234, 'invite_only', ARRAY['Secret snacks'])`,
    [id, host.id]
  );
  await q('INSERT INTO event_invites (event_id, user_id) VALUES ($1, $2)', [id, invited.id]);
  assert.deepEqual((await get(host, id)).bringItems, ['Secret snacks']);
  assert.deepEqual((await get(invited, id)).bringItems, ['Secret snacks']);
  assert.equal((await call('GET', `/events/${id}`, stranger)).status, 404, 'a stranger cannot see the event, or its list');
  const listedForStranger = (await call('GET', '/events', stranger)).body.events;
  assert.ok(!listedForStranger.some((e) => e.id === id), 'it is not in a stranger\'s events list either');
});
