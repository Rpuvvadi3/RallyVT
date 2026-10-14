// Tells everyone signed up for an event that the host changed or cancelled it.
// TODO (notifications teammate): there's no notifications system yet, so this only logs who would be told.
// Replace the console.log with real delivery (push / in-app inbox). Callers already pass everything needed,
// and run this AFTER their transaction commits, so a failed delivery never undoes the edit or cancel.
const db = require('../db');

// kind: 'edited' | 'cancelled'
// details: { title, changes: ['time', 'location', ...] } (changes only for 'edited')
// Returns how many people were (or would be) notified. Never throws: a notification problem shouldn't
// turn a successful edit into an error for the host.
async function notifyParticipants(eventId, kind, details = {}) {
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
