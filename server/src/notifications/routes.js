// The in-app inbox. Every route needs a login token, and only ever touches the logged-in user's own notifications.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { TYPES, SETTINGS } = require('./notify');

const router = express.Router();
router.use(requireAuth);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FEED_LIMIT = 100;

function sendError(res, err, what) {
  console.error(`${what} failed:`, err.code || '', err.message);
  if (err.code === '42P01') return res.status(503).json({ error: 'Notifications are not set up on the database yet.' });
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

async function countUnread(userId) {
  const { rows } = await db.query('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId]);
  return rows[0].n;
}

function toNotification(row) {
  return {
    id: row.id,
    type: row.type,
    category: TYPES[row.type]?.category ?? 'events',
    title: row.title,
    body: row.body,
    eventId: row.event_id,
    actor: row.actor_id ? { id: row.actor_id, fullName: row.actor_name, photoUrl: row.actor_photo } : null,
    data: row.data,
    read: row.read_at != null,
    createdAt: row.created_at,
    // Only set while a waitlist offer can still be claimed, so a card can't show Claim for a spot that's gone
    offerExpiresAt: row.offer_expires_at,
  };
}

// GET /notifications: newest first, plus how many are unread in total
router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT n.*,
              COALESCE(p.full_name, NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), split_part(u.email, '@', 1)) AS actor_name,
              COALESCE(NULLIF(p.photo_url, ''), u.photo_url) AS actor_photo,
              CASE WHEN n.type = 'waitlist_offer' THEN w.offer_expires_at END AS offer_expires_at
       FROM notifications n
       LEFT JOIN users u ON u.id = n.actor_id
       LEFT JOIN profiles p ON p.user_id = n.actor_id
       LEFT JOIN event_waitlist w ON w.event_id = n.event_id AND w.user_id = n.user_id AND w.offer_expires_at > now()
       WHERE n.user_id = $1
       ORDER BY n.created_at DESC
       LIMIT $2`,
      [req.userId, FEED_LIMIT]
    );
    res.json({ notifications: rows.map(toNotification), unreadCount: await countUnread(req.userId) });
  } catch (err) {
    sendError(res, err, 'GET /notifications');
  }
});

// GET /notifications/unread-count: for the dot on the bell
router.get('/unread-count', async (req, res) => {
  try {
    res.json({ unreadCount: await countUnread(req.userId) });
  } catch (err) {
    sendError(res, err, 'GET /notifications/unread-count');
  }
});

// POST /notifications/read-all
router.post('/read-all', async (req, res) => {
  try {
    await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.userId]);
    res.json({ unreadCount: 0 });
  } catch (err) {
    sendError(res, err, 'POST /notifications/read-all');
  }
});

// GET /notifications/preferences: { muted: ['reminders', ...] }. Anything not listed is on.
router.get('/preferences', async (req, res) => {
  try {
    const { rows } = await db.query('SELECT muted FROM notification_settings WHERE user_id = $1', [req.userId]);
    res.json({ muted: rows[0]?.muted ?? [] });
  } catch (err) {
    sendError(res, err, 'GET /notifications/preferences');
  }
});

// PUT /notifications/preferences { muted: [...] }: replaces the list. Only optional settings are accepted, so waitlist
// offers and cancellations can't be switched off.
router.put('/preferences', async (req, res) => {
  const muted = req.body?.muted;
  if (!Array.isArray(muted) || muted.some((setting) => !SETTINGS.includes(setting))) {
    return res.status(400).json({ error: `muted must be a list of: ${SETTINGS.join(', ')}` });
  }
  try {
    const unique = [...new Set(muted)];
    await db.query(
      `INSERT INTO notification_settings (user_id, muted) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET muted = EXCLUDED.muted, updated_at = now()`,
      [req.userId, unique]
    );
    res.json({ muted: unique });
  } catch (err) {
    sendError(res, err, 'PUT /notifications/preferences');
  }
});

// Rejects ids that aren't UUIDs before they reach the database
router.param('id', (req, res, next, id) => {
  if (!UUID_RE.test(id)) return res.status(404).json({ error: 'Notification not found.' });
  next();
});

// POST /notifications/:id/read
router.post('/:id/read', async (req, res) => {
  try {
    const { rowCount } = await db.query(
      'UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2',
      [req.params.id, req.userId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Notification not found.' });
    res.json({ unreadCount: await countUnread(req.userId) });
  } catch (err) {
    sendError(res, err, 'POST /notifications/:id/read');
  }
});

// DELETE /notifications/:id: dismiss a card
router.delete('/:id', async (req, res) => {
  try {
    const { rowCount } = await db.query('DELETE FROM notifications WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    if (rowCount === 0) return res.status(404).json({ error: 'Notification not found.' });
    res.json({ unreadCount: await countUnread(req.userId) });
  } catch (err) {
    sendError(res, err, 'DELETE /notifications/:id');
  }
});

module.exports = router;
