// Groups: intramural teams, clubs and community groups (see 005_groups.sql). Chat and group events come later.
// The user id always comes from the login token. Groups are public to browse; only members see the member list.
//   POST /groups               { name, description?, type? } -> 201 { group }   (creator becomes the owner)
//   GET  /groups?q=&type=&limit=&offset=                    -> { groups }      (search by name/description)
//   GET  /groups/mine                                       -> { groups }      (groups I belong to)
//   GET  /groups/:id                                        -> { group }
//   GET  /groups/:id/members                                -> { members }     (members only)
//   POST /groups/:id/join                                   -> { group }       (joining twice is a no-op)
//   POST /groups/:id/leave                                  -> { ok, groupDeleted, newOwnerId }
//   GET/POST /groups/:id/messages                           -> group chat, members only (documented further down)
//   GET/POST/DELETE /groups/:id/events[/:eventId]           -> events linked to a group (see event-routes.js)
// Owner leaving: ownership passes to the longest-standing admin, else the longest-standing member; if they were the
// last member the group is deleted. A group therefore never ends up without an owner.
const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { checkMessage, FLAGGED_CODE, FLAGGED_MESSAGE } = require('../moderation');
const { readBody, sealBody } = require('../security/crypto');
const { chatSends, RATE_LIMITED } = require('../security/rate-limit');
const { auditReq } = require('../security/audit');
const { DISPLAY_NAME } = require('../chat/access');

const router = express.Router();
router.use(requireAuth);

const TYPES = ['intramural', 'club', 'other'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Shared SELECT: a group plus its member count and the caller's role ($1 = caller's user id)
const GROUP_SELECT = `
  SELECT g.id, g.name, g.description, g.type, g.owner_id, g.created_at,
         (SELECT count(*) FROM group_members m WHERE m.group_id = g.id)::int AS member_count,
         (SELECT m.role FROM group_members m WHERE m.group_id = g.id AND m.user_id = $1) AS my_role
    FROM groups g`;

function shape(r) {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    type: r.type,
    ownerId: r.owner_id,
    createdAt: r.created_at,
    memberCount: r.member_count,
    isMember: !!r.my_role,
    myRole: r.my_role || null,
  };
}

function sendError(res, err, what) {
  console.error(`${what} failed:`, err.code || '', err.message);
  // 42P01 = the groups tables have not been created yet (migration not applied)
  // 42703 = a column from 010_security.sql (encrypted message text) is missing
  if (err.code === '42703') return res.status(503).json({ code: 'security-not-set-up', error: "Group chat isn't set up on the server yet." });
  if (err.code === '42P01') return res.status(503).json({ code: 'groups-not-set-up', error: "Groups aren't set up on the server yet." });
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

function validId(req, res) {
  if (!UUID_RE.test(req.params.id)) {
    res.status(404).json({ error: 'Group not found.' });
    return false;
  }
  return true;
}

async function loadGroup(id, userId) {
  const { rows } = await db.query(`${GROUP_SELECT} WHERE g.id = $2`, [userId, id]);
  return rows[0] ? shape(rows[0]) : null;
}

function validateGroup(body) {
  const b = body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (name.length < 2 || name.length > 60) return { error: 'Group name must be 2 to 60 characters.' };
  let description = null;
  if (b.description != null) {
    if (typeof b.description !== 'string') return { error: 'Description must be text.' };
    description = b.description.trim() || null;
    if (description && description.length > 500) return { error: 'Description must be 500 characters or fewer.' };
  }
  const type = b.type == null ? 'other' : b.type;
  if (!TYPES.includes(type)) return { error: `Type must be one of: ${TYPES.join(', ')}.` };
  return { value: { name, description, type } };
}

router.post('/', express.json({ limit: '16kb' }), async (req, res) => {
  const v = validateGroup(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  try {
    // One statement, so the group and its owner membership are created together or not at all
    const { rows } = await db.query(
      `WITH g AS (
         INSERT INTO groups (name, description, type, owner_id) VALUES ($1, $2, $3, $4) RETURNING id
       ), m AS (
         INSERT INTO group_members (group_id, user_id, role) SELECT id, $4, 'owner' FROM g
       )
       SELECT id FROM g`,
      [v.value.name, v.value.description, v.value.type, req.userId]
    );
    res.status(201).json({ group: await loadGroup(rows[0].id, req.userId) });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ code: 'name-taken', error: 'A group with that name already exists.' });
    if (err.code === '23503') return res.status(401).json({ error: 'Please log in again.', code: 'unauthorized' }); // token's user no longer exists
    sendError(res, err, 'POST /groups');
  }
});

