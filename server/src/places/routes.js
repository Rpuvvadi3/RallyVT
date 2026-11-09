// Google Places proxy for the Create Event location search. The app never sees the Google key: it asks this server,
// and the server (which holds GOOGLE_PLACES_API_KEY in server/.env) asks Google. Needs a login token like every other route.
//   GET /places/autocomplete?q=...&session=...   -> { suggestions: [{ placeId, name, address }] }
//   GET /places/details?placeId=...&session=...  -> { place: { name, address, latitude, longitude } }
// Without a key these answer 503 { code: 'places-not-configured' } so the app can fall back to the campus quick-picks.
const express = require('express');
const { requireAuth } = require('../auth/tokens');

const router = express.Router();
router.use(requireAuth);

// PLACES_API_BASE exists only so tests can point this at a local stand-in for Google
const BASE = process.env.PLACES_API_BASE || 'https://places.googleapis.com/v1';
const TIMEOUT_MS = 6000;

// Results are biased (not restricted) toward the Virginia Tech / Blacksburg area; the whole US is searchable.
const BIAS = { center: { latitude: 37.2296, longitude: -80.4139 }, radius: 25000 };

const SESSION_RE = /^[A-Za-z0-9-]{8,64}$/;
const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,300}$/;

// At most 40 Google requests per user per minute (typing is debounced in the app); protects the Google bill
const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 40;
const hits = new Map();
function tooMany(userId) {
  const now = Date.now();
  const recent = (hits.get(userId) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(userId, recent);
    return true;
  }
  recent.push(now);
  hits.set(userId, recent);
  return false;
}

function notConfigured(res) {
  return res.status(503).json({ code: 'places-not-configured', error: "Place search isn't set up on the server yet." });
}

// Calls Google with a timeout. Never logs the key, the request, or Google's response body.
async function callGoogle(path, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${BASE}${path}`, { ...init, signal: controller.signal });
    if (!response.ok) {
      console.error('Places request failed with HTTP', response.status);
      return { ok: false };
    }
    return { ok: true, json: await response.json() };
  } catch (err) {
    console.error('Places request failed:', err.name === 'AbortError' ? 'timeout' : 'network error');
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

router.get('/autocomplete', async (req, res) => {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return notConfigured(res);

  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2 || q.length > 100) return res.status(400).json({ error: 'Type 2 to 100 characters to search.' });
  const session = req.query.session;
  if (session !== undefined && !(typeof session === 'string' && SESSION_RE.test(session))) {
    return res.status(400).json({ error: 'Invalid session.' });
  }
  if (tooMany(req.userId)) return res.status(429).json({ code: 'places-rate-limited', error: 'Too many searches. Wait a moment and try again.' });

  const result = await callGoogle('/places:autocomplete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({
      input: q,
      locationBias: { circle: BIAS },
      includedRegionCodes: ['us'],
      ...(session ? { sessionToken: session } : {}),
    }),
  });
  if (!result.ok) return res.status(502).json({ code: 'places-error', error: "Place search isn't responding. Try again." });

  const suggestions = (Array.isArray(result.json.suggestions) ? result.json.suggestions : [])
    .map((s) => s.placePrediction)
    .filter((p) => p && typeof p.placeId === 'string' && PLACE_ID_RE.test(p.placeId))
    .slice(0, 6)
    .map((p) => ({
      placeId: p.placeId,
      name: String((p.structuredFormat && p.structuredFormat.mainText && p.structuredFormat.mainText.text) || (p.text && p.text.text) || '').slice(0, 100),
      address: (p.structuredFormat && p.structuredFormat.secondaryText && p.structuredFormat.secondaryText.text) || null,
    }))
    .filter((p) => p.name);
  res.json({ suggestions });
});

router.get('/details', async (req, res) => {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return notConfigured(res);

  const placeId = req.query.placeId;
  if (typeof placeId !== 'string' || !PLACE_ID_RE.test(placeId)) return res.status(400).json({ error: 'Invalid place.' });
  const session = req.query.session;
  if (session !== undefined && !(typeof session === 'string' && SESSION_RE.test(session))) {
    return res.status(400).json({ error: 'Invalid session.' });
  }
  if (tooMany(req.userId)) return res.status(429).json({ code: 'places-rate-limited', error: 'Too many searches. Wait a moment and try again.' });

  const result = await callGoogle(`/places/${encodeURIComponent(placeId)}${session ? `?sessionToken=${encodeURIComponent(session)}` : ''}`, {
    method: 'GET',
    headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'displayName,formattedAddress,location' },
  });
  if (!result.ok) return res.status(502).json({ code: 'places-error', error: "Couldn't load that place. Try again." });

  const { displayName, formattedAddress, location } = result.json;
  const name = displayName && typeof displayName.text === 'string' ? displayName.text.trim().slice(0, 100) : '';
  if (!name || !location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
    return res.status(502).json({ code: 'places-error', error: "That place has no usable location. Pick another." });
  }
  res.json({ place: { name, address: typeof formattedAddress === 'string' ? formattedAddress : null, latitude: location.latitude, longitude: location.longitude } });
});

module.exports = router;
