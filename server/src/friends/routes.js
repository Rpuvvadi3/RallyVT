// Friend requests, friends lists and notifications. Every route needs a login; :id is the other person.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { PERSON_COLUMNS, toPerson, firstName, loadMutuals, loadFriendStatus } = require('../people');
const { sendError, uuidParam } = require('../route-helpers');
const { isBlockedEitherWay } = require('../security/blocks');

// Same reply whichever of the two did the blocking, so it doesn't reveal who blocked whom
const CANT_ADD = { error: "You can't add this person as a friend.", code: 'blocked' };

// Router for these routes; every one needs a login, so the current user is always req.userId
const router = express.Router();
router.use(requireAuth);

// Every friendship row I'm part of (pending either way, or accepted), with the other person's details, newest first
async function loadMyFriendships(userId) {
  const { rows } = await db.query(
    `SELECT ${PERSON_COLUMNS}, f.requester_id, f.status, f.accepted_seen, f.accepted_at
     FROM friendships f
     JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
     LEFT JOIN profiles p ON p.user_id = u.id
     WHERE $1 IN (f.requester_id, f.addressee_id)
     ORDER BY f.created_at DESC`,
    [userId]
  );
  return rows;
}

// Pending requests someone else sent me (rows from loadMyFriendships)
function incomingRequests(rows, userId) {
  return rows.filter((row) => row.status === 'pending' && row.requester_id !== userId);
}

// Accepts the pending request otherId sent userId; returns true if there was one to accept
async function acceptPending(userId, otherId) {
  const { rowCount } = await db.query(
    `UPDATE friendships SET status = 'accepted', accepted_at = now()
     WHERE requester_id = $2 AND addressee_id = $1 AND status = 'pending'`,
    [userId, otherId]
  );
  return rowCount > 0;
}

// GET /friends/notifications: incoming requests, my requests accepted in the last 30 days, and the badge count
router.get('/notifications', async (req, res) => {
  try {
    const rows = await loadMyFriendships(req.userId);
    const incoming = incomingRequests(rows, req.userId);
    const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const accepted = rows
      .filter((row) => row.status === 'accepted' && row.requester_id === req.userId && row.accepted_at > monthAgo)
      .sort((a, b) => b.accepted_at - a.accepted_at);
    const unseen = accepted.filter((row) => !row.accepted_seen).length;
    res.json({
      requests: { count: incoming.length, names: incoming.slice(0, 2).map((row) => firstName(row.full_name)) },
      accepted: accepted.map((row) => ({ person: toPerson(row), acceptedAt: row.accepted_at })),
      unreadCount: incoming.length + unseen,
    });
  } catch (err) {
    sendError(res, err, 'GET /friends/notifications');
  }
});

// POST /friends/notifications/seen: marks all my "accepted your friend request" notices as seen
router.post('/notifications/seen', async (req, res) => {
  try {
    await db.query(
      `UPDATE friendships SET accepted_seen = true
       WHERE requester_id = $1 AND status = 'accepted' AND accepted_seen = false`,
      [req.userId]
    );
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'POST /friends/notifications/seen');
  }
});

// GET /friends: incoming requests (newest first, with mutual friends), requests I sent, and my friends A-Z
router.get('/', async (req, res) => {
  try {
    const rows = await loadMyFriendships(req.userId);
    const incomingRows = incomingRequests(rows, req.userId);
    const sentRows = rows.filter((row) => row.status === 'pending' && row.requester_id === req.userId);
    const friendRows = rows
      .filter((row) => row.status === 'accepted')
      .sort((a, b) => a.full_name.localeCompare(b.full_name));

    // Mutual friends for each incoming request: one query per request keeps it simple; fine for small lists
    const incoming = [];
    for (const row of incomingRows) {
      incoming.push({ ...toPerson(row), mutuals: await loadMutuals(req.userId, row.id) });
    }
    res.json({ incoming, sent: sentRows.map(toPerson), friends: friendRows.map(toPerson) });
  } catch (err) {
    sendError(res, err, 'GET /friends');
  }
});

// Rejects :id values that aren't UUIDs and lowercases the rest
router.param('id', uuidParam('User not found.'));

// POST /friends/:id/request: sends a friend request, or accepts theirs if they already asked me
router.post('/:id/request', async (req, res) => {
  try {
    if (req.params.id === req.userId) return res.status(400).json({ error: "You can't add yourself as a friend." });
    const user = await db.query('SELECT 1 FROM users WHERE id = $1', [req.params.id]);
    if (user.rowCount === 0) return res.status(404).json({ error: 'User not found.' });
    if (await isBlockedEitherWay(req.userId, req.params.id)) return res.status(403).json(CANT_ADD);

    // They already sent me a request: accept it
    if (await acceptPending(req.userId, req.params.id)) return res.json({ friendStatus: 'friends' });

    // Otherwise send a new request (does nothing if we already have a row, e.g. already friends)
    await db.query(
      'INSERT INTO friendships (requester_id, addressee_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.userId, req.params.id]
    );
    res.json({ friendStatus: await loadFriendStatus(req.userId, req.params.id) });
  } catch (err) {
    sendError(res, err, 'POST /friends/:id/request');
  }
});

// DELETE /friends/:id/request: cancels the pending request I sent them
router.delete('/:id/request', async (req, res) => {
  try {
    await db.query(
      `DELETE FROM friendships WHERE requester_id = $1 AND addressee_id = $2 AND status = 'pending'`,
      [req.userId, req.params.id]
    );
    res.json({ friendStatus: 'none' });
  } catch (err) {
    sendError(res, err, 'DELETE /friends/:id/request');
  }
});

// POST /friends/:id/accept: accepts the pending request they sent me, which makes us friends
router.post('/:id/accept', async (req, res) => {
  try {
    if (await isBlockedEitherWay(req.userId, req.params.id)) return res.status(403).json(CANT_ADD);
    if (!(await acceptPending(req.userId, req.params.id))) {
      return res.status(404).json({ error: 'No friend request to accept.' });
    }
    res.json({ friendStatus: 'friends' });
  } catch (err) {
    sendError(res, err, 'POST /friends/:id/accept');
  }
});

// POST /friends/:id/decline: quietly deletes the pending request they sent me (they can ask again later)
router.post('/:id/decline', async (req, res) => {
  try {
    await db.query(
      `DELETE FROM friendships WHERE requester_id = $2 AND addressee_id = $1 AND status = 'pending'`,
      [req.userId, req.params.id]
    );
    res.json({ friendStatus: 'none' });
  } catch (err) {
    sendError(res, err, 'POST /friends/:id/decline');
  }
});

// DELETE /friends/:id: unfriends them, whichever of us sent the original request
router.delete('/:id', async (req, res) => {
  try {
    await db.query(
      `DELETE FROM friendships
       WHERE status = 'accepted'
         AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`,
      [req.userId, req.params.id]
    );
    res.json({ friendStatus: 'none' });
  } catch (err) {
    sendError(res, err, 'DELETE /friends/:id');
  }
});

module.exports = router;
