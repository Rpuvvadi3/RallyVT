// Direct messages between friends. Every route needs a login; :id is the other person's user id, so a
// conversation is addressed by who it's with (the thread row is created on the first message).
//   GET    /dms                                     my conversations, newest activity first, with unread counts
//   GET    /dms/:id/messages?before=<msgId>&limit=  newest first, older pages with ?before
//   POST   /dms/:id/messages                        { body, clientId? }  friends only
//   POST   /dms/:id/read                            marks the conversation read up to now
//   DELETE /dms/:id/messages/:messageId             your own messages only; leaves a "Message deleted" line
//
// Rules: you can start a conversation and send messages only while you're accepted friends and neither of you has
// blocked the other. If either person unfriends or blocks, both keep the history but the conversation becomes read-only.
// Message text is encrypted at rest (security/crypto.js).
// Live updates go out over the event chat socket (chat/socket.js) as 'dm:message' and 'dm:deleted'.
const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { PERSON_COLUMNS, toPerson } = require('../people');
const { uuidParam } = require('../route-helpers');
const { emitToUsers } = require('../chat/socket');
const { readBody, sealBody } = require('../security/crypto');
const { chatSends, RATE_LIMITED } = require('../security/rate-limit');
const { BLOCKED } = require('../security/blocks');
const { auditReq } = require('../security/audit');

const MAX_LENGTH = 2000;
const PAGE_SIZE = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOT_FRIENDS = { error: 'You can only message your friends.', code: 'not-friends' };

