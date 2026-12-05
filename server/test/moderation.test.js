// The language checker (src/moderation.js). Pure functions: no database needed, always runs.
const test = require('node:test');
const assert = require('node:assert/strict');

const { checkMessage, FLAGGED_CODE, FLAGGED_MESSAGE } = require('../src/moderation');

const flagged = (text) => checkMessage(text).flagged;
const cats = (text) => checkMessage(text).categories;

test('ordinary campus chat is not flagged', () => {
  for (const text of [
    'Anyone up for Tuesday?',
    'Yes! 7pm at the Rec fields',
    'Bring water and shin guards, game starts at 7:00 PM sharp.',
    'Thanks Alex, excited!',
    'We were so close... rematch next week?',
    'Go Hokies!!! Beat the Hoos',
    "I'll find you at field 3 and I'll shoot you a text",
    'That was a killer game, I could kill for a pizza',
    'The 455 bus is late, meet at 5 5 5',
  ]) {
    assert.equal(flagged(text), false, text);
  }
});

test('words that merely CONTAIN a listed word are not flagged (whole words only)', () => {
  for (const text of [
    'class', 'Classic assistant assignments', 'Scunthorpe', 'grass bass pass glass mass', 'assess the passage',
    'cocktail hancock', 'shiitake mushrooms', 'spicy spices', 'bitcoin', 'Dickinson and Dick Tracy', 'analysis of the title',
    'I need to assume the position', 'a massive harassment-free zone',
  ]) {
    assert.equal(flagged(text), false, text);
  }
});

test('profanity is flagged, in any case, with endings, and with common look-alike characters', () => {
  for (const text of ['what the fuck', 'WHAT THE FUCK', 'this is bullshit', 'you are an asshole', 'that was shitty', 'fuuuuck', 'sh1t', 'a$$', 'You Dumbass.', 'ok, STFU!', 'bitches']) {
    assert.deepEqual(cats(text), ['profanity'], text);
  }
});

test('the letters of a word must match: a shorter word does not count', () => {
  assert.equal(flagged('as'), false);
  assert.equal(flagged('ass'), true);
  assert.equal(flagged('shi'), false);
});

test('slurs, harassment and threats are flagged with their own category', () => {
  assert.deepEqual(cats('what a retard'), ['slur']);
  assert.deepEqual(cats('you should kill yourself'), ['harassment']);
  assert.deepEqual(cats("you're so pathetic"), ['harassment']);
  assert.deepEqual(cats('nobody likes you'), ['harassment']);
  assert.deepEqual(cats("I'll hurt you"), ['threat']);
  assert.deepEqual(cats('i am going to kill you'), ['threat']);
});

test('several categories can be reported at once, each only once', () => {
  assert.deepEqual(cats('fuck you, kys, fuck').sort(), ['harassment', 'profanity']);
});

test('punctuation, spacing, accents and extra symbols around a word do not hide it', () => {
  assert.equal(flagged('...fuck!!!'), true);
  assert.equal(flagged('well   fuck   it'), true);
  assert.equal(flagged('"shit"'), true);
  assert.equal(flagged('(damn) that was shít'), true);
});

test('empty and non-string input is safe', () => {
  assert.deepEqual(checkMessage(''), { flagged: false, categories: [] });
  assert.deepEqual(checkMessage('   '), { flagged: false, categories: [] });
  assert.deepEqual(checkMessage(null), { flagged: false, categories: [] });
  assert.deepEqual(checkMessage(undefined), { flagged: false, categories: [] });
  assert.deepEqual(checkMessage(12345), { flagged: false, categories: [] });
});

test('a long message is checked quickly (no pathological regex backtracking)', () => {
  const started = Date.now();
  checkMessage('a'.repeat(5000) + ' ' + 'ss '.repeat(1000) + 'you are you are you are ');
  assert.ok(Date.now() - started < 500, 'took too long');
});

test('the API wording is the friendly one the app shows', () => {
  assert.equal(FLAGGED_CODE, 'flagged-language');
  assert.equal(FLAGGED_MESSAGE, 'This message may contain language that could be hurtful. Would you like to edit it before sending?');
});
