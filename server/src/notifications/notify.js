// Tells everyone signed up for an event that the host changed or cancelled it.
// In-app delivery: a system line is posted in the event's chat ("The host changed the time and location."),
// which everyone going sees live and as an unread badge in Messages.
// TODO (notifications teammate): phone push notifications. The console.log below lists who would get one.
// Callers run this AFTER their transaction commits, so a failed delivery never undoes the edit or cancel.
const db = require('../db');
const { postSystemMessage } = require('../chat/messages');

// "time" -> "the time"; ["time", "location"] -> "the time and location"
function listChanges(changes) {
  const words = changes.map((c) => (c === 'details' ? 'category and tags' : c));
  if (words.length <= 1) return `the ${words[0] || 'details'}`;
  return `the ${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

// kind: 'edited' | 'cancelled'
// details: { title, changes: ['time', 'location', ...] } (changes only for 'edited')
// Returns how many people were (or would be) notified. Never throws: a notification problem shouldn't
// turn a successful edit into an error for the host.
async function notifyParticipants(eventId, kind, details = {}) {
  await postSystemMessage(
    eventId,
    kind === 'cancelled'
      ? 'The host cancelled this rally. This chat is now read-only.'
      : `The host changed ${listChanges(details.changes || [])}. Check the event details for the latest.`
  );
  try {
    const { rows } = await db.query(
      `SELECT u.id, u.email FROM event_rsvps r JOIN users u ON u.id = r.user_id WHERE r.event_id = $1`,
      [eventId]
    );
    if (rows.length === 0) return 0;
    const what = kind === 'cancelled' ? 'was cancelled' : `was updated (${(details.changes || []).join(', ')})`;
    console.log(`[notify] "${details.title}" ${what} -> ${rows.length} participant(s): ${rows.map((r) => r.email).join(', ')}`);
    return rows.length;
  } catch (err) {
    console.error('notifyParticipants failed:', err.message);
    return 0;
  }
}

module.exports = { notifyParticipants };
