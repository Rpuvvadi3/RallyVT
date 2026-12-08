// Finding people and viewing someone else's profile. Every route needs a login token (req.userId).
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { PERSON_COLUMNS, toPerson, standingFromClassYear, loadMutuals, loadFriendStatus } = require('../people');
const { sendError, uuidParam } = require('../route-helpers');
const { auditReq } = require('../security/audit');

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

// GET /users/blocked: the people I blocked, most recent first (for unblocking)
router.get('/blocked', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT ${PERSON_COLUMNS}
       FROM user_blocks b JOIN users u ON u.id = b.blocked_id LEFT JOIN profiles p ON p.user_id = u.id
       WHERE b.blocker_id = $1
       ORDER BY b.created_at DESC`,
      [req.userId]
    );
    res.json({ people: rows.map(toPerson) });
  } catch (err) {
    blockError(res, err, 'GET /users/blocked');
  }
});

function blockError(res, err, what) {
  if (err.code === '42P01') return res.status(503).json({ error: 'Blocking is not set up on the server yet.' });
  return sendError(res, err, what);
}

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
      blockedByMe: isMe ? false : await blockedByMe(req.userId, otherId),
      mutuals: isMe ? { names: [], count: 0 } : await loadMutuals(req.userId, otherId),
    });
  } catch (err) {
    sendError(res, err, 'GET /users/:id');
  }
});

// Whether I blocked them. false (not an error) before 010_security.sql has been run, so profiles keep working.
async function blockedByMe(userId, otherId) {
  try {
    const { rows } = await db.query('SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [userId, otherId]);
    return rows.length > 0;
  } catch (err) {
    if (err.code === '42P01') return false;
    throw err;
  }
}

// POST /users/:id/block: they can no longer DM me or send me friend requests (and I can't them), and I stop seeing
// their messages in event and group chats. Friendships are kept; pending friend requests between us are withdrawn.
router.post('/:id/block', async (req, res) => {
  const otherId = req.params.id;
  if (otherId === req.userId) return res.status(400).json({ error: "You can't block yourself." });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const user = await client.query('SELECT 1 FROM users WHERE id = $1', [otherId]);
    if (user.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found.' });
    }
    await client.query(
      'INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.userId, otherId]
    );
    await client.query(
      `DELETE FROM friendships WHERE status = 'pending'
         AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
      [req.userId, otherId]
    );
    await client.query('COMMIT');
    auditReq(req, 'user_blocked', { blocked: otherId });
    res.json({ blockedByMe: true, friendStatus: await loadFriendStatus(req.userId, otherId) });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    blockError(res, err, 'POST /users/:id/block');
  } finally {
    if (client) client.release();
  }
});

// DELETE /users/:id/block: unblock
router.delete('/:id/block', async (req, res) => {
  try {
    const { rowCount } = await db.query('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [
      req.userId,
      req.params.id,
    ]);
    if (rowCount) auditReq(req, 'user_unblocked', { unblocked: req.params.id });
    res.json({ blockedByMe: false });
  } catch (err) {
    blockError(res, err, 'DELETE /users/:id/block');
  }
});

module.exports = router;
