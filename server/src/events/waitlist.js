// The rules for a full event's waitlist. People line up in order. When a spot opens, it's reserved for the next person only
// and they get OFFER_MINUTES to claim it. If they pass or the time runs out, it moves on to the person after them.
const db = require('../db');
const { notifyUsers } = require('../notifications/notify');

const OFFER_MINUTES = 15;

// A waitlist row (alias a) still counts: waiting, or holding an offer that hasn't run out.
// Expired rows are removed by settleWaitlist, but can sit there for up to a minute, so queries must not trust them.
const inLine = (a) => `(${a}.offer_expires_at IS NULL OR ${a}.offer_expires_at > now())`;

// When RSVPs close: the host's deadline, or when the event ends (e is the events table)
const CLOSES_AT = `COALESCE(e.rsvp_deadline, e.ends_at, e.starts_at + interval '2 hours')`;

// Spots reserved for someone right now. These count as taken for everyone else.
async function countHeld(client, eventId) {
  const { rows } = await client.query(
    'SELECT count(*)::int AS n FROM event_waitlist WHERE event_id = $1 AND offer_expires_at > now()',
    [eventId]
  );
  return rows[0].n;
}

// Brings one event's waitlist up to date: removes offers that ran out, closes the line once RSVPs close, and offers every
// free spot to the next people in line. Must run in a transaction that holds the event's row lock (FOR UPDATE).
// Safe to call any time: if there's nothing to do it changes nothing, so nobody is notified twice.
async function settleWaitlist(client, eventId) {
  const hasLine = await client.query('SELECT 1 FROM event_waitlist WHERE event_id = $1 LIMIT 1', [eventId]);
  if (hasLine.rowCount === 0) return;

  const found = await client.query(
    `SELECT e.id, e.title, e.capacity, e.status, e.waitlist_enabled, ${CLOSES_AT} AS closes_at, ${CLOSES_AT} <= now() AS closed
     FROM events e WHERE e.id = $1`,
    [eventId]
  );
  const event = found.rows[0];
  if (!event || event.status !== 'active') return;
  const about = { title: event.title, eventId: event.id };

  const expired = await client.query(
    'DELETE FROM event_waitlist WHERE event_id = $1 AND offer_expires_at <= now() RETURNING user_id',
    [eventId]
  );
  for (const { user_id: userId } of expired.rows) await removeOfferCard(client, eventId, userId); // the expired card replaces it
  await notifyUsers(
    expired.rows.map((row) => row.user_id),
    { ...about, type: 'waitlist_expired', body: "Your reserved spot ran out, so it went to the next person. You can rejoin the waitlist if it's still open." },
    client
  );

  // The host may have moved the deadline or start earlier: an offer can't outlast RSVPs
  await client.query(
    'UPDATE event_waitlist SET offer_expires_at = $2 WHERE event_id = $1 AND offer_expires_at > $2',
    [eventId, event.closes_at]
  );

  // The line closes when RSVPs close, or when the host turns the waitlist off. Everyone still waiting is told and removed.
  // Someone already holding a reserved spot keeps it until it's claimed or runs out: it was promised to them.
  if (event.closed || !event.waitlist_enabled) {
    const closed = await client.query(
      'DELETE FROM event_waitlist WHERE event_id = $1 AND offer_expires_at IS NULL RETURNING user_id',
      [eventId]
    );
    await notifyUsers(
      closed.rows.map((row) => row.user_id),
      {
        ...about,
        type: 'waitlist_closed',
        body: event.closed ? "RSVPs have closed and a spot didn't open up in time." : 'The host turned off the waitlist for this rally.',
      },
      client
    );
    return;
  }

  let free = null; // null = no limit, for when the host removed the capacity
  if (event.capacity != null) {
    const going = await client.query('SELECT count(*)::int AS n FROM event_rsvps WHERE event_id = $1', [eventId]);
    free = event.capacity - going.rows[0].n - (await countHeld(client, eventId));
    if (free <= 0) return;
  }

  const offered = await client.query(
    `UPDATE event_waitlist w
     SET offer_expires_at = LEAST(now() + make_interval(mins => $3::int), $2::timestamptz)
     WHERE w.event_id = $1 AND w.user_id IN (
       SELECT user_id FROM event_waitlist
       WHERE event_id = $1 AND offer_expires_at IS NULL
       ORDER BY seq
       LIMIT $4::int
     )
     RETURNING w.user_id`,
    [eventId, event.closes_at, OFFER_MINUTES, free]
  );
  await notifyUsers(
    offered.rows.map((row) => row.user_id),
    {
      ...about,
      type: 'waitlist_offer',
      body: 'A spot opened up and is reserved just for you. Claim it before the time runs out.',
      groupKey: `waitlist_offer:${eventId}`, // one card per event, even if they rejoin and get a second offer
    },
    client
  );
}

// Takes the spot reserved for this user, if there is one. Returns false if they don't have a live offer.
// The caller adds the RSVP. The offer's card stays, as confirmation, but can no longer be acted on.
async function useOffer(client, eventId, userId) {
  const { rowCount } = await client.query(
    'DELETE FROM event_waitlist WHERE event_id = $1 AND user_id = $2 AND offer_expires_at > now()',
    [eventId, userId]
  );
  if (rowCount === 0) return false;
  await client.query(
    `UPDATE notifications
     SET read_at = COALESCE(read_at, now()), body = 'You claimed this spot. See you there!', data = data || '{"claimed": true}'
     WHERE user_id = $1 AND event_id = $2 AND type = 'waitlist_offer'`,
    [userId, eventId]
  );
  return true;
}

// Takes away an offer's card once it can't be acted on (they passed, it ran out, the event was cancelled), so the inbox
// doesn't fill up with dead offers.
async function removeOfferCard(client, eventId, userId) {
  await client.query(`DELETE FROM notifications WHERE user_id = $1 AND event_id = $2 AND type = 'waitlist_offer'`, [userId, eventId]);
}

// Runs every minute (see notifications/scheduler.js). Catches what no request will: offers running out, RSVPs closing, and
// people disappearing from a line without going through a route (declined invites, deleted accounts).
async function sweepWaitlists() {
  const { rows } = await db.query('SELECT DISTINCT event_id FROM event_waitlist');
  for (const { event_id: eventId } of rows) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      // SKIP LOCKED: if a request is working on this event right now, it settles the line itself
      const locked = await client.query('SELECT id FROM events WHERE id = $1 FOR UPDATE SKIP LOCKED', [eventId]);
      if (locked.rowCount > 0) await settleWaitlist(client, eventId);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}

module.exports = { OFFER_MINUTES, inLine, countHeld, settleWaitlist, useOffer, removeOfferCard, sweepWaitlists };
