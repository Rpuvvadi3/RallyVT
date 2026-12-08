// Event chat API. Every route needs a login token; the user comes from the token (req.userId).
//   GET    /events/:id/messages?before=<messageId>&limit=50   newest first, older pages with ?before
//   POST   /events/:id/messages                               { body, clientId? }
//   DELETE /events/:id/messages/:messageId                    sender or host; leaves a "Message deleted" line
//   POST   /events/:id/messages/read                          marks the chat read up to now
//   GET    /chats                                             the user's event chats, newest activity first
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { getChatAccess, chatMemberIds, UUID_RE, END_TIME, DISPLAY_NAME } = require('./access');
const { MESSAGE_SELECT, toMessage, createMessage } = require('./messages');
const { emitToUsers } = require('./socket');
const { chatSends, RATE_LIMITED } = require('../security/rate-limit');
const { hideBlockedSendersSql } = require('../security/blocks');
const { auditReq } = require('../security/audit');

const MAX_LENGTH = 2000;
const PAGE_SIZE = 50;

function sendError(res, err, what) {
  console.error(`${what} failed:`, err.code || '', err.message);
  // 42P01 = missing table, 42703 = missing column: a migration (007 or 010) hasn't been run yet
  if (err.code === '42P01' || err.code === '42703') return res.status(503).json({ error: 'The chat database is not set up yet.' });
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

// 404 when the user may not know the event exists, 403 when they just aren't going
function refuseRead(req, res, access) {
  auditReq(req, 'chat_forbidden', { chat: 'event', eventId: req.params.id, why: access.found ? 'not-member' : 'not-found' });
  if (!access.found) return res.status(404).json({ error: 'Event not found.' });
  return res.status(403).json({ error: 'RSVP to this rally to join its chat.', code: 'not-member' });
}

const CLOSED_TEXT = {
  ended: 'This rally has ended, so its chat is read-only.',
  cancelled: 'This rally was cancelled, so its chat is read-only.',
};

const eventChat = express.Router();
eventChat.use(requireAuth);

eventChat.param('id', (req, res, next, id) => {
  if (!UUID_RE.test(id)) return res.status(404).json({ error: 'Event not found.' });
  next();
});

// GET /events/:id/messages: a page of messages (newest first) plus the chat's details.
// Messages from people the user blocked are left out.
eventChat.get('/:id/messages', async (req, res) => {
  try {
    const access = await getChatAccess(req.params.id, req.userId);
    if (!access.canRead) return refuseRead(req, res, access);

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || PAGE_SIZE, 1), 100);
    const before = typeof req.query.before === 'string' && UUID_RE.test(req.query.before) ? req.query.before : null;
    const { rows } = await db.query(
      `${MESSAGE_SELECT}
       WHERE m.event_id = $1
         AND ($2::uuid IS NULL OR (m.created_at, m.id) < (SELECT created_at, id FROM event_messages WHERE id = $2 AND event_id = $1))
         AND ${hideBlockedSendersSql('$4')}
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT $3`,
      [req.params.id, before, limit + 1, req.userId]
    );
    const e = access.event;
    res.json({
      chat: {
        eventId: e.id,
        title: e.title,
        hostId: e.host_id,
        isHost: access.isHost,
        canPost: access.canPost,
        closedReason: access.reason,
        memberCount: e.member_count,
      },
      messages: rows.slice(0, limit).map(toMessage),
      hasMore: rows.length > limit,
    });
  } catch (err) {
    sendError(res, err, 'GET /events/:id/messages');
  }
});

// POST /events/:id/messages: send a message
eventChat.post('/:id/messages', async (req, res) => {
  try {
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body) return res.status(400).json({ error: 'Type a message first.', code: 'empty' });
    if (body.length > MAX_LENGTH) {
      return res.status(400).json({ error: `Messages can be up to ${MAX_LENGTH} characters.`, code: 'too-long' });
    }
    const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId.slice(0, 64) : null;

    const access = await getChatAccess(req.params.id, req.userId);
    if (!access.canRead) return refuseRead(req, res, access);
    if (!access.canPost) return res.status(409).json({ error: CLOSED_TEXT[access.reason], code: access.reason });
    if (chatSends.tooFast(req.userId)) {
      auditReq(req, 'rate_limited', 'event-chat');
      return res.status(429).json(RATE_LIMITED);
    }

    const message = await createMessage({ eventId: req.params.id, senderId: req.userId, body, clientId });
    res.status(201).json({ message: { ...message, clientId } });
  } catch (err) {
    sendError(res, err, 'POST /events/:id/messages');
  }
});

