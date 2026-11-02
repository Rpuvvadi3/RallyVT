// Groups: intramural teams, clubs and community groups (see 005_groups.sql). Chat and group events come later.
// The user id always comes from the login token. Groups are public to browse; only members see the member list.
//   POST /groups               { name, description?, type? } -> 201 { group }   (creator becomes the owner)
//   GET  /groups?q=&type=&limit=&offset=                    -> { groups }      (search by name/description)
//   GET  /groups/mine                                       -> { groups }      (groups I belong to)
//   GET  /groups/:id                                        -> { group }
//   GET  /groups/:id/members                                -> { members }     (members only)
//   POST /groups/:id/join                                   -> { group }       (joining twice is a no-op)
//   POST /groups/:id/leave                                  -> { ok, groupDeleted, newOwnerId }
// Owner leaving: ownership passes to the longest-standing admin, else the longest-standing member; if they were the
// last member the group is deleted. A group therefore never ends up without an owner.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');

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
      `SELECT m.user_id, m.role, m.joined_at
         FROM group_members m WHERE m.group_id = $1
        ORDER BY (m.role = 'owner') DESC, (m.role = 'admin') DESC, m.joined_at, m.user_id`,
      [req.params.id]
    );
    res.json({ members: rows.map((r) => ({ userId: r.user_id, role: r.role, joinedAt: r.joined_at })) });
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

// Bad JSON bodies get a JSON error instead of Express's default HTML page
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'The request body is not valid.' });
  console.error('groups router error:', err.message);
  res.status(500).json({ error: 'Something went wrong.' });
});

module.exports = router;
