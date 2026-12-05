// "Recommended to Bring" on the Create Event screen: custom "Other" items, the 10-item limit, duplicates, and drafts
// (mobile/src/features/create-event/form.ts and draft-codec.ts). The mobile project has no test runner, so the real app
// code is loaded here; Node runs the TypeScript directly. Needs Node 22.18+ (skips itself on older versions).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { register } = require('node:module');
const { pathToFileURL } = require('url');

const needsTs = { skip: !process.features.typescript && 'needs Node 22.18+ to run the TypeScript files' };
if (process.features.typescript) register('./ts-resolve-hooks.mjs', pathToFileURL(__filename));

const dir = path.join(__dirname, '..', '..', 'mobile', 'src', 'features', 'create-event');
const form = () => import(pathToFileURL(path.join(dir, 'form.ts')).href);
const codec = () => import(pathToFileURL(path.join(dir, 'draft-codec.ts')).href);

const NOW = new Date(2026, 11, 5, 12, 0, 0); // a fixed "now" so restored drafts keep their (future) date
const add = async (current, raw) => (await form()).addBringItem(current, raw);
// An existing event as the API returns it (what the Edit screen opens)
function editable(over = {}) {
  return {
    title: 'Pickup game', description: null, category: 'sports', tags: [],
    startsAt: new Date(2026, 11, 20, 18, 0).toISOString(), endsAt: new Date(2026, 11, 20, 20, 0).toISOString(),
    locationName: 'Drillfield', locationDetails: null, latitude: 37.2277829, longitude: -80.4219915,
    capacity: null, visibility: 'public', rsvpDeadline: null, cancelDeadline: null, ...over,
  };
}

// A form that could be published (so buildPayload accepts it), with the given suggested and custom items
async function filled(bring = [], bringCustom = []) {
  const f = await form();
  return {
    ...f.initialForm(NOW),
    title: 'Pickup soccer',
    categoryKey: 'sports',
    place: { name: 'Drillfield', latitude: 37.2277829, longitude: -80.4219915, source: 'campus' },
    date: new Date(2026, 11, 20),
    startMin: 18 * 60,
    endMin: 20 * 60,
    bring,
    bringCustom,
  };
}

test('typed items are cleaned: spaces squeezed, control characters removed, cut to 30 characters', needsTs, async () => {
  const { cleanBringItem, BRING_ITEM_MAX } = await form();
  assert.equal(cleanBringItem('  Yoga   Mat  '), 'Yoga Mat');
  assert.equal(cleanBringItem('Soccer\tCleats\n'), 'Soccer Cleats');
  assert.equal(cleanBringItem('a\u0000b\u0007c'), 'a b c');
  assert.equal(cleanBringItem('   '), '');
  assert.equal(cleanBringItem('x'.repeat(100)).length, BRING_ITEM_MAX);
  assert.equal(cleanBringItem("S'mores & Chocolate!"), "S'mores & Chocolate!", 'punctuation and capitals are kept as typed');
});

test('a custom item is added exactly as typed', needsTs, async () => {
  const result = await add({ bring: [], custom: [] }, '  Yoga Mat ');
  assert.deepEqual(result, { kind: 'added', custom: ['Yoga Mat'], bring: [] });
  const next = await add({ bring: [], custom: result.custom }, 'Snacks');
  assert.deepEqual(next.custom, ['Yoga Mat', 'Snacks']);
});

test('duplicates are refused, ignoring capitals, spacing and punctuation', needsTs, async () => {
  const current = { bring: [], custom: ['Yoga Mat'] };
  for (const typed of ['Yoga Mat', 'yoga mat', 'YOGA MAT', 'yoga   mat', 'Yoga-Mat', ' yoga mat. ']) {
    const result = await add(current, typed);
    assert.equal(result.kind, 'error', typed);
    assert.match(result.message, /already on the list/);
  }
});

