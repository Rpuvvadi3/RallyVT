// The campus location list behind the Create Event location picker (mobile/src/features/create-event/landmarks.ts).
// The mobile project has no test runner, so it is tested here; Node runs the TypeScript file directly (it has no imports).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const url = pathToFileURL(path.join(__dirname, '..', '..', 'mobile', 'src', 'features', 'create-event', 'landmarks.ts')).href;
const load = () => import(url);
// Older Node versions cannot load .ts files: skip (instead of failing) there
const needsTs = { skip: !process.features.typescript && 'needs Node 22.18+ to run the TypeScript file' };

test('exactly three shortcuts are shown before searching: Drillfield, Newman Library, Squires Student Center (in that order)', needsTs, async () => {
  const { LANDMARKS } = await load();
  assert.deepEqual(
    LANDMARKS.filter((l) => l.popular).map((l) => l.label),
    ['Drillfield', 'Newman Library', 'Squires Student Center'],
  );
});

test('typing "dril" suggests Drillfield first', needsTs, async () => {
  const { searchLandmarks } = await load();
  for (const typed of ['dril', 'Dril', 'DRILL', 'drill field', 'drillf', ' dril ']) {
    assert.equal(searchLandmarks(typed)[0]?.label, 'Drillfield', typed);
  }
});

test('the other two shortcuts are found by a few letters, and by their nicknames', needsTs, async () => {
  const { searchLandmarks } = await load();
  assert.equal(searchLandmarks('newm')[0].label, 'Newman Library');
  assert.equal(searchLandmarks('squi')[0].label, 'Squires Student Center');
  assert.equal(searchLandmarks('student center')[0].label, 'Squires Student Center');
  assert.equal(searchLandmarks('torg')[0].label, 'Torgersen Hall (Torg Bridge)');
  assert.equal(searchLandmarks('ncb')[0].label, 'New Classroom Building (NCB)');
  assert.ok(searchLandmarks('moss').some((l) => l.id === 'arts'));
});

test('places that are no longer shortcuts are still found by searching', needsTs, async () => {
  const { searchLandmarks } = await load();
  for (const [typed, id] of [['burruss', 'burruss'], ['war memorial', 'war-memorial'], ['lane', 'lane'], ['market square', 'market-square'], ['torgersen', 'torgersen']]) {
    assert.ok(searchLandmarks(typed).some((l) => l.id === id), `${typed} -> ${id}`);
  }
});

test('every location can be found by typing its own name', needsTs, async () => {
  const { LANDMARKS, searchLandmarks } = await load();
  for (const landmark of LANDMARKS) {
    assert.ok(searchLandmarks(landmark.label).some((l) => l.id === landmark.id), landmark.label);
  }
});

test('nothing typed, or nothing that matches, finds nothing', needsTs, async () => {
  const { searchLandmarks } = await load();
  assert.deepEqual(searchLandmarks(''), []);
  assert.deepEqual(searchLandmarks('   '), []);
  assert.deepEqual(searchLandmarks('!!!'), []);
  assert.deepEqual(searchLandmarks('zzzzqqq'), []);
});

test('each location appears once and keeps valid Blacksburg coordinates (the map and the saved event use them)', needsTs, async () => {
  const { LANDMARKS } = await load();
  const ids = LANDMARKS.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  assert.equal(new Set(LANDMARKS.map((l) => l.label.toLowerCase())).size, LANDMARKS.length, 'labels are unique');
  for (const l of LANDMARKS) {
    assert.ok(l.latitude > 37.1 && l.latitude < 37.35 && l.longitude > -80.55 && l.longitude < -80.35, `${l.label} is near Blacksburg`);
    assert.ok(['campus', 'blacksburg'].includes(l.group), l.label);
  }
});

test('a known campus spot keeps its exact coordinates', needsTs, async () => {
  const { LANDMARKS } = await load();
  const drillfield = LANDMARKS.find((l) => l.id === 'drillfield');
  assert.equal(drillfield.latitude, 37.2277829);
  assert.equal(drillfield.longitude, -80.4219915);
});