function sendError(res, err, what) {
  console.error(`${what} failed:`, err.code || '', err.message);
  // 42P01 = missing table, 42703 = missing column: a migration (008 or 010) hasn't been run yet
  if (err.code === '42P01' || err.code === '42703') return res.status(503).json({ error: 'Direct messages are not set up yet.' });
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

// One message row; needs dm_messages as m joined to its dm_threads row as t.
// The text is stored encrypted in body_enc (security/crypto.js); body only holds old rows the backfill hasn't reached.
const MESSAGE_SELECT = `
  SELECT m.id, m.thread_id, m.sender_id, m.body, m.body_enc, m.created_at, m.deleted_at,
         CASE WHEN m.sender_id = t.user_a THEN t.user_b ELSE t.user_a END AS recipient_id
  FROM dm_messages m
  JOIN dm_threads t ON t.id = m.thread_id`;

// Database row -> the DirectMessage shape the app uses (mobile/src/lib/dms/types.ts)
function toMessage(row) {
  const deleted = row.deleted_at != null;
  return {
    id: row.id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    body: deleted ? null : readBody(row, 'dm_messages', row.thread_id, row.id),
    createdAt: row.created_at,
    deleted,
  };
}

// The other person, whether you're friends, whether either of you blocked the other, and your thread with them (if
// any messages exist yet). null when they don't exist or it's yourself.
// canPost: friends and no block. canRead: friends, or you already have history together.
async function loadConversation(userId, otherId) {
  if (userId === otherId) return null;
  const { rows } = await db.query(
    `SELECT ${PERSON_COLUMNS}, t.id AS thread_id,
            EXISTS (SELECT 1 FROM friendships f
                    WHERE f.status = 'accepted'
                      AND ((f.requester_id = $1 AND f.addressee_id = u.id) OR (f.requester_id = u.id AND f.addressee_id = $1))
            ) AS is_friend,
            EXISTS (SELECT 1 FROM user_blocks b
                    WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1)
            ) AS is_blocked
     FROM users u
     LEFT JOIN profiles p ON p.user_id = u.id
     LEFT JOIN dm_threads t ON t.user_a = LEAST($1::uuid, u.id) AND t.user_b = GREATEST($1::uuid, u.id)
     WHERE u.id = $2`,
    [userId, otherId]
  );
  const row = rows[0];
  if (!row) return null;
  return {
    person: toPerson(row),
    threadId: row.thread_id,
    isFriend: row.is_friend,
    isBlocked: row.is_blocked,
    canPost: row.is_friend && !row.is_blocked,
    canRead: row.is_friend || !!row.thread_id,
  };
}

// Replies 404/403 and returns null when the user can't read this conversation
async function readableConversation(req, res) {
  const conv = await loadConversation(req.userId, req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Person not found.' });
    return null;
  }
  if (!conv.canRead) {
    auditReq(req, 'chat_forbidden', { chat: 'dm', other: req.params.id });
    res.status(403).json(NOT_FRIENDS);
    return null;
  }
  return conv;
}

const router = express.Router();
router.use(requireAuth);
router.param('id', uuidParam('Person not found.'));

// GET /dms: every conversation with at least one message, with the latest message and unread count
router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT ${PERSON_COLUMNS},
              EXISTS (SELECT 1 FROM friendships f
                      WHERE f.status = 'accepted'
                        AND ((f.requester_id = $1 AND f.addressee_id = u.id) OR (f.requester_id = u.id AND f.addressee_id = $1))
              ) AS is_friend,
              EXISTS (SELECT 1 FROM user_blocks b
                      WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1)
              ) AS is_blocked,
              t.id AS thread_id,
              (SELECT count(*) FROM dm_messages um
                WHERE um.thread_id = t.id AND um.sender_id <> $1 AND um.deleted_at IS NULL
                  AND um.created_at > COALESCE(r.last_read_at, '-infinity'))::int AS unread_count,
              lm.id AS lm_id, lm.sender_id AS lm_sender_id, lm.body AS lm_body, lm.body_enc AS lm_body_enc,
              lm.created_at AS lm_created_at, lm.deleted_at AS lm_deleted_at
       FROM dm_threads t
       JOIN users u ON u.id = CASE WHEN t.user_a = $1 THEN t.user_b ELSE t.user_a END
       LEFT JOIN profiles p ON p.user_id = u.id
       LEFT JOIN dm_reads r ON r.thread_id = t.id AND r.user_id = $1
       JOIN LATERAL (
         SELECT m.id, m.sender_id, m.body, m.body_enc, m.created_at, m.deleted_at
         FROM dm_messages m
         WHERE m.thread_id = t.id
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT 1
       ) lm ON true
       WHERE $1 IN (t.user_a, t.user_b)
       ORDER BY lm.created_at DESC, lm.id DESC`,
      [req.userId]
    );
    res.json({
      conversations: rows.map((row) => ({
        person: toPerson(row),
        canPost: row.is_friend && !row.is_blocked,
        unreadCount: row.unread_count,
        lastMessage: toMessage({
          id: row.lm_id,
          thread_id: row.thread_id,
          sender_id: row.lm_sender_id,
          recipient_id: row.lm_sender_id === req.userId ? row.id : req.userId,
          body: row.lm_body,
          body_enc: row.lm_body_enc,
          created_at: row.lm_created_at,
          deleted_at: row.lm_deleted_at,
        }),
      })),
    });
  } catch (err) {
    sendError(res, err, 'GET /dms');
  }
});

// GET /dms/:id/messages: a page of messages (newest first) plus who the conversation is with
router.get('/:id/messages', async (req, res) => {
  try {
    const conv = await readableConversation(req, res);
    if (!conv) return;

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || PAGE_SIZE, 1), 100);
    const before = typeof req.query.before === 'string' && UUID_RE.test(req.query.before) ? req.query.before : null;
    let rows = [];
    if (conv.threadId) {
      ({ rows } = await db.query(
        `${MESSAGE_SELECT}
         WHERE m.thread_id = $1
           AND ($2::uuid IS NULL OR (m.created_at, m.id) < (SELECT created_at, id FROM dm_messages WHERE id = $2 AND thread_id = $1))
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT $3`,
        [conv.threadId, before, limit + 1]
      ));
    }
    res.json({
      conversation: { person: conv.person, canPost: conv.canPost },
      messages: rows.slice(0, limit).map(toMessage),
      hasMore: rows.length > limit,
    });
  } catch (err) {
    sendError(res, err, 'GET /dms/:id/messages');
  }
});

// POST /dms/:id/messages: send a message to a friend (starts the conversation if it's the first one)
router.post('/:id/messages', async (req, res) => {
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!body) return res.status(400).json({ error: 'Type a message first.', code: 'empty' });
  if (body.length > MAX_LENGTH) {
    return res.status(400).json({ error: `Messages can be up to ${MAX_LENGTH} characters.`, code: 'too-long' });
  }
  const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId.slice(0, 64) : null;

  let client;
  try {
    const conv = await loadConversation(req.userId, req.params.id);
    if (!conv) return res.status(404).json({ error: 'Person not found.' });
    if (conv.isBlocked) {
      auditReq(req, 'chat_forbidden', { chat: 'dm', other: req.params.id, why: 'blocked' });
      return res.status(403).json(BLOCKED);
    }
    if (!conv.isFriend) {
      auditReq(req, 'chat_forbidden', { chat: 'dm', other: req.params.id, why: 'not-friends' });
      return res.status(403).json(NOT_FRIENDS);
    }
    if (chatSends.tooFast(req.userId)) {
      auditReq(req, 'rate_limited', 'dm');
      return res.status(429).json(RATE_LIMITED);
    }

    client = await db.connect();
    await client.query('BEGIN');
    // Find or create the pair's thread (the no-op update makes RETURNING work when it already exists)
    const { rows: threads } = await client.query(
      `INSERT INTO dm_threads (user_a, user_b) VALUES (LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid))
       ON CONFLICT (user_a, user_b) DO UPDATE SET user_a = EXCLUDED.user_a
       RETURNING id`,
      [req.userId, req.params.id]
    );
    const threadId = threads[0].id;
    // The id is made here so the ciphertext can be bound to this exact row (see security/crypto.js)
    const messageId = crypto.randomUUID();
    const { rows: inserted } = await client.query(
      `INSERT INTO dm_messages (id, thread_id, sender_id, body_enc) VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
      [messageId, threadId, req.userId, sealBody(body, 'dm_messages', threadId, messageId)]
    );
    const createdAt = inserted[0].created_at;
    await client.query(`UPDATE dm_threads SET last_message_at = $2 WHERE id = $1`, [threadId, createdAt]);
    // The sender has read everything up to their own message
    await client.query(
      `INSERT INTO dm_reads (thread_id, user_id, last_read_at) VALUES ($1, $2, $3)
       ON CONFLICT (thread_id, user_id) DO UPDATE SET last_read_at = GREATEST(dm_reads.last_read_at, EXCLUDED.last_read_at)`,
      [threadId, req.userId, createdAt]
    );
    await client.query('COMMIT');

    const message = toMessage({
      id: inserted[0].id,
      sender_id: req.userId,
      recipient_id: req.params.id,
      body,
      created_at: createdAt,
      deleted_at: null,
    });
    emitToUsers([req.userId, req.params.id], 'dm:message', { ...message, clientId });
    res.status(201).json({ message: { ...message, clientId } });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    sendError(res, err, 'POST /dms/:id/messages');
  } finally {
    if (client) client.release();
  }
});

