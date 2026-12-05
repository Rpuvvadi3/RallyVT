// Group events: links between a group and an ordinary event (group_events in 005_groups.sql). The event itself stays a normal row in
// `events`, so creating it, RSVPs, invites, edits and cancelling all keep working exactly as before. A link adds NO visibility:
// a member only sees a group event they could already see (public, hosting, invited or going), and linking a private event never
// makes it public. Mounted by groups/routes.js, which already requires login (the user always comes from the token).
//   GET    /groups/:id/events?when=upcoming|past|all  -> { events, canManage }   members only; each event is the same shape as GET /events
//                                                         plus linkedAt / linkedBy; events the caller may not see are left out entirely
//   POST   /groups/:id/events { eventId }             -> 201 { event, linkedAt } | 200 { ..., duplicate: true } if already linked here
//   DELETE /groups/:id/events/:eventId                -> { ok: true }            unlinks only; the event itself is untouched
// Linking and unlinking need group owner/admin. Linking also needs you to be the event's host (the Events API's rule for editing an
// event), and the event must not be cancelled. An event belongs to at most one group.
const express = require('express');
const db = require('../db');
const { eventSql } = require('../events/browse-routes');

const { EVENT_SELECT, CAN_SEE, END_TIME, toEvent } = eventSql;
const router = express.Router({ mergeParams: true });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANAGER_ROLES = ['owner', 'admin'];

function sendError(res, err, what) {
  console.error(`${what} failed:`, err.code || '', err.message);
  // 42P01 = the groups tables have not been created yet (migration not applied)
  if (err.code === '42P01') return res.status(503).json({ code: 'groups-not-set-up', error: "Groups aren't set up on the server yet." });
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

const refuse = (res, status, code, error) => res.status(status).json({ code, error });

// 'missing' | 'nonmember' | the caller's role in the group
async function roleIn(client, groupId, userId) {
  const g = await client.query('SELECT 1 FROM groups WHERE id = $1', [groupId]);
  if (!g.rows[0]) return 'missing';
  const m = await client.query('SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
  return m.rows[0] ? m.rows[0].role : 'nonmember';
}

router.get('/', async (req, res) => {
  const when = req.query.when === undefined ? 'upcoming' : req.query.when;
  if (!['upcoming', 'past', 'all'].includes(when)) return res.status(400).json({ error: 'when must be upcoming, past or all.' });
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Group not found.' });
  try {
    const role = await roleIn(db, req.params.id, req.userId);
    if (role === 'missing') return res.status(404).json({ error: 'Group not found.' });
    if (role === 'nonmember') return refuse(res, 403, 'not-a-member', 'Join this group to see its events.');
    const timeFilter = when === 'upcoming' ? `AND ${END_TIME} > now()` : when === 'past' ? `AND ${END_TIME} <= now()` : '';
    const order = when === 'past' ? 'e.starts_at DESC' : 'e.starts_at ASC';
    // CAN_SEE is the Events API's own visibility rule: being in the group adds nothing to it
    const { rows } = await db.query(
      `${EVENT_SELECT}
       WHERE e.id IN (SELECT event_id FROM group_events WHERE group_id = $2) AND ${CAN_SEE} ${timeFilter}
       ORDER BY ${order}, e.id`,
      [req.userId, req.params.id]
    );
    const links = await db.query('SELECT event_id, created_at, added_by FROM group_events WHERE group_id = $1 AND event_id = ANY($2::uuid[])', [
      req.params.id,
      rows.map((r) => r.id),
    ]);
    const linkOf = new Map(links.rows.map((l) => [l.event_id, l]));
    res.json({
      events: rows.map((r) => ({ ...toEvent(r, req.userId), linkedAt: linkOf.get(r.id).created_at, linkedBy: linkOf.get(r.id).added_by })),
      canManage: MANAGER_ROLES.includes(role),
    });
  } catch (err) {
    sendError(res, err, 'GET /groups/:id/events');
  }
});

// POST /groups/:id/events { eventIds: [..up to 52..] }: links every date of a repeating event in ONE transaction (all or nothing),
// with the same checks as linking one event: the caller must be an owner/admin of the group and the host of each event, each event
// must be visible to them and not cancelled, and an event can belong to only one group. Safe to repeat: dates that are already linked
// here are counted as duplicates. Answers 201 (something new was linked) or 200 { linked, duplicates, events }.
const MAX_LINK_BATCH = 52;
async function linkMany(req, res) {
  const ids = req.body.eventIds;
  if (ids.length === 0 || ids.length > MAX_LINK_BATCH || !ids.every((id) => typeof id === 'string' && UUID_RE.test(id)) || new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: `eventIds must be 1 to ${MAX_LINK_BATCH} different event ids.` });
  }
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const g = await client.query('SELECT id FROM groups WHERE id = $1 FOR SHARE', [req.params.id]);
    if (!g.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Group not found.' });
    }
    const role = await roleIn(client, req.params.id, req.userId);
    if (role === 'nonmember') {
      await client.query('ROLLBACK');
      return refuse(res, 403, 'not-a-member', 'Join this group first.');
    }
    if (!MANAGER_ROLES.includes(role)) {
      await client.query('ROLLBACK');
      return refuse(res, 403, 'not-a-manager', 'Only the group owner or an admin can add events to the group.');
    }
    const found = await client.query(`SELECT e.id, e.host_id, e.status FROM events e WHERE e.id = ANY($2::uuid[]) AND ${CAN_SEE} FOR SHARE OF e`, [req.userId, ids]);
    if (found.rows.length !== ids.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Event not found.' });
    }
    if (found.rows.some((e) => e.host_id !== req.userId)) {
      await client.query('ROLLBACK');
      return refuse(res, 403, 'not-event-host', 'Only the host of an event can add it to a group.');
    }
    if (found.rows.some((e) => e.status !== 'active')) {
      await client.query('ROLLBACK');
      return refuse(res, 409, 'cancelled', "An event was cancelled, so it can't be added to a group.");
    }
    const ins = await client.query(
      `INSERT INTO group_events (group_id, event_id, added_by) SELECT $1, e, $3 FROM unnest($2::uuid[]) AS e
       ON CONFLICT (group_id, event_id) DO NOTHING RETURNING event_id`,
      [req.params.id, ids, req.userId]
    );
    await client.query('COMMIT');
    const { rows } = await db.query(`${EVENT_SELECT} WHERE e.id = ANY($2::uuid[]) ORDER BY e.starts_at, e.id`, [req.userId, ids]);
    res.status(ins.rowCount > 0 ? 201 : 200).json({ linked: ins.rowCount, duplicates: ids.length - ins.rowCount, events: rows.map((r) => toEvent(r, req.userId)) });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    // 23505 on UNIQUE (event_id): one of the events already belongs to a different group (nothing was linked)
    if (err.code === '23505') return refuse(res, 409, 'event-in-other-group', 'One of these events already belongs to another group.');
    sendError(res, err, 'POST /groups/:id/events (many)');
  } finally {
    if (client) client.release();
  }
}

