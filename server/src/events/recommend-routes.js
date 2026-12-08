// GET /events/recommended: the "For You" row on the Events screen. The scoring rules are in recommend.js.
// Mounted before browse-routes.js, whose /:id routes would otherwise turn "recommended" away as a bad event id.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { eventSql } = require('./browse-routes');
const { scoreEvent, pickTop, distanceMeters, isCandidate } = require('./recommend');
const { nextPerSeries } = require('./series-view');

const { EVENT_SELECT, END_TIME, toEvent } = eventSql;

const router = express.Router();

const LOOKAHEAD_DAYS = 30;
const LIMIT = 10;

// Upcoming public rallies someone else hosts, that haven't started and still take RSVPs.
// Ones already going on are left out: the Happening Now row above already shows those.
async function loadCandidates(userId) {
  const { rows } = await db.query(
    `${EVENT_SELECT}
     WHERE e.visibility = 'public' AND e.status = 'active' AND e.host_id <> $1
       AND e.starts_at > now() AND e.starts_at < now() + interval '${LOOKAHEAD_DAYS} days'
       AND COALESCE(e.rsvp_deadline, ${END_TIME}) > now()`,
    [userId]
  );
  // A repeating event is one suggestion (its next date), not one per date
  return nextPerSeries(rows.map((row) => toEvent(row, userId)).filter(isCandidate));
}

// What the user's profile and history say they like (the context shape is described in recommend.js)
async function loadContext(userId) {
  const [profile, attended, saved] = await Promise.all([
    db.query('SELECT interests FROM profiles WHERE user_id = $1', [userId]),
    // Rallies they went to that are over (going to one that happened = attended it), not counting their own
    db.query(
      `SELECT e.category, e.host_id, e.tags FROM event_rsvps r JOIN events e ON e.id = r.event_id
       WHERE r.user_id = $1 AND e.status = 'active' AND e.host_id <> $1 AND ${END_TIME} <= now()`,
      [userId]
    ),
    db.query('SELECT e.category, e.tags FROM event_saves s JOIN events e ON e.id = s.event_id WHERE s.user_id = $1', [userId]),
  ]);

  const attendedCategories = {};
  const attendedHosts = {};
  for (const row of attended.rows) {
    attendedCategories[row.category] = (attendedCategories[row.category] || 0) + 1;
    attendedHosts[row.host_id] = (attendedHosts[row.host_id] || 0) + 1;
  }
  return {
    interests: profile.rows[0]?.interests || [],
    attendedCategories,
    attendedHosts,
    likedTags: [...attended.rows, ...saved.rows].flatMap((row) => row.tags || []),
    savedCategories: [...new Set(saved.rows.map((row) => row.category))],
  };
}

// event id -> name of the user's group it was posted in
async function loadGroupNames(userId) {
  try {
    const { rows } = await db.query(
      `SELECT ge.event_id, g.name FROM group_events ge
       JOIN groups g ON g.id = ge.group_id
       JOIN group_members m ON m.group_id = g.id AND m.user_id = $1`,
      [userId]
    );
    return new Map(rows.map((row) => [row.event_id, row.name]));
  } catch (err) {
    if (err.code === '42P01') return new Map(); // groups migration (005) not run on this database
    throw err;
  }
}

// ?lat=&lng= is where the user is, if the app knows. Without it nothing gets the "close to you" bonus.
function readOrigin(query) {
  const lat = Number(query.lat);
  const lng = Number(query.lng);
  const valid = query.lat !== undefined && query.lng !== undefined && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return valid ? { lat, lng } : null;
}

// Answers { recommendations: [{ event, reason: { type, text } }] }, best first, at most LIMIT.
// type is friends, group, category, host, interest or similar, so the app can pick an icon. An empty list means
// we don't know enough about the user yet, and the app should hide the row.
router.get('/recommended', requireAuth, async (req, res) => {
  try {
    const origin = readOrigin(req.query);
    const [events, context, groupNames] = await Promise.all([
      loadCandidates(req.userId),
      loadContext(req.userId),
      loadGroupNames(req.userId),
    ]);
    const now = new Date();
    const scored = events.map((event) => ({
      event,
      ...scoreEvent(event, context, {
        groupName: groupNames.get(event.id) || null,
        distanceMeters: origin ? distanceMeters(origin.lat, origin.lng, event.latitude, event.longitude) : null,
        now,
      }),
    }));
    res.json({ recommendations: pickTop(scored, { limit: LIMIT }).map(({ event, reason }) => ({ event, reason })) });
  } catch (err) {
    console.error('GET /events/recommended failed:', err.code || '', err.message);
    if (err.code === '42P01') return res.status(503).json({ error: 'The events database is not set up yet.' });
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

module.exports = router;
