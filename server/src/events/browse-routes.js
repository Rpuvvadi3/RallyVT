// Reading events and joining them: the routes behind the Events, Campus Map, My Events, History,
// and Event Details screens, plus the host editing or deleting their event. (Creating events is in routes.js.)
// Every route needs a login token; the user comes from the token (req.userId), never the request.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { notifyParticipants } = require('../notifications/notify');
const { validateEvent, startIsPast } = require('./validate');
const { bringItemsOf } = require('./bring');
const { inLine, countHeld, settleWaitlist, useOffer, removeOfferCard } = require('./waitlist');
const { classYearLabel, PERSON_COLUMNS, toPerson, friendIdsSql } = require('../people');

const router = express.Router();
router.use(requireAuth);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One row per event with the host's details, counts, and the current user's relationship to it.
// $1 is always the current user's id.
const EVENT_SELECT = `
  SELECT e.id, e.title, e.description, e.category, e.tags, e.bring_items, e.series_id, e.series_index, ser.rule->>'frequency' AS series_frequency, e.cover_image_url, e.starts_at, e.ends_at,
         e.rsvp_deadline, e.cancel_deadline, e.location_name, e.location_details, e.latitude, e.longitude,
         e.capacity, e.waitlist_enabled, e.reminders, e.visibility, e.status, e.host_id,
         COALESCE(hp.full_name, NULLIF(TRIM(CONCAT_WS(' ', hu.first_name, hu.last_name)), ''), split_part(hu.email, '@', 1)) AS host_name,
         hp.year AS host_year, hu.class_year AS host_class_year, hp.major AS host_major,
         COALESCE(NULLIF(hp.photo_url, ''), hu.photo_url) AS host_photo,
         (SELECT count(*) FROM events x WHERE x.host_id = e.host_id AND x.status = 'active')::int AS host_hosted_count,
         (SELECT count(*) FROM event_rsvps r WHERE r.event_id = e.id)::int AS going_count,
         (SELECT count(*) FROM event_saves s WHERE s.event_id = e.id)::int AS saved_count,
         (SELECT count(*) FROM event_invites i WHERE i.event_id = e.id)::int AS invited_count,
         EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = $1) AS is_going,
         EXISTS (SELECT 1 FROM event_saves s WHERE s.event_id = e.id AND s.user_id = $1) AS is_saved,
         EXISTS (SELECT 1 FROM event_invites i WHERE i.event_id = e.id AND i.user_id = $1) AS is_invited,
         (SELECT count(*) FROM event_waitlist w WHERE w.event_id = e.id AND ${inLine('w')})::int AS waitlist_count,
         (SELECT count(*) FROM event_waitlist w WHERE w.event_id = e.id AND w.offer_expires_at > now())::int AS held_count,
         (SELECT count(*) FROM event_waitlist w JOIN event_waitlist me ON me.event_id = w.event_id AND me.user_id = $1
          WHERE w.event_id = e.id AND w.seq <= me.seq AND ${inLine('w')} AND ${inLine('me')})::int AS waitlist_position,
         (SELECT w.offer_expires_at FROM event_waitlist w
          WHERE w.event_id = e.id AND w.user_id = $1 AND w.offer_expires_at > now()) AS waitlist_offer_expires_at,
         -- The current user's friends who are going, as a JSON list of people
         (SELECT json_agg(fg) FROM (
            SELECT ${PERSON_COLUMNS}
            FROM event_rsvps r
            JOIN users u ON u.id = r.user_id
            LEFT JOIN profiles p ON p.user_id = u.id
            WHERE r.event_id = e.id AND u.id IN (${friendIdsSql('$1')})
            ORDER BY r.created_at
          ) fg) AS friends_going
  FROM events e
  JOIN users hu ON hu.id = e.host_id
  LEFT JOIN profiles hp ON hp.user_id = e.host_id
  LEFT JOIN event_series ser ON ser.id = e.series_id`;

// The current user may see this event: public, or they host it, are invited, or are going
const CAN_SEE = `(e.visibility = 'public' OR e.host_id = $1
  OR EXISTS (SELECT 1 FROM event_invites i WHERE i.event_id = e.id AND i.user_id = $1)
  OR EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = $1))`;

