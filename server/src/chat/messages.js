// Reading and writing chat messages, shared by the chat routes and system messages.
// Message text is encrypted at rest (security/crypto.js): new rows only have body_enc.
const crypto = require('crypto');
const db = require('../db');
const { chatMemberIds, DISPLAY_NAME, PHOTO } = require('./access');
const { emitToUsers } = require('./socket');
const { readBody, sealBody } = require('../security/crypto');
const { withoutBlockersOf } = require('../security/blocks');

// One message row with its sender's public details (never their email). Alias the message table as m.
const MESSAGE_SELECT = `
  SELECT m.id, m.event_id, m.kind, m.body, m.body_enc, m.created_at, m.deleted_at, m.sender_id,
         ${DISPLAY_NAME} AS sender_name, ${PHOTO} AS sender_photo
  FROM event_messages m
  LEFT JOIN users u ON u.id = m.sender_id
  LEFT JOIN profiles p ON p.user_id = m.sender_id`;

// Database row -> the ChatMessage shape the app uses (mobile/src/lib/chat/types.ts)
function toMessage(row) {
  const deleted = row.deleted_at != null;
  return {
    id: row.id,
    eventId: row.event_id,
    kind: row.kind,
    body: deleted ? null : readBody(row, 'event_messages', row.event_id, row.id),
    createdAt: row.created_at,
    deleted,
    sender: row.sender_id ? { id: row.sender_id, fullName: row.sender_name, photoUrl: row.sender_photo } : null,
  };
}

async function loadMessage(id, client = db) {
  const { rows } = await client.query(`${MESSAGE_SELECT} WHERE m.id = $1`, [id]);
  return rows[0] ? toMessage(rows[0]) : null;
}

// Saves a message and pushes it live to everyone in the chat, except people who blocked the sender.
// Access must be checked by the caller.
// clientId is the sender's temporary id, echoed back so their app can swap its placeholder for the real message.
async function createMessage({ eventId, senderId = null, kind = 'user', body, clientId = null }) {
  const id = crypto.randomUUID(); // made here so the ciphertext is bound to this row
  const { rows } = await db.query(
    `INSERT INTO event_messages (id, event_id, sender_id, kind, body_enc) VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at`,
    [id, eventId, senderId, kind, sealBody(body, 'event_messages', eventId, id)]
  );
  if (senderId) {
    // The sender has obviously read everything up to their own message
    await db.query(
      `INSERT INTO event_chat_reads (event_id, user_id, last_read_at) VALUES ($1, $2, $3)
       ON CONFLICT (event_id, user_id) DO UPDATE SET last_read_at = GREATEST(event_chat_reads.last_read_at, EXCLUDED.last_read_at)`,
      [eventId, senderId, rows[0].created_at]
    );
  }
  const message = await loadMessage(rows[0].id);
  emitToUsers(await withoutBlockersOf(await chatMemberIds(eventId), senderId), 'chat:message', { ...message, clientId });
  return message;
}

// Posts a line like "The host changed the time" into an event's chat. Never throws: a chat problem
// shouldn't undo or fail the change that caused it.
async function postSystemMessage(eventId, body) {
  try {
    return await createMessage({ eventId, kind: 'system', body });
  } catch (err) {
    console.error('postSystemMessage failed:', err.message);
    return null;
  }
}

module.exports = { MESSAGE_SELECT, toMessage, loadMessage, createMessage, postSystemMessage };
