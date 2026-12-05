const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { validateEvent, startIsPast } = require('./validate');
const { EVENT_COLUMNS } = require('./columns');
const { parseRecurrence } = require('./recurrence');
const { createSeries } = require('./series');

const router = express.Router();

// Invite-only events: every invitee must be an existing user, and someone besides the host must be invited.
// Answers { ids } or { refusal: { status, body } }. (Used when publishing a repeating event; the same rules apply to every date.)
async function inviteesFor(client, value, hostId) {
  if (value.visibility !== 'invite_only') return { ids: [] };
  const found = await client.query('SELECT id, email FROM users WHERE lower(email) = ANY($1::text[])', [value.invites]);
  const foundEmails = new Set(found.rows.map((row) => row.email.toLowerCase()));
  const unknown = value.invites.filter((email) => !foundEmails.has(email));
  if (unknown.length > 0) {
    return {
      refusal: {
        status: 422,
        body: { error: 'Some invitees do not have Rally VT accounts.', fields: { invites: 'Some invitees do not have Rally VT accounts.' }, unknownInvites: unknown },
      },
    };
  }
  const ids = found.rows.map((row) => row.id).filter((id) => id !== hostId);
  if (ids.length === 0) {
    return {
      refusal: { status: 422, body: { error: 'Invite at least one person besides yourself.', fields: { invites: 'Invite at least one person besides yourself.' } } },
    };
  }
  return { ids };
}

// The signed-in user (from the login token, see auth/tokens.js) is the host
function asHost(req, res, next) {
  req.hostUserId = req.userId;
  next();
}


// Finds an event that was already saved under this id (a retry of an earlier request)
async function findExisting(client, id) {
  const { rows } = await client.query(`SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function countInvites(client, eventId) {
  const { rows } = await client.query('SELECT count(*)::int AS n FROM event_invites WHERE event_id = $1', [eventId]);
  return rows[0].n;
}

// Same id + same host = the retry of a request that already succeeded: answer 200 with the saved event.
// Same id + different host = someone else's event: 409.
async function replayOrConflict(client, res, existing, hostId) {
  if (existing.host_id !== hostId) {
    await client.query('ROLLBACK');
    return res.status(409).json({ error: 'That request id is already in use.' });
  }
  const invitedCount = await countInvites(client, existing.id);
  await client.query('COMMIT');
  return res.status(200).json({ event: existing, invitedCount, replay: true });
}

// POST /events: creates an event (and its invite list, for invite-only events) in one transaction.
// The host comes from the login token, never from the request body.
// The client sends its own event id and reuses it on retries, so a lost response can be retried safely.
router.post('/', requireAuth, asHost, express.json({ limit: '32kb' }), async (req, res) => {
  const { errors, value } = validateEvent(req.body);
  // A `recurrence` makes this a repeating event: a series of real events, created together (see series.js).
  // null or left out = an ordinary single event, handled exactly as before.
  let repeat = null;
  if (req.body && typeof req.body === 'object' && req.body.recurrence != null) {
    const parsed = parseRecurrence(req.body.recurrence);
    if (parsed.error) errors.recurrence = parsed.error;
    else repeat = parsed;
  }
  if (Object.keys(errors).length > 0) {
    return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });
  }

  const hostId = req.hostUserId;
  if (repeat) return createSeries(res, hostId, value, repeat, (client) => inviteesFor(client, value, hostId));
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');

    const host = await client.query('SELECT 1 FROM users WHERE id = $1 AND is_verified', [hostId]);
    if (host.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Sign-in required' });
    }

    // A retry of a request that already went through
    const already = await findExisting(client, value.id);
    if (already) return await replayOrConflict(client, res, already, hostId);

    // New event: it must not start in the past (checked after the retry lookup on purpose)
    if (startIsPast(value.startsAt)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Please fix the highlighted fields.',
        fields: { startsAt: 'The start time must be in the future.' },
      });
    }

    // Invite-only: every invitee must be an existing user, otherwise nothing is saved
    let inviteeIds = [];
    if (value.visibility === 'invite_only') {
      const found = await client.query('SELECT id, email FROM users WHERE lower(email) = ANY($1::text[])', [value.invites]);
      const foundEmails = new Set(found.rows.map((row) => row.email.toLowerCase()));
      const unknown = value.invites.filter((email) => !foundEmails.has(email));
      if (unknown.length > 0) {
        await client.query('ROLLBACK');
        return res.status(422).json({
          error: 'Some invitees do not have Rally VT accounts.',
          fields: { invites: 'Some invitees do not have Rally VT accounts.' },
          unknownInvites: unknown,
        });
      }
      inviteeIds = found.rows.map((row) => row.id).filter((id) => id !== hostId);
      if (inviteeIds.length === 0) {
        await client.query('ROLLBACK');
        return res.status(422).json({
          error: 'Invite at least one person besides yourself.',
          fields: { invites: 'Invite at least one person besides yourself.' },
        });
      }
    }

    const inserted = await client.query(
      `INSERT INTO events (id, host_id, title, description, category, tags, starts_at, ends_at,
                           location_name, location_details, latitude, longitude, capacity, visibility, rsvp_deadline, cancel_deadline,
                           waitlist_enabled, reminders, bring_items)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
       ON CONFLICT (id) DO NOTHING
       RETURNING ${EVENT_COLUMNS}`,
      [
        value.id, hostId, value.title, value.description, value.category, value.tags,
        value.startsAt, value.endsAt, value.locationName, value.locationDetails,
        value.latitude, value.longitude, value.capacity, value.visibility, value.rsvpDeadline, value.cancelDeadline,
        value.waitlistEnabled ?? true, value.reminders ?? '1h', value.bringItems ?? [],
      ]
    );

    // Two copies of the same request ran at once and the other one won
    if (inserted.rowCount === 0) {
      const winner = await findExisting(client, value.id);
      if (winner) return await replayOrConflict(client, res, winner, hostId);
      throw new Error('Event insert returned no row');
    }
    const event = inserted.rows[0];

    let invitedCount = 0;
    if (inviteeIds.length > 0) {
      const invited = await client.query(
        `INSERT INTO event_invites (event_id, user_id)
         SELECT $1::uuid, unnest($2::uuid[])
         ON CONFLICT DO NOTHING`,
        [event.id, inviteeIds]
      );
      invitedCount = invited.rowCount;
    }

    await client.query('COMMIT');
    return res.status(201).json({ event, invitedCount });
  } catch (err) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // connection already gone; nothing to roll back
      }
    }
    console.error('POST /events failed:', err.code || '', err.message);
    // 42P01 = table does not exist (migrations not applied yet)
    if (err.code === '42P01') {
      return res.status(503).json({ error: 'The events database is not set up yet.' });
    }
    return res.status(500).json({ error: 'Could not publish the event. Please try again.' });
  } finally {
    if (client) client.release();
  }
});

// Bad JSON body -> JSON error instead of Express's default HTML page
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
    return res.status(400).json({ error: 'The request body is not valid.' });
  }
  console.error('events router error:', err.message);
  return res.status(500).json({ error: 'Something went wrong.' });
});

module.exports = router;
