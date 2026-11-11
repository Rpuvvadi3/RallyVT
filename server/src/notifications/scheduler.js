// Work that has to happen because time passed, not because someone made a request: expiring reserved waitlist spots and
// sending event reminders. Started once by server.js (not app.js, so tests control when it runs).
// Safe if several servers run this at once: waitlists lock each event, and reminders can only be sent once.
const db = require('../db');
const { sweepWaitlists } = require('../events/waitlist');
const { notifyUsers } = require('./notify');

const TICK_MS = 60 * 1000;
const REMINDER_MINUTES = 60;
const VT_TIME = 'America/New_York';

// The reminders a host can choose in Create Event (events.reminders is '1h', '1d' or 'both').
//   minutes   how long before the start it goes out
//   skipUnder a reminder isn't sent with less than this many minutes left (the 1-hour one covers that), e.g. when the host
//             moves an event from next week to this afternoon
const REMINDERS = [
  { key: '1h', minutes: REMINDER_MINUTES, skipUnder: 0, choices: ['1h', 'both'] },
  { key: '1d', minutes: 24 * 60, skipUnder: 2 * 60, choices: ['1d', 'both'] },
];

function clockAtVt(date) {
  return new Date(date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: VT_TIME });
}

// "today", "tomorrow", or the weekday, in Blacksburg time
function dayAtVt(date) {
  const day = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: VT_TIME }); // 2026-11-09
  const daysAway = Math.round((Date.parse(day(date)) - Date.parse(day(Date.now()))) / (24 * 60 * 60 * 1000));
  if (daysAway === 0) return 'today';
  if (daysAway === 1) return 'tomorrow';
  return `on ${new Date(date).toLocaleDateString('en-US', { weekday: 'long', timeZone: VT_TIME })}`;
}

// How long until the start, in words: normally "1 hour" or "1 day". If the host just moved the start closer, or the server
// was down, there's less time left than that, and the reminder shouldn't claim otherwise.
function timeUntil(startsAt, reminderMinutes = REMINDER_MINUTES) {
  const minutes = Math.max(Math.round((new Date(startsAt).getTime() - Date.now()) / 60000), 1);
  if (reminderMinutes >= 24 * 60 && minutes >= reminderMinutes - 60) return '1 day';
  if (minutes >= 115) return `${Math.round(minutes / 60)} hours`;
  if (minutes >= 55) return '1 hour';
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

// One reminder per person at each time the host chose, for the host and everyone going. Someone who RSVPs after that point
// (or creates the event after it) already knows it's soon, so they're skipped. If the host moves the start, the group key
// changes and people are reminded of the new time.
async function sendEventReminders() {
  for (const kind of REMINDERS) {
    const { rows } = await db.query(
      `SELECT e.id, e.title, e.starts_at, e.location_name, e.host_id,
              e.created_at <= e.starts_at - make_interval(mins => $1::int) AS remind_host,
              ARRAY(SELECT r.user_id FROM event_rsvps r
                    WHERE r.event_id = e.id AND r.created_at <= e.starts_at - make_interval(mins => $1::int)) AS user_ids
       FROM events e
       WHERE e.status = 'active'
         AND e.reminders = ANY($3::text[])
         AND e.starts_at > now() + make_interval(mins => $2::int)
         AND e.starts_at <= now() + make_interval(mins => $1::int)`,
      [kind.minutes, kind.skipUnder, kind.choices]
    );
    for (const event of rows) {
      const reminder = {
        type: 'event_reminder',
        title: event.title,
        eventId: event.id,
        data: { startsAt: event.starts_at, before: kind.key },
        groupKey: `reminder:${event.id}:${kind.key}:${new Date(event.starts_at).toISOString()}`,
        ifGrouped: 'skip',
      };
      const when = kind.key === '1h' ? `Starts at ${clockAtVt(event.starts_at)}` : `Starts ${dayAtVt(event.starts_at)} at ${clockAtVt(event.starts_at)}`;
      await notifyUsers(event.user_ids, { ...reminder, body: `${when} at ${event.location_name}.` });
      if (event.remind_host) {
        await notifyUsers([event.host_id], { ...reminder, body: `An event you are hosting begins in ${timeUntil(event.starts_at, kind.minutes)}.` });
      }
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
      console.warn('Notifications are not set up on this database yet: run db/migrations/009_notifications_waitlist.sql');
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
