// Who can read and post in an event's chat. Every chat route and the system messages go through here,
// so the rules live in one place:
//  - members = the host + everyone with an RSVP (cancelling an RSVP removes you)
//  - members can post while the event is active and hasn't ended
//  - after it ends or is cancelled the chat is read-only (RSVPs for ended events are kept, so attendees keep history)
const db = require('../db');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Same rule as the events API and the app: ends_at, or two hours after it starts
const END_TIME = `COALESCE(e.ends_at, e.starts_at + interval '2 hours')`;

// A display name for a user row aliased as u (with its profile as p)
const DISPLAY_NAME = `COALESCE(p.full_name, NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), split_part(u.email, '@', 1))`;
const PHOTO = `COALESCE(NULLIF(p.photo_url, ''), u.photo_url)`;

// Returns { found, canRead, canPost, isHost, reason, event }.
// reason: null | 'not-member' | 'ended' | 'cancelled'. found = false when the event doesn't exist or the user
// isn't allowed to know it exists (invite-only and not invited).
async function getChatAccess(eventId, userId, client = db) {
  if (!UUID_RE.test(String(eventId))) return { found: false, canRead: false, canPost: false };
  const { rows } = await client.query(
    `SELECT e.id, e.title, e.host_id, e.status, e.visibility,
            (e.host_id = $2) AS is_host,
            EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = $2) AS is_going,
            EXISTS (SELECT 1 FROM event_invites i WHERE i.event_id = e.id AND i.user_id = $2) AS is_invited,
            (e.status = 'cancelled') AS cancelled,
            (${END_TIME} <= now()) AS ended,
            (SELECT count(*) FROM event_rsvps r WHERE r.event_id = e.id)::int + 1 AS member_count
     FROM events e WHERE e.id = $1`,
    [eventId, userId]
  );
  const e = rows[0];
  if (!e) return { found: false, canRead: false, canPost: false };
  const isMember = e.is_host || e.is_going;
  if (!isMember) {
    const visible = e.visibility === 'public' || e.is_invited;
    return { found: visible, canRead: false, canPost: false, isHost: false, reason: 'not-member', event: e };
  }
  const reason = e.cancelled ? 'cancelled' : e.ended ? 'ended' : null;
  return { found: true, canRead: true, canPost: reason === null, isHost: e.is_host, reason, event: e };
}

// Everyone who should receive live updates for this chat: the host and everyone going
async function chatMemberIds(eventId, client = db) {
  const { rows } = await client.query(
    `SELECT host_id AS id FROM events WHERE id = $1
     UNION
     SELECT user_id FROM event_rsvps WHERE event_id = $1`,
    [eventId]
  );
  return rows.map((r) => r.id);
}

module.exports = { getChatAccess, chatMemberIds, UUID_RE, END_TIME, DISPLAY_NAME, PHOTO };
