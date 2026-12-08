// Reporting a chat message (message_reports in 010_security.sql). Every route needs a login.
//   POST /reports { chatKind: 'dm' | 'event' | 'group', chatId, messageId, reason }
//     chatId is the other person (dm), the event, or the group.
//     reason: 'spam' | 'harassment' | 'inappropriate' | 'other'
//     -> 201 { ok: true }  |  200 { ok: true, alreadyReported: true }
// You can only report a message you're allowed to read, and not your own. An encrypted copy of the text is kept with
// the report, so it can still be reviewed if the sender deletes the message. Review: scripts/list-reports.js.
const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { getChatAccess } = require('../chat/access');
const { readBody, sealBody } = require('../security/crypto');
const { createLimiter } = require('../security/rate-limit');
const { auditReq } = require('../security/audit');
const { sendError } = require('../route-helpers');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = ['dm', 'event', 'group'];
const REASONS = ['spam', 'harassment', 'inappropriate', 'other'];
const reportsPerUser = createLimiter({ max: 10, windowMs: 60 * 60 * 1000 });

const NOT_FOUND = { error: 'Message not found.' };

// The message, if this user may read it: { senderId, text } (text is null once deleted), or null
async function findReadableMessage(kind, chatId, messageId, userId) {
  if (kind === 'dm') {
    // The thread is found from the pair, so only a message in a conversation you're part of can match
    const { rows } = await db.query(
      `SELECT m.id, m.thread_id, m.sender_id, m.body, m.body_enc, m.deleted_at
       FROM dm_messages m JOIN dm_threads t ON t.id = m.thread_id
       WHERE m.id = $1 AND t.user_a = LEAST($2::uuid, $3::uuid) AND t.user_b = GREATEST($2::uuid, $3::uuid)`,
      [messageId, userId, chatId]
    );
    const r = rows[0];
    return r && { senderId: r.sender_id, text: r.deleted_at ? null : readBody(r, 'dm_messages', r.thread_id, r.id) };
  }
  if (kind === 'event') {
    const access = await getChatAccess(chatId, userId);
    if (!access.canRead) return null;
    const { rows } = await db.query(
      `SELECT id, event_id, sender_id, body, body_enc, deleted_at FROM event_messages
       WHERE id = $1 AND event_id = $2 AND kind = 'user'`,
      [messageId, chatId]
    );
    const r = rows[0];
    return r && { senderId: r.sender_id, text: r.deleted_at ? null : readBody(r, 'event_messages', r.event_id, r.id) };
  }
  const { rows } = await db.query(
    `SELECT m.id, m.group_id, m.sender_id, m.body, m.body_enc FROM group_messages m
     WHERE m.id = $1 AND m.group_id = $2
       AND EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = m.group_id AND gm.user_id = $3)`,
    [messageId, chatId, userId]
  );
  const r = rows[0];
  return r && { senderId: r.sender_id, text: readBody(r, 'group_messages', r.group_id, r.id) };
}

const router = express.Router();
router.use(requireAuth);

router.post('/', async (req, res) => {
  const { chatKind, chatId, messageId, reason } = req.body || {};
  if (!KINDS.includes(chatKind)) return res.status(400).json({ error: 'Unknown chat.' });
  if (!REASONS.includes(reason)) return res.status(400).json({ error: 'Pick a reason.' });
  if (typeof chatId !== 'string' || !UUID_RE.test(chatId) || typeof messageId !== 'string' || !UUID_RE.test(messageId)) {
    return res.status(404).json(NOT_FOUND);
  }
  const ids = { chatId: chatId.toLowerCase(), messageId: messageId.toLowerCase() };
  if (reportsPerUser.tooFast(req.userId)) {
    auditReq(req, 'rate_limited', 'reports');
    return res.status(429).json({ error: "You've sent a lot of reports. Try again later.", code: 'rate-limited' });
  }

  try {
    const message = await findReadableMessage(chatKind, ids.chatId, ids.messageId, req.userId);
    if (!message) {
      auditReq(req, 'chat_forbidden', { chat: chatKind, why: 'report-unreadable' });
      return res.status(404).json(NOT_FOUND);
    }
    if (message.senderId === req.userId) return res.status(400).json({ error: "You can't report your own message." });

    const reportId = crypto.randomUUID();
    const snapshot = message.text == null ? null : sealBody(message.text, 'message_reports', reportId, ids.messageId);
    const { rowCount } = await db.query(
      `INSERT INTO message_reports (id, reporter_id, reported_user_id, chat_kind, chat_id, message_id, reason, body_enc)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (reporter_id, chat_kind, message_id) DO NOTHING`,
      [reportId, req.userId, message.senderId, chatKind, ids.chatId, ids.messageId, reason, snapshot]
    );
    if (rowCount === 0) return res.json({ ok: true, alreadyReported: true });
    auditReq(req, 'message_reported', { chat: chatKind, reportId, reason });
    res.status(201).json({ ok: true });
  } catch (err) {
    if (err.code === '42P01' || err.code === '42703') {
      return res.status(503).json({ error: 'Reporting is not set up on the server yet.' });
    }
    sendError(res, err, 'POST /reports');
  }
});

module.exports = router;
