// Event recommendations ("For You" on the Events screen): the scoring rules. No database code here, so the rules can be
// tested on their own (test/recommend.test.js). recommend-routes.js loads the data and calls these.
//
// Each candidate event gets points for every reason the user might like it, and the strongest personal reason is shown on
// its card ("Marcus + 2 friends going"). Popularity, distance and how soon it is only break ties: an event needs at least
// MIN_PERSONAL_SCORE points from personal reasons to be recommended at all, so a user we know nothing about gets no row.

// Profile interests (mobile/src/constants/interests.ts) -> the event category they point to
const INTEREST_CATEGORIES = {
  'Intramural Sports': 'sports',
  Hackathons: 'study',
  'Outdoor Rec': 'outdoors',
  'Study Groups': 'study',
  'Live Music': 'arts',
  'Greek Life': 'social',
  'Board Games': 'social',
};

// Category -> the word used in reasons ("You've been to 3 sports rallies")
const CATEGORY_WORDS = {
  sports: 'sports',
  study: 'study',
  food: 'food',
  social: 'social',
  outdoors: 'outdoor',
  arts: 'arts',
};

const WEIGHTS = {
  perFriend: 5, // for each friend going, counting up to MAX_FRIENDS
  group: 4, // posted in one of the user's groups
  category: 3, // the user has been to a rally in this category
  host: 2, // the user has been to this host's rallies
  interest: 2, // matches a profile interest
  likedTags: 2, // shares a tag, or the category, with rallies they saved or went to
  close: 1, // within CLOSE_METERS of the user
  popular: 1, // at least POPULAR_GOING people going
};
const MAX_FRIENDS = 3;
const CLOSE_METERS = 800; // about a 10 minute walk
const POPULAR_GOING = 5;
const MIN_PERSONAL_SCORE = 2;
// Events further out lose a little: nothing in the next 2 days, then a quarter point a day, at most 3 points
const SOON_DAYS = 2;
const PER_DAY_LATER = 0.25;
const MAX_LATER_PENALTY = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

function plural(n, one, many) {
  return n === 1 ? one : many;
}

function firstName(fullName) {
  return (fullName || '').split(' ')[0];
}

// What we know about the user, from loadContext in recommend-routes.js:
//   interests: string[] (profile), attendedCategories: { [category]: count } (past rallies they went to),
//   attendedHosts: { [hostId]: count }, likedTags: string[] (tags of rallies they saved or went to),
//   savedCategories: string[]
// Per event: friendsGoing (from toEvent), plus groupName (one of the user's groups, or null) and distanceMeters (or null).
// Returns { score, personal, reason } where reason is { type, text } for the strongest personal reason, or null.
function scoreEvent(event, context, { groupName = null, distanceMeters = null, now = new Date() } = {}) {
  const reasons = []; // [points, type, text]

  const friends = event.friendsGoing || [];
  if (friends.length > 0) {
    const others = friends.length - 1;
    const name = firstName(friends[0].fullName);
    const text = others === 0 ? `${name} is going` : `${name} + ${others} ${plural(others, 'friend', 'friends')} going`;
    reasons.push([WEIGHTS.perFriend * Math.min(friends.length, MAX_FRIENDS), 'friends', text]);
  }

  if (groupName) reasons.push([WEIGHTS.group, 'group', `From ${groupName}`]);

  const been = context.attendedCategories[event.category] || 0;
  const word = CATEGORY_WORDS[event.category];
  if (been > 0 && word) {
    reasons.push([WEIGHTS.category, 'category', `You've been to ${been} ${word} ${plural(been, 'rally', 'rallies')}`]);
  }

  if (context.attendedHosts[event.host.id]) {
    reasons.push([WEIGHTS.host, 'host', `You've been to ${firstName(event.host.fullName)}'s rallies before`]);
  }

  const interest = context.interests.find((i) => INTEREST_CATEGORIES[i] === event.category);
  if (interest) reasons.push([WEIGHTS.interest, 'interest', `Because you like ${interest}`]);

  const liked = new Set(context.likedTags.map((t) => t.toLowerCase()));
  const sharesTag = (event.tags || []).some((t) => liked.has(t.toLowerCase()));
  if (sharesTag || context.savedCategories.includes(event.category)) {
    reasons.push([WEIGHTS.likedTags, 'similar', "Like rallies you've saved"]);
  }

  const personal = reasons.reduce((sum, [points]) => sum + points, 0);
  // Highest points wins; on a tie, the reason listed first above (friends before groups before history...)
  const best = reasons.reduce((top, r) => (r[0] > top[0] ? r : top), [0, null, null]);

  let score = personal;
  if (distanceMeters != null && distanceMeters <= CLOSE_METERS) score += WEIGHTS.close;
  if (event.goingCount >= POPULAR_GOING) score += WEIGHTS.popular;
  const daysAway = (new Date(event.startsAt).getTime() - now.getTime()) / DAY_MS;
  score -= Math.min(Math.max(daysAway - SOON_DAYS, 0) * PER_DAY_LATER, MAX_LATER_PENALTY);

  return { score, personal, reason: best[1] ? { type: best[1], text: best[2] } : null };
}

// Best first, keeping at most perCategory events from one category so the row isn't all pickleball.
// items: [{ event, score, personal, reason }]. Ties go to the event that starts sooner.
function pickTop(items, { limit = 10, perCategory = 2 } = {}) {
  const ranked = items
    .filter((item) => item.personal >= MIN_PERSONAL_SCORE)
    .sort((a, b) => b.score - a.score || new Date(a.event.startsAt) - new Date(b.event.startsAt));
  const perCat = {};
  const picked = [];
  for (const item of ranked) {
    if (picked.length >= limit) break;
    const cat = item.event.category;
    if ((perCat[cat] || 0) >= perCategory) continue;
    perCat[cat] = (perCat[cat] || 0) + 1;
    picked.push(item);
  }
  return picked;
}

// Straight-line distance in meters between two points
function distanceMeters(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

// Whether the user could act on this event now: not theirs, not already going, saved or in line, and not full with no waitlist
function isCandidate(event) {
  if (event.isHost || event.isGoing || event.isSaved) return false;
  if (event.waitlistPosition || event.waitlistOfferExpiresAt) return false;
  const full = event.capacity != null && event.goingCount + event.heldCount >= event.capacity;
  return !(full && !event.waitlistEnabled);
}

module.exports = {
  INTEREST_CATEGORIES,
  WEIGHTS,
  MIN_PERSONAL_SCORE,
  scoreEvent,
  pickTop,
  distanceMeters,
  isCandidate,
};