// POST /dms/:id/read: everything in this conversation up to now has been seen
router.post('/:id/read', async (req, res) => {
  try {
    const conv = await readableConversation(req, res);
    if (!conv) return;
    if (conv.threadId) {
      await db.query(
        `INSERT INTO dm_reads (thread_id, user_id, last_read_at) VALUES ($1, $2, now())
         ON CONFLICT (thread_id, user_id) DO UPDATE SET last_read_at = now()`,
        [conv.threadId, req.userId]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'POST /dms/:id/read');
  }
});

// DELETE /dms/:id/messages/:messageId: delete your own message for both people. Allowed after unfriending too,
// so people can still clean up.
router.delete('/:id/messages/:messageId', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.messageId)) return res.status(404).json({ error: 'Message not found.' });
    const conv = await readableConversation(req, res);
    if (!conv) return;

    const { rows } = conv.threadId
      ? await db.query(`SELECT sender_id, deleted_at FROM dm_messages WHERE id = $1 AND thread_id = $2`, [
          req.params.messageId,
          conv.threadId,
        ])
      : { rows: [] };
    const msg = rows[0];
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    if (msg.sender_id !== req.userId) {
      auditReq(req, 'chat_forbidden', { chat: 'dm', why: 'delete-not-own' });
      return res.status(403).json({ error: 'You can only delete your own messages.', code: 'not-allowed' });
    }
    if (!msg.deleted_at) {
      await db.query(`UPDATE dm_messages SET deleted_at = now(), body = NULL, body_enc = NULL WHERE id = $1`, [
        req.params.messageId,
      ]);
      emitToUsers([req.userId, req.params.id], 'dm:deleted', {
        messageId: req.params.messageId,
        senderId: req.userId,
        recipientId: req.params.id,
      });
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'DELETE /dms/:id/messages/:messageId');
  }
});

module.exports = router;
