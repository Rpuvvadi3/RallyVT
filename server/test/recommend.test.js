// The recommendation scoring rules (src/events/recommend.js). Pure functions: no database needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { scoreEvent, pickTop, distanceMeters, isCandidate, MIN_PERSONAL_SCORE } = require('../src/events/recommend');

const NOW = new Date('2026-11-30T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
let n = 0;

function event(overrides = {}) {
  n += 1;
  return {
    id: `e${n}`,
    title: `Rally ${n}`,
    category: 'sports',
    tags: [],
    startsAt: new Date(NOW.getTime() + DAY).toISOString(),
    latitude: 37.2284,
    longitude: -80.4234,
    capacity: null,
    waitlistEnabled: true,
    goingCount: 0,
    heldCount: 0,
    waitlistPosition: null,
    waitlistOfferExpiresAt: null,
    friendsGoing: [],
    host: { id: 'host-1', fullName: 'Priya Shah' },
    isHost: false,
    isGoing: false,
    isSaved: false,
    ...overrides,
  };
}

const nobody = () => ({ interests: [], attendedCategories: {}, attendedHosts: {}, likedTags: [], savedCategories: [] });
const score = (e, context = nobody(), extra = {}) => scoreEvent(e, context, { now: NOW, ...extra });
const friend = (fullName) => ({ id: fullName, fullName });

test('a user we know nothing about gets no personal score and no reason', () => {
  const s = score(event({ goingCount: 20 }));
  assert.equal(s.personal, 0);
  assert.equal(s.reason, null);
  assert.equal(pickTop([{ event: event(), ...s }]).length, 0);
});

test('friends going: names the first friend and counts the rest', () => {
  assert.equal(score(event({ friendsGoing: [friend('Marcus Lee')] })).reason.text, 'Marcus is going');
  assert.equal(score(event({ friendsGoing: [friend('Marcus Lee'), friend('Sarah Kim')] })).reason.text, 'Marcus + 1 friend going');
  const three = score(event({ friendsGoing: ['Marcus Lee', 'Sarah Kim', 'Ana Ruiz'].map(friend) }));
  assert.equal(three.reason.text, 'Marcus + 2 friends going');
  assert.equal(three.reason.type, 'friends');
});

test('friend points stop counting after 3 friends', () => {
  const three = score(event({ friendsGoing: ['A', 'B', 'C'].map(friend) }));
  const five = score(event({ friendsGoing: ['A', 'B', 'C', 'D', 'E'].map(friend) }));
  assert.equal(five.personal, three.personal);
});

test('a friend going beats every other single reason', () => {
  const context = { ...nobody(), interests: ['Intramural Sports'], attendedCategories: { sports: 4 }, attendedHosts: { 'host-1': 2 } };
  const s = score(event({ friendsGoing: [friend('Marcus Lee')] }), context, { groupName: 'Hokie Pickleball' });
  assert.equal(s.reason.type, 'friends');
});

test('group events say which group', () => {
  const s = score(event(), nobody(), { groupName: 'Hokie Pickleball' });
  assert.deepEqual(s.reason, { type: 'group', text: 'From Hokie Pickleball' });
});

test('history: categories they went to, with the count, and hosts they went to', () => {
  const sports = score(event(), { ...nobody(), attendedCategories: { sports: 3 } });
  assert.equal(sports.reason.text, "You've been to 3 sports rallies");
  const once = score(event({ category: 'outdoors' }), { ...nobody(), attendedCategories: { outdoors: 1 } });
  assert.equal(once.reason.text, "You've been to 1 outdoor rally");
  const host = score(event({ category: 'food' }), { ...nobody(), attendedHosts: { 'host-1': 1 } });
  assert.equal(host.reason.text, "You've been to Priya's rallies before");
});

test('profile interests point at their event category', () => {
  const context = { ...nobody(), interests: ['Live Music', 'Board Games'] };
  assert.equal(score(event({ category: 'arts' }), context).reason.text, 'Because you like Live Music');
  assert.equal(score(event({ category: 'social' }), context).reason.text, 'Because you like Board Games');
  assert.equal(score(event({ category: 'sports' }), context).reason, null);
});

test('a shared tag with saved or attended rallies counts, ignoring case', () => {
  const s = score(event({ category: 'other', tags: ['Spikeball'] }), { ...nobody(), likedTags: ['spikeball'] });
  assert.equal(s.reason.type, 'similar');
  assert.ok(s.personal >= MIN_PERSONAL_SCORE);
});

test('closeness and popularity add points but never make a recommendation on their own', () => {
  const plain = score(event({ category: 'study' }), { ...nobody(), interests: ['Study Groups'] });
  const boosted = score(event({ category: 'study', goingCount: 10 }), { ...nobody(), interests: ['Study Groups'] }, { distanceMeters: 200 });
  assert.equal(boosted.score, plain.score + 2);
  assert.equal(boosted.personal, plain.personal);
  const farOff = score(event({ goingCount: 10 }), nobody(), { distanceMeters: 50 });
  assert.equal(pickTop([{ event: event(), ...farOff }]).length, 0);
});

test('events further out lose a little, up to a limit', () => {
  const context = { ...nobody(), interests: ['Intramural Sports'] };
  const at = (days) => score(event({ startsAt: new Date(NOW.getTime() + days * DAY).toISOString() }), context).score;
  assert.equal(at(1), at(2)); // the next two days are all the same
  assert.ok(at(10) < at(2));
  assert.equal(at(25), at(29)); // capped
});

test('pickTop: best first, at most 2 per category, ties go to the sooner event', () => {
  const context = { ...nobody(), interests: ['Intramural Sports', 'Study Groups'] };
  const make = (category, days, friends = 0) => {
    const e = event({
      category,
      startsAt: new Date(NOW.getTime() + days * DAY).toISOString(),
      friendsGoing: Array.from({ length: friends }, (_, i) => friend(`F${i}`)),
    });
    return { event: e, ...score(e, context) };
  };
  const items = [make('sports', 1), make('sports', 1.5, 2), make('sports', 0.5), make('study', 1.2), make('study', 0.8)];
  const picked = pickTop(items);
  assert.deepEqual(picked.map((p) => p.event.id), [items[1], items[2], items[4], items[3]].map((p) => p.event.id));
  assert.equal(pickTop(items, { limit: 2 }).length, 2);
});

test('isCandidate leaves out what the user already has or cannot join', () => {
  assert.ok(isCandidate(event()));
  assert.ok(!isCandidate(event({ isHost: true })));
  assert.ok(!isCandidate(event({ isGoing: true })));
  assert.ok(!isCandidate(event({ isSaved: true })));
  assert.ok(!isCandidate(event({ waitlistPosition: 2 })));
  assert.ok(!isCandidate(event({ waitlistOfferExpiresAt: NOW.toISOString() })));
  assert.ok(!isCandidate(event({ capacity: 4, goingCount: 4, waitlistEnabled: false })));
  assert.ok(!isCandidate(event({ capacity: 4, goingCount: 3, heldCount: 1, waitlistEnabled: false })));
  assert.ok(isCandidate(event({ capacity: 4, goingCount: 4, waitlistEnabled: true }))); // full, but they can get in line
});

test('distanceMeters is roughly right on campus', () => {
  // 0.0012° north and 0.0028° east of the Drillfield: about 130 m and 250 m, so about 280 m in a straight line
  const d = distanceMeters(37.2284, -80.4234, 37.2296, -80.4206);
  assert.ok(d > 200 && d < 400, String(d));
});