test('typing the name of a suggested item selects that suggestion instead of adding a twin', needsTs, async () => {
  const result = await add({ bring: [], custom: [] }, 'water bottle');
  assert.deepEqual(result, { kind: 'selected', custom: [], bring: ['water-bottle'] });
  const again = await add({ bring: ['water-bottle'], custom: [] }, 'WATER BOTTLE');
  assert.equal(again.kind, 'error', 'it is already selected');
  assert.equal((await add({ bring: [], custom: [] }, 'laptop / charger')).bring[0], 'laptop-charger');
});

test('empty input is refused', needsTs, async () => {
  assert.deepEqual(await add({ bring: [], custom: [] }, '   '), { kind: 'error', message: 'Type an item first.' });
  assert.equal((await add({ bring: [], custom: [] }, '')).kind, 'error');
});

test('at most 10 items in total, counting suggested and custom items together', needsTs, async () => {
  const { BRING_MAX, BRING_OPTIONS, canSelectBring } = await form();
  assert.equal(BRING_MAX, 10);
  const five = BRING_OPTIONS.map((o) => o.key);
  let custom = [];
  for (const item of ['One', 'Two', 'Three', 'Four']) {
    const result = await add({ bring: five, custom }, item);
    assert.equal(result.kind, 'added', item);
    custom = result.custom;
  }
  assert.equal(five.length + custom.length, 9);
  assert.equal(canSelectBring({ bring: five, custom }), true);
  const tenth = await add({ bring: five, custom }, 'Five');
  assert.equal(tenth.kind, 'added');
  custom = tenth.custom;
  assert.equal(five.length + custom.length, 10);
  assert.equal(canSelectBring({ bring: five, custom }), false);
  const eleventh = await add({ bring: five, custom }, 'Six');
  assert.deepEqual(eleventh, { kind: 'error', message: 'You can list up to 10 items.' });
  // removing one makes room again
  assert.equal((await add({ bring: five, custom: custom.slice(1) }, 'Six')).kind, 'added');
});

test('a blank-looking form with a custom item is not blank (so Save Draft & Exit really saves it)', needsTs, async () => {
  const f = await form();
  assert.equal(f.isBlank(f.initialForm(NOW)), true);
  assert.equal(f.isBlank({ ...f.initialForm(NOW), bringCustom: ['Yoga Mat'] }), false);
  assert.deepEqual(f.initialForm(NOW).bringCustom, []);
});

test('publishing sends the list: suggested items by name, then custom items exactly as typed; nothing goes into tags', needsTs, async () => {
  const { buildPayload } = await form();
  const payload = buildPayload(await filled(['water-bottle', 'laptop-charger'], ['ball', 'Yoga Mat', "S'mores"]), '00000000-0000-4000-8000-000000000001');
  assert.deepEqual(payload.bringItems, ['Water Bottle', 'Laptop / Charger', 'ball', 'Yoga Mat', "S'mores"]);
  assert.deepEqual(payload.tags, [], 'no bring- tags (and no custom text) in the tags');
  assert.ok(!('bringCustom' in payload));
});

test('an event with no items sends an empty list, and the category tags are untouched', needsTs, async () => {
  const { buildPayload, initialForm } = await form();
  const f = { ...(await filled()), categoryKey: 'tailgate' };
  assert.ok(initialForm(NOW));
  const payload = buildPayload(f, '00000000-0000-4000-8000-000000000002');
  assert.deepEqual(payload.bringItems, []);
  assert.deepEqual(payload.tags, ['tailgate']);
});

test('what is sent always passes the server\'s own rules (10 items, 30 characters, no repeats)', needsTs, async () => {
  const { buildPayload, BRING_OPTIONS } = await form();
  const { validateBringItems } = require('../src/events/bring');
  const all = BRING_OPTIONS.map((o) => o.key);
  const custom = Array.from({ length: 5 }, (_, i) => `Custom thing ${i}`.padEnd(30, 'x'));
  const sent = buildPayload(await filled(all, custom), '00000000-0000-4000-8000-000000000003').bringItems;
  assert.equal(sent.length, 10);
  assert.deepEqual(validateBringItems(sent), { items: sent });
});

