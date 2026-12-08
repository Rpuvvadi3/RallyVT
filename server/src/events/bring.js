// "Recommended to Bring": the list an organizer attaches to an event, stored in events.bring_items (010_event_bring_items.sql).
// Items keep the exact text the organizer typed. Events made before that column existed saved their (five suggested) items as
// tags like "bring-water-bottle"; legacyBringItems() reads those, so old events still show their list.

const BRING_MAX = 10;
const BRING_ITEM_MAX = 30;

// What the five suggested items were called in the old tag form
const LEGACY_LABELS = {
  'hokie-passport': 'Hokie Passport',
  'water-bottle': 'Water Bottle',
  'sports-gear': 'Sports Gear',
  'laptop-charger': 'Laptop / Charger',
  'lawn-blanket': 'Lawn Blanket',
};

// Control characters removed, runs of spaces squeezed, trimmed (NOT shortened: a too-long item is an error, see below)
function tidy(raw) {
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Two items are the same if they only differ in capitals, spacing or punctuation ("Yoga Mat", "yoga  mat", "Yoga-Mat")
function bringKey(item) {
  const letters = item.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '');
  return letters || item.trim().toLowerCase();
}

// Checks the list a client sent. Left out (undefined) means "not provided" (an edit keeps what is saved); null or [] means none.
// Returns { error } or { items } (the cleaned list, or undefined when not provided).
function validateBringItems(value) {
  if (value === undefined) return { items: undefined };
  if (value === null) return { items: [] };
  if (!Array.isArray(value)) return { error: 'Recommended to Bring must be a list.' };
  if (value.length > BRING_MAX) return { error: `You can list up to ${BRING_MAX} items.` };
  const items = [];
  const seen = new Set();
  for (const raw of value) {
    if (typeof raw !== 'string') return { error: 'Each item must be text.' };
    const item = tidy(raw);
    if (!item) return { error: 'Items cannot be blank.' };
    if (item.length > BRING_ITEM_MAX) return { error: `Each item can be up to ${BRING_ITEM_MAX} characters.` };
    const key = bringKey(item);
    if (seen.has(key)) return { error: 'Each item can only be listed once.' };
    seen.add(key);
    items.push(item);
  }
  return { items };
}

// "bring-water-bottle" -> "Water Bottle" (the five known ones keep their exact old names; any other bring- tag is title-cased)
function legacyBringItems(tags) {
  const items = [];
  const seen = new Set();
  for (const tag of Array.isArray(tags) ? tags : []) {
    if (typeof tag !== 'string' || !tag.startsWith('bring-') || tag.length === 'bring-'.length) continue;
    const slug = tag.slice('bring-'.length);
    const label = LEGACY_LABELS[slug] || slug.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    const key = bringKey(label);
    if (!label || seen.has(key)) continue;
    seen.add(key);
    items.push(label);
    if (items.length >= BRING_MAX) break;
  }
  return items;
}

// The list to show for a database row: the saved list, or (older events) the one stored as bring- tags
function bringItemsOf(row) {
  return Array.isArray(row.bring_items) && row.bring_items.length > 0 ? row.bring_items : legacyBringItems(row.tags);
}

module.exports = { BRING_MAX, BRING_ITEM_MAX, bringKey, validateBringItems, legacyBringItems, bringItemsOf };
