// Creates notifications. This is the one place anything in the app should use to tell a user something.
// Delivery is the in-app notification center (GET /notifications). When a host edits or cancels an event,
// notifyParticipants also posts a line in the event's chat, which everyone going sees live in Messages.
const db = require('../db');
const { postSystemMessage } = require('../chat/messages');

// "time" -> "the time"; ["time", "location"] -> "the time and location"
function listChanges(changes) {
  const words = changes.map((c) => (c === 'details' ? 'category and tags' : c));
  if (words.length <= 1) return `the ${words[0] || 'details'}`;
  return `the ${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

// Every notification type.
// category: which filter tab it shows under in the app.
// setting: the preference that can turn it off. No setting = always delivered, because missing it costs the user something
// (a reserved spot expiring unseen, turning up to a cancelled event).
const TYPES = {
  waitlist_offer: { category: 'events' },
  waitlist_expired: { category: 'events' },
  waitlist_closed: { category: 'events' },
  event_cancelled: { category: 'events' },
  event_updated: { category: 'events', setting: 'event_updates' },
  event_reminder: { category: 'reminders', setting: 'reminders' },
};
// Deliberately not here: DMs and group chats (phone notifications only), friend requests (the profile page handles them),
// and "a friend joined an event". All of them would clutter the notification center.

const SETTINGS = ['event_updates', 'reminders'];

// Sends one notification to several people. Returns the ids of the users who got it (muted users are left out).
//
//   userIds    who to tell
//   type       a key of TYPES
//   title      bold first line, e.g. the event name
//   body       optional second line
//   eventId    optional: the event it's about (tapping the card opens it)
//   actorId    optional: the person who caused it (their name and photo come back with the card)
//   data       optional extras
//   groupKey   optional: keep one card per user for this key instead of one per send, e.g. `waitlist_offer:${eventId}`
//   ifGrouped  what a repeat send does to the existing card: 'replace' (default) updates it, moves it to the top, and marks
//              it unread. 'skip' leaves it alone, for things that should only ever be sent once.
//
// client: pass your transaction's client to save the notification together with your change (if the notification fails,
// so does your change). Without one, call this after your change has committed: failures are logged and never thrown, so
// a notification problem can't turn a successful request into an error.
async function notifyUsers(
  userIds,
  { type, title, body = null, eventId = null, actorId = null, data = {}, groupKey = null, ifGrouped = 'replace' },
  client = null
) {
  const definition = TYPES[type];
  if (!definition) throw new Error(`Unknown notification type: ${type}`); // a coding mistake, so always loud
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return [];

  const onRepeat =
    ifGrouped === 'skip'
      ? 'DO NOTHING'
      : `DO UPDATE SET type = EXCLUDED.type, title = EXCLUDED.title, body = EXCLUDED.body, event_id = EXCLUDED.event_id,
           actor_id = EXCLUDED.actor_id, data = EXCLUDED.data, created_at = now(), read_at = NULL`;
  const params = [ids, type, title, body, eventId, actorId, JSON.stringify(data), groupKey, definition.setting ?? null];
  const sql = `
    INSERT INTO notifications (user_id, type, title, body, event_id, actor_id, data, group_key)
    SELECT target.id, $2, $3, $4, $5::uuid, $6::uuid, $7::jsonb, $8
    FROM unnest($1::uuid[]) AS target(id)
    WHERE $9::text IS NULL
       OR NOT EXISTS (SELECT 1 FROM notification_settings s WHERE s.user_id = target.id AND $9::text = ANY(s.muted))
    ON CONFLICT (user_id, group_key) WHERE group_key IS NOT NULL ${onRepeat}
    RETURNING user_id`;

  if (client) return (await client.query(sql, params)).rows.map((row) => row.user_id);
  try {
    return (await db.query(sql, params)).rows.map((row) => row.user_id);
  } catch (err) {
    console.error(`notifyUsers (${type}) failed:`, err.message);
    return [];
  }
}

// Same as notifyUsers, for one person. Returns true if they got it.
async function createNotification(userId, notification, client = null) {
  return (await notifyUsers([userId], notification, client)).length > 0;
}

// "time", "time and location", "title, time, and location"
function listInWords(items) {
  if (items.length < 3) return items.join(' and ');
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

// Tells everyone going to or in line for an event that the host changed or cancelled it.
// kind: 'edited' | 'cancelled'
// details: { title, hostId, changes: ['time', 'location', ...] (only for 'edited'), alsoNotify: [user ids] (for people who
// are no longer linked to the event, e.g. a waitlist that was just cleared) }
// Returns how many people were notified. Never throws: run it after the change has committed.
async function notifyParticipants(eventId, kind, details = {}) {
  await postSystemMessage(
    eventId,
    kind === 'cancelled'
      ? 'The host cancelled this rally. This chat is now read-only.'
      : `The host changed ${listChanges(details.changes || [])}. Check the event details for the latest.`
  );
  try {
    const { rows } = await db.query(
      `SELECT user_id FROM event_rsvps WHERE event_id = $1
       UNION
       SELECT user_id FROM event_waitlist WHERE event_id = $1`,
      [eventId]
    );
    const ids = [...rows.map((row) => row.user_id), ...(details.alsoNotify || [])];
    const sent = await notifyUsers(
      ids,
      kind === 'cancelled'
        ? {
            type: 'event_cancelled',
            title: details.title,
            body: 'The host cancelled this rally.',
            eventId,
            actorId: details.hostId,
          }
        : {
            type: 'event_updated',
            title: details.title,
            body: `The host updated the ${listInWords(details.changes || [])}.`,
            eventId,
            actorId: details.hostId,
            data: { changes: details.changes || [] },
          }
    );
    return sent.length;
  } catch (err) {
    console.error('notifyParticipants failed:', err.message);
    return 0;
  }
}

module.exports = { TYPES, SETTINGS, notifyUsers, createNotification, notifyParticipants };