// When an event is over: ends_at, or two hours after it starts if there's no end time (same rule as the app)
const END_TIME = `COALESCE(e.ends_at, e.starts_at + interval '2 hours')`;

// Database row -> the RallyEvent shape the app uses (mobile/src/lib/events/types.ts)
function toEvent(row, userId) {
  const isHost = row.host_id === userId;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    tags: row.tags,
    bringItems: bringItemsOf(row), // Recommended to Bring: the saved list, or (older events) the one kept as bring- tags
    seriesId: row.series_id, // set when this is one date of a repeating event (null otherwise)
    seriesIndex: row.series_index, // which date of the series it is: 0 = the first
    seriesFrequency: row.series_frequency, // 'daily', 'weekly' or 'monthly' for a repeating event (null otherwise)
    coverImageUrl: row.cover_image_url,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    rsvpDeadline: row.rsvp_deadline,
    cancelDeadline: row.cancel_deadline,
    locationName: row.location_name,
    locationDetails: row.location_details,
    latitude: row.latitude,
    longitude: row.longitude,
    capacity: row.capacity,
    waitlistEnabled: row.waitlist_enabled, // false = a full event is just full (the host turned the waitlist off)
    reminders: row.reminders, // when reminders go out: '1h', '1d' or 'both'
    visibility: row.visibility,
    status: row.status,
    host: {
      id: row.host_id,
      fullName: row.host_name,
      year: row.host_year || classYearLabel(row.host_class_year),
      major: row.host_major,
      photoUrl: row.host_photo,
      hostedCount: row.host_hosted_count,
    },
    goingCount: row.going_count,
    waitlistCount: row.waitlist_count,
    heldCount: row.held_count, // spots reserved for someone on the waitlist: taken for everyone else
    waitlistPosition: row.waitlist_position || null, // the current user's number in line, or null
    waitlistOfferExpiresAt: row.waitlist_offer_expires_at, // set while a spot is reserved for the current user
    // Only the host sees how many people saved or were invited
    savedCount: isHost ? row.saved_count : 0,
    invitedCount: isHost ? row.invited_count : 0,
    friendsGoing: (row.friends_going || []).map(toPerson),
    isGoing: row.is_going,
    isSaved: row.is_saved,
    isInvited: row.is_invited,
    isHost,
  };
}

async function loadEvent(client, id, userId) {
  const { rows } = await client.query(`${EVENT_SELECT} WHERE e.id = $2 AND ${CAN_SEE}`, [userId, id]);
  return rows[0] ? toEvent(rows[0], userId) : null;
}

function sendError(res, err, what) {
  console.error(`${what} failed:`, err.code || '', err.message);
  if (err.code === '42P01') return res.status(503).json({ error: 'The events database is not set up yet.' });
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

// Rejects ids that aren't UUIDs before they reach the database
router.param('id', (req, res, next, id) => {
  if (!UUID_RE.test(id)) return res.status(404).json({ error: 'Event not found.' });
  next();
});

// GET /events: everything the current user can see, oldest start first.
// Upcoming public events (for browsing and the map), plus every event they host, are going to, saved,
// or were invited to, including past ones (for My Events and History).
router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `${EVENT_SELECT}
       WHERE e.host_id = $1
          OR EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = $1)
          OR EXISTS (SELECT 1 FROM event_saves s WHERE s.event_id = e.id AND s.user_id = $1)
          OR EXISTS (SELECT 1 FROM event_invites i WHERE i.event_id = e.id AND i.user_id = $1)
          OR (e.visibility = 'public' AND e.status = 'active' AND ${END_TIME} > now())
       ORDER BY e.starts_at`,
      [req.userId]
    );
    res.json({ events: rows.map((row) => toEvent(row, req.userId)) });
  } catch (err) {
    sendError(res, err, 'GET /events');
  }
});

// GET /events/:id
router.get('/:id', async (req, res) => {
  try {
    const event = await loadEvent(db, req.params.id, req.userId);
    if (!event) return res.status(404).json({ error: 'Event not found.' });
    res.json({ event });
  } catch (err) {
    sendError(res, err, 'GET /events/:id');
  }
});

