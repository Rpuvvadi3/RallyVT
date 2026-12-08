// POST /events with a `recurrence`: publishes a repeating event. Every date becomes a real row in `events` (see
// 011_event_series.sql), so each date has its own RSVPs, capacity, waitlist, reminders and cancellation. The series row and ALL the
// dates are written in one transaction: either every date exists or none does.
//
// The app sends the repeat RULE and the first date/time, never a list of dates. The server works out the dates itself
// (events/recurrence.js), in the event's IANA timezone, within 2-52 dates and 366 days.
//
// Safe to retry: the request id is the series id, and each date's id is derived from it, so sending the same request again
// returns the series that was already saved (200, replay: true) instead of creating another.
const db = require('../db');
const { EVENT_COLUMNS } = require('./columns');
const { occurrenceId, formatIsoDate, planSeries } = require('./recurrence');

// start_date is returned as plain text ("2026-12-09") so no timezone can shift it by a day
const SERIES_COLUMNS = `id, host_id, rule, timezone, to_char(start_date, 'YYYY-MM-DD') AS start_date, start_minute, end_minute, occurrence_count, stopped_by, created_at`;

function toSeries(row) {
  return {
    id: row.id,
    rule: row.rule,
    timezone: row.timezone,
    startDate: row.start_date,
    startMinute: row.start_minute,
    endMinute: row.end_minute,
    occurrenceCount: row.occurrence_count,
    stoppedBy: row.stopped_by,
  };
}

async function loadSeries(client, seriesId) {
  const series = await client.query(`SELECT ${SERIES_COLUMNS} FROM event_series WHERE id = $1`, [seriesId]);
  const events = await client.query(`SELECT ${EVENT_COLUMNS} FROM events WHERE series_id = $1 ORDER BY series_index`, [seriesId]);
  const invited = events.rows.length > 0 ? await client.query('SELECT count(*)::int AS n FROM event_invites WHERE event_id = $1', [events.rows[0].id]) : { rows: [{ n: 0 }] };
  return { series: series.rows[0], events: events.rows, invitedCount: invited.rows[0].n };
}

// Answers with an already-saved series (a retry of a request that went through), or 409 if the id belongs to someone else
async function replayOrConflict(client, res, existing, hostId) {
  if (existing.host_id !== hostId) {
    await client.query('ROLLBACK');
    return res.status(409).json({ error: 'That request id is already in use.' });
  }
  const saved = await loadSeries(client, existing.id);
  await client.query('COMMIT');
  return res.status(200).json({ event: saved.events[0], events: saved.events, series: toSeries(saved.series), invitedCount: saved.invitedCount, replay: true });
}