test('editing: a saved list opens with the right suggestions ticked and the rest as custom chips', needsTs, async () => {
  const { formFromEvent, buildPayload } = await form();
  const saved = ['Water Bottle', 'Yoga Mat', 'Sports Gear', 'Soccer cleats'];
  const f = formFromEvent(editable({ bringItems: saved }), NOW);
  assert.deepEqual(f.bring, ['water-bottle', 'sports-gear']);
  assert.deepEqual(f.bringCustom, ['Yoga Mat', 'Soccer cleats']);
  assert.deepEqual(f.extraTags, [], 'bring items are not left behind as extra tags');
  assert.deepEqual(buildPayload(f, '00000000-0000-4000-8000-000000000004').bringItems, ['Water Bottle', 'Sports Gear', 'Yoga Mat', 'Soccer cleats'], 'saving again keeps every item');
});

test('editing an older event: its bring- tags (the server shows them as the list) become list items, and saving drops the tags', needsTs, async () => {
  const { formFromEvent, buildPayload } = await form();
  // as the server returns it: tags unchanged, bringItems derived from them
  const f = formFromEvent(editable({ tags: ['tailgate', 'bring-water-bottle', 'bring-controllers'], bringItems: ['Water Bottle', 'Controllers'], category: 'social' }), NOW);
  assert.deepEqual(f.bring, ['water-bottle']);
  assert.deepEqual(f.bringCustom, ['Controllers']);
  assert.deepEqual(f.extraTags, [], 'bring- tags are not kept as extra tags');
  const payload = buildPayload(f, '00000000-0000-4000-8000-000000000005');
  assert.deepEqual(payload.bringItems, ['Water Bottle', 'Controllers']);
  assert.deepEqual(payload.tags, ['tailgate']);
});

test('editing an event from a server that does not send the list yet: suggested items are read from the old tags', needsTs, async () => {
  const { formFromEvent } = await form();
  const f = formFromEvent(editable({ tags: ['bring-lawn-blanket', 'bring-hokie-passport'] }), NOW);
  assert.deepEqual(f.bring, ['hokie-passport', 'lawn-blanket']); // in the order the suggestions are listed
  assert.deepEqual(f.bringCustom, []);
});

test('other tags the form has no control for are still kept when editing', needsTs, async () => {
  const { formFromEvent, buildPayload } = await form();
  const f = formFromEvent(editable({ tags: ['pickleball', 'bring-water-bottle'], bringItems: ['Water Bottle'] }), NOW);
  assert.deepEqual(f.extraTags, ['pickleball']);
  assert.deepEqual(buildPayload(f, '00000000-0000-4000-8000-000000000006').tags, ['pickleball']);
});

test('splitBringItems tidies a saved list: repeats, blanks, non-text, over-long items and more than 10', needsTs, async () => {
  const { splitBringItems } = await form();
  assert.deepEqual(splitBringItems(['Yoga Mat', 'yoga  mat', '', 5, null, 'x'.repeat(80)]), { bring: [], custom: ['Yoga Mat', 'x'.repeat(30)] });
  assert.deepEqual(splitBringItems('nope'), { bring: [], custom: [] });
  assert.deepEqual(splitBringItems(undefined), { bring: [], custom: [] });
  const many = splitBringItems(Array.from({ length: 30 }, (_, i) => `Item ${i}`));
  assert.equal(many.bring.length + many.custom.length, 10);
});
test('Save Draft & Exit then reopen: suggested and custom items come back exactly, in order', needsTs, async () => {
  const { serializeForm, restoreForm } = await codec();
  const saved = JSON.parse(JSON.stringify(serializeForm(await filled(['water-bottle', 'sports-gear'], ['Yoga Mat', "S'mores & Cocoa", 'Soccer Cleats']))));
  assert.deepEqual(saved.bringCustom, ['Yoga Mat', "S'mores & Cocoa", 'Soccer Cleats']);
  const restored = restoreForm(saved, NOW);
  assert.ok(restored, 'the draft is usable');
  assert.deepEqual(restored.form.bring, ['water-bottle', 'sports-gear']);
  assert.deepEqual(restored.form.bringCustom, ['Yoga Mat', "S'mores & Cocoa", 'Soccer Cleats']);
  assert.equal(restored.form.title, 'Pickup soccer', 'the rest of the draft is unaffected');
  assert.equal(restored.form.place.name, 'Drillfield');
});