// GET /events/:id/attendees: who's going
router.get('/:id/attendees', async (req, res) => {
  try {
    const visible = await db.query(`SELECT 1 FROM events e WHERE e.id = $2 AND ${CAN_SEE}`, [req.userId, req.params.id]);
    if (visible.rowCount === 0) return res.status(404).json({ error: 'Event not found.' });
    const { rows } = await db.query(
      `SELECT ${PERSON_COLUMNS}
       FROM event_rsvps r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN profiles p ON p.user_id = u.id
       WHERE r.event_id = $1
       ORDER BY (u.id = $2) DESC, r.created_at`,
      [req.params.id, req.userId]
    );
    res.json({
      attendees: rows.map((row) => ({ ...toPerson(row), fullName: row.id === req.userId ? 'You' : row.full_name })),
    });
  } catch (err) {
    sendError(res, err, 'GET /events/:id/attendees');
  }
});

// Runs fn inside a transaction with the event row locked, so two people can't take the last spot at once.
// fn returns { status, error } to refuse, or nothing to commit. Answers with the updated event, plus whatever
// afterCommit returns (it runs once the change is saved, e.g. to notify participants).
// The waitlist is brought up to date before fn, so fn sees true numbers, and again after, so any spot fn freed (a cancelled
// RSVP, a higher capacity) goes straight to the next person in line. A refusal only undoes fn's changes, not the first update.
async function withLockedEvent(req, res, what, fn, afterCommit) {
  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');
    const locked = await client.query(
      `SELECT e.*, ${END_TIME} AS end_time FROM events e WHERE e.id = $2 AND ${CAN_SEE} FOR UPDATE OF e`,
      [req.userId, req.params.id]
    );
    const event = locked.rows[0];
    if (!event) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Event not found.' });
    }
    await settleWaitlist(client, event.id);
    await client.query('SAVEPOINT before_change');
    const refusal = await fn(client, event);
    if (refusal) {
      await client.query('ROLLBACK TO SAVEPOINT before_change');
      await client.query('COMMIT');
      return res.status(refusal.status).json({ error: refusal.error, code: refusal.code, fields: refusal.fields });
    }
    await settleWaitlist(client, event.id);
    await client.query('COMMIT');
    // Give the connection back before asking for another. Holding it here freezes the server for good once every connection
    // in the pool is doing the same thing, e.g. a burst of people joining one event.
    client.release();
    client = null;
    const extra = afterCommit ? await afterCommit(event) : {};
    res.json({ event: await loadEvent(db, req.params.id, req.userId), ...extra });
  } catch (err) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // connection already gone
      }
    }
    sendError(res, err, what);
  } finally {
    if (client) client.release();
  }
}

const now = () => new Date();