router.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  const type = typeof req.query.type === 'string' ? req.query.type : '';
  if (type && !TYPES.includes(type)) return res.status(400).json({ error: `Type must be one of: ${TYPES.join(', ')}.` });
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
  try {
    const { rows } = await db.query(
      `${GROUP_SELECT}
        WHERE ($2 = '' OR g.name ILIKE $3 OR g.description ILIKE $3) AND ($4 = '' OR g.type = $4)
        ORDER BY g.name LIMIT $5 OFFSET $6`,
      [req.userId, q, like, type, limit, offset]
    );
    res.json({ groups: rows.map(shape) });
  } catch (err) {
    sendError(res, err, 'GET /groups');
  }
});

// Must be declared before '/:id' so "mine" isn't treated as an id
router.get('/mine', async (req, res) => {
  try {
    const { rows } = await db.query(
      `${GROUP_SELECT} WHERE EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = $1) ORDER BY g.name`,
      [req.userId]
    );
    res.json({ groups: rows.map(shape) });
  } catch (err) {
    sendError(res, err, 'GET /groups/mine');
  }
});

router.get('/:id', async (req, res) => {
  if (!validId(req, res)) return;
  try {
    const group = await loadGroup(req.params.id, req.userId);
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    res.json({ group });
  } catch (err) {
    sendError(res, err, 'GET /groups/:id');
  }
});

router.get('/:id/members', async (req, res) => {
  if (!validId(req, res)) return;
  try {
    const group = await loadGroup(req.params.id, req.userId);
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    if (!group.isMember) return res.status(403).json({ error: 'Join this group to see its members.' });
    const { rows } = await db.query(
      `SELECT m.user_id, m.role, m.joined_at, ${DISPLAY_NAME} AS name
         FROM group_members m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN profiles p ON p.user_id = m.user_id
        WHERE m.group_id = $1
        ORDER BY (m.role = 'owner') DESC, (m.role = 'admin') DESC, m.joined_at, m.user_id`,
      [req.params.id]
    );
    res.json({ members: rows.map((r) => ({ userId: r.user_id, role: r.role, joinedAt: r.joined_at, name: r.name })) });
  } catch (err) {
    sendError(res, err, 'GET /groups/:id/members');
  }
});

router.post('/:id/join', async (req, res) => {
  if (!validId(req, res)) return;
  try {
    // ON CONFLICT makes a second join a harmless no-op instead of an error or a duplicate row
    await db.query(
      `INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'member') ON CONFLICT (group_id, user_id) DO NOTHING`,
      [req.params.id, req.userId]
    );
    res.json({ group: await loadGroup(req.params.id, req.userId) });
  } catch (err) {
    if (err.code === '23503') return res.status(404).json({ error: 'Group not found.' });
    sendError(res, err, 'POST /groups/:id/join');
  }
});

router.post('/:id/leave', async (req, res) => {
  if (!validId(req, res)) return;
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    // Lock the group so two people leaving at once can't both decide who the next owner is
    const g = await client.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!g.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Group not found.' });
    }
    const me = await client.query('SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2', [req.params.id, req.userId]);
    if (!me.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: "You're not a member of this group." });
    }
    let groupDeleted = false;
    let newOwnerId = null;
    if (me.rows[0].role !== 'owner') {
      await client.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [req.params.id, req.userId]);
    } else {
      const next = await client.query(
        `SELECT user_id FROM group_members WHERE group_id = $1 AND user_id <> $2
          ORDER BY (role = 'admin') DESC, joined_at, user_id LIMIT 1`,
        [req.params.id, req.userId]
      );
      if (!next.rows[0]) {
        await client.query('DELETE FROM groups WHERE id = $1', [req.params.id]); // last member out: members cascade
        groupDeleted = true;
      } else {
        newOwnerId = next.rows[0].user_id;
        // Remove the old owner first so the one-owner-per-group index is never violated
        await client.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [req.params.id, req.userId]);
        await client.query(`UPDATE group_members SET role = 'owner' WHERE group_id = $1 AND user_id = $2`, [req.params.id, newOwnerId]);
        await client.query('UPDATE groups SET owner_id = $2, updated_at = now() WHERE id = $1', [req.params.id, newOwnerId]);
      }
    }
    await client.query('COMMIT');
    res.json({ ok: true, groupDeleted, newOwnerId });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    sendError(res, err, 'POST /groups/:id/leave');
  } finally {
    if (client) client.release();
  }
});

