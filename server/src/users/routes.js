// Finding people and viewing someone else's profile. Every route needs a login token (req.userId).
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { PERSON_COLUMNS, toPerson, standingFromClassYear, loadMutuals, loadFriendStatus } = require('../people');
const { sendError, uuidParam } = require('../route-helpers');

// Router for these routes; every one needs a login, so the current user is always req.userId
const router = express.Router();
router.use(requireAuth);

// GET /users/search?q=text: up to 20 other people whose name or email contains the text, A-Z
router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ people: [] });
  // Escape LIKE wildcards so typing % or _ searches for that character
  const pattern = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
  try {
    const { rows } = await db.query(
      `SELECT ${PERSON_COLUMNS}
       FROM users u LEFT JOIN profiles p ON p.user_id = u.id
       WHERE u.id <> $1
         AND (p.full_name ILIKE $2 OR CONCAT_WS(' ', u.first_name, u.last_name) ILIKE $2 OR u.email ILIKE $2)
       ORDER BY full_name
       LIMIT 20`,
      [req.userId, pattern]
    );
    res.json({ people: rows.map(toPerson) });
  } catch (err) {
    sendError(res, err, 'GET /users/search');
  }
});

// Rejects :id values that aren't UUIDs and lowercases the rest
router.param('id', uuidParam('User not found.'));

// GET /users/:id: someone's profile (same fallbacks as GET /profiles/me), how we're connected, and mutual friends
router.get('/:id', async (req, res) => {
  const otherId = req.params.id;
  try {
    const { rows } = await db.query(
      `SELECT ${PERSON_COLUMNS}, p.pronouns, p.bio, p.interests,
              (SELECT count(*) FROM events x WHERE x.host_id = u.id AND x.status = 'active')::int AS hosted_count
       FROM users u LEFT JOIN profiles p ON p.user_id = u.id
       WHERE u.id = $1`,
      [otherId]
    );
    const row = rows[0];
    if (!row) return res.status(404).json({ error: 'User not found.' });

    // Looking at my own profile: no friend button or mutual friends
    const isMe = otherId === req.userId;
    res.json({
      profile: {
        id: row.id,
        fullName: row.full_name,
        photoUrl: row.photo_url || null,
        pronouns: row.pronouns || '',
        year: row.year || standingFromClassYear(row.class_year) || '',
        major: row.major || '',
        bio: row.bio || '',
        interests: row.interests || [],
        hostedCount: row.hosted_count, // active events they host (same count as the event page's host card)
      },
      friendStatus: isMe ? 'self' : await loadFriendStatus(req.userId, otherId),
      mutuals: isMe ? { names: [], count: 0 } : await loadMutuals(req.userId, otherId),
    });
  } catch (err) {
    sendError(res, err, 'GET /users/:id');
  }
});

module.exports = router;