// POST /events/:id/rsvp: join (also how an invite is accepted)
router.post('/:id/rsvp', (req, res) =>
  withLockedEvent(req, res, 'POST /events/:id/rsvp', async (client, event) => {
    if (event.host_id === req.userId) return { status: 400, error: "You're hosting this rally.", code: 'host' };
    if (event.status !== 'active') return { status: 409, error: 'This rally was cancelled.', code: 'cancelled' };
    if (event.end_time <= now()) return { status: 409, error: 'This rally has ended.', code: 'ended' };
    const already = await client.query('SELECT 1 FROM event_rsvps WHERE event_id = $1 AND user_id = $2', [event.id, req.userId]);
    if (already.rowCount > 0) return null; // already going: nothing to change
    const notAllowed = await refuseUnlessCanJoin(client, event, req.userId);
    if (notAllowed) return notAllowed;
    // A spot reserved for this user is theirs, however full the event looks
    const hadOffer = await useOffer(client, event.id, req.userId);
    if (!hadOffer && (await spotsFree(client, event)) <= 0) {
      return { status: 409, error: 'This rally is full.', code: 'full' };
    }
    await client.query('INSERT INTO event_rsvps (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [event.id, req.userId]);
    return null;
  })
);

// Invites and the RSVP deadline apply to RSVPing and to getting in line alike
async function refuseUnlessCanJoin(client, event, userId) {
  if (event.visibility === 'invite_only') {
    const invited = await client.query('SELECT 1 FROM event_invites WHERE event_id = $1 AND user_id = $2', [event.id, userId]);
    if (invited.rowCount === 0) return { status: 403, error: 'This rally is invite only.', code: 'not-invited' };
  }
  // RSVPs close at the host's deadline, or when the event ends if there isn't one
  const closesAt = event.rsvp_deadline || event.end_time;
  if (closesAt <= now()) return { status: 409, error: 'RSVPs for this rally are closed.', code: 'closed' };
  return null;
}

// Spots anyone can take: capacity minus people going and spots reserved for someone. Infinity = no capacity set.
async function spotsFree(client, event) {
  if (event.capacity == null) return Infinity;
  const going = await client.query('SELECT count(*)::int AS n FROM event_rsvps WHERE event_id = $1', [event.id]);
  return event.capacity - going.rows[0].n - (await countHeld(client, event.id));
}

// POST /events/:id/waitlist: get in line for a full event
router.post('/:id/waitlist', (req, res) =>
  withLockedEvent(req, res, 'POST /events/:id/waitlist', async (client, event) => {
    if (event.host_id === req.userId) return { status: 400, error: "You're hosting this rally.", code: 'host' };
    if (event.status !== 'active') return { status: 409, error: 'This rally was cancelled.', code: 'cancelled' };
    if (event.end_time <= now()) return { status: 409, error: 'This rally has ended.', code: 'ended' };
    const already = await client.query('SELECT 1 FROM event_rsvps WHERE event_id = $1 AND user_id = $2', [event.id, req.userId]);
    if (already.rowCount > 0) return { status: 409, error: "You're already going to this rally.", code: 'going' };
    const notAllowed = await refuseUnlessCanJoin(client, event, req.userId);
    if (notAllowed) return notAllowed;
    if ((await spotsFree(client, event)) > 0) return { status: 409, error: 'This rally has open spots, so you can RSVP now.', code: 'spots-open' };
    if (!event.waitlist_enabled) return { status: 409, error: "This rally is full, and the host isn't using a waitlist.", code: 'no-waitlist' };
    await client.query('INSERT INTO event_waitlist (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [event.id, req.userId]);
    return null;
  })
);

// DELETE /events/:id/waitlist: leave the line, or pass on a reserved spot. Either way, the next person moves up.
router.delete('/:id/waitlist', (req, res) =>
  withLockedEvent(req, res, 'DELETE /events/:id/waitlist', async (client, event) => {
    await client.query('DELETE FROM event_waitlist WHERE event_id = $1 AND user_id = $2', [event.id, req.userId]);
    await removeOfferCard(client, event.id, req.userId);
    return null;
  })
);

// POST /events/:id/waitlist/claim: take the spot reserved for this user
router.post('/:id/waitlist/claim', (req, res) =>
  withLockedEvent(req, res, 'POST /events/:id/waitlist/claim', async (client, event) => {
    if (!(await useOffer(client, event.id, req.userId))) {
      return { status: 409, error: 'This reserved spot is no longer available.', code: 'offer-gone' };
    }
    await client.query('INSERT INTO event_rsvps (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [event.id, req.userId]);
    return null;
  })
);

// DELETE /events/:id/rsvp: cancel. Once an event has ended its RSVPs are attendance history and can't be removed.
// After the host's cancel deadline it's still allowed (the app warns first); the team hasn't decided on a stricter rule.
router.delete('/:id/rsvp', (req, res) =>
  withLockedEvent(req, res, 'DELETE /events/:id/rsvp', async (client, event) => {
    if (event.end_time <= now()) {
      return { status: 409, error: "This rally is over, so your attendance can't be removed.", code: 'ended' };
    }
    await client.query('DELETE FROM event_rsvps WHERE event_id = $1 AND user_id = $2', [event.id, req.userId]);
    return null;
  })
);

// POST /events/:id/save and DELETE /events/:id/save: bookmarks ("interested")
router.post('/:id/save', (req, res) =>
  withLockedEvent(req, res, 'POST /events/:id/save', async (client, event) => {
    if (event.end_time <= now()) return { status: 409, error: 'This rally has ended.', code: 'ended' };
    await client.query('INSERT INTO event_saves (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [event.id, req.userId]);
    return null;
  })
);

router.delete('/:id/save', (req, res) =>
  withLockedEvent(req, res, 'DELETE /events/:id/save', async (client, event) => {
    await client.query('DELETE FROM event_saves WHERE event_id = $1 AND user_id = $2', [event.id, req.userId]);
    return null;
  })
);

// ---- Host only: edit and cancel ----

// Which parts of an event changed, in words participants will see in the notification
function describeChanges(before, after) {
  const changes = [];
  const sameTime = (a, b) => (a ? new Date(a).getTime() : null) === (b ? new Date(b).getTime() : null);
  if (before.title !== after.title) changes.push('title');
  if (!sameTime(before.starts_at, after.startsAt) || !sameTime(before.ends_at, after.endsAt)) changes.push('time');
  if (before.location_name !== after.locationName || (before.location_details || null) !== after.locationDetails) changes.push('location');
  if ((before.capacity ?? null) !== after.capacity) changes.push('capacity');
  if (after.deadlinesProvided && (!sameTime(before.rsvp_deadline, after.rsvpDeadline) || !sameTime(before.cancel_deadline, after.cancelDeadline))) {
    changes.push('deadlines');
  }
  if ((before.description || null) !== after.description) changes.push('description');
  const sameList = (a, b) => [...a].sort().join('\n') === [...b].sort().join('\n');
  const bringChanged = after.bringItems !== undefined && !sameList(bringItemsOf(before), after.bringItems);
  if (before.category !== after.category || !sameList(before.tags, after.tags) || bringChanged) changes.push('details');
  return changes;
}

function refuseUnlessEditable(event, userId, verb) {
  if (event.host_id !== userId) return { status: 403, error: `Only the host can ${verb} this rally.`, code: 'not-host' };
  if (event.status !== 'active') return { status: 409, error: 'This rally was already cancelled.', code: 'cancelled' };
  if (event.end_time <= now()) return { status: 409, error: `This rally has ended, so it can't be ${verb === 'edit' ? 'edited' : 'deleted'}.`, code: 'ended' };
  return null;
}

// PATCH /events/:id: the host changes their event. Same body and rules as POST /events, except:
// visibility and the invite list can't be changed here, a start time that didn't move may already be past
// (so a live rally can still be edited), and capacity can't drop below the spots already taken or reserved.
// Everyone going or on the waitlist is notified when anything changed. Answers { event, changes, notifiedCount }.
router.patch('/:id', (req, res) => {
  let changes = [];
  let title = '';
  return withLockedEvent(
    req,
    res,
    'PATCH /events/:id',
    async (client, event) => {
      const refusal = refuseUnlessEditable(event, req.userId, 'edit');
      if (refusal) return refusal;

      const { errors, value } = validateEvent({ ...req.body, id: event.id, visibility: 'public', invites: [] });
      if (Object.keys(errors).length > 0) return { status: 400, error: 'Please fix the highlighted fields.', fields: errors };
      const startMoved = value.startsAt.getTime() !== new Date(event.starts_at).getTime();
      if (startMoved && startIsPast(value.startsAt)) {
        return { status: 400, error: 'Please fix the highlighted fields.', fields: { startsAt: 'The start time must be in the future.' } };
      }
      // A client that doesn't send deadlines keeps the saved ones, so a moved start must not land before the saved cancel deadline
      if (!value.deadlinesProvided && event.cancel_deadline && new Date(event.cancel_deadline).getTime() > value.startsAt.getTime()) {
        return { status: 400, error: 'Please fix the highlighted fields.', fields: { cancelDeadline: 'The saved cancellation deadline would be after the new start time. Change the cancellation deadline too.' } };
      }
      if (value.capacity != null) {
        const going = await client.query('SELECT count(*)::int AS n FROM event_rsvps WHERE event_id = $1', [event.id]);
        const held = await countHeld(client, event.id);
        const n = going.rows[0].n + held;
        if (value.capacity < n) {
          const taken = held > 0
            ? `${n} ${n === 1 ? 'spot is' : 'spots are'} taken or reserved`
            : `${n} ${n === 1 ? 'person is' : 'people are'} already going`;
          return { status: 400, error: 'Please fix the highlighted fields.', fields: { capacity: `${taken}, so capacity can't be lower than ${n}.` } };
        }
      }

      changes = describeChanges(event, value);
      title = value.title;
      // The waitlist and reminder choices are saved, but changing them alone doesn't notify anyone (nothing about the rally
      // itself changed). Turning the waitlist off clears the line, and the people in it are told (settleWaitlist).
      const settingsChanged =
        (value.waitlistEnabled !== undefined && value.waitlistEnabled !== event.waitlist_enabled) ||
        (value.reminders !== undefined && value.reminders !== event.reminders);
      if (changes.length === 0 && !settingsChanged) return null;
      await client.query(
        `UPDATE events SET title = $2, description = $3, category = $4, tags = $5, starts_at = $6, ends_at = $7,
                location_name = $8, location_details = $9, latitude = $10, longitude = $11, capacity = $12,
                rsvp_deadline = CASE WHEN $13::boolean THEN $14::timestamptz ELSE rsvp_deadline END,
                cancel_deadline = CASE WHEN $13::boolean THEN $15::timestamptz ELSE cancel_deadline END,
                waitlist_enabled = COALESCE($16::boolean, waitlist_enabled),
                reminders = COALESCE($17::text, reminders),
                bring_items = COALESCE($18::text[], bring_items),
                updated_at = now()
         WHERE id = $1`,
        [
          event.id, value.title, value.description, value.category, value.tags, value.startsAt, value.endsAt,
          value.locationName, value.locationDetails, value.latitude, value.longitude, value.capacity,
          value.deadlinesProvided, value.rsvpDeadline, value.cancelDeadline,
          value.waitlistEnabled ?? null, value.reminders ?? null, value.bringItems ?? null,
        ]
      );
      return null;
    },
    async (event) => ({
      changes,
      notifiedCount: changes.length > 0 ? await notifyParticipants(event.id, 'edited', { title, changes, hostId: event.host_id }) : 0,
    })
  );
});

// DELETE /events/:id: the host deletes their event. It's kept as status 'cancelled' (not erased) so the people
// going see it as cancelled in My Events / History instead of it silently vanishing. Everyone going or on the waitlist is
// notified, and the waitlist is cleared. Answers { event, notifiedCount }.
router.delete('/:id', (req, res) => {
  let waitlisted = [];
  return withLockedEvent(
    req,
    res,
    'DELETE /events/:id',
    async (client, event) => {
      const refusal = refuseUnlessEditable(event, req.userId, 'delete');
      if (refusal) return refusal;
      await client.query(`UPDATE events SET status = 'cancelled', updated_at = now() WHERE id = $1`, [event.id]);
      const cleared = await client.query('DELETE FROM event_waitlist WHERE event_id = $1 RETURNING user_id', [event.id]);
      waitlisted = cleared.rows.map((row) => row.user_id);
      for (const userId of waitlisted) await removeOfferCard(client, event.id, userId);
      return null;
    },
    async (event) => ({
      notifiedCount: await notifyParticipants(event.id, 'cancelled', { title: event.title, hostId: event.host_id, alsoNotify: waitlisted }),
    })
  );
});

// POST /events/:id/invite/decline: removes the invite (only while not going), and their place in line if they had one (the
// next person gets any reserved spot within a minute, from the scheduler). The host isn't notified.
router.post('/:id/invite/decline', async (req, res) => {
  try {
    const { rowCount } = await db.query(
      `DELETE FROM event_invites i
       WHERE i.event_id = $1 AND i.user_id = $2
         AND NOT EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = $1 AND r.user_id = $2)`,
      [req.params.id, req.userId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'No invite to decline.' });
    await db.query('DELETE FROM event_waitlist WHERE event_id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'POST /events/:id/invite/decline');
  }
});

module.exports = router;
// Shared with groups/event-routes.js, so group events use exactly the same visibility rules and response shape as /events
module.exports.eventSql = { EVENT_SELECT, CAN_SEE, END_TIME, toEvent };
