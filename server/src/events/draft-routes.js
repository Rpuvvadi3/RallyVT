// "Save as Draft & Exit": one saved Create Event form per user, stored in event_drafts (see 004_event_drafts.sql).
// A draft is not an event: nothing here touches the events table, and the user id always comes from the login token.
//   GET    /event-draft  -> { draft: { data, updatedAt } | null }
//   PUT    /event-draft  { data }  -> { updatedAt }      (saving again replaces the draft)
//   DELETE /event-draft  -> { ok: true }
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');

const router = express.Router();
router.use(requireAuth);

const MAX_BYTES = 20000; // same cap the table enforces

function sendError(res, err, what) {
  console.error(`${what} failed:`, err.code || '', err.message);
  // 42P01 = the event_drafts table has not been created yet (migration not applied)
  if (err.code === '42P01') return res.status(503).json({ code: 'drafts-not-set-up', error: "Drafts aren't set up on the server yet." });
  return res.status(500).json({ error: "Couldn't reach your draft. Please try again." });
}

router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query('SELECT data, updated_at FROM event_drafts WHERE user_id = $1', [req.userId]);
    res.json({ draft: rows[0] ? { data: rows[0].data, updatedAt: rows[0].updated_at } : null });
  } catch (err) {
    sendError(res, err, 'GET /event-draft');
  }
});

router.put('/', express.json({ limit: '64kb' }), async (req, res) => {
  const data = req.body && req.body.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return res.status(400).json({ error: 'Nothing to save.' });
  if (data.v !== 1) return res.status(400).json({ error: 'This draft is from an unsupported version of the app.' });
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json) > MAX_BYTES) return res.status(413).json({ error: 'This draft is too large to save.' });
  try {
    const { rows } = await db.query(
      `INSERT INTO event_drafts (user_id, data) VALUES ($1, $2::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
       RETURNING updated_at`,
      [req.userId, json]
    );
    res.json({ updatedAt: rows[0].updated_at });
  } catch (err) {
    sendError(res, err, 'PUT /event-draft');
  }
});

router.delete('/', async (req, res) => {
  try {
    await db.query('DELETE FROM event_drafts WHERE user_id = $1', [req.userId]);
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'DELETE /event-draft');
  }
});

// Bad JSON bodies get a JSON error instead of Express's default HTML page
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'The request body is not valid.' });
  console.error('event-draft router error:', err.message);
  res.status(500).json({ error: 'Something went wrong.' });
});

module.exports = router;
