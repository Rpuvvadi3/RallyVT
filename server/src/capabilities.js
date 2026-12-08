// GET /capabilities: what THIS server (and the database behind it) can do. The app asks before it tries something that older
// servers can't do. In particular, an older server ignores the `recurrence` part of a publish request and would create only the first
// date of a repeating event, so the app checks `features.recurringEvents` first and refuses to publish a repeat without it.
//
// An older server has no /capabilities route at all (404), and the app treats that as "not supported" too.
// Public on purpose (nothing here is private, and the app may ask before the user is signed in). Never cached.
const express = require('express');
const db = require('./db');
const { MAX_OCCURRENCES, HORIZON_DAYS } = require('./events/recurrence');

// recurringEvents is true only when the CODE supports it (this file exists) AND the database has what it needs:
// 010_event_bring_items.sql (events.bring_items) and 011_event_series.sql (event_series, events.series_id / series_index).
const READINESS_SQL = `
  SELECT
    to_regclass('public.event_series') IS NOT NULL AS has_series_table,
    (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'events' AND column_name IN ('series_id', 'series_index'))::int AS series_columns,
    (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'bring_items')::int AS bring_columns`;

function createCapabilitiesRouter(pool = db) {
  const router = express.Router();
  router.get('/', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const { rows } = await pool.query(READINESS_SQL);
      const r = rows[0] || {};
      const bringItems = r.bring_columns === 1;
      const recurringEvents = r.has_series_table === true && r.series_columns === 2 && bringItems;
      res.json({
        version: 1,
        features: { recurringEvents, bringItems },
        limits: { maxOccurrences: MAX_OCCURRENCES, horizonDays: HORIZON_DAYS },
      });
    } catch (err) {
      // The database could not be asked: say so, rather than guessing (the app then refuses to publish a repeat)
      console.error('GET /capabilities failed:', err.code || '', err.message);
      res.status(503).json({ error: 'Could not check what this server supports.' });
    }
  });
  return router;
}

module.exports = createCapabilitiesRouter();
module.exports.createCapabilitiesRouter = createCapabilitiesRouter;