test('a draft saved before this feature (no custom items) still opens', needsTs, async () => {
  const { serializeForm, restoreForm } = await codec();
  const old = JSON.parse(JSON.stringify(serializeForm(await filled(['lawn-blanket']))));
  delete old.bringCustom;
  const restored = restoreForm(old, NOW);
  assert.deepEqual(restored.form.bring, ['lawn-blanket']);
  assert.deepEqual(restored.form.bringCustom, []);
});

test('a damaged draft cannot put bad items in the form: wrong types, repeats, look-alikes, over-long, more than 10', needsTs, async () => {
  const { serializeForm, restoreForm } = await codec();
  const base = JSON.parse(JSON.stringify(serializeForm(await filled(['water-bottle']))));
  const restore = (bringCustom) => restoreForm({ ...base, bringCustom }, NOW).form;

  assert.deepEqual(restore('Yoga Mat').bringCustom, [], 'not a list');
  assert.deepEqual(restore([1, null, {}, ['x'], true]).bringCustom, [], 'not text');
  assert.deepEqual(restore(['Yoga Mat', 'yoga  mat', 'YOGA-MAT', '  ', '']).bringCustom, ['Yoga Mat'], 'repeats and blanks dropped');
  assert.deepEqual(restore(['water bottle', 'Snacks']).bringCustom, ['Snacks'], 'a look-alike of a selected suggestion is dropped');
  assert.equal(restore(['x'.repeat(500)]).bringCustom[0].length, 30, 'cut to 30 characters');
  assert.deepEqual(restore(['A\u0000B']).bringCustom, ['A B'], 'control characters removed');

  const many = restore(Array.from({ length: 40 }, (_, i) => `Item ${i}`));
  assert.equal(many.bring.length + many.bringCustom.length, 10, 'never more than 10 in total');
  assert.deepEqual(many.bringCustom.slice(0, 2), ['Item 0', 'Item 1'], 'the first ones are kept');
});

test('a draft with the most items is still far below the server\'s draft size limit (20,000 bytes)', needsTs, async () => {
  const { serializeForm } = await codec();
  const { BRING_OPTIONS } = await form();
  const custom = Array.from({ length: 5 }, (_, i) => `Custom item number ${i} here ok`.slice(0, 30));
  const json = JSON.stringify(serializeForm(await filled(BRING_OPTIONS.map((o) => o.key), custom)));
  assert.ok(Buffer.byteLength(json) < 20000, `${Buffer.byteLength(json)} bytes`);
});

test('custom items are SHOWN with a capital first letter, but the stored text is never changed', needsTs, async () => {
  const { bringLabel } = await form();
  assert.equal(bringLabel('ball'), 'Ball');
  assert.equal(bringLabel('yoga mat'), 'Yoga mat');
  assert.equal(bringLabel('Yoga Mat'), 'Yoga Mat', 'already capitalized: unchanged');
  assert.equal(bringLabel('soccer CLEATS'), 'Soccer CLEATS', 'only the first letter changes');
  assert.equal(bringLabel("s'mores"), "S'mores");
  assert.equal(bringLabel('3 chairs'), '3 chairs', 'a digit first: unchanged');
  assert.equal(bringLabel('émile'), 'Émile');
  assert.equal(bringLabel(''), '');
  // the helper returns a new string for display; what gets stored/saved in a draft is still the typed text
  const stored = ['ball', 'yoga mat'];
  const shown = stored.map(bringLabel);
  assert.deepEqual(stored, ['ball', 'yoga mat']);
  assert.deepEqual(shown, ['Ball', 'Yoga mat']);
  const { serializeForm } = await codec();
  assert.deepEqual(serializeForm(await filled([], stored)).bringCustom, ['ball', 'yoga mat'], 'drafts keep the original text');
});

test('typing a lower-case item and a capitalized one is still one item (duplicates ignore capitals)', needsTs, async () => {
  const first = await add({ bring: [], custom: [] }, 'ball');
  assert.deepEqual(first.custom, ['ball']);
  assert.equal((await add({ bring: [], custom: first.custom }, 'Ball')).kind, 'error');
});
