// A gentle language check for chat messages. It never blocks anyone by itself: callers use it to ASK the sender
// "are you sure?" before a message goes out. Pure functions, no database, no dependencies, so any chat can reuse it:
//   const { checkMessage } = require('../moderation');
//   const { flagged, categories } = checkMessage(text);   // categories: 'profanity' | 'slur' | 'harassment' | 'threat'
//
// How it avoids false positives: text is lower-cased and common look-alike characters are undone ("sh1t", "a$$"),
// then every entry must match as a WHOLE word or phrase (never a piece of a longer word), so "class", "assistant",
// "Scunthorpe" and "grass" are fine. Digits alone are never translated ("455" stays "455").
// Known limits (on purpose): it does not catch letters split by spaces or masked with symbols ("f u c k", "f*ck"),
// and it cannot tell a joke from an insult, which is why a flagged message can still be sent after a confirmation.

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };

// Words: whole-word match. A letter written twice in the word ("ass") must appear at least twice, longer runs are
// accepted ("fuuuck"). `inflect` allows common endings (-s, -ed, -ing, -er, -y ...).
const WORDS = {
  profanity: {
    inflect: ['fuck', 'motherfuck', 'shit', 'bullshit', 'dipshit', 'bitch', 'bastard', 'pussy', 'whore', 'slut', 'douchebag'],
    // (no "asses": with repeated-letter matching it would also catch "assess")
    exact: ['ass', 'asshole', 'assholes', 'jackass', 'dumbass', 'dickhead', 'dickheads', 'cunt', 'cunts', 'stfu', 'wanker', 'twat', 'prick'],
  },
  slur: {
    inflect: ['nigger', 'nigga', 'faggot', 'retard', 'tranny', 'fag'],
    // no endings for these: "spic"+"y" would flag "spicy"
    exact: ['chink', 'chinks', 'spic', 'spics', 'kike', 'kikes'],
  },
};

// Phrases: matched on the cleaned text (apostrophes removed, so "i'll" is "ill"), also as whole words.
const PHRASES = {
  harassment: [
    'kill yourself',
    'kill your self',
    'kys',
    'go die',
    'hope you die',
    'you should die',
    'nobody likes you',
    'no one likes you',
    'nobody wants you here',
    '(you are|youre|ur|u r) (so |such an? |really |just |a )?(stupid|ugly|worthless|pathetic|useless|idiot|loser|moron|trash|disgusting)',
  ],
  threat: [
    '(i will|ill|i am going to|im going to|im gonna|i am gonna|i m gonna) (kill|hurt|stab|punch) (you|u)',
    'watch your back',
    'you are going to regret',
  ],
};

const ENDINGS = '(?:s|es|ed|ing|er|ers|y|ier|iest)?';

// "ass" -> a{1,}s{2,}: each run of the same letter must appear at least as often as in the word
function letterPattern(word) {
  return word.replace(/(.)\1*/g, (run, ch) => `${ch}{${run.length},}`);
}

function wholeWord(inner) {
  return new RegExp(`(?:^|[^a-z])(?:${inner})(?![a-z])`);
}

const MATCHERS = [];
for (const [category, { inflect, exact }] of Object.entries(WORDS)) {
  MATCHERS.push({ category, re: wholeWord(inflect.map((w) => letterPattern(w) + ENDINGS).join('|')) });
  MATCHERS.push({ category, re: wholeWord(exact.map(letterPattern).join('|')) });
}
for (const [category, phrases] of Object.entries(PHRASES)) {
  MATCHERS.push({ category, re: wholeWord(phrases.map((p) => p.replace(/ /g, ' +')).join('|')) });
}

// Lower-case, strip accents, undo look-alike characters inside words that contain a letter, drop apostrophes,
// turn every other symbol into a space, squeeze spaces
function clean(text) {
  const base = String(text ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '');
  return base
    .split(/\s+/)
    .map((token) => (/[a-z]/.test(token) ? token.replace(/[0134578@$]/g, (c) => LEET[c] ?? c) : token))
    .join(' ')
    .replace(/[^a-z ]+/g, ' ')
    .replace(/ +/g, ' ')
    .trim();
}

// -> { flagged: boolean, categories: string[] }
function checkMessage(text) {
  const cleaned = clean(text);
  if (!cleaned) return { flagged: false, categories: [] };
  const categories = [...new Set(MATCHERS.filter((m) => m.re.test(cleaned)).map((m) => m.category))];
  return { flagged: categories.length > 0, categories };
}

// What the API says when a message is held back (callers send it as HTTP 422)
const FLAGGED_CODE = 'flagged-language';
const FLAGGED_MESSAGE = 'This message may contain language that could be hurtful. Would you like to edit it before sending?';

module.exports = { checkMessage, FLAGGED_CODE, FLAGGED_MESSAGE };