router.use('/:id/events', require('./event-routes')); // group events: GET/POST /groups/:id/events, DELETE /groups/:id/events/:eventId

// ---- Group chat (group_messages in 005_groups.sql) ----------------------------------------------------------------------
// Members only. Messages are polled: each carries a strictly increasing `seq`, and clients ask for "everything after the last
// seq I have" every couple of seconds. Sending takes the group's row lock, which does two jobs: it makes seq order equal commit
// order (a poller can never skip a message that commits late), and it serialises against Leave so nobody posts after leaving.
//   GET  /groups/:id/messages?after=<seq>&limit=   -> { messages (oldest first), hasMore, lastSeq }   new messages since seq
//   GET  /groups/:id/messages?before=<seq>&limit=  -> same shape; the page of history just older than seq
//   GET  /groups/:id/messages?limit=               -> the latest page (open the chat)
//   POST /groups/:id/messages { body, clientId, confirmed? }   -> 201 { message } | 200 { message, duplicate: true } if clientId was already sent
//        | 422 { code: 'flagged-language' } when the text may be hurtful: nothing is saved; resend with confirmed: true to send anyway
const MSG_MAX = 1000;
const MSG_SELECT = `
  SELECT m.id, m.group_id, m.seq::text AS seq, m.client_id, m.body, m.body_enc, m.created_at, m.sender_id,
         COALESCE(p.full_name, NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), split_part(u.email, '@', 1)) AS sender_name,
         COALESCE(p.photo_url, u.photo_url) AS sender_photo
    FROM group_messages m
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN profiles p ON p.user_id = m.sender_id`;

function shapeMessage(r, me) {
  return {
    id: r.id,
    seq: Number(r.seq),
    clientId: r.client_id,
    body: readBody(r, 'group_messages', r.group_id, r.id), // encrypted at rest (security/crypto.js)
    createdAt: r.created_at,
    sender: { id: r.sender_id, name: r.sender_name, photoUrl: r.sender_photo || null },
    mine: r.sender_id === me,
  };
}