router.post('/', express.json({ limit: '8kb' }), async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Group not found.' });
  if (req.body && Array.isArray(req.body.eventIds)) return linkMany(req, res);
  const eventId = req.body && req.body.eventId;
  if (typeof eventId !== 'string' || !UUID_RE.test(eventId)) return res.status(400).json({ error: 'eventId must be the id of an event.' });
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    // Lock the group so a role change or Leave can't slip in between the permission check and the insert
    const g = await client.query('SELECT id FROM groups WHERE id = $1 FOR SHARE', [req.params.id]);
    if (!g.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Group not found.' });
    }
    const role = await roleIn(client, req.params.id, req.userId);
    if (role === 'nonmember') {
      await client.query('ROLLBACK');
      return refuse(res, 403, 'not-a-member', 'Join this group first.');
    }
    if (!MANAGER_ROLES.includes(role)) {
      await client.query('ROLLBACK');
      return refuse(res, 403, 'not-a-manager', 'Only the group owner or an admin can add events to the group.');
    }
    // Hosts can't link what they can't see, and a stranger's private event looks exactly like a missing one
    const found = await client.query(`SELECT e.id, e.host_id, e.status FROM events e WHERE e.id = $2 AND ${CAN_SEE} FOR SHARE OF e`, [req.userId, eventId]);
    const event = found.rows[0];
    if (!event) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Event not found.' });
    }
    if (event.host_id !== req.userId) {
      await client.query('ROLLBACK');
      return refuse(res, 403, 'not-event-host', 'Only the host of an event can add it to a group.');
    }
    if (event.status !== 'active') {
      await client.query('ROLLBACK');
      return refuse(res, 409, 'cancelled', "This event was cancelled, so it can't be added to a group.");
    }
    const ins = await client.query(
      `INSERT INTO group_events (group_id, event_id, added_by) VALUES ($1, $2, $3)
       ON CONFLICT (group_id, event_id) DO NOTHING RETURNING created_at`,
      [req.params.id, eventId, req.userId]
    );
    let linkedAt;
    if (ins.rows[0]) linkedAt = ins.rows[0].created_at;
    else linkedAt = (await client.query('SELECT created_at FROM group_events WHERE group_id = $1 AND event_id = $2', [req.params.id, eventId])).rows[0].created_at;
    await client.query('COMMIT');
    const { rows } = await db.query(`${EVENT_SELECT} WHERE e.id = $2`, [req.userId, eventId]);
    res.status(ins.rows[0] ? 201 : 200).json({ event: toEvent(rows[0], req.userId), linkedAt, ...(ins.rows[0] ? {} : { duplicate: true }) });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    // 23505 on UNIQUE (event_id): the event already belongs to a different group
    if (err.code === '23505') return refuse(res, 409, 'event-in-other-group', 'This event already belongs to another group.');
    if (err.code === '23503') return res.status(404).json({ error: 'Event not found.' });
    sendError(res, err, 'POST /groups/:id/events');
  } finally {
    if (client) client.release();
  }
});

router.delete('/:eventId', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Group not found.' });
  try {
    const role = await roleIn(db, req.params.id, req.userId);
    if (role === 'missing') return res.status(404).json({ error: 'Group not found.' });
    if (role === 'nonmember') return refuse(res, 403, 'not-a-member', 'Join this group first.');
    if (!MANAGER_ROLES.includes(role)) return refuse(res, 403, 'not-a-manager', 'Only the group owner or an admin can remove events from the group.');
    if (!UUID_RE.test(req.params.eventId)) return res.status(404).json({ error: 'That event is not linked to this group.' });
    // Only the link row goes; the event, its RSVPs and invites are not touched
    const del = await db.query('DELETE FROM group_events WHERE group_id = $1 AND event_id = $2', [req.params.id, req.params.eventId]);
    if (del.rowCount === 0) return res.status(404).json({ error: 'That event is not linked to this group.' });
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'DELETE /groups/:id/events/:eventId');
  }
});

module.exports = router;