// POST /events/:id/messages/read: everything up to now has been seen
eventChat.post('/:id/messages/read', async (req, res) => {
  try {
    const access = await getChatAccess(req.params.id, req.userId);
    if (!access.canRead) return refuseRead(req, res, access);
    await db.query(
      `INSERT INTO event_chat_reads (event_id, user_id, last_read_at) VALUES ($1, $2, now())
       ON CONFLICT (event_id, user_id) DO UPDATE SET last_read_at = now()`,
      [req.params.id, req.userId]
    );
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'POST /events/:id/messages/read');
  }
});

// DELETE /events/:id/messages/:messageId: the sender deletes their own message, or the host removes any.
// The text is erased; a "Message deleted" placeholder stays so the conversation still makes sense.
// Allowed after the chat closes too, so people can still clean up.
eventChat.delete('/:id/messages/:messageId', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.messageId)) return res.status(404).json({ error: 'Message not found.' });
    const access = await getChatAccess(req.params.id, req.userId);
    if (!access.canRead) return refuseRead(req, res, access);

    const { rows } = await db.query(
      `SELECT sender_id, kind, deleted_at FROM event_messages WHERE id = $1 AND event_id = $2`,
      [req.params.messageId, req.params.id]
    );
    const msg = rows[0];
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    if (msg.kind === 'system') return res.status(403).json({ error: "Updates from Rally VT can't be deleted.", code: 'system' });
    if (msg.sender_id !== req.userId && !access.isHost) {
      auditReq(req, 'chat_forbidden', { chat: 'event', why: 'delete-not-own' });
      return res.status(403).json({ error: 'You can only delete your own messages.', code: 'not-allowed' });
    }
    if (!msg.deleted_at) {
      await db.query(`UPDATE event_messages SET deleted_at = now(), body = NULL, body_enc = NULL WHERE id = $1`, [
        req.params.messageId,
      ]);
      emitToUsers(await chatMemberIds(req.params.id), 'chat:deleted', {
        eventId: req.params.id,
        messageId: req.params.messageId,
      });
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'DELETE /events/:id/messages/:messageId');
  }
});

// GET /chats: every chat the user is in (hosting or going), with the latest message and unread count
const chats = express.Router();
chats.use(requireAuth);

chats.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT e.id, e.title, e.category, e.cover_image_url, e.starts_at, e.status,
              (e.host_id = $1) AS is_host,
              (e.status = 'cancelled' OR ${END_TIME} <= now()) AS closed,
              (SELECT count(*) FROM event_rsvps r WHERE r.event_id = e.id)::int + 1 AS member_count,
              (SELECT count(*) FROM event_messages m
                WHERE m.event_id = e.id AND m.deleted_at IS NULL
                  AND m.sender_id IS DISTINCT FROM $1
                  AND ${hideBlockedSendersSql('$1')}
                  AND m.created_at > COALESCE(cr.last_read_at, '-infinity'))::int AS unread_count,
              lm.id AS lm_id, lm.kind AS lm_kind, lm.body AS lm_body, lm.body_enc AS lm_body_enc, lm.created_at AS lm_created_at,
              lm.deleted_at AS lm_deleted_at, lm.sender_id AS lm_sender_id, lm.sender_name AS lm_sender_name
       FROM events e
       LEFT JOIN event_chat_reads cr ON cr.event_id = e.id AND cr.user_id = $1
       LEFT JOIN LATERAL (
         SELECT m.id, m.kind, m.body, m.body_enc, m.created_at, m.deleted_at, m.sender_id, ${DISPLAY_NAME} AS sender_name
         FROM event_messages m
         LEFT JOIN users u ON u.id = m.sender_id
         LEFT JOIN profiles p ON p.user_id = m.sender_id
         WHERE m.event_id = e.id AND ${hideBlockedSendersSql('$1')}
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT 1
       ) lm ON true
       WHERE e.host_id = $1 OR EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = $1)
       ORDER BY COALESCE(lm.created_at, e.starts_at) DESC`,
      [req.userId]
    );
    res.json({
      chats: rows.map((row) => ({
        eventId: row.id,
        title: row.title,
        category: row.category,
        coverImageUrl: row.cover_image_url,
        startsAt: row.starts_at,
        isHost: row.is_host,
        closed: row.closed,
        cancelled: row.status === 'cancelled',
        memberCount: row.member_count,
        unreadCount: row.unread_count,
        lastMessage: row.lm_id
          ? toMessage({
              id: row.lm_id,
              event_id: row.id,
              kind: row.lm_kind,
              body: row.lm_body,
              body_enc: row.lm_body_enc,
              created_at: row.lm_created_at,
              deleted_at: row.lm_deleted_at,
              sender_id: row.lm_sender_id,
              sender_name: row.lm_sender_name,
              sender_photo: null,
            })
          : null,
      })),
    });
  } catch (err) {
    sendError(res, err, 'GET /chats');
  }
});

module.exports = { eventChat, chats };