// value: the checked event fields (validate.js). parsed: { rule, start } from parseRecurrence.
// resolveInvitees(client): looks up the invite list (invite-only events) and answers { ids } or { refusal }.
async function createSeries(res, hostId, value, parsed, resolveInvitees) {
  const { rule, start } = parsed;
  const seriesId = value.id;

  let client;
  try {
    client = await db.connect();
    await client.query('BEGIN');

    const host = await client.query('SELECT 1 FROM users WHERE id = $1 AND is_verified', [hostId]);
    if (host.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Sign-in required' });
    }

    // A retry of a request that already went through, or an id that a single event already uses
    const existing = await client.query('SELECT id, host_id FROM event_series WHERE id = $1', [seriesId]);
    if (existing.rows[0]) return await replayOrConflict(client, res, existing.rows[0], hostId);
    const clash = await client.query('SELECT 1 FROM events WHERE id = $1', [seriesId]);
    if (clash.rowCount > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'That request id is already in use.' });
    }

    // Work out the dates ONLY NOW, after the retry check above: a retry that arrives after the first date has passed must still
    // get the saved series back, not a "must be in the future" error.
    const plan = planSeries(start, rule, new Date());
    if (plan.error) {
      await client.query('ROLLBACK');
      const fields = { recurrence: plan.error };
      if (/in the future/.test(plan.error)) fields.startsAt = 'The start time must be in the future.';
      return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });
    }
    const ids = plan.occurrences.map((o) => occurrenceId(seriesId, o.index));

    // Sign-up and cancellation deadlines are chosen as "so long before the start". Keep that distance on every date.
    const rsvpBefore = value.rsvpDeadline ? value.startsAt.getTime() - value.rsvpDeadline.getTime() : null;
    const cancelBefore = value.cancelDeadline ? value.startsAt.getTime() - value.cancelDeadline.getTime() : null;
    const rsvp = plan.occurrences.map((o) => (rsvpBefore === null ? null : new Date(o.startsAt.getTime() - rsvpBefore)));
    const cancel = plan.occurrences.map((o) => (cancelBefore === null ? null : new Date(o.startsAt.getTime() - cancelBefore)));
    for (let i = 0; i < plan.occurrences.length; i++) {
      const bad = rsvp[i] && rsvp[i].getTime() > plan.occurrences[i].endsAt.getTime()
        ? { rsvpDeadline: 'RSVPs must close before every date ends.' }
        : cancel[i] && cancel[i].getTime() > plan.occurrences[i].startsAt.getTime()
          ? { cancelDeadline: 'The cancellation deadline must be before every date starts.' }
          : null;
      if (bad) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: bad });
      }
    }

    // Invite-only: every invitee must be an existing user, otherwise nothing is saved. The same people are invited to every date.
    const invitees = await resolveInvitees(client);
    if (invitees.refusal) {
      await client.query('ROLLBACK');
      return res.status(invitees.refusal.status).json(invitees.refusal.body);
    }

    const inserted = await client.query(
      `INSERT INTO event_series (id, host_id, rule, timezone, start_date, start_minute, end_minute, occurrence_count, stopped_by)
       VALUES ($1, $2, $3::jsonb, $4, $5::date, $6, $7, $8, $9)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [seriesId, hostId, JSON.stringify(rule), rule.timezone, formatIsoDate(start), start.startMin, start.endMin, plan.occurrences.length, plan.stoppedBy]
    );
    if (inserted.rowCount === 0) {
      // Two copies of the same request ran at once and the other one won
      await client.query('ROLLBACK');
      const winner = await db.query('SELECT id, host_id FROM event_series WHERE id = $1', [seriesId]);
      if (!winner.rows[0]) throw new Error('Series insert returned no row');
      const again = await db.connect();
      try {
        await again.query('BEGIN');
        return await replayOrConflict(again, res, winner.rows[0], hostId);
      } finally {
        again.release();
      }
    }

    const events = await client.query(
      `INSERT INTO events (id, host_id, title, description, category, tags, starts_at, ends_at, location_name, location_details,
                           latitude, longitude, capacity, visibility, rsvp_deadline, cancel_deadline, waitlist_enabled, reminders,
                           bring_items, series_id, series_index)
       SELECT t.id, $1, $2, $3, $4, $5::text[], t.starts_at, t.ends_at, $6, $7, $8, $9, $10, $11, t.rsvp, t.cancel, $12, $13,
              $14::text[], $15, t.idx
       FROM unnest($16::uuid[], $17::int[], $18::timestamptz[], $19::timestamptz[], $20::timestamptz[], $21::timestamptz[])
            AS t(id, idx, starts_at, ends_at, rsvp, cancel)
       ON CONFLICT (id) DO NOTHING
       RETURNING ${EVENT_COLUMNS}`,
      [
        hostId, value.title, value.description, value.category, value.tags, value.locationName, value.locationDetails,
        value.latitude, value.longitude, value.capacity, value.visibility, value.waitlistEnabled ?? true, value.reminders ?? '1h',
        value.bringItems ?? [], seriesId,
        ids, plan.occurrences.map((o) => o.index), plan.occurrences.map((o) => o.startsAt.toISOString()),
        plan.occurrences.map((o) => o.endsAt.toISOString()), rsvp.map((d) => (d ? d.toISOString() : null)), cancel.map((d) => (d ? d.toISOString() : null)),
      ]
    );
    if (events.rowCount !== plan.occurrences.length) {
      // Some date already exists under a derived id: never half-publish
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'That request id is already in use.' });
    }

    if (invitees.ids.length > 0) {
      await client.query(
        `INSERT INTO event_invites (event_id, user_id)
         SELECT e, u FROM unnest($1::uuid[]) AS e CROSS JOIN unnest($2::uuid[]) AS u
         ON CONFLICT DO NOTHING`,
        [ids, invitees.ids]
      );
    }

    await client.query('COMMIT');
    const rows = [...events.rows].sort((a, b) => a.series_index - b.series_index);
    const seriesRow = (await db.query(`SELECT ${SERIES_COLUMNS} FROM event_series WHERE id = $1`, [seriesId])).rows[0];
    return res.status(201).json({ event: rows[0], events: rows, series: toSeries(seriesRow), invitedCount: invitees.ids.length });
  } catch (err) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // connection already gone; nothing to roll back
      }
    }
    console.error('POST /events (series) failed:', err.code || '', err.message);
    if (err.code === '42P01' || err.code === '42703') return res.status(503).json({ error: 'Repeating events are not set up on the server yet.' });
    return res.status(500).json({ error: 'Could not publish the event. Please try again.' });
  } finally {
    if (client) client.release();
  }
}

module.exports = { createSeries };
