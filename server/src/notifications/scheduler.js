// Work that has to happen because time passed, not because someone made a request: expiring reserved waitlist spots and
// sending event reminders. Started once by server.js (not app.js, so tests control when it runs).
// Safe if several servers run this at once: waitlists lock each event, and reminders can only be sent once.
const db = require('../db');
const { sweepWaitlists } = require('../events/waitlist');
const { notifyUsers } = require('./notify');

const TICK_MS = 60 * 1000;
const REMINDER_MINUTES = 60;

function clockAtVt(date) {
  return new Date(date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
}

// How long until the start, in words. Normally "1 hour". If the host just moved the start closer, or the server was down,
// there's less time left than that, and the reminder shouldn't claim otherwise.
function timeUntil(startsAt) {
  const minutes = Math.max(Math.round((new Date(startsAt).getTime() - Date.now()) / 60000), 1);
  if (minutes >= 55) return '1 hour';
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

// One reminder per person, about an hour before the start, for the host and everyone going. Someone who RSVPs inside that
// hour (or creates the event inside it) already knows it's soon, so they're skipped. If the host moves the start, the group
// key changes and people are reminded of the new time.
async function sendEventReminders() {
  const { rows } = await db.query(
    `SELECT e.id, e.title, e.starts_at, e.location_name, e.host_id,
            e.created_at <= e.starts_at - make_interval(mins => $1::int) AS remind_host,
            ARRAY(SELECT r.user_id FROM event_rsvps r
                  WHERE r.event_id = e.id AND r.created_at <= e.starts_at - make_interval(mins => $1::int)) AS user_ids
     FROM events e
     WHERE e.status = 'active'
       AND e.starts_at > now()
       AND e.starts_at <= now() + make_interval(mins => $1::int)`,
    [REMINDER_MINUTES]
  );
  for (const event of rows) {
    const reminder = {
      type: 'event_reminder',
      title: event.title,
      eventId: event.id,
      data: { startsAt: event.starts_at },
      groupKey: `reminder:${event.id}:${new Date(event.starts_at).toISOString()}`,
      ifGrouped: 'skip',
    };
    await notifyUsers(event.user_ids, { ...reminder, body: `Starts at ${clockAtVt(event.starts_at)} at ${event.location_name}.` });
    if (event.remind_host) {
      await notifyUsers([event.host_id], { ...reminder, body: `An event you are hosting begins in ${timeUntil(event.starts_at)}.` });
    }
  }
}

let running = false;
let warnedNotMigrated = false;

// One pass. Never throws: a bad minute shouldn't stop the next one, or the server.
async function tick() {
  if (running) return; // the last pass is still going
  running = true;
  try {
    await sweepWaitlists();
    await sendEventReminders();
  } catch (err) {
    if (err.code !== '42P01') {
      console.error('Notification scheduler failed:', err.message);
    } else if (!warnedNotMigrated) {
      warnedNotMigrated = true;
      console.warn('Notifications are not set up on this database yet: run db/migrations/006_notifications_waitlist.sql');
    }
  } finally {
    running = false;
  }
}

function startScheduler() {
  tick();
  setInterval(tick, TICK_MS).unref(); // unref: this timer alone doesn't keep the process alive
}

module.exports = { startScheduler, tick, sendEventReminders, REMINDER_MINUTES };
