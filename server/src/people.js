// Shared helpers for showing people (name, photo, year) and their friendships, used by several route files.
const db = require('./db');

// Class year from sign up ('2027'...'grad') -> standing for the current school year
// (the school year ends in May: in Oct 2026 the class of 2027 are seniors)
function standingFromClassYear(classYear) {
  if (!classYear) return null;
  if (classYear === 'grad') return 'Graduate';
  const now = new Date();
  const springYear = now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear();
  return ['Senior', 'Junior', 'Sophomore', 'Freshman'][Number(classYear) - springYear] || null;
}

// Class year from sign up -> a short label for lists, like "Class of 2027" or "Grad"
function classYearLabel(classYear) {
  if (!classYear) return null;
  return classYear === 'grad' ? 'Grad' : `Class of ${classYear}`;
}

// One person's columns with name/photo fallbacks; needs users as "u" and LEFT JOIN profiles as "p"
const PERSON_COLUMNS = `u.id,
  COALESCE(p.full_name, NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), split_part(u.email, '@', 1)) AS full_name,
  COALESCE(NULLIF(p.photo_url, ''), u.photo_url) AS photo_url,
  p.year, u.class_year, p.major`;

// Database row (selected with PERSON_COLUMNS) -> the Person shape the app uses { id, fullName, photoUrl, year, major }
function toPerson(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    photoUrl: row.photo_url,
    year: row.year || classYearLabel(row.class_year),
    major: row.major,
  };
}

// First word of a full name, used for short lines like "Raaga, Simran +2 mutual friends"
function firstName(fullName) {
  return (fullName || '').split(' ')[0];
}

// SQL subquery listing the ids of everyone who is accepted friends with the user in param (e.g. '$1')
function friendIdsSql(param) {
  return `SELECT CASE WHEN f.requester_id = ${param} THEN f.addressee_id ELSE f.requester_id END
          FROM friendships f
          WHERE f.status = 'accepted' AND ${param} IN (f.requester_id, f.addressee_id)`;
}

// Friends that both users share, as { names: up to 2 first names A-Z, count: total mutual friends }
async function loadMutuals(userId, otherId) {
  const { rows } = await db.query(
    `SELECT ${PERSON_COLUMNS}
     FROM users u LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.id IN (${friendIdsSql('$1')}) AND u.id IN (${friendIdsSql('$2')})
     ORDER BY full_name`,
    [userId, otherId]
  );
  return { names: rows.slice(0, 2).map((row) => firstName(row.full_name)), count: rows.length };
}

// How the user is connected to another person: 'none', 'requested' (I asked), 'incoming' (they asked) or 'friends'
async function loadFriendStatus(userId, otherId) {
  const { rows } = await db.query(
    `SELECT requester_id, status FROM friendships
     WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)`,
    [userId, otherId]
  );
  const row = rows[0];
  if (!row) return 'none';
  if (row.status === 'accepted') return 'friends';
  return row.requester_id === userId ? 'requested' : 'incoming';
}

module.exports = {
  standingFromClassYear,
  classYearLabel,
  PERSON_COLUMNS,
  toPerson,
  firstName,
  friendIdsSql,
  loadMutuals,
  loadFriendStatus,
};