// 'missing' (no such group) | 'nonmember' | 'member'
async function chatAccess(groupId, userId) {
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = $2) AS is_member FROM groups g WHERE g.id = $1`,
    [groupId, userId]
  );
  return !rows[0] ? 'missing' : rows[0].is_member ? 'member' : 'nonmember';
}

// undefined -> null (not given); a whole number -> the string; anything else -> false (invalid)
function parseSeq(v) {
  if (v === undefined) return null;
  return typeof v === 'string' && /^\d{1,15}$/.test(v) ? v : false;
}

const NOT_MEMBER = { code: 'not-a-member', error: 'Join this group to read or send messages.' };

router.get('/:id/messages', async (req, res) => {
  if (!validId(req, res)) return;
  const after = parseSeq(req.query.after);
  const before = parseSeq(req.query.before);
  if (after === false || before === false || (after !== null && before !== null)) {
    return res.status(400).json({ error: 'Use either after or before, as a whole number.' });
  }
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  try {
    const access = await chatAccess(req.params.id, req.userId);
    if (access === 'missing') return res.status(404).json({ error: 'Group not found.' });
    if (access === 'nonmember') {
      auditReq(req, 'chat_forbidden', { chat: 'group', groupId: req.params.id });
      return res.status(403).json(NOT_MEMBER);
    }
    let rows;
    if (after !== null) {
      ({ rows } = await db.query(`${MSG_SELECT} WHERE m.group_id = $1 AND m.seq > $2::bigint ORDER BY m.seq ASC LIMIT $3`, [req.params.id, after, limit + 1]));
    } else {
      ({ rows } = await db.query(
        `${MSG_SELECT} WHERE m.group_id = $1 AND ($2::bigint IS NULL OR m.seq < $2::bigint) ORDER BY m.seq DESC LIMIT $3`,
        [req.params.id, before, limit + 1]
      ));
    }
    const hasMore = rows.length > limit; // after: even newer messages waiting. otherwise: older history exists.
    rows = rows.slice(0, limit);
    if (after === null) rows.reverse(); // oldest first
    // The cursor counts every message, but people the user blocked are left out of what they see. Filtering after
    // the query (not in SQL) keeps lastSeq moving past hidden messages, so polling doesn't fetch them again.
    const lastSeq = rows.length ? Number(rows[rows.length - 1].seq) : after !== null ? Number(after) : null;
    const { rows: blockedRows } = await db.query('SELECT blocked_id FROM user_blocks WHERE blocker_id = $1', [req.userId]);
    const blocked = new Set(blockedRows.map((b) => b.blocked_id));
    const messages = rows.filter((r) => !blocked.has(r.sender_id)).map((r) => shapeMessage(r, req.userId));
    res.json({ messages, hasMore, lastSeq });
  } catch (err) {
    sendError(res, err, 'GET /groups/:id/messages');
  }
});

router.post('/:id/messages', express.json({ limit: '8kb' }), async (req, res) => {
  if (!validId(req, res)) return;
  const b = req.body || {};
  const text = typeof b.body === 'string' ? b.body.trim() : '';
  if (!text) return res.status(400).json({ error: 'Write a message first.' });
  if (text.length > MSG_MAX) return res.status(400).json({ error: `Messages can be up to ${MSG_MAX} characters.` });
  if (typeof b.clientId !== 'string' || !UUID_RE.test(b.clientId)) return res.status(400).json({ error: 'clientId must be a UUID generated by the app.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const g = await client.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!g.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Group not found.' });
    }
    const m = await client.query('SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2', [req.params.id, req.userId]);
    if (!m.rows[0]) {
      await client.query('ROLLBACK');
      auditReq(req, 'chat_forbidden', { chat: 'group', groupId: req.params.id });
      return res.status(403).json(NOT_MEMBER);
    }
    // A retry of a message that was already saved isn't a new send: it skips the language check and the rate limit
    // and returns the original below.
    const dup = await client.query(
      'SELECT 1 FROM group_messages WHERE group_id = $1 AND sender_id = $2 AND client_id = $3',
      [req.params.id, req.userId, b.clientId]
    );
    // Language check (only members get this far). A flagged message is held back, NOT saved, until the sender confirms with
    // `confirmed: true` (the app's "Send anyway"). Checked before the rate limit so a held-back message doesn't count.
    if (!dup.rows[0] && b.confirmed !== true && checkMessage(text).flagged) {
      await client.query('ROLLBACK');
      return res.status(422).json({ code: FLAGGED_CODE, error: FLAGGED_MESSAGE });
    }
    if (!dup.rows[0] && chatSends.tooFast(req.userId)) {
      await client.query('ROLLBACK');
      auditReq(req, 'rate_limited', 'group-chat');
      return res.status(429).json(RATE_LIMITED);
    }
    // The sender is always the logged-in user. A retry with the same clientId inserts nothing and returns the original.
    // The id is made here so the encrypted text is bound to this row (security/crypto.js).
    const messageId = crypto.randomUUID();
    const ins = await client.query(
      `INSERT INTO group_messages (id, group_id, sender_id, body_enc, client_id) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (group_id, sender_id, client_id) DO NOTHING RETURNING id`,
      [messageId, req.params.id, req.userId, sealBody(text, 'group_messages', req.params.id, messageId), b.clientId]
    );
    const row = ins.rows[0]
      ? await client.query(`${MSG_SELECT} WHERE m.id = $1`, [ins.rows[0].id])
      : await client.query(`${MSG_SELECT} WHERE m.group_id = $1 AND m.sender_id = $2 AND m.client_id = $3`, [req.params.id, req.userId, b.clientId]);
    await client.query('COMMIT');
    res.status(ins.rows[0] ? 201 : 200).json({ message: shapeMessage(row.rows[0], req.userId), ...(ins.rows[0] ? {} : { duplicate: true }) });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23503') return res.status(404).json({ error: 'Group not found.' });
    sendError(res, err, 'POST /groups/:id/messages');
  } finally {
    if (client) client.release();
  }
});

// Bad JSON bodies get a JSON error instead of Express's default HTML page
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'The request body is not valid.' });
  console.error('groups router error:', err.message);
  res.status(500).json({ error: 'Something went wrong.' });
});

module.exports = router;
